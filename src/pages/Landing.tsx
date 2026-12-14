import { Link } from "../router";

export function Landing() {
  return (
    <div className="page narrow">
      <header className="hero">
        <h1>Think It Through</h1>
        <p className="lead">A Socratic coach for General Paper Application Questions. It never gives you the answer. It questions your thinking the way a GP tutor does in a Socratic Seminar, so you learn to plan, test and judge your own answers.</p>
      </header>
      <div className="choice">
        <Link to="/join" className="choice-card">
          <h2>I'm a student</h2>
          <p>Join your class with the code your teacher gave you.</p>
        </Link>
        <Link to="/teacher" className="choice-card">
          <h2>I'm a teacher</h2>
          <p>Set questions, see your students' thinking, and export research data.</p>
        </Link>
      </div>
      <section className="how">
        <h2>How each session works</h2>
        <ol className="how-steps">
          <li>
            <strong>Plan.</strong> Restate the question, set a goal, plan which Socratic questions to work through and rate how confident you feel.
          </li>
          <li>
            <strong>Think.</strong> Give a first answer, then question it one step at a time with six Socratic questions: clarification, assumptions, reasons and evidence, viewpoints, implications, and questions about the question. Check in on how it's going and ask for hints when you choose to.
          </li>
          <li>
            <strong>Reflect.</strong> Judge your final answer against the criteria, compare with the coach's view, work out what made the difference, and plan what you'll do next time.
          </li>
        </ol>
        <p className="muted">Your plan for next time opens your next session. The support fades as you get better at it.</p>
        <p>
          <Link to="/simulation">Watch a simulated class use it →</Link> A teacher sets questions and three students with different mindsets work through them live.
        </p>
      </section>
    </div>
  );
}
