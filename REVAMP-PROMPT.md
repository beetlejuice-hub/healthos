# Hand-off: a slight revamp of HealthOS — Today first, then the whole app

Paste everything below into a new Claude Code session on the `beetlejuice-hub/healthos` repo.

---

You're taking on a **visual and usability revamp of HealthOS**: first the front page (Today), then every other screen.
It's a **slight revamp, not a rewrite**. Keep every feature, every number and all the data. Change how it looks and how
easy it is to use, so it feels like a modern, calm, well-made app instead of a pile of cards.

## What HealthOS is

A personal health app for one owner, Arnold. He's the only user, he uses it on an iPhone all day, and on a laptop
sometimes. It brings these together:
- food, drinks and caffeine logging (search, barcode, AI from text or a photo);
- supplements (a "stack" with slots);
- check-ins (mood, energy, focus, stress);
- sleep and heart data from a Google-Fit band;
- workouts (strength and cardio);
- phone use (an iPhone Shortcut);
- his day plan and tasks (from his other app, Tempo: start, timers, breaks, habits);
- notes and a journal;
- AI reads (morning and evening), a chat, and research.

Statistics live in pure functions with tests. Findings say "goes with", never "causes".

Stack: Vite + React 19 + TypeScript, Supabase, Cloudflare Worker (`worker/`), Bun, Vitest, and Playwright e2e against a
fake backend. Pushing to `main` deploys.

**Read `CLAUDE.md` first, then `PLAN.md`** (newest entries at the bottom: 230–239 are the latest Today work). How to
work, the checks and the data rules are all in `CLAUDE.md`. Follow them.

## The brief, in his words

- "the front page, and then the whole app needs a slight revamp, making it look more modern and usable"
- "make sure like everything we have on the pages are not distracting, scattered, too stuffed and has a reason to be there"
- "keep the original layout but w remade stuff, redesigned, bit more fun but not distracting"
- "we need more colors in the app, the main page looks way too blank"
- "it should be super intuitive what task is coming next, what i should work on … logging should be more easier more intuitive"
- "i should be able to close things like these or like default to collapsed after watching it so today page becomes simpler. make the page dynamic"
- On the Design canvas: "i did not know u had that canvas thingy, its awesome, u should use that always"

## What's wrong today (look for yourself first)

Build, then run `node e2e/tools/shots.cjs today,log,workout,insights,ai,settings 07:30,13:00,22:30 390,1280`. It renders
the sample account at those times and widths into `e2e/out/review/`. Look at the pictures with a picky eye. My read:

1. **Today is a tall stack of unrelated cards.** In order:
   - Your day (sun-path arch, Now card, habits, day line)
   - the log pad
   - "Today so far" (gold border)
   - four stat tiles
   - "Now · check in" (teal panel)
   - "For you" (one question at a time)
   - "More about today"
   - Notes

   Each card has its own border, background, header style and button shape, so nothing tells you what matters now.
2. **Three visual languages are mixed together:**
   - Barlow Condensed uppercase headers, Barlow body, Figtree, and IBM Plex on Insights;
   - three themes: Calm, Cockpit (Workout) and Instrument (Insights);
   - letter-spaced uppercase labels everywhere.
3. **Spacing, radii and buttons aren't on a scale:**
   - pill buttons of several heights;
   - chips in several styles;
   - text links mixed with buttons for the same kind of action.
4. **Colour has no system.** Meaning colours (`--cat-*` for kinds of activity, `--kcal`, `--caf`, `--hr`, …) are used in some places, and
   greys everywhere else. "More colour" should mean colour that carries meaning, not decoration.
5. **Usability:**
   - the most-used actions should be one tap and in thumb reach: what's next / Start / Done, log food, coffee and a check-in;
   - tiny targets in places;
   - long screens with no sense of "where am I";
   - some cards repeat each other ("Today so far" vs the tiles vs the brief).

## What to do

**Process (do it in this order):**
1. **Design canvas first.** This is his standing rule. Put 2–3 directions for Today side by side on a Design canvas
   artifact:
   - at phone size (390 × 844), in the app's real colours and fonts;
   - for three moments: morning, mid-day with a task running, and evening;
   - with the chosen one clickable.

   Then do the same for one other screen (Log or Insights) in the direction he picks. Say which one you'd pick and why.
   Earlier canvases are in his artifact list, for reference: "HealthOS — the observer revamp (Today's top)" (its v2/Day
   artboard is the day-line look he liked) and "HealthOS — Today: what's next, at a glance".
2. **Design tokens, then primitives:**
   - one type scale, one spacing scale, radii and elevation (surfaces, not borders);
   - a colour system: background/surface/ink layers plus the meaning colours, checked for 4.5:1 contrast;
   - all of it as CSS variables in `src/index.css`.

   Then the shared primitives: card/section, section header, primary / secondary / quiet button, chip, segmented
   control, list row, sheet, empty state, number tile. Move the screens onto them instead of one-off classes.
3. **Today:**
   - one clear hierarchy: now and next on top, logging a thumb away, then what's worth reading, folded;
   - cards that fold once seen (`components/Folds.tsx` already does this) and nothing repeated;
   - keep the arch, the Now card, the day line and the habits (PLAN 235–238); restyle them, don't remove them.
4. **Then the rest:** Log, Workout (Cockpit: it can stay its own look, but on the same tokens), Insights (Instrument:
   same), AI, Settings.
5. **Polish:** loading and empty states, motion (subtle; `prefers-reduced-motion` respected), focus states, and 390 /
   1280 widths with no horizontal scroll.

**Rules:**
- **Dark only.** Keep the meaning colours' meanings.
- **Nothing he uses disappears.** If you think something should go, ask him in one line with your recommendation.
- **Don't break what's wired up:** Tempo writes (`lib/tempo-client.ts`, `lib/dayactions.ts`), the AI and the Mac bridge
  (`worker/`, `lib/ai/`), sync (`lib/sync.ts`), and the statistics (`lib/`). This is a presentation pass: logic files
  shouldn't need to change.
- **The e2e suites find things by class names and aria labels.** When you rename, update the suites in the same change.
  `bun run e2e` (about 8 min, 182 suites) must be green before every push; while working, use `e2e/run.sh <suite>` for
  the screens you touched.
- Small commits, and push when green (pushing deploys). Check CI and the deploy afterwards.
- Talk to him like a colleague:
  - short updates, results first;
  - show screenshots;
  - say plainly what you couldn't check.

**Done means:**
- the canvas has directions, and he picked one;
- the built screens match it at 390 and 1280 (screenshots taken and looked at);
- every e2e suite is green and the deploy is live;
- a PLAN.md entry says what changed and why.

## Map

- `src/screens/` — Today, Log, Workout, Insights, AI, Settings
- `src/components/` — shared pieces. Today's top is `YourDay.tsx` (the arch, the Now card, the day line), plus
  `TaskSheet.tsx`, `TodayParts.tsx` (pad and tiles), `ForYou.tsx`, `Folds.tsx` and `NoticeBox.tsx`.
- `src/index.css` — all styles; the variables are at the top. The newest blocks (`yd-*`, `ts-*`, `fold-*`) are at the end.
- `e2e/` — the browser suites, the fake backend (`harness.cjs`) and the screenshot tool (`tools/shots.cjs`).
- `DESIGN.md`, if present, and earlier PLAN entries explain why each screen is the way it is. Read the entry before
  changing a screen.

**Work in flight:** task tracking v2 (PLAN 238) and the Journal (PLAN 239) are being finished in another session. Pull
`main` before you start, and leave `YourDay.tsx`, `TaskSheet.tsx` and `screens/Journal.tsx` until those land (check
`git log`). Everything else is free.
