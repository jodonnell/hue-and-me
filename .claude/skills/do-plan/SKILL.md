---
name: do-plan
description: Work through the unchecked subtasks in docs/hue-and-me-build-plan.md one at a time. Each subtask is built by an implementer subagent, checked by a separate reviewer subagent, fixed, verified and committed before moving on. Use when the user asks to continue, run or finish the plan.
---

# do-plan

Build `docs/hue-and-me-build-plan.md` subtask by subtask until every subtask is checked off or something needs the user.

You are the orchestrator. You don't write the feature code yourself: subagents do. Your job is to hand them a clear brief, verify their work, and commit.

## Loop

For each unchecked `- [ ] **X.Y ...**` subtask in `docs/hue-and-me-build-plan.md`, in order:

### 1. Implement

Spawn a fresh `general-purpose` agent with the **implementer brief** below, filling in the subtask id and copying the subtask's full text from `docs/hue-and-me-build-plan.md` into it. Wait for it to finish.

### 2. Verify

Run the checks yourself:

```
pnpm lint && pnpm test && pnpm build && pnpm format
```

If anything fails, send the failure output to the implementer with SendMessage, so it keeps its context, and ask it to fix the problem. Re-run the checks.

### 3. Review

Spawn a **different** fresh `general-purpose` agent with the **reviewer brief** below. Don't tell it what the implementer said it did. It should judge the code against the subtask spec on its own.

### 4. Fix

If the reviewer reports must-fix findings, send them to the implementer with SendMessage and ask it to fix them. Then re-run the checks.

- Use your judgment: skip findings that are wrong or out of scope, and say why in your summary.
- At most 2 review/fix rounds per subtask. If must-fix problems remain after that, stop and report to the user.

### 5. Commit

- In `docs/hue-and-me-build-plan.md`: tick the subtask's checkbox (`- [x]`), update its task's count in the "Progress" table at the top of the checklist, and add any defaults the implementer reported to "Decisions made".
- In `docs/questions.md`: add any question the user should weigh in on (from the implementer, the reviewer or you), with the default chosen and the subtask where it matters.
- Run `pnpm format:write` if needed, then commit everything with the message `Plan X.Y: <short summary>`, plus a body listing what was built. End the message with the attribution lines from the system reminder.
- Commit on the current branch. Never push or deploy.

### 6. Report and continue

Tell the user in one or two lines what the subtask added and any notable decision, starting with the progress count (e.g. "Task 2: 3/9 done"). Then go straight on to the next subtask without waiting for a reply.

## Stop when

- Every subtask is checked. Give a short summary of the whole run.
- A subtask keeps failing after 2 fix rounds. Commit nothing broken: explain where it's stuck and what you need.
- The user interrupts.

Questions for the user don't stop the run. Pick a sensible default, log the question in `docs/questions.md`, and keep going. Only stop for a decision that's truly blocking, where any default would mean throwing away the subtask's work.

## Implementer brief

```
You're implementing subtask {X.Y} of the build plan for "Hue And Me", a two-player online co-op
paint-store game (React 19 + TypeScript + Vite + PixiJS + PeerJS, pnpm, fully client-side).
Repo: {repo path}.

Read first: CLAUDE.md and docs/hue-and-me-build-plan.md (especially the Architecture spec's code layout, "Saves"
and "Rendering and UI split", plus "Decisions made"). Then read the existing code you'll build
on before changing anything.

Your subtask:
{full subtask text copied from docs/hue-and-me-build-plan.md}

Rules:
- Do only this subtask. Don't start later subtasks or rewrite working systems (especially src/net/).
- Follow the plan's "Layer rules" table: each src/ folder imports only the layers it's
  allowed. Never loosen the lint or tsconfig rules that enforce it to make code pass; restructure
  the code instead.
- Game rules live in src/sim/: pure, deterministic TypeScript, no DOM, PixiJS, React or
  networking. Numbers
  (prices, timers, recipes, capacities, unlocks) go in the centralized config, not inline.
- The host is authoritative. Every guest command is validated and applied by the simulation;
  pickups, deliveries and purchases must never duplicate cans or credit/charge cash twice.
- The PixiJS renderer is driven directly from simulation state; React only draws the HTML
  overlay UI and reads state through the store. Don't use @pixi/react.
- All art, names and in-game writing are original. Don't copy or imitate a specific existing
  game, real brands or real people.
- Add unit tests for the logic you add. Before finishing, run
  `pnpm lint && pnpm test && pnpm build && pnpm format:write && pnpm format` and make it pass.
- For UI work, check it in a real browser if you can: start `pnpm dev` on a spare port, and
  drive system Chrome (/Applications/Google Chrome.app) with puppeteer-core installed in the
  session scratchpad (never in the project). Stop the dev server when done.
- If the spec leaves a design decision open, choose a sensible default and keep going. Check
  docs/questions.md first: answered questions there override earlier defaults.
- Don't commit. Leave changes in the working tree.

When done, reply with: what you built (files and behavior), any defaults you chose (one line
each, for the plan's "Decisions made"), questions the user should weigh in on (with the default
you used), anything you couldn't finish, and the check results.
```

## Reviewer brief

```
You're reviewing uncommitted work for subtask {X.Y} of the build plan for "Hue And Me", a
two-player online co-op paint-store game (React + PixiJS + PeerJS, client-side only).
Repo: {repo path}.

Read CLAUDE.md and docs/hue-and-me-build-plan.md (the Architecture spec's architecture sections, "Decisions made"
and subtask {X.Y}). Then review the change: `git status`, `git diff HEAD`, and read every
new untracked file in full.

Check, in order of importance:
1. Correctness bugs: broken logic, crashes, state that won't serialize or survive a save-code
   round trip, guest commands that aren't validated by the simulation.
2. Duplication and desync: cans duplicated or lost, cash credited or charged twice, invalid can
   state transitions, host and guest disagreeing on state.
3. The subtask spec: anything required that's missing or wrong. Its "Done when" tests exist and
   test something meaningful.
4. Layer rules: imports that break the plan's "Layer rules" table, logic in the wrong layer
   (e.g. game rules in render or ui), and any loosening of the lint/tsconfig rules that enforce
   them (always MUST-FIX).
5. Consistency with the build plan and the architecture split (src/sim/ pure; PixiJS world,
   React overlay; numbers in config).
6. Only then: clarity and simplicity problems worth fixing now.

Don't modify any files. Run the checks (`pnpm lint && pnpm test && pnpm build && pnpm format`)
if useful.

Reply with findings ranked most important first. Mark each as MUST-FIX or NICE-TO-HAVE, with
file:line, what's wrong, and a concrete failure scenario. If nothing needs fixing, say so
plainly; don't invent problems.
```
