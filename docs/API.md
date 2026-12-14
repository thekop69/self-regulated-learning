# API reference

All bodies are JSON. Errors return `{ "error": "message" }` with a 4xx/5xx status (409 = wrong phase for that action, 502 = the AI coach failed).

## Auth

- **Teacher:** `Authorization: Bearer <teacher_key>` and `X-Class-Code: <class code>` on every `/api/teacher/*` call.
- **Student:** `Authorization: Bearer <token>` from `/api/student/join` on `/api/student/me` and every `/api/cycles*` call. Joining again with the same nickname + PIN returns a fresh token (old one stops working).

## Setup

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| POST | `/api/classes` | `{ name, admin_code? }` (admin_code required if the `ADMIN_CODE` secret is set) | `{ code, teacher_key }` |
| GET | `/api/class/:code` | | `{ name, consent_text }` |
| POST | `/api/student/join` | `{ code, nickname, pin: "1234", consent: true }` (consent required for new students) | `{ token, returning }` |

## Teacher

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET | `/api/teacher/class` | | `{ klass, tasks[], students[], cycles[] }` (cycles include derived measures) |
| PATCH | `/api/teacher/class` | `{ name?, research_enabled?, consent_text? }` | `{ ok }` |
| POST | `/api/teacher/tasks` | `{ title, subject, question, criteria: string[1..6], source_text?, moves: MoveKey[≥2], active? }` | `{ id }` |
| PATCH | `/api/teacher/tasks/:id` | any subset of the above | `{ ok }` |
| PATCH | `/api/teacher/students/:id` | `{ level?: 1-4, level_locked?: bool }` | `{ ok }` |
| GET | `/api/teacher/cycles/:id` | | FullCycle (with teacher notes and `student`) |
| GET | `/api/teacher/export/cycles.csv[?research=1]` | | CSV, one row per cycle |
| GET | `/api/teacher/export/events.csv[?research=1]` | | CSV, every turn / hint / check-in |

`MoveKey` is one of `clarify`, `assumptions`, `evidence`, `perspectives`, `implications`, `meta` (see `shared/moves.ts`): the six Socratic question types. `refine` is retired and no longer accepted for new tasks, though existing tasks and sessions that use it still run. `source_text` is the comprehension passage (up to 20,000 characters) and `question` the Application Question.

## Student session (one SRL cycle)

| Method | Path | Body | Phase required | Returns |
| --- | --- | --- | --- | --- |
| GET | `/api/student/me` | | | `{ student, klass, tasks[], cycles[], last_strategy }` |
| POST | `/api/cycles` | `{ task_id }` | | `{ id }` (reuses an unfinished cycle for that task) |
| GET | `/api/cycles/:id` | | | FullCycle |
| POST | `/api/cycles/:id/forethought` | `{ restated_task, goal, goal_type: "mastery"\|"performance"\|"completion", planned_moves: MoveKey[], strategy_plan?, confidence_pre: 1-5, interest_pre: 1-5, predicted_criteria: 0-n }` | forethought | `{ ok }` → performance, `current_move = "initial"` |
| POST | `/api/cycles/:id/respond` | `{ text }` | performance, current_move is `initial` or a move | FullCycle |
| POST | `/api/cycles/:id/choose` | `{ move }` | current_move = `choose` (level 4 only) | FullCycle |
| POST | `/api/cycles/:id/hint` | `{}` | performance, on a move | FullCycle (rungs 1–3, then stays at 3) |
| POST | `/api/cycles/:id/skip` | `{}` | performance, on a move | FullCycle (move marked unfinished) |
| POST | `/api/cycles/:id/checkin` | `{ on_track: 1-3, effort: 1-5, feeling: "confident"\|"curious"\|"ok"\|"confused"\|"frustrated"\|"bored", need_help: bool }` | any | `{ ok }` |
| POST | `/api/cycles/:id/final` | `{ final_answer }` (≥10 chars) | current_move = `final` | `{ ok }` → reflection |
| POST | `/api/cycles/:id/assess` | `{ self_assessment: [{ criterion, rating: "met"\|"partly"\|"not_yet", evidence }], confidence_post: 1-5 }` | reflection | FullCycle with `ai_assessment` |
| POST | `/api/cycles/:id/reflect` | `{ attribution: "strategy"\|"effort"\|"knowledge"\|"ability"\|"task"\|"luck", attribution_note?, satisfaction: 1-5, next_strategy }` | reflection, after assess | FullCycle + `level_change` → done |

### Performance loop

After forethought, `cycle.current_move` is `"initial"`: send the first answer to `/respond`. Then `current_move` steps through `cycle.planned_moves`. Each `/respond` either completes the move (coach turn `meta.move_satisfied: true`, map entry stored, `current_move` advances) or stays on it with a follow-up question. When every planned move is done (or skipped), `current_move` becomes `"final"`; post the final answer to `/final`. At level 4, `current_move` becomes `"choose"` between moves; post to `/choose`.

### FullCycle shape

```ts
{
  cycle: { id, status, level, current_move, planned_moves[], done_moves[], skipped_moves[], goal, ...,
           confidence_pre, confidence_post, predicted_criteria, self_assessment, ai_assessment,
           self_met, ai_clear, calibration_pred_self, calibration_self_ai, confidence_change, ... },
  task: { id, title, subject, question, criteria[], moves[], ... },
  turns: [{ id, role: "student"|"coach"|"card", move, content, meta: { kind, move_satisfied?, ... } }],
  map: { initial?: string, <moveKey>?: string, final?: string },
  hints: [{ move, rung, content }],
  checkins: [{ after_turn, on_track, effort, feeling, need_help }]
}
```

Card `meta.kind` values: `initial`, `example` (level 1, includes `example`), `why` (level 2), `instruction` (level 3+), `choose` (level 4, includes `options`), `hint`, `skipped`, `final`.

## Local testing without an API key

Set `COACH_MODE=mock` in `.dev.vars`. The mock coach accepts any answer of 40+ characters as completing a move.

## Simulation (public)

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET | `/api/sim/runs` | | `{ runs[], today, daily_limit }` |
| POST | `/api/sim/runs` | `{ tasks?: 1-3, subjects?: string[], personas?: ("defensive"\|"average"\|"persistent")[], cycles?: 1-3 }` | `{ id }` (409 if one is running, 429 over the daily limit) |
| GET | `/api/sim/runs/:id` | | run with `status`, `options`, `summary` (indicators + teacher review) |
| GET | `/api/sim/runs/:id/events?after=<id>` | | `{ events: [{ id, actor, kind, data }] }`, oldest first, up to 500 |
