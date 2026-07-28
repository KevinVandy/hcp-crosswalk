// @vitest-environment jsdom

import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { DesktopApp } from "@/desktop-app";
import type { DesktopApi } from "@shared/ipc";

beforeAll(() => {
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
});

afterEach(() => cleanup());

it("toggles the comparisons sidebar from the title-bar menu button", () => {
  const removeListener = vi.fn();
  const api = {
    listComparisons: vi.fn(async () => []),
    diagnostics: vi.fn(async () => ({
      appVersion: "0.1.4",
      platform: "linux",
      architecture: "x64",
      dataDirectory: "/tmp/hcp-crosswalk",
      blast: {
        available: true,
        version: "test",
        message: "ready",
      },
    })),
    onNewComparison: vi.fn(() => removeListener),
    onAnalysisProgress: vi.fn(() => removeListener),
    getUpdateState: vi.fn(async () => ({
      status: "idle",
      currentVersion: "0.1.4",
    })),
    onUpdateState: vi.fn(() => removeListener),
  } as unknown as DesktopApi;
  Object.defineProperty(window, "hcpCrosswalk", {
    configurable: true,
    value: api,
  });

  render(<DesktopApp />);

  expect(screen.getByRole("complementary")).toBeTruthy();
  fireEvent.click(
    screen.getByRole("button", { name: "Hide comparisons sidebar" }),
  );
  expect(screen.queryByRole("complementary")).toBeNull();

  fireEvent.click(
    screen.getByRole("button", { name: "Show comparisons sidebar" }),
  );
  expect(screen.getByRole("complementary")).toBeTruthy();
});
