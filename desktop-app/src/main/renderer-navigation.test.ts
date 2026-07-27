import { describe, expect, it } from "vitest";

import { isTrustedRendererNavigation } from "./renderer-navigation";

describe("isTrustedRendererNavigation", () => {
  it("allows a Vite renderer to reload or navigate within its own origin", () => {
    expect(
      isTrustedRendererNavigation(
        "http://localhost:5173/",
        "http://localhost:5173/",
      ),
    ).toBe(true);
    expect(
      isTrustedRendererNavigation(
        "http://localhost:5173/",
        "http://localhost:5173/comparisons/123",
      ),
    ).toBe(true);
  });

  it("blocks another origin or development server port", () => {
    expect(
      isTrustedRendererNavigation(
        "http://localhost:5173/",
        "https://example.com/",
      ),
    ).toBe(false);
    expect(
      isTrustedRendererNavigation(
        "http://localhost:5173/",
        "http://localhost:5174/",
      ),
    ).toBe(false);
  });

  it("only allows a packaged renderer to reload its current file", () => {
    expect(
      isTrustedRendererNavigation(
        "file:///Applications/HCP%20Crosswalk/renderer/index.html",
        "file:///Applications/HCP%20Crosswalk/renderer/index.html",
      ),
    ).toBe(true);
    expect(
      isTrustedRendererNavigation(
        "file:///Applications/HCP%20Crosswalk/renderer/index.html",
        "file:///Users/example/other.html",
      ),
    ).toBe(false);
  });

  it("rejects malformed URLs", () => {
    expect(
      isTrustedRendererNavigation("http://localhost:5173/", "not a URL"),
    ).toBe(false);
  });
});
