import type { DesktopUpdateState, UpdateActionResponse } from "../shared/ipc";

const UPDATE_STARTUP_DELAY_MS = 10_000;
const UPDATE_FIRST_RUN_DELAY_MS = 15_000;
const UPDATE_INTERVAL_MS = 6 * 60 * 60 * 1_000;

type UpdateEvent =
  | "error"
  | "checking-for-update"
  | "update-available"
  | "update-not-available"
  | "update-downloaded";

type UpdateListener = (...args: unknown[]) => void;

export type DesktopUpdaterRuntime = {
  currentVersion: string;
  platform: NodeJS.Platform;
  architecture: string;
  isPackaged: boolean;
  isSquirrelFirstRun: boolean;
  previewUpdate?: boolean;
  setFeedUrl: (url: string) => void;
  checkForUpdates: () => void;
  quitAndInstall: () => void;
  on: (event: UpdateEvent, listener: UpdateListener) => () => void;
  broadcast: (state: DesktopUpdateState) => void;
  showUpToDate: (version: string) => void;
  showUnavailable: (reason: string) => void;
  scheduleTimeout: (callback: () => void, delay: number) => () => void;
  scheduleInterval: (callback: () => void, delay: number) => () => void;
};

export type DesktopUpdater = {
  configure: () => void;
  dispose: () => void;
  getState: () => DesktopUpdateState;
  check: (manual?: boolean) => UpdateActionResponse;
  restart: () => UpdateActionResponse;
};

function disabledReason(runtime: DesktopUpdaterRuntime) {
  if (!runtime.isPackaged) {
    return "Update checks run only in an installed HCP Crosswalk build.";
  }
  if (runtime.platform === "darwin") {
    return "Automatic macOS updates will be enabled after Developer ID signing and notarization are configured.";
  }
  if (runtime.platform !== "win32") {
    return `Automatic updates are not supported on ${runtime.platform}.`;
  }
  return undefined;
}

function updaterErrorMessage(value: unknown) {
  if (value instanceof Error) return value.message;
  return typeof value === "string"
    ? value
    : "HCP Crosswalk could not check for updates.";
}

function previewReleaseName(currentVersion: string) {
  const match = currentVersion.match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!match) return "HCP Crosswalk next release preview";

  const [, major, minor, patch] = match;
  return `HCP Crosswalk v${major}.${minor}.${Number(patch) + 1} preview`;
}

function downloadedRelease(
  args: unknown[],
): Pick<DesktopUpdateState, "releaseName" | "releaseNotes"> {
  const releaseNotes = typeof args[1] === "string" ? args[1] : undefined;
  const releaseName = typeof args[2] === "string" ? args[2] : undefined;
  return { releaseName, releaseNotes };
}

export function createDesktopUpdater(
  runtime: DesktopUpdaterRuntime,
): DesktopUpdater {
  let state: DesktopUpdateState = {
    status: "disabled",
    currentVersion: runtime.currentVersion,
  };
  let configured = false;
  let manualCheckPending = false;
  const cleanups: Array<() => void> = [];

  const setState = (
    next:
      | DesktopUpdateState
      | ((current: DesktopUpdateState) => DesktopUpdateState),
  ) => {
    state = typeof next === "function" ? next(state) : next;
    runtime.broadcast({ ...state });
  };

  const check = (manual = false): UpdateActionResponse => {
    if (
      !configured ||
      state.status === "checking" ||
      state.status === "downloading" ||
      state.status === "downloaded"
    ) {
      if (!configured && manual && state.disabledReason) {
        runtime.showUnavailable(state.disabledReason);
      }
      return { accepted: false, state: { ...state } };
    }

    manualCheckPending ||= manual;
    setState((current) => ({
      status: "checking",
      currentVersion: current.currentVersion,
      lastCheckedAt: current.lastCheckedAt,
    }));
    try {
      runtime.checkForUpdates();
      return { accepted: true, state: { ...state } };
    } catch (error) {
      manualCheckPending = false;
      setState((current) => ({
        status: "error",
        currentVersion: current.currentVersion,
        lastCheckedAt: new Date().toISOString(),
        error: updaterErrorMessage(error),
      }));
      return { accepted: true, state: { ...state } };
    }
  };

  const configure = () => {
    if (configured) return;
    if (runtime.previewUpdate) {
      configured = true;
      setState({
        status: "downloading",
        currentVersion: runtime.currentVersion,
        releaseName: "HCP Crosswalk update preview",
      });
      cleanups.push(
        runtime.scheduleTimeout(() => {
          setState({
            status: "downloaded",
            currentVersion: runtime.currentVersion,
            releaseName: previewReleaseName(runtime.currentVersion),
            releaseNotes:
              "Development-only preview of the stable update experience.",
          });
        }, 2_500),
      );
      return;
    }

    const reason = disabledReason(runtime);
    if (reason) {
      setState({
        status: "disabled",
        currentVersion: runtime.currentVersion,
        disabledReason: reason,
      });
      return;
    }

    configured = true;
    runtime.setFeedUrl(
      `https://update.electronjs.org/KevinVandy/hcp-crosswalk/${runtime.platform}-${runtime.architecture}/${runtime.currentVersion}`,
    );
    setState({
      status: "idle",
      currentVersion: runtime.currentVersion,
    });

    cleanups.push(
      runtime.on("checking-for-update", () => {
        setState((current) => ({
          status: "checking",
          currentVersion: current.currentVersion,
          lastCheckedAt: current.lastCheckedAt,
        }));
      }),
      runtime.on("update-available", () => {
        setState((current) => ({
          status: "downloading",
          currentVersion: current.currentVersion,
          lastCheckedAt: new Date().toISOString(),
        }));
      }),
      runtime.on("update-not-available", () => {
        const wasManual = manualCheckPending;
        manualCheckPending = false;
        setState((current) => ({
          status: "idle",
          currentVersion: current.currentVersion,
          lastCheckedAt: new Date().toISOString(),
        }));
        if (wasManual) runtime.showUpToDate(runtime.currentVersion);
      }),
      runtime.on("update-downloaded", (...args) => {
        manualCheckPending = false;
        setState((current) => ({
          status: "downloaded",
          currentVersion: current.currentVersion,
          lastCheckedAt: new Date().toISOString(),
          ...downloadedRelease(args),
        }));
      }),
      runtime.on("error", (error) => {
        manualCheckPending = false;
        setState((current) => ({
          status: "error",
          currentVersion: current.currentVersion,
          lastCheckedAt: new Date().toISOString(),
          error: updaterErrorMessage(error),
        }));
      }),
    );

    cleanups.push(
      runtime.scheduleTimeout(
        () => void check(),
        runtime.isSquirrelFirstRun
          ? UPDATE_FIRST_RUN_DELAY_MS
          : UPDATE_STARTUP_DELAY_MS,
      ),
      runtime.scheduleInterval(() => void check(), UPDATE_INTERVAL_MS),
    );
  };

  const restart = (): UpdateActionResponse => {
    if (!configured || state.status !== "downloaded") {
      return { accepted: false, state: { ...state } };
    }
    runtime.quitAndInstall();
    return { accepted: true, state: { ...state } };
  };

  return {
    configure,
    dispose: () => {
      cleanups.splice(0).forEach((cleanup) => cleanup());
      configured = false;
    },
    getState: () => ({ ...state }),
    check,
    restart,
  };
}
