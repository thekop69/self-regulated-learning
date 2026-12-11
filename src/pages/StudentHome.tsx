import { useEffect, useState } from "react";
import { setStudentToken, student } from "../api";
import { Link, navigate } from "../router";
import { ErrorNote, LevelBadge, Spinner } from "../components/ui";
import type { Measures, Task } from "../types";

interface Me {
  student: { nickname: string; level: number };
  klass: { name: string; code: string };
  tasks: Task[];
  cycles: ({
    id: string;
    task_id: string;
    task_title: string;
    status: string;
    level: number;
    started_at: string;
    completed_at: string | null;
    confidence_pre: number | null;
    confidence_post: number | null;
    next_strategy: string | null;
  } & Measures)[];
  last_strategy: string | null;
}

export function StudentHome() {
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    student
      .get<Me>("/api/student/me")
      .then(setMe)
      .catch((e) => {
        if (e.status === 401) navigate("/join");
        else setError(e.message);
      });
  }, []);

  async function start(taskId: string) {
    try {
      const r = await student.post<{ id: string }>("/api/cycles", { task_id: taskId });
      navigate(`/cycle/${r.id}`);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!me) return <div className="page">{error ? <ErrorNote error={error} /> : <Spinner label="Loading…" />}</div>;
  const done = me.cycles.filter((c) => c.status === "done");
  const openByTask = new Map(me.cycles.filter((c) => c.status !== "done").map((c) => [c.task_id, c.id]));

  return (
    <div className="page">
      <div className="row between">
        <div>
          <h1>Hi {me.student.nickname}</h1>
          <p className="muted">
            {me.klass.name} · <LevelBadge level={me.student.level} />
          </p>
        </div>
        <button
          className="ghost"
          onClick={() => {
            setStudentToken(null);
            navigate("/");
          }}
        >
          Sign out
        </button>
      </div>
      <ErrorNote error={error} />

      {me.last_strategy && (
        <div className="callout">
          <div className="muted small">Last time, you planned to:</div>
          <div className="big">“{me.last_strategy}”</div>
          <div className="muted small">You'll be asked how you'll use this when you start your next session.</div>
        </div>
      )}

      <h2>Questions from your teacher</h2>
      {me.tasks.length === 0 && <p className="muted">No questions yet. Your teacher will add some.</p>}
      <div className="tasks">
        {me.tasks.map((t) => (
          <div className="task-card" key={t.id}>
            <div className="muted small">{t.subject}</div>
            <h3>{t.title}</h3>
            <p>{t.question}</p>
            <button className="primary" onClick={() => start(t.id)}>
              {openByTask.has(t.id) ? "Continue" : done.some((c) => c.task_id === t.id) ? "Try again" : "Start"}
            </button>
          </div>
        ))}
      </div>

      {done.length > 0 && (
        <>
          <h2>Your progress</h2>
          <p className="muted small">Calibration is how close your prediction was to your own judgement at the end. Closer to 0 means you're getting better at knowing what you know.</p>
          <table className="table">
            <thead>
              <tr>
                <th>Question</th>
                <th>Confidence before → after</th>
                <th>Criteria: predicted vs judged</th>
                <th>Next time</th>
              </tr>
            </thead>
            <tbody>
              {done.map((c) => (
                <tr key={c.id}>
                  <td>
                    <Link to={`/cycle/${c.id}`}>{c.task_title}</Link>
                    <div className="muted small">{c.completed_at?.slice(0, 10)}</div>
                  </td>
                  <td>
                    {c.confidence_pre} → {c.confidence_post}
                  </td>
                  <td>
                    {c.calibration_pred_self === null ? "–" : c.calibration_pred_self === 0 ? "spot on" : c.calibration_pred_self > 0 ? `over by ${c.calibration_pred_self}` : `under by ${-c.calibration_pred_self}`}
                  </td>
                  <td>{c.next_strategy}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
