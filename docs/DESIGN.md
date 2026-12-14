# Design: from SRL theory to features

The full write-up of the theory is in the project's design document. This file records how each principle is implemented, so changes can be checked against it.

## SRL in one paragraph

Self-regulated learners are "metacognitively, motivationally, and behaviourally active participants in their own learning" (Zimmerman, 1990). Zimmerman models this as a cycle of **forethought** (task analysis, goal setting, planning, self-motivation beliefs), **performance** (self-control strategies and self-observation) and **self-reflection** (self-judgement, causal attribution, self-reaction), where reflection feeds the next forethought (Zimmerman & Moylan, 2009). Pintrich (2000) adds that regulation covers four areas in every phase: cognition, motivation/affect, behaviour and context. SRL is taught by moving from observation to emulation to self-control to self-regulation (Zimmerman & Kitsantas, 2005), using direct strategy teaching, modelling, guided then autonomous practice, self-monitoring, withdrawn social support and self-reflection (Montalvo & González-Torres, 2004).

## The ten principles and where they live

| # | Principle | Implementation |
| --- | --- | --- |
| 1 | Run the whole cycle every time | `cycles.status`: forethought → performance → reflection → done; no phase can be skipped (`worker/index.ts`) |
| 2 | Close the loop across sessions | `next_strategy` from the last done cycle is copied to `prev_strategy` of the next; the student says how they'll use it (`strategy_plan`) |
| 3 | Plan before thinking | Forethought screen: restate task, goal type + goal, order of thinking moves (`src/pages/Cycle.tsx` → `Forethought`) |
| 4 | Measure belief before and after | `confidence_pre/post`, `interest_pre`, `predicted_criteria`; calibration = predicted − self-judged, and self-judged − coach |
| 5 | The thinking is done by the student | Coach rules in `worker/coach.ts`: one observation + one Socratic question (six types, from the GP Socratic Seminar), never writes the answer; map entries are the student's own words |
| 6 | Make monitoring visible | Live thinking map; goal shown during performance; check-in every 3 answers |
| 7 | Regulate feelings and effort, not just ideas | Check-ins record on-track, effort, feeling and need for help; hint ladder and "move on" are logged choices |
| 8 | Steer attributions to strategy | Attribution options include controllable (strategy, effort, knowledge) and uncontrollable causes; choosing an uncontrollable one prompts for a controllable one |
| 9 | Fade the support | Scaffold levels 1–4 change what appears when a move starts (`enterMove`); automatic level changes in `adjustLevel` |
| 10 | Formative, not graded | Coach gives "clear / some / not yet visible" evidence per criterion with notes, never a score, and only after the student's own judgement |

## Data captured per cycle (for research)

Phase timestamps, restated task, goal and goal type, planned move order, confidence and interest, predicted criteria, every turn (with move and whether the coach judged it done), map entries, hints with rung, check-ins, skipped moves, final answer, self-assessment with evidence, coach assessment, attribution and note, satisfaction, next-time strategy, scaffold level.

## References

- Montalvo, F. T., & González-Torres, M. C. (2004). Self-regulated learning: Current and future directions. *Electronic Journal of Research in Educational Psychology, 3*(1), 1–34.
- Panadero, E. (2017). A review of self-regulated learning: Six models and four directions for research. *Frontiers in Psychology, 8*, 422.
- Pintrich, P. R. (2000). The role of goal orientation in self-regulated learning. In *Handbook of self-regulation* (pp. 452–502). Academic Press.
- Zimmerman, B. J. (1990). Self-regulated learning and academic achievement: An overview. *Educational Psychologist, 25*(1), 3–17.
- Zimmerman, B. J., & Kitsantas, A. (2005). The hidden dimension of personal competence: Self-regulated learning and practice.
- Zimmerman, B. J., & Moylan, A. R. (2009). Self-regulation: Where metacognition and motivation intersect. In *Handbook of metacognition in education* (pp. 311–328). Routledge.
