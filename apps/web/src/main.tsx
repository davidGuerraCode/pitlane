import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./app.css";
import { Project } from "./pages/Project.tsx";
import { Projects } from "./pages/Projects.tsx";

function App() {
  const m = /^\/p\/([^/]+)/.exec(location.pathname);
  return m ? <Project id={decodeURIComponent(m[1]!)} /> : <Projects />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
