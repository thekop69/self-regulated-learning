import { useEffect, useMemo, useRef, useState } from "react";
import { publicApi } from "../api";
import { Link, navigate } from "../router";
import { ErrorNote, Spinner, TurnBubble, slotName } from "../components/ui";
import { PERSONAS, type PersonaKey } from "../../shared/sim/personas";
import { getMove } from "../../shared/moves";
import type { TurnView } from "../types";

// ---------- Types from /api/sim ----------

interface RunListItem {
  id: string;
  status: string;
  options: { tasks: number; personas: PersonaKey[]; subjects?: string[] };
  created_at: string;
  tasks?: string[];
}
interface SimEvent {
  id: number;
  actor: string;
  kind: string;
  data: any;
  created_at: string;
}
interface RunView extends RunListItem {
  error: string | null;
  summary?: {
    tasks: { title: string; subject: string; question: string }[];
    students: {
      nickname: string;
      persona: PersonaKey;
      sessions: {
        task: string;
        level: number;
        goal_type: string | null;
        confidence_pre: number | null;
        confidence_post: number | null;
        predicted: number | null;
        self_met: number | null;
        ai_clear: number | null;
        criteria: number;
        done: number;
        skipped: number;
        hints: number;
        attribution: string | null;
        satisfaction: number | null;
        next_strategy: string | null;
      }[];
    }[];
    review: Review | null;
  };
}
interface Review {
  students: { nickname: string; srl_profile: string; strengths: string; concerns: string; next_step: string; recommended_level: number }[];
  class_summary: string;
  app_feedback: string;
}

const ALL: PersonaKey[] = ["defensive", "average", "persistent"];
const when = (s: string) => new Date(s.replace(" ", "T") + "Z").toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const STATUS: Record<string, string> = { queued: "Starting", running: "Running", done: "Finished", failed: "Stopped" };

// ---------- /simulation: start a run, list runs ----------

export function SimulationHome() {
  const [runs, setRuns] = useState<RunListItem[] | null>(null);
  const [quota, setQuota] = useState<{ today: number; daily_limit: number } | null>(null);
  const [tasks, setTasks] = useState(2);
  const [subjects, setSubjects] = useState("");
  const [personas, setPersonas] = useState<PersonaKey[]>(ALL);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    publicApi
      .get<{ runs: RunListItem[]; today: number; daily_limit: number }>("/api/sim/runs")
      .then((r) => {
        setRuns(r.runs);
        setQuota({ today: r.today, daily_limit: r.daily_limit });
      })
      .catch((e) => setError(e.message));
  }, []);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const subs = subjects
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const r = await publicApi.post<{ id: string }>("/api/sim/runs", { tasks, personas, ...(subs.length ? { subjects: subs } : {}) });
      navigate(`/simulation/${r.id}`);
    } catch (e: any) {
      setError(e.message);
      setBusy(false);
    }
  }
  const running = runs?.find((r) => r.status === "running" || r.status === "queued");

  return (
    <div className="page">
      <header className="hero">
        <h1>Watch a class use it</h1>
        <p className="lead">
          A simulated GP teacher sets Application Questions, then three simulated students work through full self-regulated learning cycles with the real coach: planning, working through Socratic questions one at a time, checking in, asking for hints or giving up, and reflecting. Watch it happen live, to see what the tool expects of students and how it responds to different mindsets.
        </p>
      </header>

      <div className="sim-personas">
        {ALL.map((k) => (
          <div key={k} className={`panel persona p-${k}`}>
            <div className="row between">
              <strong>{PERSONAS[k].nickname}</strong>
              <span className="badge">{PERSONAS[k].label}</span>
            </div>
            <p className="small muted">{PERSONA_BLURB[k]}</p>
          </div>
        ))}
      </div>

      <section className="panel stack sim-start">
        <h2 style={{ margin: 0 }}>Start a simulation</h2>
        {running ? (
          <div className="callout">
            <span>A simulation is running right now.</span>
            <Link to={`/simulation/${running.id}`}>Watch it live →</Link>
          </div>
        ) : (
          <>
            <div className="row gap wrap">
              <label className="stack" style={{ gap: 4 }}>
                <span className="small strong">Questions for the teacher to set</span>
                <select value={tasks} onChange={(e) => setTasks(Number(e.target.value))}>
                  <option value={1}>1 (quicker)</option>
                  <option value={2}>2 (shows the plan carrying over)</option>
                  <option value={3}>3</option>
                </select>
              </label>
              <label className="stack" style={{ gap: 4, flex: 1, minWidth: 240 }}>
                <span className="small strong">Subjects (optional, comma-separated)</span>
                <input value={subjects} placeholder="e.g. Biology, History" onChange={(e) => setSubjects(e.target.value)} />
              </label>
            </div>
            <div className="row gap wrap">
              <span className="small strong">Students:</span>
              {ALL.map((k) => (
                <label key={k} className="check small">
                  <input
                    type="checkbox"
                    checked={personas.includes(k)}
                    onChange={(e) => setPersonas(e.target.checked ? ALL.filter((x) => x === k || personas.includes(x)) : personas.filter((x) => x !== k))}
                  />
                  {PERSONAS[k].nickname}
                </label>
              ))}
            </div>
            <div className="row gap wrap">
              <button className="primary" disabled={busy || personas.length === 0} onClick={start}>
                {busy ? "Starting…" : "Start simulation"}
              </button>
              <span className="small muted">
                Takes about 5–15 minutes. Each run uses real AI credit{quota ? `; ${Math.max(0, quota.daily_limit - quota.today)} of ${quota.daily_limit} runs left today` : ""}.
              </span>
            </div>
          </>
        )}
        <ErrorNote error={error} />
      </section>

      <section>
        <h2>Past simulations</h2>
        {!runs ? (
          <Spinner label="Loading" />
        ) : runs.length === 0 ? (
          <p className="muted">None yet. Start the first one above.</p>
        ) : (
          <table className="table clickable">
            <thead>
              <tr>
                <th>Started</th>
                <th>Questions</th>
                <th>Students</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id} onClick={() => navigate(`/simulation/${r.id}`)}>
                  <td>{when(r.created_at)}</td>
                  <td>{r.tasks?.join(" · ") ?? `${r.options.tasks} question(s)`}</td>
                  <td>{r.options.personas.map((p) => PERSONAS[p]?.nickname).join(", ")}</td>
                  <td>{STATUS[r.status] ?? r.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

const PERSONA_BLURB: Record<PersonaKey, string> = {
  defensive: "Low confidence, avoids looking bad, reads questions as criticism and avoids asking for help. Tends to give short answers, skip moves and blame ability or the task.",
  average: "Conscientious and a little overconfident. Handles concrete moves, stalls on abstract ones, sometimes uses a hint and sometimes skips when tired.",
  persistent: "Curious and keen to really understand. Changes their mind when an argument breaks, keeps going, uses hints deliberately and plans specific changes for next time.",
};

// ---------- /simulation/:id: the live view ----------

export function SimulationRun({ id }: { id: string }) {
  const [run, setRun] = useState<RunView | null>(null);
  const [events, setEvents] = useState<SimEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const last = useRef(0);
  const live = !run || run.status === "running" || run.status === "queued";

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    async function tick() {
      try {
        const [r, ev] = await Promise.all([
          publicApi.get<RunView>(`/api/sim/runs/${id}`),
          publicApi.get<{ events: SimEvent[] }>(`/api/sim/runs/${id}/events?after=${last.current}`),
        ]);
        if (stop) return;
        setRun(r);
        if (ev.events.length) {
          last.current = ev.events[ev.events.length - 1].id;
          setEvents((old) => [...old, ...ev.events]);
        }
        const more = ev.events.length === 500;
        if (r.status === "running" || r.status === "queued" || more) timer = setTimeout(tick, more ? 50 : 2500);
      } catch (e: any) {
        if (!stop) {
          setError(e.message);
          timer = setTimeout(tick, 5000);
        }
      }
    }
    tick();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [id]);

  const teacherEvents = events.filter((e) => e.actor === "teacher" && e.kind !== "review");
  const review = events.find((e) => e.kind === "review")?.data as Review | undefined;
  const students = useMemo(() => {
    const names = run?.options.personas.map((p) => PERSONAS[p].nickname) ?? [];
    return names.map((n) => ({ name: n, key: run!.options.personas.find((p) => PERSONAS[p].nickname === n)!, events: events.filter((e) => e.actor === n) }));
  }, [events, run]);
  const systemEnd = events.find((e) => e.kind === "run_failed" || e.kind === "run_done");

  if (!run) return <div className="page">{error ? <ErrorNote error={error} /> : <Spinner label="Loading simulation" />}</div>;

  return (
    <div className="page wide sim">
      <div className="row between wrap">
        <div>
          <Link to="/simulation" className="small">
            ← All simulations
          </Link>
          <h1 style={{ margin: "6px 0" }}>Classroom simulation</h1>
          <div className="muted small">Started {when(run.created_at)}</div>
        </div>
        <div className={`sim-status s-${run.status}`}>
          {live && <span className="spin" />} {STATUS[run.status] ?? run.status}
        </div>
      </div>
      {run.status === "failed" && <ErrorNote error={`The simulation stopped: ${run.error ?? systemEnd?.data?.message ?? "unknown error"}`} />}

      <TeacherPanel events={teacherEvents} live={live} />

      <div className="sim-cols" style={{ gridTemplateColumns: `repeat(${Math.max(1, students.length)}, minmax(0, 1fr))` }}>
        {students.map((s) => (
          <StudentColumn key={s.name} name={s.name} persona={s.key} events={s.events} live={live && !s.events.some((e) => e.kind === "error")} runDone={!!systemEnd} />
        ))}
      </div>

      {run.summary && run.summary.students.some((s) => s.sessions.length) && <Indicators summary={run.summary} />}
      {review ? <ReviewPanel review={review} /> : live && events.length > 0 && <p className="muted small">The teacher's review appears here when the students finish.</p>}
    </div>
  );
}

function TeacherPanel({ events, live }: { events: SimEvent[]; live: boolean }) {
  const design = events.find((e) => e.kind === "design")?.data;
  const tasks = events.filter((e) => e.kind === "task_set").map((e) => e.data);
  return (
    <section className="panel sim-teacher">
      <div className="row between">
        <h2 style={{ margin: 0 }}>Teacher</h2>
        <span className="badge">Sets the work</span>
      </div>
      {events.length === 0 && live && <Spinner label="The teacher is setting up the class…" />}
      {events.some((e) => e.kind === "class_created") && !design && live && <Spinner label="Designing questions…" />}
      {design && (
        <p className="sim-quote">
          “{design.note_to_class}” <span className="muted small">Students start at support level {design.starting_level}.</span>
        </p>
      )}
      <div className="tasks">
        {tasks.map((t, i) => (
          <div key={i} className="task-card">
            <div className="muted small">
              Question {i + 1} · {t.subject}
            </div>
            <h3>{t.title}</h3>
            <p className="strong">{t.question}</p>
            {t.source_text && <p className="small source">{t.source_text}</p>}
            <div className="small">
              <span className="muted">Socratic questions:</span> {t.moves.map((m: string) => getMove(m)?.name ?? m).join(" → ")}
            </div>
            <div className="small">
              <span className="muted">Success criteria:</span>
              <ul style={{ margin: "2px 0 0", paddingLeft: 18 }}>
                {t.criteria.map((c: string) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </div>
            {t.rationale && <div className="small muted">Why: {t.rationale}</div>}
          </div>
        ))}
      </div>
    </section>
  );
}

function StudentColumn({ name, persona, events, live, runDone }: { name: string; persona: PersonaKey; events: SimEvent[]; live: boolean; runDone: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [follow, setFollow] = useState(true);
  useEffect(() => {
    if (follow && ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [events.length, follow]);
  const finished = events.filter((e) => e.kind === "cycle_done").length;
  const p = PERSONAS[persona];
  const stopped = events.some((e) => e.kind === "error");
  return (
    <section className={`sim-col p-${persona}`}>
      <header className="sim-col-head">
        <div className="row between">
          <strong>{name}</strong>
          <span className="small muted">{finished > 0 ? `${finished} session${finished > 1 ? "s" : ""} done` : ""}</span>
        </div>
        <div className="small muted">{p.label}</div>
      </header>
      <div
        className="sim-feed"
        ref={ref}
        onScroll={(e) => {
          const el = e.currentTarget;
          setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < 40);
        }}
      >
        {events.map((e) => (
          <FeedItem key={e.id} e={e} />
        ))}
        {live && !runDone && !stopped && <Spinner label={`${name} is thinking…`} />}
      </div>
    </section>
  );
}

function Thought({ text, extra }: { text?: string; extra?: React.ReactNode }) {
  if (!text && !extra) return null;
  return (
    <div className="sim-thought">
      {text && <em>“{text}”</em>} {extra}
    </div>
  );
}

function Frustration({ n }: { n?: number }) {
  if (n === undefined) return null;
  return (
    <span className="sim-frus" title={`Frustration ${n}/10`}>
      frustration <span className="bar">{"▮".repeat(Math.round(n / 2))}</span>
      <span className="bar off">{"▮".repeat(5 - Math.round(n / 2))}</span>
    </span>
  );
}

function FeedItem({ e }: { e: SimEvent }) {
  const d = e.data;
  switch (e.kind) {
    case "joined":
      return <div className="sim-sys">Joined the class · support level {d.level}</div>;
    case "cycle_started":
      return (
        <div className="sim-session">
          <div className="small muted">
            Session {d.cycle} · {d.subject} · support level {d.level}
          </div>
          <strong>{d.task}</strong>
          {d.prev_strategy && <div className="small">The app reminds them of last time's plan: “{d.prev_strategy}”</div>}
        </div>
      );
    case "plan":
      return (
        <div className="sim-block">
          <div className="card-label">Plan · forethought</div>
          <div className="small">
            <div>
              <span className="muted">In my words:</span> {d.restated_task}
            </div>
            <div>
              <span className="muted">Goal ({d.goal_type}):</span> {d.goal}
            </div>
            <div>
              <span className="muted">Socratic questions:</span> {d.planned_moves.map((m: string) => getMove(m)?.name ?? m).join(" → ")}
            </div>
            {d.strategy_plan && (
              <div>
                <span className="muted">Strategy:</span> {d.strategy_plan}
              </div>
            )}
            <div className="sim-nums">
              confidence {d.confidence_pre}/5 · interest {d.interest_pre}/5 · predicts {d.predicted_criteria} criteria met
            </div>
          </div>
          <Thought text={d.thought} />
        </div>
      );
    case "app_turns":
      return (
        <>
          {(d.turns as TurnView[]).map((t) => (
            <TurnBubble key={t.id} turn={t} showTeacherNote />
          ))}
        </>
      );
    case "answer":
      return (
        <div className="sim-answer">
          <Thought text={d.thought} extra={<Frustration n={d.frustration} />} />
          {d.wobble && <div className="sim-wobble">{d.wobble}</div>}
          <div className="bubble student">{d.text}</div>
        </div>
      );
    case "hint":
      return (
        <div className="sim-answer">
          <Thought text={d.thought} extra={<Frustration n={d.frustration} />} />
          <div className="sim-act">Pressed “Hint” on {slotName(d.move)}</div>
        </div>
      );
    case "skip":
      return (
        <div className="sim-answer">
          <Thought text={d.thought} extra={<Frustration n={d.frustration} />} />
          <div className="sim-act warn">Skipped {slotName(d.move)}</div>
        </div>
      );
    case "give_up":
      return (
        <div className="sim-answer">
          <Thought text={d.thought} extra={<Frustration n={d.frustration} />} />
          <div className="sim-act bad">Gave up on the remaining Socratic questions</div>
        </div>
      );
    case "auto_skip":
      return <div className="sim-act warn">Moved on from {slotName(d.move)} ({d.reason})</div>;
    case "choose":
      return (
        <div className="sim-answer">
          <Thought text={d.thought} />
          <div className="sim-act">Chose the next move: {slotName(d.move)}</div>
        </div>
      );
    case "checkin":
      return (
        <div className="sim-checkin small">
          <span className="card-label">Check-in</span> on track {d.on_track}/3 · effort {d.effort}/5 · feeling {d.feeling}
          {d.need_help ? " · wants help" : ""}
        </div>
      );
    case "final":
      return (
        <div className="sim-block final">
          <div className="card-label">Final answer · self-reflection</div>
          <div>{d.final_answer}</div>
          <Thought text={d.thought} />
        </div>
      );
    case "assess":
      return (
        <div className="sim-block">
          <div className="card-label">Self-assessment</div>
          <ul className="sim-crit">
            {d.self_assessment.map((s: any) => (
              <li key={s.criterion}>
                <span className={`rate r-${s.rating}`}>{s.rating.replace("_", " ")}</span> {s.criterion}
                {s.evidence && s.evidence !== "-" && <div className="small muted">{s.evidence}</div>}
              </li>
            ))}
          </ul>
          <div className="sim-nums">confidence now {d.confidence_post}/5</div>
          <Thought text={d.thought} />
        </div>
      );
    case "coach_view":
      return (
        <div className="sim-block coach">
          <div className="card-label">The coach's view</div>
          <div className="sim-nums">
            predicted {d.predicted} · judged themself {d.self_met} · coach saw {d.ai_clear} (of {d.criteria})
          </div>
          {d.ai_assessment?.weakest_link && (
            <div className="small">
              <span className="muted">Weakest link:</span> {d.ai_assessment.weakest_link}
            </div>
          )}
          {d.ai_assessment?.what_changed && (
            <div className="small">
              <span className="muted">What changed:</span> {d.ai_assessment.what_changed}
            </div>
          )}
        </div>
      );
    case "reflect":
      return (
        <div className="sim-block">
          <div className="card-label">Reflection</div>
          <div className="small">
            <div>
              <span className="muted">Main cause:</span> <strong>{d.attribution}</strong>
              {d.attribution_note ? ` · ${d.attribution_note}` : ""}
            </div>
            <div>
              <span className="muted">Satisfaction:</span> {d.satisfaction}/5
            </div>
            <div>
              <span className="muted">Next time I will:</span> {d.next_strategy}
            </div>
          </div>
          <Thought text={d.thought} />
        </div>
      );
    case "cycle_done": {
      const lc = d.level_change as { from?: number; to?: number } | null;
      return (
        <div className="sim-sys">
          Session {d.cycle} done · {d.done.length - d.skipped.length} moves done, {d.skipped.length} skipped, {d.hints} hint{d.hints === 1 ? "" : "s"}
          {lc && lc.from !== lc.to && lc.to ? ` · support level ${lc.from} → ${lc.to}` : ""}
        </div>
      );
    }
    case "declined":
      return <div className="sim-sys">The AI declined one step here, so a default action was used.</div>;
    case "error":
      return <div className="error small">Stopped: {d.message}</div>;
    default:
      return null;
  }
}

function Indicators({ summary }: { summary: NonNullable<RunView["summary"]> }) {
  return (
    <section className="stack">
      <h2 style={{ marginBottom: 0 }}>SRL indicators</h2>
      <p className="muted small" style={{ margin: 0 }}>
        What the teacher dashboard and research export record for each session.
      </p>
      <div style={{ overflowX: "auto" }}>
        <table className="table">
          <thead>
            <tr>
              <th>Student</th>
              <th>Session</th>
              <th>Goal</th>
              <th>Confidence before → after</th>
              <th>Criteria: predicted / self / coach</th>
              <th>Moves done (skipped)</th>
              <th>Hints</th>
              <th>Attribution</th>
              <th>Satisfaction</th>
              <th>Level</th>
            </tr>
          </thead>
          <tbody>
            {summary.students.flatMap((s) =>
              s.sessions.map((x, i) => (
                <tr key={`${s.nickname}-${i}`}>
                  <td>{i === 0 ? s.nickname : ""}</td>
                  <td>{x.task}</td>
                  <td>{x.goal_type}</td>
                  <td>
                    {x.confidence_pre} → {x.confidence_post}
                  </td>
                  <td>
                    {x.predicted} / {x.self_met} / {x.ai_clear} of {x.criteria}
                  </td>
                  <td>
                    {x.done} ({x.skipped})
                  </td>
                  <td>{x.hints}</td>
                  <td>{x.attribution}</td>
                  <td>{x.satisfaction}</td>
                  <td>{x.level}</td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ReviewPanel({ review }: { review: Review }) {
  return (
    <section className="panel stack sim-review">
      <div className="row between">
        <h2 style={{ margin: 0 }}>Teacher's review</h2>
        <span className="badge">After reading the dashboard</span>
      </div>
      <p>{review.class_summary}</p>
      <div className="sim-review-grid">
        {review.students.map((s) => (
          <div key={s.nickname} className="task-card">
            <div className="row between">
              <h3>{s.nickname}</h3>
              <span className="badge">Next: level {s.recommended_level}</span>
            </div>
            <p className="small">{s.srl_profile}</p>
            <p className="small">
              <span className="muted">Strengths:</span> {s.strengths}
            </p>
            <p className="small">
              <span className="muted">Concerns:</span> {s.concerns}
            </p>
            <p className="small">
              <span className="muted">Next step:</span> {s.next_step}
            </p>
          </div>
        ))}
      </div>
      <div className="callout">
        <strong>Feedback on the app</strong>
        <span className="small">{review.app_feedback}</span>
      </div>
    </section>
  );
}
