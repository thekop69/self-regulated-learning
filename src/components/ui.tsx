import { useState } from "react";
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
  { key: "forethought", name: "Plan", sub: "Forethought" },
  { key: "performance", name: "Think", sub: "Performance" },
  { key: "reflection", name: "Reflect", sub: "Self-reflection" },
];

export function PhaseStepper({ status }: { status: string }) {
  const idx = status === "done" ? 3 : PHASES.findIndex((p) => p.key === status);
  return (
    <ol className="stepper">
      {PHASES.map((p, i) => (
        <li key={p.key} className={i < idx ? "done" : i === idx ? "current" : ""}>
          <span className="dot">{i < idx ? "✓" : i + 1}</span>
          <span>
            <strong>{p.name}</strong>
            <small>{p.sub}</small>
          </span>
        </li>
      ))}
    </ol>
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

export function MapPanel({ slots, map, current, skipped, title = "Your thinking map" }: { slots: string[]; map: Record<string, string>; current?: string | null; skipped?: string[]; title?: string }) {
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
      {slots.map((s) => (
        <div key={s} className={`slot ${map[s] ? "filled" : "empty"} ${current === s ? "current" : ""} ${skipped?.includes(s) ? "skipped" : ""}`}>
          <div className="slot-name">{slotName(s)}</div>
          <div className="slot-body">{map[s] ?? (current === s ? "Working on this now…" : "Still to do")}</div>
        </div>
      ))}
    </aside>
  );
}

export function TurnBubble({ turn, showTeacherNote }: { turn: TurnView; showTeacherNote?: boolean }) {
  if (turn.role === "student") {
    return <div className="bubble student">{turn.content}</div>;
  }
  if (turn.role === "coach") {
    return (
      <div className="bubble-wrap">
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
            <em>This move:</em> {turn.meta.example.answer}
          </div>
        </div>
      )}
      {kind === "why" && turn.meta.why && <div className="muted small why">Why this matters: {turn.meta.why}</div>}
    </div>
  );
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
