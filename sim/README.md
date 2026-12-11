# Classroom simulation: a teacher agent and three student personas

**Easiest way to use it:** open [srl.gnsiva.org/simulation](https://srl.gnsiva.org/simulation), press Start and watch it live. The page runs the simulation as a background Cloudflare Workflow (`worker/sim/`) and anyone can watch past runs. The command line below runs the same engine (`shared/sim/`) from your own machine.

This folder tests the app the way a class would use it. Claude plays a teacher and three students, and they use the live app only through its normal API, the same way a browser does.

1. **Teacher agent** creates a class, designs open questions in any subject (success criteria, thinking moves and a starting support level) and posts them.
2. **Three student agents** join with the class code and each work through full SRL cycles: plan, think with the coach, reflect. They do one cycle per task by default, so the "next time I will…" plan from cycle 1 opens cycle 2.
3. **Teacher agent** reads the dashboard data for every session and writes a review. The review covers each student's self-regulation, a recommended support level, and feedback on the app itself.

| Persona | Mindset | What the data should show |
| --- | --- | --- |
| **Kai**: defensive, gives up | Low self-efficacy, avoids looking bad, reads questions as criticism, avoids help | Confidence 1–2, completion goal, short answers, skipped moves or giving up, ability/task attributions, vague plan |
| **Ava**: average, sometimes gives up | Moderate efficacy, wants to meet the criteria, a little overconfident | Handles concrete moves, stalls on abstract ones and sometimes skips, occasional hints, effort attributions |
| **Rin**: keeps changing their thinking and pushing forward | Mastery goal, curious, revises openly | Visible changes of position, no skips, deliberate hints, strategy attributions, a specific plan that shapes the next session |

The profiles are in [`shared/sim/personas.ts`](../shared/sim/personas.ts) and are built from the constructs the app measures: self-efficacy, goal orientation, help-seeking, persistence, calibration, attribution and self-reaction. Each agent also writes a line of inner monologue at every step. These go in the transcripts, so a researcher can see *why* a persona skipped, asked for a hint or gave up.

Small random "bad moments" (tired, distracted, stuck) are injected now and then. How often depends on the persona, so runs are not identical. Use `--seed` to repeat a run.

## Run it

```bash
npm install            # in the repo root
cd sim && npm install
export ANTHROPIC_API_KEY=sk-ant-...        # or: ant auth login

# Against the live app (the teacher sets 2 tasks; 3 students x 2 cycles)
npx tsx run.ts --url https://srl.gnsiva.org --admin-code <ADMIN_CODE>

# Start the moment the app goes live after a deploy
npx tsx run.ts --url https://srl.gnsiva.org --admin-code <ADMIN_CODE> --wait
```

Useful options: `--subjects "Biology,Economics"`, `--tasks 3`, `--students defensive,persistent`, `--cycles 3`, `--level 1`, `--apply-levels` (let the teacher set each student's next level in the app), `--class CODE --teacher-key KEY` (run the students on a real class's existing tasks). All options are listed at the top of [`run.ts`](run.ts).

On the website, runs are limited to one at a time and `SIM_DAILY_LIMIT` (default 10) per 24 hours, because each one spends API credit. Set `SIM_MODEL` in `wrangler.jsonc` to use a cheaper model for the agents.

`--offline` swaps in canned behaviour with no AI calls. It only checks that the run completes against a local app in `COACH_MODE=mock`. It is not a simulation.

The agents use `claude-opus-5-5` by default. Set `SIM_MODEL` to change it, e.g. `SIM_MODEL=claude-sonnet-5-5` for cheaper runs. One default run is roughly 100 agent calls plus the app's own coach calls.

### From GitHub

**Actions → Classroom simulation → Run workflow** runs the same thing. Add repository secrets `ANTHROPIC_API_KEY` and `SIM_ADMIN_CODE` first. The report is attached to the run as an artifact.

## Output

Each run writes `sim-output/<timestamp>/` (ignored by git):

- `REPORT.md`: the tasks, a table of SRL indicators per student and session, what each persona was designed to show, and the teacher's review
- `Kai.md` etc.: the full transcript of each student's sessions (coach turns, the student's replies and inner monologue, check-ins, self-assessment against the coach's view, attribution and plan)
- `cycles.csv`, `events.csv`: the app's own teacher exports for the simulated class
- `raw.json`: everything as data

The simulated class appears in the app like any other. Its code is printed at the end, along with the teacher key, which is not saved to disk. To keep simulated data out of real research exports, keep simulated classes separate. Each run creates its own class unless you pass `--class`.
