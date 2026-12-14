# Think It Through

A Socratic coach for A-Level General Paper (GP) Application Questions, built on **self-regulated learning (SRL)** theory. Teachers set a comprehension passage and its Application Question (other subjects still work); students take it through a full Zimmerman cycle of planning, thinking and reflecting, with an AI coach that asks questions but never gives answers. Every session is saved, so the plan a student writes at the end of one session opens the next, the support fades as they improve, and researchers can export the trace data.

The theory behind it, and the ten design principles every feature is held to, are in [docs/DESIGN.md](docs/DESIGN.md).

## How a session works

| Phase | What the student does | SRL process (Zimmerman / Pintrich) |
| --- | --- | --- |
| **Plan** (forethought) | Sees last session's "next time" plan; restates the task; picks a goal type and writes a goal; orders their Socratic questions; rates confidence, interest, and predicts how many criteria they'll meet | Task analysis, goal setting, strategic planning, self-efficacy, task value, outcome expectations |
| **Think** (performance) | Gives a first answer, then works through the Socratic questions one at a time with the coach; their own sentences build a map; check-ins every 3 answers; a 3-rung hint ladder; can choose to move on | Task strategies, self-instruction, self-recording, metacognitive / motivational / behavioural monitoring, help-seeking |
| **Reflect** (self-reflection) | Writes a final answer; self-assesses each criterion *before* seeing the coach's view; sees calibration (predicted vs judged vs coach); attributes the result to a cause; rates satisfaction; writes one strategy for next time | Self-evaluation, calibration, causal attribution, self-reaction, adaptive inference |

**Socratic questions** (teacher picks which apply to each task): Clarification ("Why do you say that?") · Probing assumptions ("What could we assume instead?") · Reasons and evidence ("What would be an example?") · Viewpoints and perspectives ("What would be an alternative?") · Implications and consequences ("What generalisations can we make?") · Questions about the question ("What was the point of this question?"). These are the six question types a GP tutor facilitates in Socratic Seminars ("GP Learners Transitioning to Higher-Order Thinking via Socratic Questioning"). In code they are still called moves. The older "Concede and refine" move is retired: old tasks that list it keep working, and the final rewrite now does its job.

**Support fades** across four levels (Zimmerman & Kitsantas): 1 Observation (worked example before each move) → 2 Emulation (guided question + why it matters) → 3 Self-control (move named only) → 4 Self-regulation (student chooses the next move). Students move up after two independent sessions in a row and down after a session that needed a lot of help; teachers can override or lock the level.

## Architecture

One Cloudflare Worker serves everything:

- `src/` React front end (Vite), built to `dist/` and served as static assets
- `worker/` Hono API, D1 (SQLite) database, AI coach
- `shared/moves.ts` the six Socratic question types (with GP worked examples and starting Application Question criteria), scaffold levels and attribution options (used by both)
- `migrations/` D1 schema

The coach calls the Claude API (`claude-opus-5-5` by default, set by the `MODEL` variable in `wrangler.jsonc`) with structured outputs, so every reply is validated JSON: an observation, one question, whether the move is done, the student's own words for the map, and a private teacher note.

Students sign in with class code + nickname + 4-digit PIN (no emails). Teachers get a class code and a private teacher key. Research exports use anonymous codes and include only consenting students.

## Run it locally

```bash
npm install
cp .dev.vars.example .dev.vars      # add your ANTHROPIC_API_KEY, or set COACH_MODE=mock to try it without one
npm run db:migrate:local
npm run build && npm run dev:api     # http://localhost:8787
```

For front-end work with hot reload, run `npm run dev:api` and `npm run dev` together and open the Vite URL; it forwards `/api` to the Worker.

## Deploy to Cloudflare

```bash
npx wrangler login
npx wrangler d1 create srl-coach              # copy the database_id into wrangler.jsonc
npm run db:migrate:remote
npx wrangler secret put ANTHROPIC_API_KEY
npx wrangler secret put ADMIN_CODE            # used by the classroom simulation; anyone can create a class
npm run deploy
```

Then open the URL Wrangler prints, go to **I'm a teacher**, create a class, and add a question. Students join at `/join` with the class code.

**This repository is connected to Cloudflare Workers Builds (since 2026-12-12): every merge to `main` builds and deploys `srl-coach` automatically, so there is no need to deploy by hand.** D1 migrations are not run by the build: after a PR that adds a file under `migrations/`, run `npm run db:migrate:remote` once.

To set this up again elsewhere, connect the repository in the Cloudflare dashboard (Workers & Pages → Create → Import a repository) with build command `npm run build` and deploy command `npx wrangler deploy`, and add the two secrets there.

## Research use

- **Sessions CSV**: one row per cycle with phase timings, goal type, planned moves, confidence before/after, interest, predicted vs self-assessed vs coach-assessed criteria (calibration), moves completed/skipped, hints, check-in means, attribution (and whether it was controllable), satisfaction and next-time strategy.
- **Events CSV**: every message, hint and check-in with timestamps, for trace-based analysis of SRL processes.
- Tick "This class is part of a research study" to get exports keyed by anonymous codes, filtered to consenting students. Edit the consent text students see when they join to match your ethics approval.

Student text is sent to Anthropic's API to generate questions; the default consent text says so.

## Limitations of this prototype

- No password reset: a teacher who loses their key needs a new class (or a database edit).
- PINs are 4 digits; fine for classroom use, not for anything sensitive.
- The coach can misjudge whether a move is done. Students can ask for hints or choose to move on, and both are logged.

## Classroom simulation

Open **/simulation** on the site (no login) to start a simulated class and watch it live. A teacher agent sets questions, and three student agents work through full SRL cycles with the real coach: Kai is defensive and gives up, Ava is average and sometimes gives up, and Rin keeps revising and pushing forward. The feed shows each coach question and student reply, the students' inner monologue, check-ins and reflections, then the teacher's review. Runs execute as a Cloudflare Workflow (`worker/sim/`) on the shared engine in `shared/sim/`. They are limited to one at a time and `SIM_DAILY_LIMIT` per day. The same engine runs from the command line or GitHub Actions: see [`sim/README.md`](sim/README.md).

After pulling this change, run `npm run db:migrate:remote` once before `npm run deploy` (it adds the simulation tables).
