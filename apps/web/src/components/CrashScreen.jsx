import { Component } from "react";

/**
 * Catches a screen crash (for example an open tab after a new version was deployed) so the person
 * sees a way out instead of a blank page. Reloading fetches the newest version.
 */
export class CrashScreen extends Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error) {
    console.error("Screen crashed:", error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div
        role="alert"
        className="flex min-h-screen flex-col items-center justify-center gap-4 bg-surface p-6 text-center"
      >
        <h1 className="text-lg font-semibold">
          Something went wrong on this screen
        </h1>
        <p className="max-w-sm text-sm text-ink-muted">
          Your saved work is safe. Reload to get the latest version of the app.
        </p>
        <button
          type="button"
          className="rounded-md bg-brand-fill px-4 py-2 text-sm font-medium text-white"
          onClick={() => window.location.reload()}
        >
          Reload
        </button>
      </div>
    );
  }
}
