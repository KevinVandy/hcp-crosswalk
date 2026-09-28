// @vitest-environment jsdom

import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import { TheoreticalDigestPanel } from "./theoretical-digest-panel";

afterEach(() => cleanup());

it("generates, filters, sorts, and copies a simplified theoretical digest", async () => {
  const writeText = vi.fn(async (_value: string) => undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
  render(
    <TheoreticalDigestPanel
      left={{
        accession: "LEFT",
        label: "Database A",
        sequence: "PEPTIDEKAPEPTIDEKLEFTK",
        detectedPeptides: ["PEPTIDEK"],
      }}
      right={{
        accession: "RIGHT",
        label: "Database B",
        sequence: "PEPTIDEKNOVELK",
      }}
    />,
  );

  expect(
    (
      screen.getByLabelText(
        "Minimum theoretical peptide length",
      ) as HTMLInputElement
    ).value,
  ).toBe("6");
  expect(
    (
      screen.getByLabelText(
        "Maximum theoretical peptide length",
      ) as HTMLInputElement
    ).value,
  ).toBe("30");
  fireEvent.click(screen.getByRole("button", { name: "Generate digest" }));

  expect(screen.getByText("PEPTIDEK")).toBeTruthy();
  expect(screen.getByText("APEPTIDEK")).toBeTruthy();
  expect(screen.getByText("NOVELK")).toBeTruthy();
  expect(screen.getByText(/except before P/)).toBeTruthy();
  expect(
    screen.getByRole("button", {
      name: "Sort Monoisotopic neutral mass (Da) ascending",
    }),
  ).toBeTruthy();

  fireEvent.change(
    screen.getByLabelText("Theoretical peptide sequence filter"),
    { target: { value: "PEPTIDEK" } },
  );
  expect(
    screen.getByText(/Showing 2 of 3 distinct peptide sequences/),
  ).toBeTruthy();
  fireEvent.click(
    screen.getByRole("button", { name: "Copy visible table for Excel" }),
  );
  await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
  const copied = writeText.mock.calls[0]![0];
  expect(copied).toContain("Monoisotopic Neutral Mass (Da)");
  expect(copied).toContain("Detected in Database A");
  expect(copied).toContain("Shared\tPEPTIDEK");
  expect(copied).toContain("PEPTIDEK\t8\t927.45493");
  expect(copied).toContain("Yes\tNo");
  expect(copied).toContain("Database A only\tAPEPTIDEK");
  expect(copied).not.toContain("NOVELK");
  expect(copied).toContain("After K/R, except before P");
});
