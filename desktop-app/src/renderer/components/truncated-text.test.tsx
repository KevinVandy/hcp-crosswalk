// @vitest-environment jsdom

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { TruncatedText } from "@/components/truncated-text";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("enables the full-text tooltip only when the rendered text overflows", () => {
  const resizeCallbacks: ResizeObserverCallback[] = [];
  class ResizeObserverStub {
    constructor(callback: ResizeObserverCallback) {
      resizeCallbacks.push(callback);
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);

  render(<TruncatedText text="A complete protein description" />);
  const text = screen.getByText("A complete protein description");
  Object.defineProperties(text, {
    clientWidth: { configurable: true, value: 100 },
    scrollWidth: { configurable: true, value: 240 },
  });

  act(() => {
    resizeCallbacks[0]?.([], {} as ResizeObserver);
  });

  expect(text.dataset.truncated).toBe("true");
});
