import { Link, usePath } from "./router";
import { Landing } from "./pages/Landing";
import { Join } from "./pages/Join";
import { StudentHome } from "./pages/StudentHome";
import { CyclePage } from "./pages/Cycle";
import { TeacherPage } from "./pages/Teacher";
import { SimulationHome, SimulationRun } from "./pages/Simulation";

export function App() {
  const path = usePath();
  let page: React.ReactNode;
  const cycle = path.match(/^\/cycle\/([\w-]+)$/);
  const simRun = path.match(/^\/simulation\/([\w-]+)$/);
  if (path === "/join") page = <Join />;
  else if (path === "/student") page = <StudentHome />;
  else if (cycle) page = <CyclePage id={cycle[1]} />;
  else if (path === "/teacher") page = <TeacherPage />;
  else if (path === "/simulation") page = <SimulationHome />;
  else if (simRun) page = <SimulationRun id={simRun[1]} />;
  else page = <Landing />;
  return (
    <>
      <header className="topbar">
        <Link to="/" className="brand">
          Think It Through
        </Link>
        <span className="muted small">a self-regulated learning coach</span>
        <Link to="/simulation" className="small topbar-link">
          Watch a simulated class
        </Link>
      </header>
      <main>{page}</main>
    </>
  );
}
