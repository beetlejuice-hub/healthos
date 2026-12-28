import { Component, StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { App } from "./App";
import "./horizon.css";

/**
 * Nothing on screen is the worst way to fail (owner, 1 Dec: a blank page after the Day screen shipped). Anything that
 * throws above the screens' own guard lands here: what broke, in words he can screenshot, and a way back.
 */
class Crashed extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { try { localStorage.setItem("healthos.lastCrash", JSON.stringify({ at: Date.now(), message: error.message, stack: (error.stack ?? "").slice(0, 1200) })); } catch { /* full */ } }
  render() {
    const e = this.state.error;
    if (!e) return this.props.children;
    return (
      <div className="app r-today"><main className="screen"><div className="card screen-failed crashed" role="alert">
        <h3>HealthOS hit an error</h3>
        <p className="note">Screenshot this and send it — it says what broke.</p>
        <pre className="crash-text">{e.message}{"\n"}{(e.stack ?? "").split("\n").slice(1, 6).join("\n")}</pre>
        <div className="cu-btns">
          <button type="button" className="pill-btn pri" onClick={() => location.reload()}>Reload</button>
          <button type="button" className="pill-btn" onClick={() => { location.hash = "#today"; location.reload(); }}>Open the old Today page</button>
        </div>
      </div></main></div>
    );
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Crashed><App /></Crashed>
  </StrictMode>,
);
