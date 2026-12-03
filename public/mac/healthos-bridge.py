#!/usr/bin/env python3
"""HealthOS bridge for a Mac (PLAN 236): the app's food logging and chat, answered by Claude Code on your Claude plan.

It asks HealthOS (the Worker) for work, runs `claude -p` headless for each job, and posts the answer back. While it runs,
the app's AI food logging and chat use your plan instead of the API; when it doesn't (Mac asleep, lid closed, out of plan
for now), the API answers as before — nothing to switch.

Claude here can read the photo you logged and search the web, nothing else: no shell, no file edits, no fetching pages
(the same lean, locked-down call as flipperbot's). Stdlib only.

  healthos-bridge.py run      keep answering (launchd runs this; see install.sh)
  healthos-bridge.py check    one look: is Claude Code here, does the link work
"""

from __future__ import annotations

import base64
import json
import os
import re
import shutil
import ssl
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path

HOME = Path.home() / ".healthos-bridge"
CONFIG = HOME / "config.json"
LOG = HOME / "bridge.log"
JOB_TIMEOUT_S = 100  # the Worker waits 110 s (a read: 280 s, its job says), then the API answers instead
MAX_AT_ONCE = 3

SAFE = ["--allowedTools", "Read", "WebSearch", "--disallowedTools", "Bash", "Edit", "Write", "NotebookEdit", "WebFetch", "Task"]
_LIMIT = re.compile(r"usage limit|hit your limit|limit reached|rate limit|out of (?:extra )?usage|session limit", re.I)
_OLD_CLI = re.compile(r"unknown option|unrecognized|error: option", re.I)


def log(line: str) -> None:
    HOME.mkdir(parents=True, exist_ok=True)
    with LOG.open("a") as f:
        f.write(f"{datetime.now():%Y-%m-%d %H:%M:%S} {line}\n")
    # keep it small: the last ~2000 lines
    try:
        if LOG.stat().st_size > 400_000:
            LOG.write_text("\n".join(LOG.read_text().splitlines()[-2000:]) + "\n")
    except OSError:
        pass


def config() -> dict:
    try:
        c = json.loads(CONFIG.read_text())
    except (OSError, ValueError):
        sys.exit(f"No link yet. Run the installer again with your link from HealthOS → Settings → Claude ({CONFIG}).")
    m = re.match(r"^(https?://[^/]+)/(?:mcp|bridge)/([\w-]{2,64})\.([0-9a-f]{48})/?$", str(c.get("link", "")).strip())
    if not m:
        sys.exit("That link doesn't look like the one from HealthOS → Settings → Claude → Your Mac (https://…/bridge/…).")
    # model: food logging and chat (quick); deep: the reads and research (PLAN 237)
    return {"base": m.group(1), "key": f"{m.group(2)}.{m.group(3)}", "model": c.get("model", "sonnet"), "deep": c.get("deep", "opus"), "claude": c.get("claude", "")}


def claude_bin(c: dict) -> str | None:
    for p in [c.get("claude"), shutil.which("claude"), str(Path.home() / ".local/bin/claude"), str(Path.home() / ".claude/local/claude"),
              "/opt/homebrew/bin/claude", "/usr/local/bin/claude"]:
        if p and Path(p).exists():
            return p
    return None


def tls() -> ssl.SSLContext:
    """python.org's Python ships without the certificates to check HTTPS (every ask failed with CERTIFICATE_VERIFY_FAILED,
    3 Dec, so the Mac never answered and everything went to the API key): use the Mac's own bundle when it's there."""
    ctx = ssl.create_default_context()
    if Path("/etc/ssl/cert.pem").exists():
        ctx.load_verify_locations("/etc/ssl/cert.pem")
    return ctx


TLS = tls()


def post(c: dict, op: str, body: dict, timeout: float = 40) -> dict:
    req = urllib.request.Request(f"{c['base']}/bridge/{c['key']}/{op}", data=json.dumps(body).encode(), method="POST",
                                 headers={"content-type": "application/json", "user-agent": "healthos-bridge"})
    with urllib.request.urlopen(req, timeout=timeout, context=TLS) as r:
        return json.loads(r.read() or b"{}")


def limit_reset(text: str, now: float | None = None) -> float | None:
    """When the plan's limit resets, if Claude says it's hit (flipperbot's ai.limit_reset); else None. An hour if unsaid."""
    if not text or not _LIMIT.search(text):
        return None
    now = now or time.time()
    m = re.search(r"\|(\d{10})", text)
    if m:
        return float(m.group(1))
    m = re.search(r"resets?(?: at)?\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?", text, re.I)
    if m:
        hour, minute, ampm = int(m.group(1)), int(m.group(2) or 0), (m.group(3) or "").lower()
        if ampm == "pm" and hour < 12:
            hour += 12
        if ampm == "am" and hour == 12:
            hour = 0
        at = datetime.fromtimestamp(now).replace(hour=hour % 24, minute=minute, second=0, microsecond=0)
        if at.timestamp() <= now:
            at += timedelta(days=1)
        return at.timestamp() + 60
    return now + 3600


def args_for(c: dict, bin_: str, job: dict, lean: bool) -> list[str]:
    # a quick one the job marks (food in words) on Haiku: it answers in a second or two
    model = c.get("deep") if job.get("deep") else job.get("model") or c.get("model")
    a = [bin_, "-p", "--output-format", "json", *(["--model", model] if model else [])]
    if lean:
        a += ["--tools", "Read,WebSearch" if job.get("web") else "Read", "--system-prompt", job["system"], "--strict-mcp-config", "--disable-slash-commands"]
    return a + SAFE


state = {"lean": True, "paused_until": 0.0, "last_job": 0.0, "hot": False}


def run_job(c: dict, bin_: str, jid: str, job: dict) -> None:
    t0 = time.time()
    limit = max(30, min(270, int(job.get("waitS") or JOB_TIMEOUT_S) - 10))
    with tempfile.TemporaryDirectory(prefix="healthos-") as folder:
        prompt = job["prompt"]
        img = job.get("image")
        if img and img.get("data"):
            ext = {"image/png": "png", "image/webp": "webp"}.get(img.get("mediaType"), "jpg")
            Path(folder, f"photo.{ext}").write_bytes(base64.b64decode(img["data"]))
            prompt += f"\n\nThe photo: photo.{ext} (in the current folder)."
        try:
            proc = subprocess.run(args_for(c, bin_, job, state["lean"]), input=prompt if state["lean"] else f"{job['system']}\n\n{prompt}",
                                  cwd=folder, capture_output=True, text=True, timeout=limit)
            if state["lean"] and _OLD_CLI.search(proc.stderr or ""):
                state["lean"] = False  # an older Claude Code: the plain call from now on
                proc = subprocess.run(args_for(c, bin_, job, False), input=f"{job['system']}\n\n{prompt}", cwd=folder, capture_output=True, text=True, timeout=limit)
        except subprocess.TimeoutExpired:
            log(f"{job.get('task')} timeout after {limit}s")
            return send(c, jid, error="took too long")
    try:
        w = json.loads(proc.stdout)
    except ValueError:
        w = {"result": proc.stdout, "is_error": proc.returncode != 0}
    text = str(w.get("result") or "") if isinstance(w, dict) else str(w)
    err = (isinstance(w, dict) and w.get("is_error")) or proc.returncode != 0
    until = limit_reset(f"{text} {proc.stderr or ''}") if err or not text else None
    if until:
        state["paused_until"] = until
        log(f"{job.get('task')} plan limit — paused until {datetime.fromtimestamp(until):%a %H:%M}; the API answers meanwhile")
        return send(c, jid, error="plan limit")
    if err or not text:
        log(f"{job.get('task')} error ({proc.returncode}): {(text or proc.stderr or '')[:200]!r}")
        return send(c, jid, error="claude failed")
    cost = w.get("total_cost_usd") if isinstance(w, dict) else None
    log(f"{job.get('task')} ok in {time.time() - t0:.0f}s{f' (plan usage ≈ ${cost:.3f})' if cost else ''}")
    send(c, jid, text=text)


def send(c: dict, jid: str, **body) -> None:
    for k in range(3):
        try:
            post(c, "done", {"id": jid, **body}, timeout=20)
            return
        except (urllib.error.URLError, OSError, ValueError):
            time.sleep(2 * (k + 1))


def run() -> None:
    c = config()
    bin_ = claude_bin(c)
    if not bin_:
        sys.exit("Claude Code isn't installed here. Install it (https://claude.ai/install.sh), sign in once with `claude`, then run this again.")
    log(f"started — {c['base']}, Claude Code at {bin_}, model {c.get('model') or 'default'}")
    busy: list[threading.Thread] = []
    wait = 5
    while True:
        if time.time() < state["paused_until"]:
            time.sleep(60)  # not asking = the app uses the API until the plan resets
            continue
        busy = [t for t in busy if t.is_alive()]
        if len(busy) >= MAX_AT_ONCE:
            time.sleep(1)
            continue
        try:
            # a quick ask, not a held one (a held request keeps HealthOS's server busy, and that's billed): every 3 s for
            # a few minutes after a job (a chat goes back and forth), every 8 s otherwise
            # while the app says an ask is coming (a box focused, the AI open: "hot"), the ask is held open instead, so the
            # job reaches here the moment it's sent (owner, 2 Dec: "make ai answers insntant") — only for those minutes
            if state["hot"]:
                got = post(c, "next", {"wait": 1}, timeout=40)
            else:
                time.sleep(3 if time.time() - state["last_job"] < 300 else 8)
                got = post(c, "next", {"wait": 0}, timeout=20)
            state["hot"] = bool(got.get("hot"))
            wait = 5
        except urllib.error.HTTPError as e:
            if e.code == 401:
                log("the link was turned away — it was replaced in HealthOS? Run the installer again with the new link.")
                time.sleep(600)
            else:
                time.sleep(wait)
                wait = min(60, wait * 2)
            continue
        except (urllib.error.URLError, OSError, ValueError) as e:
            # offline, asleep: try again, slower each time — said once in the log, so a failure that never clears shows
            if wait == 5:
                log(f"can't reach HealthOS ({str(e)[:160]}) — trying again")
            time.sleep(wait)
            wait = min(60, wait * 2)
            continue
        if got.get("id") and isinstance(got.get("job"), dict):
            state["last_job"] = time.time()
            t = threading.Thread(target=run_job, args=(c, bin_, got["id"], got["job"]), daemon=True)
            t.start()
            busy.append(t)


def check() -> None:
    c = config()
    bin_ = claude_bin(c)
    print(f"Claude Code: {bin_ or 'NOT FOUND — install it from https://claude.ai/install.sh and sign in once'}")
    try:
        post(c, "next", {"wait": 0}, timeout=20)
        print("HealthOS link: works")
    except urllib.error.HTTPError as e:
        print(f"HealthOS link: turned away ({e.code}) — make a new one in HealthOS → Settings → Claude")
    except (urllib.error.URLError, OSError) as e:
        print(f"HealthOS: can't reach it ({e})")


if __name__ == "__main__":
    {"run": run, "check": check}.get(sys.argv[1] if len(sys.argv) > 1 else "check", check)()
