import { Component, type ReactNode } from "react";

/** Last line of defence. A failed download of a page (often after a new release) is fixed by reloading once. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error) {
    if (/dynamically imported module|importing a module|Failed to fetch/i.test(error.message)) {
      try {
        const last = Number(sessionStorage.getItem("rovado.reloaded") ?? 0);
        if (Date.now() - last > 60_000) {
          sessionStorage.setItem("rovado.reloaded", String(Date.now()));
          window.location.reload();
        }
      } catch {
        /* show the message instead */
      }
    }
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="page grid min-h-dvh place-items-center py-10">
        <div role="alert" className="panel max-w-md space-y-3 p-8 text-center">
          <h1 className="text-2xl">This page stopped working</h1>
          <p className="text-muted">Your cart is safe. Reload the page to continue.</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="min-h-11 rounded-control bg-brand px-5 font-semibold text-brand-on"
          >
            Reload
          </button>
          <p>
            <a className="link" href="/">
              Go to the home page
            </a>
          </p>
        </div>
      </main>
    );
  }
}
