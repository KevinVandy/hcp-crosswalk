// @vitest-environment jsdom

import { afterEach, beforeEach, expect, it } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import { DisplaySettings } from "@/components/display-settings";

beforeEach(() => {
  window.localStorage.clear();
  delete document.documentElement.dataset.displayScale;
});

afterEach(() => cleanup());

it("applies and persists the selected interface size", async () => {
  const view = render(<DisplaySettings />);
  await waitFor(() =>
    expect(document.documentElement.dataset.displayScale).toBe("comfortable"),
  );

  fireEvent.click(screen.getByRole("button", { name: "Display settings" }));
  fireEvent.click(screen.getByRole("radio", { name: /Large/ }));
  expect(document.documentElement.dataset.displayScale).toBe("large");
  expect(window.localStorage.getItem("hcp-crosswalk-display-scale")).toBe(
    "large",
  );

  view.unmount();
  delete document.documentElement.dataset.displayScale;
  render(<DisplaySettings />);
  await waitFor(() =>
    expect(document.documentElement.dataset.displayScale).toBe("large"),
  );
});
