import { useEffect, useRef, useState } from "react";
import { student } from "../api";
import { Link, navigate } from "../router";
import { ErrorNote, LevelBadge, MapPanel, PhaseStepper, Scale, Spinner, Transcript, slotName, stepOrder } from "../components/ui";
import { ATTRIBUTIONS, GOAL_TYPES, getMove, type MoveKey } from "../../shared/moves";
import type { FullCycle, SelfAssessmentItem } from "../types";

export function CyclePage({ id }: { id: string }) {
  const [data, setData] = useState<FullCycle | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    student
      .get<FullCycle>(`/api/cycles/${id}`)
      .then(setData)
      .catch((e) => {
        if (e.status === 401) navigate("/join");
        else setError(e.message);
      });
  useEffect(() => {
    load();
  }, [id]);

  if (!data) return <div className="page">{error ? <ErrorNote error={error} /> : <Spinner label="Loading…" />}</div>;
  const { cycle, task } = data;

  return (
    <div className="page wide">
      <div className="row between">
        <Link to="/student">← My questions</Link>
        <LevelBadge level={cycle.level} />
      </div>
      <PhaseStepper status={cycle.status} />
      <div className="question-box">
        <div className="muted small">
          {task.subject} · {task.title}
        </div>
        {task.source_text && <div className="muted small">Application Question</div>}
        <div className="question">{task.question}</div>
        {task.source_text && (
          <details>
            <summary>Read the passage</summary>
            <p className="source">{task.source_text}</p>
          </details>
        )}
      </div>
      {cycle.status === "forethought" && <Forethought data={data} onDone={load} />}
      {cycle.status === "performance" && <Performance data={data} setData={setData} />}
      {cycle.status === "reflection" && <Reflection data={data} setData={setData} />}
      {cycle.status === "done" && <Done data={data} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Forethought: task analysis, goal setting, strategic planning, self-motivation beliefs
// ---------------------------------------------------------------------------

function Forethought({ data, onDone }: { data: FullCycle; onDone: () => void }) {
  const { cycle, task } = data;
  const [restated, setRestated] = useState("");
  const [goalType, setGoalType] = useState<string>("");
  const [goal, setGoal] = useState("");
  const [moves, setMoves] = useState<string[]>(task.moves);
  const [strategyPlan, setStrategyPlan] = useState("");
  const [confidence, setConfidence] = useState<number | null>(null);
  const [interest, setInterest] = useState<number | null>(null);
  const [predicted, setPredicted] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const move = (i: number, d: number) => {
    const next = [...moves];
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    setMoves(next);
  };

  const ready = restated.trim().length >= 5 && goalType && goal.trim().length >= 3 && confidence && interest && predicted !== null && (!cycle.prev_strategy || strategyPlan.trim());

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await student.post(`/api/cycles/${cycle.id}/forethought`, {
        restated_task: restated,
        goal,
        goal_type: goalType,
        planned_moves: moves,
        strategy_plan: strategyPlan || undefined,
        confidence_pre: confidence,
        interest_pre: interest,
        predicted_criteria: predicted,
      });
      onDone();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="stack phase" onSubmit={submit}>
      <p className="lead">Before you start thinking, plan how you'll approach it. Good thinkers decide what they're aiming for first.</p>

      {cycle.prev_strategy && (
        <div className="callout">
          <div className="muted small">Last session you planned to:</div>
          <div className="big">“{cycle.prev_strategy}”</div>
          <label>
            How will you use that today?
            <input value={strategyPlan} onChange={(e) => setStrategyPlan(e.target.value)} maxLength={500} placeholder="e.g. I'll define my key word before anything else" />
          </label>
        </div>
      )}

      <section>
        <h3>1. What is the question really asking?</h3>
        <p className="muted small">Put it in your own words. What would a good answer have to do?</p>
        <textarea value={restated} onChange={(e) => setRestated(e.target.value)} rows={2} maxLength={1000} />
        <div className="criteria">
          <div className="muted small">Your teacher will look for:</div>
          <ul>
            {task.criteria.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      </section>

      <section>
        <h3>2. What's your goal for this session?</h3>
        <div className="radios">
          {GOAL_TYPES.map((g) => (
            <label key={g.key} className="check">
              <input type="radio" name="goaltype" checked={goalType === g.key} onChange={() => setGoalType(g.key)} /> {g.label}
            </label>
          ))}
        </div>
        <input value={goal} onChange={(e) => setGoal(e.target.value)} maxLength={500} placeholder="In your words: by the end I want to…" />
      </section>

      <section>
        <h3>3. Plan your Socratic questions</h3>
        <p className="muted small">
          {cycle.level >= 4
            ? "At your level you'll choose each question as you go. Put them in the order you expect to use them."
            : "Put them in the order you think will help most. Put the one your answer needs most at the top."}
        </p>
        <ol className="move-plan">
          {moves.map((m, i) => {
            const mv = getMove(m)!;
            return (
              <li key={m}>
                <div>
                  <strong>{mv.name}</strong>
                  <div className="muted small">{mv.instruction}</div>
                </div>
                <div className="updown">
                  <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${mv.name} up`}>
                    ↑
                  </button>
                  <button type="button" onClick={() => move(i, 1)} disabled={i === moves.length - 1} aria-label={`Move ${mv.name} down`}>
                    ↓
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      <section>
        <h3>4. Before you start</h3>
        <label>How confident are you that you can answer this well?</label>
        <Scale label="Confidence" value={confidence} onChange={setConfidence} low="Not at all" high="Very" />
        <label>How interesting or worthwhile does this question feel to you?</label>
        <Scale label="Interest" value={interest} onChange={setInterest} low="Not at all" high="Very" />
        <label>How many of the {task.criteria.length} criteria do you predict your final answer will meet?</label>
        <Scale label="Predicted criteria" value={predicted} onChange={setPredicted} min={0} max={task.criteria.length} />
      </section>

      <ErrorNote error={error} />
      <button className="primary" disabled={!ready || busy}>
        {busy ? "Saving…" : "Start thinking"}
      </button>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Performance: the dialogue, the map, monitoring check-ins and the hint ladder
// ---------------------------------------------------------------------------

const FEELINGS = [
  ["confident", "Confident"],
  ["curious", "Curious"],
  ["ok", "OK"],
  ["confused", "Confused"],
  ["frustrated", "Frustrated"],
  ["bored", "Bored"],
] as const;

function Performance({ data, setData }: { data: FullCycle; setData: (d: FullCycle) => void }) {
  const { cycle, turns, map } = data;
  const [text, setText] = useState("");
  const [finalText, setFinalText] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showCheckin, setShowCheckin] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  const current = cycle.current_move ?? "initial";
  const studentTurns = turns.filter((t) => t.role === "student").length;
  const lastCheckinAt = data.checkins.length ? data.checkins[data.checkins.length - 1].after_turn : 0;
  const attemptsOnMove = turns.filter((t) => t.role === "student" && t.move === current).length;
  const hintsOnMove = data.hints.filter((h) => h.move === current).length;
  const isMove = !!getMove(current);
  const slots = ["initial", ...cycle.planned_moves, "final"];
  const order = stepOrder(turns, slots);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns.length, busy]);

  useEffect(() => {
    // Monitoring prompt every 3 answers (Zimmerman: self-observation; Pintrich: monitoring).
    if (studentTurns - lastCheckinAt >= 3 && current !== "final") setShowCheckin(true);
  }, [studentTurns, lastCheckinAt, current]);

  async function act(label: string, path: string, body: unknown = {}) {
    setBusy(label);
    setError(null);
    try {
      const d = await student.post<FullCycle>(path, body);
      setData(d);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function send() {
    if (!text.trim() || busy) return;
    const t = text;
    setText("");
    const ok = await act("The coach is reading your answer…", `/api/cycles/${cycle.id}/respond`, { text: t });
    if (!ok) setText(t);
  }

  async function submitFinal() {
    setBusy("Saving…");
    setError(null);
    try {
      await student.post(`/api/cycles/${cycle.id}/final`, { final_answer: finalText });
      setData(await student.get<FullCycle>(`/api/cycles/${cycle.id}`));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const lastCard = [...turns].reverse().find((t) => t.role === "card" && t.meta.kind === "choose");

  return (
    <div className="perform">
      <div className="chat-col">
        {cycle.goal && (
          <div className="goal-strip">
            <span className="muted small">Your goal:</span> {cycle.goal}
          </div>
        )}
        <div className="chat">
          <Transcript turns={turns} slots={slots} studentName="You" />
          {current === "choose" && lastCard?.meta.options && (
            <div className="choose">
              {lastCard.meta.options.map((m) => {
                const mv = getMove(m as MoveKey)!;
                return (
                  <button key={m} className="choose-btn" disabled={!!busy} onClick={() => act("Setting up…", `/api/cycles/${cycle.id}/choose`, { move: m })}>
                    <strong>{mv.name}</strong>
                    <span className="muted small">{mv.instruction}</span>
                  </button>
                );
              })}
            </div>
          )}
          {busy && <Spinner label={busy} />}
          <div ref={bottom} />
        </div>
        <ErrorNote error={error} />
        <NowStep current={current} order={order} />

        {current === "final" ? (
          <div className="final-box">
            <label>
              Your final answer
              <textarea rows={6} value={finalText} onChange={(e) => setFinalText(e.target.value)} placeholder="Use your map. Say what you now think, why, with examples from Singapore where they fit, and where the author's view does and doesn't apply." />
            </label>
            <button className="primary" disabled={finalText.trim().length < 10 || !!busy} onClick={submitFinal}>
              Finish and reflect
            </button>
          </div>
        ) : current !== "choose" ? (
          <div className="composer">
            <textarea
              rows={3}
              value={text}
              placeholder={current === "initial" ? "Your first answer…" : "Your answer to this question…"}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              disabled={!!busy}
            />
            <div className="row between">
              <div className="row gap">
                {isMove && (
                  <button
                    type="button"
                    className="ghost"
                    disabled={!!busy || hintsOnMove >= 3}
                    onClick={() => act("Finding a hint…", `/api/cycles/${cycle.id}/hint`)}
                    title="Asking for help is a skill too. Each hint gives a bit more."
                  >
                    {hintsOnMove >= 3 ? "No hints left" : `Ask for a hint (${hintsOnMove}/3 used)`}
                  </button>
                )}
                {isMove && attemptsOnMove >= 2 && (
                  <button type="button" className="ghost" disabled={!!busy} onClick={() => act("Moving on…", `/api/cycles/${cycle.id}/skip`)}>
                    Move on for now
                  </button>
                )}
                <button type="button" className="ghost" onClick={() => setShowCheckin(true)}>
                  Check in
                </button>
              </div>
              <button className="primary" onClick={send} disabled={!text.trim() || !!busy}>
                Send
              </button>
            </div>
            <div className="muted small">Enter sends · Shift+Enter for a new line · One idea at a time works best</div>
          </div>
        ) : null}
      </div>
      <MapPanel slots={order} map={map} current={current} skipped={cycle.skipped_moves} numbered />
      {showCheckin && (
        <Checkin
          goal={cycle.goal}
          onClose={() => setShowCheckin(false)}
          onSubmit={async (v) => {
            await student.post(`/api/cycles/${cycle.id}/checkin`, v);
            setData(await student.get<FullCycle>(`/api/cycles/${cycle.id}`));
            setShowCheckin(false);
            if (v.need_help && isMove && hintsOnMove < 3) {
              act("Finding a hint…", `/api/cycles/${cycle.id}/hint`);
            }
          }}
        />
      )}
    </div>
  );
}

/** A plain-words banner over the answer box: which step this is, and what to do in it. */
function NowStep({ current, order }: { current: string; order: string[] }) {
  if (current === "choose") {
    return (
      <div className="now-step">
        <div className="now-step-head">Choose your next step</div>
        <div>Pick the Socratic question you think will help your answer most. It's your call.</div>
      </div>
    );
  }
  const i = order.indexOf(current);
  if (i < 0) return null;
  const mv = getMove(current);
  const what =
    current === "initial"
      ? "Write your first answer to the question in a sentence or two. It doesn't need to be perfect."
      : current === "final"
        ? "Use your thinking map to rewrite your answer in your own words."
        : mv?.instruction;
  return (
    <div className="now-step">
      <div className="now-step-head">
        You are on step {i + 1} of {order.length}: {slotName(current)}
      </div>
      <div className="steps-bar" aria-hidden="true">
        {order.map((s, j) => (
          <span key={s} className={j < i ? "done" : j === i ? "current" : ""} />
        ))}
      </div>
      {what && <div>{what}</div>}
    </div>
  );
}

function Checkin({
  goal,
  onClose,
  onSubmit,
}: {
  goal: string | null;
  onClose: () => void;
  onSubmit: (v: { on_track: number; effort: number; feeling: string; need_help: boolean }) => Promise<void>;
}) {
  const [onTrack, setOnTrack] = useState<number | null>(null);
  const [effort, setEffort] = useState<number | null>(null);
  const [feeling, setFeeling] = useState<string | null>(null);
  const [needHelp, setNeedHelp] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="modal-back" role="dialog" aria-modal="true" aria-label="Check in">
      <div className="modal">
        <h3>Quick check-in</h3>
        <p className="muted small">Noticing how it's going is part of thinking well. This takes 10 seconds.</p>
        {goal && <p className="small">Your goal: “{goal}”</p>}
        <label>Are you on track for your goal?</label>
        <div className="row gap">
          {[
            [1, "Not really"],
            [2, "Partly"],
            [3, "Yes"],
          ].map(([v, l]) => (
            <button key={v} type="button" className={`pill ${onTrack === v ? "on" : ""}`} onClick={() => setOnTrack(v as number)}>
              {l}
            </button>
          ))}
        </div>
        <label>How much effort are you putting in?</label>
        <Scale label="Effort" value={effort} onChange={setEffort} low="Little" high="Lots" />
        <label>How are you feeling?</label>
        <div className="row gap wrap">
          {FEELINGS.map(([k, l]) => (
            <button key={k} type="button" className={`pill ${feeling === k ? "on" : ""}`} onClick={() => setFeeling(k)}>
              {l}
            </button>
          ))}
        </div>
        <label>Do you need help to keep going?</label>
        <div className="row gap">
          <button type="button" className={`pill ${needHelp === false ? "on" : ""}`} onClick={() => setNeedHelp(false)}>
            I'm fine
          </button>
          <button type="button" className={`pill ${needHelp === true ? "on" : ""}`} onClick={() => setNeedHelp(true)}>
            Yes, give me a hint
          </button>
        </div>
        <div className="row between">
          <button className="ghost" onClick={onClose}>
            Later
          </button>
          <button
            className="primary"
            disabled={!onTrack || !effort || !feeling || needHelp === null || busy}
            onClick={async () => {
              setBusy(true);
              await onSubmit({ on_track: onTrack!, effort: effort!, feeling: feeling!, need_help: needHelp! });
            }}
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Self-reflection: self-evaluation (before seeing the coach), calibration,
// causal attribution, self-reaction and the adaptive plan for next time
// ---------------------------------------------------------------------------

const RATING_LABEL = { met: "Met", partly: "Partly", not_yet: "Not yet" } as const;
const AI_LABEL = { clear: "Clear evidence", partial: "Some evidence", not_yet: "Not visible yet" } as const;

function Reflection({ data, setData }: { data: FullCycle; setData: (d: FullCycle) => void }) {
  const { cycle, task } = data;
  const [items, setItems] = useState<SelfAssessmentItem[]>(task.criteria.map((c) => ({ criterion: c, rating: "" as never, evidence: "" })));
  const [confPost, setConfPost] = useState<number | null>(null);
  const [attribution, setAttribution] = useState<string | null>(null);
  const [attrNote, setAttrNote] = useState("");
  const [satisfaction, setSatisfaction] = useState<number | null>(null);
  const [nextStrategy, setNextStrategy] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const assessed = !!cycle.ai_assessment;

  async function assess() {
    setBusy("The coach is reading your final answer…");
    setError(null);
    try {
      setData(await student.post<FullCycle>(`/api/cycles/${cycle.id}/assess`, { self_assessment: items, confidence_post: confPost }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  async function reflect() {
    setBusy("Saving…");
    setError(null);
    try {
      setData(await student.post<FullCycle>(`/api/cycles/${cycle.id}/reflect`, { attribution, attribution_note: attrNote || undefined, satisfaction, next_strategy: nextStrategy }));
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }

  const controllable = ATTRIBUTIONS.find((a) => a.key === attribution)?.controllable;

  return (
    <div className="phase stack">
      <div className="answers-compare">
        <div>
          <div className="muted small">Your first answer</div>
          <p>{data.map.initial}</p>
        </div>
        <div>
          <div className="muted small">Your final answer</div>
          <p>{cycle.final_answer}</p>
        </div>
      </div>

      {!assessed ? (
        <section className="stack">
          <h3>1. Judge your own answer first</h3>
          <p className="muted small">Before you see the coach's view, decide for yourself. For each criterion, point to the words in your answer that show it.</p>
          {items.map((it, i) => (
            <div className="criterion" key={it.criterion}>
              <div className="strong">{it.criterion}</div>
              <div className="row gap">
                {(["met", "partly", "not_yet"] as const).map((r) => (
                  <button key={r} type="button" className={`pill ${it.rating === r ? "on" : ""}`} onClick={() => setItems(items.map((x, j) => (j === i ? { ...x, rating: r } : x)))}>
                    {RATING_LABEL[r]}
                  </button>
                ))}
              </div>
              <input
                value={it.evidence}
                onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, evidence: e.target.value } : x)))}
                placeholder="Where in your answer? Quote a few words."
              />
            </div>
          ))}
          <label>How confident are you now in your answer?</label>
          <Scale label="Confidence now" value={confPost} onChange={setConfPost} low="Not at all" high="Very" />
          <ErrorNote error={error} />
          {busy ? (
            <Spinner label={busy} />
          ) : (
            <button className="primary" disabled={!confPost || items.some((x) => !x.rating)} onClick={assess}>
              See the coach's view
            </button>
          )}
        </section>
      ) : (
        <>
          <section className="stack">
            <h3>2. Compare your judgement with the coach's</h3>
            <table className="table">
              <thead>
                <tr>
                  <th>Criterion</th>
                  <th>You</th>
                  <th>Coach</th>
                </tr>
              </thead>
              <tbody>
                {cycle.ai_assessment!.criteria.map((c, i) => (
                  <tr key={i}>
                    <td>{c.criterion}</td>
                    <td>
                      {cycle.self_assessment?.[i] ? RATING_LABEL[cycle.self_assessment[i].rating] : "–"}
                      {cycle.self_assessment?.[i]?.evidence && <div className="muted small">“{cycle.self_assessment[i].evidence}”</div>}
                    </td>
                    <td>
                      <strong>{AI_LABEL[c.evidence_seen]}</strong>
                      <div className="small">{c.note}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Calibration data={data} />
            <div className="callout">
              <div>
                <span className="muted small">What changed from your first answer: </span>
                {cycle.ai_assessment!.what_changed}
              </div>
              <div>
                <span className="muted small">Weakest link to check: </span>
                {cycle.ai_assessment!.weakest_link}
              </div>
            </div>
          </section>

          <section className="stack">
            <h3>3. What made the biggest difference to how this went?</h3>
            <div className="radios">
              {ATTRIBUTIONS.map((a) => (
                <label key={a.key} className="check">
                  <input type="radio" name="attr" checked={attribution === a.key} onChange={() => setAttribution(a.key)} /> {a.label}
                </label>
              ))}
            </div>
            {attribution && !controllable && (
              <p className="nudge">That's hard to change by yourself. Was there also a thinking strategy or habit that made a difference? That's the part you control next time.</p>
            )}
            <input value={attrNote} onChange={(e) => setAttrNote(e.target.value)} placeholder="Say a bit more (optional)" maxLength={1000} />
            <label>How satisfied are you with your thinking today?</label>
            <Scale label="Satisfaction" value={satisfaction} onChange={setSatisfaction} low="Not at all" high="Very" />
          </section>

          <section className="stack">
            <h3>4. Next time I will…</h3>
            <p className="muted small">One specific thing you'll do differently. It will open your next session.</p>
            <input value={nextStrategy} onChange={(e) => setNextStrategy(e.target.value)} maxLength={500} placeholder="e.g. test my assumption with a real counter-example before I write" />
            <ErrorNote error={error} />
            {busy ? (
              <Spinner label={busy} />
            ) : (
              <button className="primary" disabled={!attribution || !satisfaction || nextStrategy.trim().length < 5} onClick={reflect}>
                Finish session
              </button>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function Calibration({ data }: { data: FullCycle }) {
  const { cycle, task } = data;
  const n = task.criteria.length;
  const msg =
    cycle.calibration_pred_self === null
      ? null
      : cycle.calibration_pred_self === 0
        ? "Your prediction matched your own judgement exactly."
        : cycle.calibration_pred_self > 0
          ? `You predicted more than you judged you met. Worth noticing: were you overconfident at the start?`
          : `You did better than you predicted. Worth noticing: did you underestimate yourself?`;
  return (
    <div className="calib">
      <div className="calib-nums">
        <div>
          <div className="num">{cycle.predicted_criteria}</div>
          <div className="muted small">you predicted (of {n})</div>
        </div>
        <div>
          <div className="num">{cycle.self_met}</div>
          <div className="muted small">you judged met</div>
        </div>
        <div>
          <div className="num">{cycle.ai_clear}</div>
          <div className="muted small">coach saw clear evidence</div>
        </div>
        <div>
          <div className="num">
            {cycle.confidence_pre} → {cycle.confidence_post}
          </div>
          <div className="muted small">confidence</div>
        </div>
      </div>
      {msg && <p className="small">{msg}</p>}
    </div>
  );
}

function Done({ data }: { data: FullCycle }) {
  const { cycle } = data;
  const slots = ["initial", ...cycle.planned_moves, "final"];
  return (
    <div className="phase stack">
      <div className="callout">
        <h3>Session complete</h3>
        {data.level_change && (
          <p>
            {data.level_change.to > data.level_change.from
              ? `You've been working independently, so the coach will give you less support next time (level ${data.level_change.to}).`
              : `The coach will give you a bit more support next time (level ${data.level_change.to}).`}
          </p>
        )}
        <p>
          <span className="muted small">Next time you will: </span>“{cycle.next_strategy}”
        </p>
      </div>
      <MapPanel slots={slots} map={data.map} skipped={cycle.skipped_moves} />
      {cycle.ai_assessment && <Calibration data={data} />}
      <div className="row gap">
        <Link to="/student" className="button primary">
          Back to my questions
        </Link>
        <button className="ghost" onClick={() => copyMap(data, slots)}>
          Copy my map
        </button>
      </div>
    </div>
  );
}

function copyMap(data: FullCycle, slots: string[]) {
  const lines = [`# ${data.task.title}`, data.task.question, "", ...slots.map((s) => `**${slotName(s)}:** ${data.map[s] ?? ""}`), "", `Next time: ${data.cycle.next_strategy ?? ""}`];
  navigator.clipboard.writeText(lines.join("\n"));
}
