import React, { useState } from "react";
import { getMove, LEVELS } from "../../shared/moves";
import type { TurnView } from "../types";

export function Scale({
  value,
  onChange,
  min = 1,
  max = 5,
  low,
  high,
  label,
}: {
  value: number | null;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  low?: string;
  high?: string;
  label: string;
}) {
  const nums = Array.from({ length: max - min + 1 }, (_, i) => min + i);
  return (
    <div className="scale" role="radiogroup" aria-label={label}>
      {low && <span className="scale-end">{low}</span>}
      {nums.map((n) => (
        <button
          type="button"
          key={n}
          role="radio"
          aria-checked={value === n}
          className={`scale-btn ${value === n ? "on" : ""}`}
          onClick={() => onChange(n)}
        >
          {n}
        </button>
      ))}
      {high && <span className="scale-end">{high}</span>}
    </div>
  );
}

const PHASES = [
  { key: "forethought", name: "Plan", sub: "Forethought", what: "Decide what the question is asking, set your goal and plan your thinking steps." },
  { key: "performance", name: "Think", sub: "Performance", what: "Work through your thinking steps one at a time, talking with the coach." },
  { key: "reflection", name: "Reflect", sub: "Self-reflection", what: "Judge your own answer, compare with the coach, and plan for next time." },
];

export function PhaseStepper({ status }: { status: string }) {
  const idx = status === "done" ? 3 : PHASES.findIndex((p) => p.key === status);
  const here = PHASES[idx];
  return (
    <div className="stepper-wrap">
      <ol className="stepper">
        {PHASES.map((p, i) => (
          <li key={p.key} className={i < idx ? "done" : i === idx ? "current" : ""} aria-current={i === idx ? "step" : undefined}>
            <span className="dot">{i < idx ? "✓" : i + 1}</span>
            <span>
              <strong>
                {p.name}
                {i === idx && <span className="you-are-here"> · you are here</span>}
              </strong>
              <small>{p.sub}</small>
            </span>
          </li>
        ))}
      </ol>
      <p className="stage-note">{here ? <><strong>Stage {idx + 1} of 3: {here.name}.</strong> {here.what}</> : <strong>All three stages done.</strong>}</p>
    </div>
  );
}

export function LevelBadge({ level }: { level: number }) {
  const l = LEVELS.find((x) => x.level === level) ?? LEVELS[0];
  return (
    <span className="badge" title={l.what}>
      Support level {l.level}: {l.stage}
    </span>
  );
}

export function slotName(slot: string) {
  if (slot === "initial") return "First answer";
  if (slot === "final") return "Final answer";
  return getMove(slot)?.name ?? slot;
}

export function MapPanel({
  slots,
  map,
  current,
  skipped,
  numbered,
  title = "Your thinking map",
}: {
  slots: string[];
  map: Record<string, string>;
  current?: string | null;
  skipped?: string[];
  numbered?: boolean;
  title?: string;
}) {
  const filled = slots.filter((s) => map[s]).length;
  return (
    <aside className="map">
      <div className="map-head">
        <h3>{title}</h3>
        <span className="muted">
          {filled} of {slots.length}
        </span>
      </div>
      <p className="muted small">Every line is the student's own words.</p>
      {slots.map((s, i) => (
        <div key={s} className={`slot ${map[s] ? "filled" : "empty"} ${current === s ? "current" : ""} ${skipped?.includes(s) ? "skipped" : ""}`}>
          <div className="slot-name">
            {numbered && `Step ${i + 1} · `}
            {slotName(s)}
            {current === s && <span className="slot-now"> · now</span>}
          </div>
          <div className="slot-body">{map[s] ?? (current === s ? "Working on this now…" : "Still to do")}</div>
        </div>
      ))}
    </aside>
  );
}

/** Who said it: a small name line above each message, so nobody has to decode the colours. */
function Speaker({ who, side, extra }: { who: "student" | "coach"; side?: "left" | "right"; extra?: string }) {
  return (
    <div className={`speaker ${who} ${side ?? (who === "student" ? "right" : "left")}`}>
      <span className="avatar" aria-hidden="true">
        {who === "coach" ? "C" : "✎"}
      </span>
      <span className="speaker-name">{extra}</span>
    </div>
  );
}

export function TurnBubble({ turn, showTeacherNote, studentName = "Student" }: { turn: TurnView; showTeacherNote?: boolean; studentName?: string }) {
  if (turn.role === "student") {
    return (
      <div className="bubble-wrap right">
        <Speaker who="student" extra={studentName} />
        <div className="bubble student">{turn.content}</div>
      </div>
    );
  }
  if (turn.role === "coach") {
    return (
      <div className="bubble-wrap">
        <Speaker who="coach" extra="Coach" />
        <div className={`bubble coach ${turn.meta.kind === "question" ? "question" : ""}`}>
          {turn.meta.move_satisfied && turn.move !== "initial" && <span className="tick">✓ </span>}
          {turn.content}
        </div>
        {showTeacherNote && turn.meta.teacher_note && <div className="teacher-note">Teacher note: {turn.meta.teacher_note}</div>}
      </div>
    );
  }
  const kind = turn.meta.kind;
  const move = turn.move ? getMove(turn.move) : undefined;
  return (
    <div className="bubble-wrap card-wrap">
      <Speaker who="coach" extra="Coach" />
      <div className={`card-turn kind-${kind}`}>
        {move && kind !== "hint" && kind !== "skipped" && <div className="card-label">{move.name}</div>}
        {kind === "hint" && <div className="card-label">Hint {turn.meta.rung} of 3</div>}
        <div>{turn.content}</div>
        {kind === "example" && turn.meta.example && (
          <div className="example">
            <div className="muted small">Worked example on a different question</div>
            <div>
              <em>Claim:</em> {turn.meta.example.claim}
            </div>
            <div>
              <em>Answer to this question:</em> {turn.meta.example.answer}
            </div>
          </div>
        )}
        {kind === "why" && turn.meta.why && <div className="muted small why">Why this matters: {turn.meta.why}</div>}
      </div>
    </div>
  );
}

/** Which thinking step a turn belongs to ("initial", a move key, or "final"); null if it doesn't start or belong to one. */
function stepOf(t: TurnView): string | null {
  if (t.move) return t.move;
  if (t.meta.kind === "final") return "final";
  return null;
}

/**
 * The whole conversation, with a clear "Step 2 of 6: Find the assumption" divider wherever a new thinking step starts.
 * Steps are numbered in the order the student actually met them (at level 4 they choose the order).
 */
export function Transcript({ turns, slots, studentName, showTeacherNote }: { turns: TurnView[]; slots: string[]; studentName?: string; showTeacherNote?: boolean }) {
  const order = stepOrder(turns, slots);
  let prev: string | null = null;
  const out: React.ReactNode[] = [];
  for (const t of turns) {
    const s = stepOf(t);
    if (s && s !== prev && order.includes(s)) {
      out.push(
        <div className="step-divider" key={`step-${t.id}`}>
          <span>
            Step {order.indexOf(s) + 1} of {slots.length}: {slotName(s)}
          </span>
        </div>,
      );
      prev = s;
    }
    out.push(<TurnBubble key={t.id} turn={t} showTeacherNote={showTeacherNote} studentName={studentName} />);
  }
  return <>{out}</>;
}

/** Steps in the order the student reaches them: those already started first, then the rest as planned. */
export function stepOrder(turns: TurnView[], slots: string[]) {
  const seen: string[] = [];
  for (const t of turns) {
    const s = stepOf(t);
    if (s && slots.includes(s) && !seen.includes(s)) seen.push(s);
  }
  const rest = slots.filter((s) => !seen.includes(s) && s !== "final");
  const order = [...seen.filter((s) => s !== "final"), ...rest, "final"];
  return order.filter((s) => slots.includes(s));
}

export function ErrorNote({ error }: { error: string | null }) {
  if (!error) return null;
  return <div className="error">{error}</div>;
}

export function Spinner({ label }: { label: string }) {
  return (
    <div className="spinner" role="status">
      <span className="spin" /> {label}
    </div>
  );
}

/** A link shown in full with a big Copy button, for people who find selecting text fiddly. */
export function CopyLink({ label, url, note }: { label: string; url: string; note?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="copy-link">
      <div className="copy-label">{label}</div>
      <div className="copy-row">
        <code className="key">{url}</code>
        <button
          type="button"
          className="primary"
          onClick={() => {
            navigator.clipboard.writeText(url).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 2500);
            });
          }}
        >
          {copied ? "Copied ✓" : "Copy link"}
        </button>
      </div>
      {note && <div className="muted small">{note}</div>}
    </div>
  );
}
