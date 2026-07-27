// @vitest-environment jsdom

import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import { DesktopUpdateButton } from "@/components/desktop-update-button";
import type { DesktopApi, DesktopUpdateState } from "@shared/ipc";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("appears for an update and restarts after the download completes", async () => {
  let updateListener: ((state: DesktopUpdateState) => void) | undefined;
  const restartToUpdate = vi.fn(async () => ({
    accepted: true,
    state: {
      status: "downloaded" as const,
      currentVersion: "0.1.4",
      releaseName: "v0.1.5",
    },
  }));
  const api = {
    getUpdateState: vi.fn(async () => ({
      status: "downloading" as const,
      currentVersion: "0.1.4",
    })),
    onUpdateState: vi.fn((listener: (state: DesktopUpdateState) => void) => {
      updateListener = listener;
      return vi.fn();
    }),
    restartToUpdate,
  } as unknown as DesktopApi;
  Object.defineProperty(window, "hcpCrosswalk", {
    configurable: true,
    value: api,
  });
  vi.stubGlobal(
    "confirm",
    vi.fn(() => true),
  );

  render(<DesktopUpdateButton />);

  expect(await screen.findByText("Downloading update")).toBeTruthy();

  updateListener?.({
    status: "downloaded",
    currentVersion: "0.1.4",
    releaseName: "v0.1.5",
  });

  const restartButton = await screen.findByRole("button", {
    name: "Restart to update",
  });
  fireEvent.click(restartButton);

  await waitFor(() => expect(restartToUpdate).toHaveBeenCalledOnce());
});
