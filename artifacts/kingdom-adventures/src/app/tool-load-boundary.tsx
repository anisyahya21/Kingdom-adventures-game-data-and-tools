import { Component, type ReactNode } from "react";

type Props = { path: string; children: ReactNode };
type Failure = "download" | "render";
type State = { path: string; failure: Failure | null };

// Keep the header and other tools usable if a route from an older tab asks
// for a chunk that was retired during a release.
export class ToolLoadBoundary extends Component<Props, State> {
  state: State = { path: this.props.path, failure: null };

  static getDerivedStateFromProps({ path }: Props, previous: State) {
    return path === previous.path ? null : { path, failure: null };
  }

  static getDerivedStateFromError(error: unknown): Pick<State, "failure"> {
    const message = error instanceof Error ? error.message : String(error);
    const download = /dynamically imported module|importing a module script failed|unable to preload CSS|loading chunk .* failed/i.test(message);
    return { failure: download ? "download" : "render" };
  }

  componentDidCatch(error: Error) {
    const previous = document.getElementById("root")?.dataset.clientRoute;
    // Only the previous successfully mounted route can authorize one retry.
    // Fresh documents have no clientRoute until their tool mounts. A failure
    // on first load, or opening a panel inside an active editor, never reloads.
    if (this.state.failure === "download" && previous && previous !== this.props.path) {
      document.getElementById("root")?.removeAttribute("data-client-route");
      window.location.reload();
    } else {
      console.error("Could not display the current tool", error);
    }
  }

  render() {
    if (!this.state.failure) return this.props.children;
    return (
      <section role="alert" data-route-error={this.state.failure} className="mx-auto max-w-lg space-y-4 rounded-lg border bg-card p-5 text-card-foreground">
        <h1 className="text-xl font-semibold">This tool couldn’t load</h1>
        <p className="text-sm text-muted-foreground">
          {this.state.failure === "download"
            ? "A file was unavailable. Check your connection or reload to get the latest version."
            : "Try reloading the page. You can also return to the other tools."}
        </p>
        <div className="flex flex-wrap gap-3">
          <button type="button" className="rounded-md bg-primary px-4 py-3 text-sm font-medium text-primary-foreground" onClick={() => window.location.reload()}>Reload page</button>
          <a className="rounded-md border px-4 py-3 text-sm font-medium" href={import.meta.env.BASE_URL}>All tools</a>
        </div>
      </section>
    );
  }
}
