import { useEffect, useState } from "react";
import { getTeacher, publicApi, setTeacher, studentLink, takeTeacherLinkFromUrl, teacher, teacherLink } from "../api";
import { Link } from "../router";
import { CopyLink, ErrorNote, MapPanel, Spinner, Transcript } from "../components/ui";
import { GP_AQ_CRITERIA, LEVELS, MOVES } from "../../shared/moves";
import type { Cycle, FullCycle, Measures, Task } from "../types";

interface ClassData {
  klass: { name: string; code: string; research_enabled: boolean; consent_text: string };
  tasks: Task[];
  students: { id: string; nickname: string; anon_code: string; consent: number; level: number; level_locked: number; cycles_done: number; cycles_open: number }[];
  cycles: (Pick<Cycle, "id" | "status" | "level" | "started_at" | "completed_at" | "confidence_pre" | "confidence_post" | "predicted_criteria" | "attribution" | "satisfaction"> &
    Measures & { student_id: string; task_id: string; hints_used: number; skipped_moves: string })[];
}

export function TeacherPage() {
  const [creds, setCreds] = useState(() => takeTeacherLinkFromUrl() ?? getTeacher());
  if (!creds) return <TeacherSignIn onSignedIn={(c) => setCreds(c)} />;
  return (
    <Dashboard
      onSignOut={() => {
        setTeacher(null);
        setCreds(null);
      }}
    />
  );
}

function TeacherSignIn({ onSignedIn }: { onSignedIn: (c: { code: string; key: string }) => void }) {
  const [code, setCode] = useState("");
  const [key, setKey] = useState("");
  const [name, setName] = useState("");
  const [created, setCreated] = useState<{ code: string; teacher_key: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setTeacher({ code: code.trim().toUpperCase(), key: key.trim() });
    try {
      await teacher.get("/api/teacher/class");
      onSignedIn({ code: code.trim().toUpperCase(), key: key.trim() });
    } catch (err) {
      setTeacher(null);
      setError((err as Error).message);
    }
  }
  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      setCreated(await publicApi.post<{ code: string; teacher_key: string }>("/api/classes", { name }));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (created) {
    return (
      <div className="page narrow stack">
        <h1>Your class is ready</h1>
        <div className="callout stack">
          <CopyLink
            label="Your private sign-in link"
            url={teacherLink(created.code, created.teacher_key)}
            note="Open this link to go straight to your dashboard, on any computer, phone or tablet. Email it to yourself now (button below) or bookmark it. Don't share it: anyone with it can see your class."
          />
          <CopyLink label="Link for your students" url={studentLink(created.code)} note="Send this to your students. It opens the join page with your class code filled in." />
          <a
            className="button primary"
            href={`mailto:?subject=${encodeURIComponent(`My Think It Through class: ${name}`)}&body=${encodeURIComponent(
              `My private teacher sign-in link (don't share it):\n${teacherLink(created.code, created.teacher_key)}\n\nLink for my students:\n${studentLink(created.code)}\n`,
            )}`}
          >
            Email both links to myself
          </a>
          <p className="muted small">This opens your email program with both links filled in. Put your own email address in the "To" box and send it.</p>
          <p className="muted small">
            For the record: class code <strong className="code">{created.code}</strong>, teacher key <code>{created.teacher_key}</code>. The key can't be shown again, but the sign-in link above
            contains it, and your dashboard will show the link again while you're signed in.
          </p>
        </div>
        <button
          className="primary"
          onClick={() => {
            const c = { code: created.code, key: created.teacher_key };
            setTeacher(c);
            onSignedIn(c);
          }}
        >
          I've saved my link. Open my dashboard
        </button>
      </div>
    );
  }

  return (
    <div className="page narrow">
      <h1>Teachers</h1>
      <ErrorNote error={error} />
      <div className="two-col">
        <form className="stack panel" onSubmit={create}>
          <h2>New here? Create a class</h2>
          <p className="muted small">Give your class a name. You'll get a private link that opens your dashboard, and a link to send to your students.</p>
          <label>
            Class name
            <input value={name} onChange={(e) => setName(e.target.value)} required placeholder="e.g. My research group" />
          </label>
          <button className="primary">Create class</button>
        </form>
        <form className="stack panel" onSubmit={signIn}>
          <h2>Already have a class?</h2>
          <p className="muted small">The easiest way back is to click your private sign-in link. Or type your class code and teacher key here.</p>
          <label>
            Class code
            <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} required />
          </label>
          <label>
            Teacher key
            <input value={key} onChange={(e) => setKey(e.target.value)} required type="password" />
          </label>
          <button className="primary">Sign in</button>
        </form>
      </div>
    </div>
  );
}

type Tab = "tasks" | "students" | "sessions" | "research";

function Dashboard({ onSignOut }: { onSignOut: () => void }) {
  const [data, setData] = useState<ClassData | null>(null);
  const [tab, setTab] = useState<Tab>("tasks");
  const [error, setError] = useState<string | null>(null);
  const creds = getTeacher();
  const load = () =>
    teacher
      .get<ClassData>("/api/teacher/class")
      .then(setData)
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  if (!data)
    return (
      <div className="page narrow stack">
        {error ? (
          <>
            <ErrorNote error={`We couldn't open this class (${error}). If you used a sign-in link, check it was copied in full.`} />
            <button className="ghost" onClick={onSignOut}>
              Back to teacher sign-in
            </button>
          </>
        ) : (
          <Spinner label="Loading…" />
        )}
      </div>
    );
  return (
    <div className="page wide">
      <div className="row between">
        <div>
          <h1>{data.klass.name}</h1>
          <p className="muted">
            Students join with code <strong className="code">{data.klass.code}</strong> at {location.origin}/join
          </p>
        </div>
        <button className="ghost" onClick={onSignOut}>
          Sign out
        </button>
      </div>
      <details className="panel links-panel" open={data.tasks.length === 0}>
        <summary>Links: invite students, or sign in on another device</summary>
        <CopyLink label="Link for your students" url={studentLink(data.klass.code)} note="Send this by email or message. It opens the join page with your class code filled in." />
        {creds && (
          <CopyLink
            label="Your private sign-in link"
            url={teacherLink(creds.code, creds.key)}
            note="Opens your dashboard directly, on any device. Keep it to yourself: anyone with it can see your class."
          />
        )}
      </details>
      <nav className="tabs">
        {(
          [
            ["tasks", `Questions (${data.tasks.length})`],
            ["students", `Students (${data.students.length})`],
            ["sessions", `Sessions (${data.cycles.length})`],
            ["research", "Research & export"],
          ] as [Tab, string][]
        ).map(([k, l]) => (
          <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </nav>
      <ErrorNote error={error} />
      {tab === "tasks" && <Tasks data={data} reload={load} />}
      {tab === "students" && <Students data={data} reload={load} />}
      {tab === "sessions" && <Sessions data={data} />}
      {tab === "research" && <Research data={data} reload={load} />}
    </div>
  );
}

function Tasks({ data, reload }: { data: ClassData; reload: () => void }) {
  const [editing, setEditing] = useState<Task | "new" | null>(data.tasks.length ? null : "new");
  return (
    <div className="stack">
      {editing ? (
        <TaskForm
          task={editing === "new" ? null : editing}
          onDone={() => {
            setEditing(null);
            reload();
          }}
        />
      ) : (
        <button className="primary" onClick={() => setEditing("new")}>
          + New Application Question
        </button>
      )}
      {data.tasks.map((t) => (
        <div className="task-card" key={t.id}>
          <div className="row between">
            <div className="muted small">
              {t.subject} · {t.active ? "Visible to students" : "Hidden"}
            </div>
            <button className="ghost" onClick={() => setEditing(t)}>
              Edit
            </button>
          </div>
          <h3>{t.title}</h3>
          <p>{t.question}</p>
          <div className="muted small">Criteria: {t.criteria.join(" · ")}</div>
          <div className="muted small">Socratic questions: {t.moves.map((m) => MOVES.find((x) => x.key === m)?.name).join(", ")}</div>
        </div>
      ))}
    </div>
  );
}

function TaskForm({ task, onDone }: { task: Task | null; onDone: () => void }) {
  const [title, setTitle] = useState(task?.title ?? "");
  const [subject, setSubject] = useState(task?.subject ?? "General Paper");
  const [question, setQuestion] = useState(task?.question ?? "");
  const [criteria, setCriteria] = useState((task?.criteria ?? GP_AQ_CRITERIA).join("\n"));
  const [source, setSource] = useState(task?.source_text ?? "");
  const [moves, setMoves] = useState<string[]>(task?.moves ?? MOVES.map((m) => m.key));
  const [active, setActive] = useState(task?.active ?? true);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const body = {
      title,
      subject,
      question,
      criteria: criteria.split("\n").map((s) => s.trim()).filter(Boolean),
      source_text: source.trim() || null,
      moves: MOVES.map((m) => m.key).filter((k) => moves.includes(k)),
      active,
    };
    try {
      if (task) await teacher.patch(`/api/teacher/tasks/${task.id}`, body);
      else await teacher.post("/api/teacher/tasks", body);
      onDone();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <form className="panel stack" onSubmit={save}>
      <h2>{task ? "Edit Application Question" : "New Application Question"}</h2>
      <div className="two-col">
        <label>
          Short title
          <input value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="e.g. Meritocracy and fairness" />
        </label>
        <label>
          Subject
          <input value={subject} onChange={(e) => setSubject(e.target.value)} required placeholder="General Paper" />
        </label>
      </div>
      <label>
        Comprehension passage
        <textarea rows={8} value={source} onChange={(e) => setSource(e.target.value)} placeholder="Paste the passage the Application Question is about. Students can open it while they work, and the coach uses it to question them." />
      </label>
      <label>
        Application Question
        <textarea rows={3} value={question} onChange={(e) => setQuestion(e.target.value)} required placeholder="e.g. The author argues that ... How far would you agree with this view, and to what extent does it apply to your society?" />
      </label>
      <label>
        Success criteria, one per line (students self-assess against these; 1 to 6). These start with the usual Application Question requirements; edit them to match your marking scheme.
        <textarea rows={5} value={criteria} onChange={(e) => setCriteria(e.target.value)} />
      </label>
      <fieldset>
        <legend>Socratic questions for this task (at least 2)</legend>
        {MOVES.map((m) => (
          <label key={m.key} className="check">
            <input type="checkbox" checked={moves.includes(m.key)} onChange={(e) => setMoves(e.target.checked ? [...moves, m.key] : moves.filter((x) => x !== m.key))} />{" "}
            <strong>{m.name}</strong> <span className="muted small">“{m.socratic}” {m.instruction.replace(m.socratic, "").trim()}</span>
          </label>
        ))}
      </fieldset>
      <label className="check">
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Visible to students
      </label>
      <ErrorNote error={error} />
      <div className="row gap">
        <button className="primary" disabled={moves.length < 2}>
          Save
        </button>
        <button type="button" className="ghost" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}

const fmt = (n: number | null | undefined, d = 1) => (n === null || n === undefined || Number.isNaN(n) ? "–" : Number(n).toFixed(d).replace(/\.0$/, ""));
const mean = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null && x !== undefined);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

function Students({ data, reload }: { data: ClassData; reload: () => void }) {
  async function setLevel(id: string, level: number, locked: boolean) {
    await teacher.patch(`/api/teacher/students/${id}`, { level, level_locked: locked });
    reload();
  }
  return (
    <div className="stack">
      <p className="muted small">
        Support level fades automatically: up after two sessions in a row with at most one hint and nothing skipped, down after a session with 4+ hints or 2+ skipped moves. Lock a level to stop that.
      </p>
      <table className="table">
        <thead>
          <tr>
            <th>Student</th>
            <th>Support level</th>
            <th>Sessions</th>
            <th>Avg confidence change</th>
            <th>Avg calibration (predicted − judged)</th>
            <th>Avg hints</th>
            <th>Controllable attributions</th>
          </tr>
        </thead>
        <tbody>
          {data.students.map((s) => {
            const cs = data.cycles.filter((c) => c.student_id === s.id && c.status === "done");
            const attr = cs.filter((c) => c.attribution_controllable !== null);
            return (
              <tr key={s.id}>
                <td>
                  {s.nickname}
                  <div className="muted small">{s.anon_code}</div>
                </td>
                <td>
                  <select value={s.level} onChange={(e) => setLevel(s.id, Number(e.target.value), !!s.level_locked)}>
                    {LEVELS.map((l) => (
                      <option key={l.level} value={l.level}>
                        {l.level} · {l.stage}
                      </option>
                    ))}
                  </select>
                  <label className="check small">
                    <input type="checkbox" checked={!!s.level_locked} onChange={(e) => setLevel(s.id, s.level, e.target.checked)} /> lock
                  </label>
                </td>
                <td>
                  {s.cycles_done} done{s.cycles_open ? `, ${s.cycles_open} open` : ""}
                </td>
                <td>{fmt(mean(cs.map((c) => c.confidence_change)))}</td>
                <td>{fmt(mean(cs.map((c) => c.calibration_pred_self)))}</td>
                <td>{fmt(mean(cs.map((c) => c.hints_used)))}</td>
                <td>{attr.length ? `${attr.filter((c) => c.attribution_controllable).length} of ${attr.length}` : "–"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {data.students.length === 0 && <p className="muted">No students yet. Share the class code.</p>}
    </div>
  );
}

function Sessions({ data }: { data: ClassData }) {
  const [open, setOpen] = useState<string | null>(null);
  const studentName = (id: string) => data.students.find((s) => s.id === id)?.nickname ?? "?";
  const taskName = (id: string) => data.tasks.find((t) => t.id === id)?.title ?? "?";
  if (open) return <SessionDetail id={open} onBack={() => setOpen(null)} />;
  return (
    <table className="table clickable">
      <thead>
        <tr>
          <th>Student</th>
          <th>Question</th>
          <th>Stage</th>
          <th>Level</th>
          <th>Confidence</th>
          <th>Predicted / judged / coach</th>
          <th>Hints</th>
          <th>Attribution</th>
        </tr>
      </thead>
      <tbody>
        {data.cycles.map((c) => (
          <tr key={c.id} onClick={() => setOpen(c.id)}>
            <td>{studentName(c.student_id)}</td>
            <td>{taskName(c.task_id)}</td>
            <td>{c.status}</td>
            <td>{c.level}</td>
            <td>
              {c.confidence_pre ?? "–"} → {c.confidence_post ?? "–"}
            </td>
            <td>
              {c.predicted_criteria ?? "–"} / {c.self_met ?? "–"} / {c.ai_clear ?? "–"}
            </td>
            <td>{c.hints_used}</td>
            <td>{c.attribution ?? "–"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function SessionDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const [d, setD] = useState<FullCycle | null>(null);
  useEffect(() => {
    teacher.get<FullCycle>(`/api/teacher/cycles/${id}`).then(setD);
  }, [id]);
  if (!d) return <Spinner label="Loading…" />;
  const c = d.cycle;
  const slots = ["initial", ...c.planned_moves, "final"];
  return (
    <div className="stack">
      <button className="ghost" onClick={onBack}>
        ← All sessions
      </button>
      <h2>
        {d.student?.nickname} · {d.task.title}
      </h2>
      <div className="two-col">
        <div className="panel stack">
          <h3>Plan (forethought)</h3>
          <dl className="dl">
            <dt>Restated task</dt>
            <dd>{c.restated_task ?? "–"}</dd>
            <dt>Goal</dt>
            <dd>
              {c.goal ?? "–"} <span className="muted small">({c.goal_type})</span>
            </dd>
            <dt>Carried-in strategy</dt>
            <dd>{c.prev_strategy ? `${c.prev_strategy} → ${c.strategy_plan ?? ""}` : "–"}</dd>
            <dt>Confidence / interest / predicted</dt>
            <dd>
              {c.confidence_pre ?? "–"} / {c.interest_pre ?? "–"} / {c.predicted_criteria ?? "–"} of {d.task.criteria.length}
            </dd>
          </dl>
          <h3>Reflection</h3>
          <dl className="dl">
            <dt>Confidence after</dt>
            <dd>{c.confidence_post ?? "–"}</dd>
            <dt>Self-assessment</dt>
            <dd>{c.self_assessment?.map((s) => `${s.criterion}: ${s.rating}`).join("; ") ?? "–"}</dd>
            <dt>Coach's view</dt>
            <dd>{c.ai_assessment?.criteria.map((s) => `${s.criterion}: ${s.evidence_seen}`).join("; ") ?? "–"}</dd>
            <dt>Weakest link</dt>
            <dd>{c.ai_assessment?.weakest_link ?? "–"}</dd>
            <dt>Attribution</dt>
            <dd>
              {c.attribution ?? "–"} {c.attribution_note && <span className="muted">({c.attribution_note})</span>}
            </dd>
            <dt>Satisfaction</dt>
            <dd>{c.satisfaction ?? "–"}</dd>
            <dt>Next time</dt>
            <dd>{c.next_strategy ?? "–"}</dd>
          </dl>
          <h3>Check-ins</h3>
          {d.checkins.length === 0 ? (
            <p className="muted">None</p>
          ) : (
            <ul>
              {d.checkins.map((ch) => (
                <li key={ch.id}>
                  After answer {ch.after_turn}: on track {["", "no", "partly", "yes"][ch.on_track]}, effort {ch.effort}/5, {ch.feeling}
                  {ch.need_help ? ", asked for help" : ""}
                </li>
              ))}
            </ul>
          )}
        </div>
        <MapPanel slots={slots} map={d.map} skipped={c.skipped_moves} title="Thinking map" />
      </div>
      <h3>Transcript</h3>
      <div className="chat">
        <Transcript turns={d.turns} slots={slots} studentName={d.student?.nickname ?? "Student"} showTeacherNote />
      </div>
    </div>
  );
}

function Research({ data, reload }: { data: ClassData; reload: () => void }) {
  const [consent, setConsent] = useState(data.klass.consent_text);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const research = data.klass.research_enabled;

  async function save(patch: Record<string, unknown>) {
    setError(null);
    try {
      await teacher.patch("/api/teacher/class", patch);
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
      reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const dl = (file: string, r: boolean) =>
    teacher.download(`/api/teacher/export/${file}${r ? "?research=1" : ""}`, `${data.klass.code}-${r ? "research-" : ""}${file}`).catch((e) => setError(e.message));

  return (
    <div className="stack">
      <div className="panel stack">
        <h2>Exports</h2>
        <p className="muted small">
          <strong>Sessions</strong>: one row per SRL cycle with every measure (phase timings, goal type, confidence before and after, calibration, hints, check-ins, attribution, next-time plan).{" "}
          <strong>Events</strong>: every message, hint and check-in with timestamps, for trace analysis.
        </p>
        <div className="row gap wrap">
          <button className="primary" onClick={() => dl("cycles.csv", false)}>
            Sessions (with nicknames)
          </button>
          <button className="primary" onClick={() => dl("events.csv", false)}>
            Events (with nicknames)
          </button>
        </div>
        <label className="check">
          <input type="checkbox" checked={research} onChange={(e) => save({ research_enabled: e.target.checked })} /> This class is part of a research study
        </label>
        {research && (
          <div className="row gap wrap">
            <button onClick={() => dl("cycles.csv", true)}>Research sessions (anonymous codes, consenting students only)</button>
            <button onClick={() => dl("events.csv", true)}>Research events (anonymous codes)</button>
          </div>
        )}
      </div>
      <div className="panel stack">
        <h2>What students agree to when they join</h2>
        <textarea rows={5} value={consent} onChange={(e) => setConsent(e.target.value)} />
        <button onClick={() => save({ consent_text: consent })}>{saved ? "Saved" : "Save consent text"}</button>
        <p className="muted small">If your study needs ethics approval or parental consent, get it before students join, and reflect it in this text.</p>
      </div>
      <ErrorNote error={error} />
      <p className="muted small">
        <Link to="/">Home</Link>
      </p>
    </div>
  );
}

