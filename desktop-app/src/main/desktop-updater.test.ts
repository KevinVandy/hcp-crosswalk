import { describe, expect, it, vi } from "vitest";

import {
  createDesktopUpdater,
  type DesktopUpdaterRuntime,
} from "./desktop-updater";

function createRuntime(
  overrides: Partial<DesktopUpdaterRuntime> = {},
): DesktopUpdaterRuntime & {
  emit: (event: string, ...args: unknown[]) => void;
} {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const runtime = {
    currentVersion: "0.1.4",
    platform: "win32" as const,
    architecture: "x64",
    isPackaged: true,
    isSquirrelFirstRun: false,
    setFeedUrl: vi.fn(),
    checkForUpdates: vi.fn(),
    quitAndInstall: vi.fn(),
    on: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
      const eventListeners = listeners.get(event) ?? new Set();
      eventListeners.add(listener);
      listeners.set(event, eventListeners);
      return () => eventListeners.delete(listener);
    }),
    broadcast: vi.fn(),
    showUpToDate: vi.fn(),
    showUnavailable: vi.fn(),
    scheduleTimeout: vi.fn(() => vi.fn()),
    scheduleInterval: vi.fn(() => vi.fn()),
    emit: (event: string, ...args: unknown[]) => {
      listeners.get(event)?.forEach((listener) => listener(...args));
    },
    ...overrides,
  };
  return runtime;
}

describe("desktop updater", () => {
  it("configures the stable Windows feed and installs a downloaded release", () => {
    const runtime = createRuntime();
    const updater = createDesktopUpdater(runtime);

    updater.configure();

    expect(runtime.setFeedUrl).toHaveBeenCalledWith(
      "https://update.electronjs.org/KevinVandy/hcp-crosswalk/win32-x64/0.1.4",
    );
    expect(updater.getState().status).toBe("idle");

    runtime.emit("update-available");
    expect(updater.getState().status).toBe("downloading");

    runtime.emit("update-downloaded", {}, "Release notes", "v0.1.5");
    expect(updater.getState()).toMatchObject({
      status: "downloaded",
      releaseName: "v0.1.5",
      releaseNotes: "Release notes",
    });

    expect(updater.restart().accepted).toBe(true);
    expect(runtime.quitAndInstall).toHaveBeenCalledOnce();
  });

  it("reports a completed manual check when no release is newer", () => {
    const runtime = createRuntime();
    const updater = createDesktopUpdater(runtime);
    updater.configure();

    expect(updater.check(true).accepted).toBe(true);
    expect(runtime.checkForUpdates).toHaveBeenCalledOnce();

    runtime.emit("update-not-available");
    expect(runtime.showUpToDate).toHaveBeenCalledWith("0.1.4");
    expect(updater.getState().status).toBe("idle");
  });

  it("keeps macOS installation disabled until production signing is enabled", () => {
    const runtime = createRuntime({ platform: "darwin" });
    const updater = createDesktopUpdater(runtime);
    updater.configure();

    expect(updater.getState()).toMatchObject({
      status: "disabled",
      disabledReason: expect.stringContaining("Developer ID signing"),
    });
    expect(runtime.setFeedUrl).not.toHaveBeenCalled();

    expect(updater.check(true).accepted).toBe(false);
    expect(runtime.showUnavailable).toHaveBeenCalledWith(
      expect.stringContaining("Developer ID signing"),
    );
  });

  it("previews downloading and downloaded states without configuring a feed", () => {
    let finishDownload: (() => void) | undefined;
    const runtime = createRuntime({
      platform: "darwin",
      isPackaged: false,
      previewUpdate: true,
      scheduleTimeout: vi.fn((callback) => {
        finishDownload = callback;
        return vi.fn();
      }),
    });
    const updater = createDesktopUpdater(runtime);

    updater.configure();

    expect(updater.getState()).toMatchObject({
      status: "downloading",
      releaseName: "HCP Crosswalk update preview",
    });
    expect(runtime.setFeedUrl).not.toHaveBeenCalled();

    finishDownload?.();
    expect(updater.getState()).toMatchObject({
      status: "downloaded",
      releaseName: "HCP Crosswalk v0.1.5 preview",
    });

    expect(updater.restart().accepted).toBe(true);
    expect(runtime.quitAndInstall).toHaveBeenCalledOnce();
  });
});
