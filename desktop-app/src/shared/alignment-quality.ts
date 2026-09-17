import type { AlignmentRescueStatistics, PairMetrics } from "./domain";

export type AlignmentQualityWarning = {
  code:
    | "identity-divergence"
    | "gap-heavy-complete-alignment"
    | "shared-peptide-coordinate-loss";
  title: string;
  message: string;
};

export function summarizeAlignmentStrings(
  oldAligned: string,
  newAligned: string,
  oldLength: number,
  newLength: number,
): Omit<AlignmentRescueStatistics, "sharedPeptidesAligned"> {
  const length = Math.max(oldAligned.length, newAligned.length);
  let alignedResidues = 0;
  let exactResidues = 0;
  let gaps = 0;
  let pairedOldResidues = 0;
  let pairedNewResidues = 0;
  for (let index = 0; index < length; index += 1) {
    const oldResidue = oldAligned[index] ?? "-";
    const newResidue = newAligned[index] ?? "-";
    if (oldResidue === "-" || newResidue === "-") gaps += 1;
    else {
      alignedResidues += 1;
      pairedOldResidues += 1;
      pairedNewResidues += 1;
      if (oldResidue === newResidue) exactResidues += 1;
    }
  }
  return {
    identity: alignedResidues ? (exactResidues / alignedResidues) * 100 : 0,
    alignedResidues,
    exactResidues,
    gaps,
    oldCoverage: oldLength ? (pairedOldResidues / oldLength) * 100 : 0,
    newCoverage: newLength ? (pairedNewResidues / newLength) * 100 : 0,
  };
}

export function alignmentQualityWarnings(
  rawMetrics: PairMetrics | undefined,
  complete: AlignmentRescueStatistics,
  expectedSharedPeptides: number,
): AlignmentQualityWarning[] {
  const warnings: AlignmentQualityWarning[] = [];
  if (rawMetrics && rawMetrics.identity - complete.identity >= 20) {
    warnings.push({
      code: "identity-divergence",
      title: "BLAST and complete-display identity differ substantially",
      message: `Identity decreases from ${rawMetrics.identity.toFixed(1)}% within the selected BLAST HSPs to ${complete.identity.toFixed(1)}% across residue pairs in the complete refined display. Inspect anchor placement and intervening regions before saving this result as preferred.`,
    });
  }
  const displayedColumns = complete.alignedResidues + complete.gaps;
  const gapPercent = displayedColumns
    ? (complete.gaps / displayedColumns) * 100
    : 0;
  if (complete.gaps >= 25 && gapPercent >= 35) {
    warnings.push({
      code: "gap-heavy-complete-alignment",
      title: "Gap-heavy complete alignment",
      message: `${complete.gaps.toLocaleString()} displayed columns (${gapPercent.toFixed(1)}%) contain a gap on one side. This can be appropriate for extensions or truncations, but large internal gap blocks should be inspected.`,
    });
  }
  if (
    expectedSharedPeptides > 0 &&
    complete.sharedPeptidesAligned < expectedSharedPeptides
  ) {
    warnings.push({
      code: "shared-peptide-coordinate-loss",
      title: "Not all shared peptides align at their recorded coordinates",
      message: `${complete.sharedPeptidesAligned} of ${expectedSharedPeptides} shared detected peptide sequence${expectedSharedPeptides === 1 ? "" : "s"} align at the recorded Old/New positions. Repeated peptide locations can require manual inspection.`,
    });
  }
  return warnings;
}
