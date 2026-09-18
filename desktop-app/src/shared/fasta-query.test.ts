import { describe, expect, it } from "vitest";

import {
  fastaBooleanQueryMatches,
  parseFastaBooleanQuery,
} from "./fasta-query";

describe("FASTA Boolean query syntax", () => {
  it("supports quoted phrases and case-insensitive OR", () => {
    const query = parseFastaBooleanQuery(
      'G3IA12 or "transforming growth factor"',
    );
    expect(query.groups).toEqual([
      [{ value: "g3ia12", quoted: false }],
      [{ value: "transforming growth factor", quoted: true }],
    ]);
    expect(fastaBooleanQueryMatches(query, ["sp|G3IA12|ENTRY"])).toBe(true);
    expect(
      fastaBooleanQueryMatches(query, ["Transforming growth factor beta-2"]),
    ).toBe(true);
  });

  it("applies AND before OR and treats adjacent terms as AND", () => {
    const explicit = parseFastaBooleanQuery("alpha OR beta AND gamma");
    const implicit = parseFastaBooleanQuery("beta gamma");
    expect(fastaBooleanQueryMatches(explicit, ["alpha protein"])).toBe(true);
    expect(fastaBooleanQueryMatches(explicit, ["beta gamma protein"])).toBe(
      true,
    );
    expect(fastaBooleanQueryMatches(explicit, ["beta protein"])).toBe(false);
    expect(fastaBooleanQueryMatches(implicit, ["beta gamma protein"])).toBe(
      true,
    );
  });

  it("uses quote boundaries to distinguish exact phrases from suffixes", () => {
    const query = parseFastaBooleanQuery('"transforming growth factor beta"');
    expect(
      fastaBooleanQueryMatches(query, ["Transforming growth factor beta"]),
    ).toBe(true);
    expect(
      fastaBooleanQueryMatches(query, ["Transforming growth factor beta-2"]),
    ).toBe(false);
  });

  it("retains newline, comma, and semicolon OR lists", () => {
    const query = parseFastaBooleanQuery("ONE\nTWO, THREE; FOUR");
    expect(query.groups).toHaveLength(4);
    expect(fastaBooleanQueryMatches(query, ["THREE"])).toBe(true);
  });

  it("reports malformed quotes and operators", () => {
    expect(() => parseFastaBooleanQuery('alpha or "beta')).toThrow(
      /closing quote/,
    );
    expect(() => parseFastaBooleanQuery("alpha and or beta")).toThrow(
      /AND cannot be followed by OR/,
    );
    expect(() => parseFastaBooleanQuery("alpha and")).toThrow(
      /must be followed/,
    );
    expect(() => parseFastaBooleanQuery("or alpha")).toThrow(
      /OR cannot appear at the beginning/,
    );
    expect(() => parseFastaBooleanQuery("alpha or")).toThrow(
      /must be followed/,
    );
  });
});
