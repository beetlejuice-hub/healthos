# The Loop: HealthOS improves itself (PLAN 260, brainstorm 15 Dec)

> Owner, 15 Dec: "a feedback loop mechanism … an autonomous agent that runs … multiple times a day and checks the app …
> looks at what part i am not using, decide what looks good or bad, what needs changing, it does tests, looks for
> inspos, thinks ab features, looks at how often i log stuff, if not often, it thinks and changes things to make it
> easier … a nonstop loop that keeps making the app better … only rarely asks me for permission … it should run on
> this subsc"

> Owner, 15 Dec, later: "make it smart, make it come up w ideas and fixes on its own, if it has to look on net thats
> fine too, i want it to be like a human developer and im a tester"

## The idea in one line

**The Loop is HealthOS's developer; he is the tester.** It owns the app like a dev on a small product team: it has a
roadmap, comes up with its own ideas and fixes, researches on the web, builds, tests, ships builds with release notes
and "please try this" asks, reads his bug reports and reactions, and learns his taste. Under the hood every change is
**idea → build → prove → ship → measure → keep or undo**, so it gets better instead of just adding stuff.

## How a human developer works, and what the Loop copies

| A good dev… | The Loop… |
|---|---|
| has a product vision and a roadmap | keeps `loop/ROADMAP.md`: his goals (fat loss + muscle, sleep, focus, less phone drift, ~5 min logging a day), where the app is weak, the next 2–3 bigger things, rewritten every Sunday |
| comes up with ideas himself | an **ideas** step every run: from his data (what's unused, what's slow, what he never logs), from his notes and complaints, from other apps and research on the web; scored, best ones go on the roadmap |
| fixes bugs before features | triage order every run: his bug reports → anything broken (errors, failing tests, wrong numbers) → the roadmap |
| researches before building | web search for how others solved it (Whoop, Oura, Bevel, Bearable, Gentler Streak, Apple Health, Mobbin screens, App Store reviews, papers for engine work), and writes down what it took and why |
| ships small, often, with notes | one build = one focused change, release notes in plain words, a before/after picture, "what to try" for him |
| asks QA to test specific things | each build ends with 1–3 **test asks**: "log a coffee from the new button tonight, does it feel faster?" |
| listens to the tester | his ✅ works / 🐞 bug / 👎 don't like / 💡 idea on each build, plus a long-press "this bugs me" anywhere, are its top input |
| checks the numbers after release | each change is a bet with a metric and a check date; kept, reworked or undone on the evidence |
| keeps a dev journal and learns | `loop/journal.md` per run, `loop/lessons.md` = his taste, learned from what he used, praised and undid |
| has judgment | asks him only for taste-heavy redesigns, removing a whole screen, his real data, money, accounts |

## 1. How it runs (on the Claude plan, not the API)

- A launchd job on the Mac (same pattern as the bridge and morning_prep) runs `claude -p` headless at set times, with
  the full toolset (shell, edits, browser, web search). Accounts: the bridge's `accounts.json` order / Cutroom's
  `autopick.py`, so it uses the account with the most room left and moves on when one is out.
- **Usage gate before every run:** skip if 5-hour ≥ 70% or the weekly is running out early, so the channel bots and the
  bridge (food logging, chat) always have room. Logged in one line per run.
- Works in its own git worktree (`~/.healthos-loop/wt`), never in the folder a human session is editing. Rebases on
  `main` before pushing; a conflict = drop the change, try again next run.
- Mac asleep → the run is missed, not queued. (Alternative: cloud scheduled tasks also run on the plan and don't need the
  Mac, but can't run the local screenshot tools as easily. Start local.)

### The budget reality (checked 15 Dec)

The accounts are on **Pro**, and the channel bots already use most of it (15 Dec: Third at 97% of its 5-hour limit
and on track to run out of weekly usage Tuesday night, Main with about 4% left). Four Opus runs a day won't fit. So the Loop is a **spare-room developer**:

- A 5-hour window that is about to reset with room left is free: room left in it is lost at the reset. A watcher checks
  every 30 min; when an account has ≥ 25% of its 5-hour window left within ~60 min of a reset, and the weekly isn't
  running out early, the Loop gets that room. Rarely does an account have no spare room all day; when that happens,
  one Scan still runs.
- Sonnet does the thinking, scanning and research; Opus only writes the code of a Build, and only when the room
  covers it. A run stops itself at its own token budget and leaves a note for the next one.
- The channel bots and the bridge always come first.

### Cadence (default, when there's room)

| When | Run | Model | What |
|---|---|---|---|
| 08:30 | **Scan** | Sonnet | Yesterday's data: what got logged, what didn't, which screens were opened. Checks yesterday's changes are live and not erroring. Writes findings to the backlog. Cheap. |
| 13:00 | **Build** | Opus | Takes the top backlog item, builds it, all checks, screenshots, ships. |
| 18:30 | **Look** | Sonnet | One part of the app per run (rotating lens, below) + one inspiration hunt. Adds to the backlog. |
| 23:00 | **Build** | Opus | Second build slot, or a fix for anything the day's scans found broken. |
| Sunday | **Big think** | Opus | The week: what got used, what each change did to the numbers, 3 new feature ideas with inspo, prunes the backlog. Posts a week report in the app. |

Measured in week 1 and tuned: if four runs a day eat too much of the plan, the 18:30 run goes first.

## 2. What it sees (the senses)

1. **How he logs** (from his data, read-only): logs per day by kind (food, water, supps, check-ins, notes, weight),
   time of day, gaps, days with nothing, how many taps/seconds a log takes. "Water logged 2 of the last 10 days" is a
   finding.
2. **What he uses** (new, needs a small build): a private usage counter in the app: screen opened, card expanded,
   button tapped, time on screen, sheet opened and closed without saving (= friction). Rolled up per day, synced with
   the rest. Without this it can't know "what part i am not using"; this is phase 1.
3. **What he says**: notes, check-in comments, PLAN notes, and a new "this bugs me" long-press anywhere in the app
   (one tap, optional words, screenshot of the screen attached) that goes straight into the Loop's inbox.
4. **How it looks**: `e2e/tools/shots.cjs` on every screen at 390/1280 px, 07:30/15:00/23:30, sample data and an empty
   account; read with a picky eye (the five questions of PLAN 151).
5. **Whether it works**: typecheck, lint, unit, the full e2e, console errors, the live commit, the Worker's error log.
6. **The outside**: inspiration from health apps (Bevel, Whoop, Oura, Gentler Streak, Apple Health, Bearable, Finch),
   their changelogs and reviews, Mobbin/Dribbble screens; research for the engines. Always "what would this look like
   in HealthOS", never a copy.

## 3. How it thinks (one lens per run, rotating)

- **Friction**: the least-logged kind → why? Make it faster: one tap from Today, smart defaults from his past ("you
  usually have creatine at 9"), predicted logs he only confirms, batch "same as yesterday".
- **Dead parts**: not opened in 14 days → fold it, move it, merge it, or hide it. Opened a lot but never acted on →
  rewrite what it says.
- **Part-by-part**: the PLAN 151 review, one part per run, in a loop forever (Today → Logging → Workout → Insights →
  AI → Settings → again).
- **Polish**: one screen, visual only: hierarchy, spacing, duplicates, dark/light, phone width.
- **Engines**: one number traced to its function; missing known-answer tests get written; wrong numbers fixed first.
- **Bugs**: edge times (midnight, travel day, no band, empty day), console errors, slow screens.
- **New**: one feature idea from his data + inspo, scored before building.

Every idea gets a score: *how much it helps his goals × how sure × how small* ÷ *how much it changes what he's used to*.
The backlog (`loop/backlog.json`) is sorted by it.

## 4. How it changes things (the hands)

**Ships without asking:** fixes, polish, copy, tests, faster logging, folding or moving a card, small new features,
engine fixes with proof.

**Hides, doesn't delete:** a part it thinks is dead is switched off behind a flag with an Undo, and only deleted from
the code after 21 more days with no Undo and no use.

**Asks first (rare, one-tap question in the app):** changing what Today looks like as a whole, removing a whole screen,
anything touching his real data (deleting, rewriting entries), schema changes that can't be undone, money, accounts,
secrets, new outside services.

**Never:** writes to his real account's data, turns off a check to make it pass, pushes with a failing check, more
than 3 shipped changes a day (so he can still recognise his app), shaming or streaks (the Data rules still hold).

### The safety rails

- Every change: all checks green + its own e2e + a screenshot it looked at, or it doesn't ship.
- After a push: the deploy and the live commit are checked; errors in the Worker log in the next hour → automatic
  revert.
- Kill switch: `~/.healthos-loop/STOP` (or a toggle in Settings) and it does nothing.
- Every change is one commit, message starts `loop:`, so `git log --grep loop:` shows all of it.

## 5. The feedback part (the bit that makes it smart)

Every shipped change is a small bet, written down before shipping:

> **Change:** water is one tap from Today's top. **Expect:** water logged on ≥ 5 of 7 days (was 2 of 10).
> **Check on:** 22 Dec.

On the check date a Scan run compares. Better → kept, and the lesson goes to `loop/lessons.md` ("one-tap on Today
works for him"). No change or worse → undone or tried another way. Over weeks `lessons.md` becomes his taste file:
what kinds of changes he actually uses. The Loop reads it every run.

His own reactions count most: Undo on a change, a "this bugs me", or a thumbs-down on the change card = a strong "no",
recorded with the reason.

## 6. What he sees: the tester's side

- **New build** card (top of the read when there's one he hasn't seen; all builds in Settings → Builds): what changed
  in plain words, a before/after picture, **What to try** (1–3 test asks), and four buttons per build: ✅ works ·
  🐞 bug · 👎 don't like · 💡 idea (each takes optional words), plus Undo.
- **"This bugs me"**: long-press anywhere → one line of words (optional) + the screen it was on → the Loop's inbox.
  Bugs he reports are fixed first, in the next run with room.
- **Asks**: the rare real decisions, one tap each, at the top of that card. A push only for an ask.
- **Sunday's dev update**: what shipped, what his ✅/👎 said, what the changes did to his numbers, what's next on the
  roadmap and why. He can reorder or veto the roadmap with a tap.

## 7. Files

```
~/.healthos-loop/            runner state (not in git): worktree, run log, STOP, last usage reading
scripts/loop/run.sh          the launchd entry: usage gate → pick account → claude -p with the right prompt
scripts/loop/prompts/        scan.md, build.md, look.md, week.md (short; they point at loop/ files)
loop/backlog.json            ideas with scores, status, source
loop/bets.json               shipped changes, their metric, check date, result
loop/lessons.md              what worked for him and what didn't (his taste, learned)
loop/journal.md              one line per run: what it looked at, found, did
src/lib/usage.ts             the usage counter (pure, tested) + its sync
src/components/LoopCard.tsx  what changed / asks / undo
```

## 8. Phases

1. **A working developer from day one**: the usage counter, "this bugs me", the New build card with the four tester
   buttons, the MCP tools that let the Loop read them, the runner (spare-room watcher, account pick, worktree, all
   checks, auto-revert), the developer prompt with its ideas step and web research, ROADMAP / backlog / journal.
   It ships from the first run (max 1 build a day in week 1, then up to 3). Tests: lib/usage known-answer tests,
   e2e for the counter, long-press and build card, a dry run of the runner on a throwaway branch.
2. **Learning**: bets and their checks, lessons.md, the Sunday dev update, hide-then-delete for dead parts.

## Open questions (defaults picked, he can change them)

1. Runs a day: **whenever an account has spare room before a reset** (Sonnet thinks, Opus codes), the bots first.
   More room = more builds. (A Max plan would let it run on a fixed 4-a-day schedule.)
2. Ship straight to the live app: **yes, with Undo + auto-revert**, no staging step.
3. Removing parts: **hide with Undo first, delete after 21 days**.
4. Usage counter (screen opens, taps): **yes, private, his account only.**
5. Asks: **in the app, push only for an ask.**
