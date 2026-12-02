#!/bin/sh
# HealthOS bridge for a Mac (PLAN 236). Paste into Terminal the command HealthOS → Settings → Claude → Your Mac shows:
#   curl -fsSL https://healthos.lukacsarnold9.workers.dev/mac/install.sh | sh -s -- 'https://…/bridge/…'
# It puts the bridge in ~/.healthos-bridge, installs uv (from astral.sh) if it's missing, and starts it in the background
# now and whenever you log in (a launchd agent; `caffeinate -i` keeps the Mac from idling to sleep while it runs).
# To stop it for good:  sh ~/.healthos-bridge/install.sh --remove
set -e
LABEL="app.healthos.bridge"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
DIR="$HOME/.healthos-bridge"
BASE="https://healthos.lukacsarnold9.workers.dev"

if [ "$1" = "--remove" ]; then
  launchctl unload "$PLIST" 2>/dev/null || true
  rm -f "$PLIST"
  echo "Stopped. The bridge won't start by itself any more (its folder is still at $DIR)."
  exit 0
fi

LINK="$1"
case "$LINK" in
  https://*/bridge/*|https://*/mcp/*) ;;
  *) echo "Paste the whole command from HealthOS → Settings → Claude → Your Mac (it ends with your link in quotes)."; exit 1 ;;
esac

CLAUDE="$(command -v claude || true)"
[ -z "$CLAUDE" ] && [ -x "$HOME/.local/bin/claude" ] && CLAUDE="$HOME/.local/bin/claude"
[ -z "$CLAUDE" ] && [ -x "$HOME/.claude/local/claude" ] && CLAUDE="$HOME/.claude/local/claude"
[ -z "$CLAUDE" ] && [ -x /opt/homebrew/bin/claude ] && CLAUDE=/opt/homebrew/bin/claude
if [ -z "$CLAUDE" ]; then
  echo "Claude Code isn't on this Mac yet. Install it first:"
  echo "  curl -fsSL https://claude.ai/install.sh | bash"
  echo "then run \`claude\` once and sign in with your Claude account, then paste this command again."
  exit 1
fi

UV="$(command -v uv || true)"
[ -z "$UV" ] && [ -x "$HOME/.local/bin/uv" ] && UV="$HOME/.local/bin/uv"
if [ -z "$UV" ]; then
  echo "Installing uv (runs the bridge's Python)..."
  curl -LsSf https://astral.sh/uv/install.sh | sh
  UV="$HOME/.local/bin/uv"
fi

mkdir -p "$DIR"
curl -fsSL "$BASE/mac/healthos-bridge.py" -o "$DIR/bridge.py"
curl -fsSL "$BASE/mac/install.sh" -o "$DIR/install.sh"
umask 077
printf '{"link": "%s", "model": "sonnet", "deep": "opus", "claude": "%s"}\n' "$LINK" "$CLAUDE" > "$DIR/config.json"
chmod 600 "$DIR/config.json"

PATHS="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
mkdir -p "$HOME/Library/LaunchAgents"
cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array><string>/usr/bin/caffeinate</string><string>-i</string><string>$UV</string><string>run</string><string>--python</string><string>3.12</string><string>$DIR/bridge.py</string><string>run</string></array>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>$PATHS</string><key>PYTHONUNBUFFERED</key><string>1</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>60</integer>
  <key>StandardOutPath</key><string>$DIR/bridge.log</string>
  <key>StandardErrorPath</key><string>$DIR/bridge.log</string>
</dict>
</plist>
EOF
launchctl unload "$PLIST" 2>/dev/null || true
launchctl load "$PLIST"
"$UV" run --python 3.12 "$DIR/bridge.py" check
echo
echo "Done. The bridge runs in the background now and whenever you log in."
echo "HealthOS → Settings → Claude shows \"Your Mac: answering\" within a minute. Its log: $DIR/bridge.log"
