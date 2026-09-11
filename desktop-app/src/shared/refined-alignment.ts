import type { BlastHsp, ComparisonRow } from "./domain";

export type RefinedAnchor = {
  kind: "blast-hsp" | "shared-peptide";
  label: string;
  oldStart: number;
  oldEnd: number;
  newStart: number;
  newEnd: number;
};

export type RefinedAlignment = {
  oldAligned: string;
  newAligned: string;
  matchLine: string;
  anchors: RefinedAnchor[];
  warnings: string[];
};

const alphabet = "ARNDCQEGHILKMFPSTWYVBZX*";
const blosumRows = [
  "4 -1 -2 -2 0 -1 -1 0 -2 -1 -1 -1 -1 -2 -1 1 0 -3 -2 0 -2 -1 0 -4",
  "-1 5 0 -2 -3 1 0 -2 0 -3 -2 2 -1 -3 -2 -1 -1 -3 -2 -3 -1 0 -1 -4",
  "-2 0 6 1 -3 0 0 0 1 -3 -3 0 -2 -3 -2 1 0 -4 -2 -3 3 0 -1 -4",
  "-2 -2 1 6 -3 0 2 -1 -1 -3 -4 -1 -3 -3 -1 0 -1 -4 -3 -3 4 1 -1 -4",
  "0 -3 -3 -3 9 -3 -4 -3 -3 -1 -1 -3 -1 -2 -3 -1 -1 -2 -2 -1 -3 -3 -2 -4",
  "-1 1 0 0 -3 5 2 -2 0 -3 -2 1 0 -3 -1 0 -1 -2 -1 -2 0 3 -1 -4",
  "-1 0 0 2 -4 2 5 -2 0 -3 -3 1 -2 -3 -1 0 -1 -3 -2 -2 1 4 -1 -4",
  "0 -2 0 -1 -3 -2 -2 6 -2 -4 -4 -2 -3 -3 -2 0 -2 -2 -3 -3 -1 -2 -1 -4",
  "-2 0 1 -1 -3 0 0 -2 8 -3 -3 -1 -2 -1 -2 -1 -2 -2 2 -3 0 0 -1 -4",
  "-1 -3 -3 -3 -1 -3 -3 -4 -3 4 2 -3 1 0 -3 -2 -1 -3 -1 3 -3 -3 -1 -4",
  "-1 -2 -3 -4 -1 -2 -3 -4 -3 2 4 -2 2 0 -3 -2 -1 -2 -1 1 -4 -3 -1 -4",
  "-1 2 0 -1 -3 1 1 -2 -1 -3 -2 5 -1 -3 -1 0 -1 -3 -2 -2 0 1 -1 -4",
  "-1 -1 -2 -3 -1 0 -2 -3 -2 1 2 -1 5 0 -2 -1 -1 -1 -1 1 -3 -1 -1 -4",
  "-2 -3 -3 -3 -2 -3 -3 -3 -1 0 0 -3 0 6 -4 -2 -2 1 3 -1 -3 -3 -1 -4",
  "-1 -2 -2 -1 -3 -1 -1 -2 -2 -3 -3 -1 -2 -4 7 -1 -1 -4 -3 -2 -2 -1 -2 -4",
  "1 -1 1 0 -1 0 0 0 -1 -2 -2 0 -1 -2 -1 4 1 -3 -2 -2 0 0 0 -4",
  "0 -1 0 -1 -1 -1 -1 -2 -2 -1 -1 -1 -1 -2 -1 1 5 -2 -2 0 -1 -1 0 -4",
  "-3 -3 -4 -4 -2 -2 -3 -2 -2 -3 -2 -3 -1 1 -4 -3 -2 11 2 -3 -4 -3 -2 -4",
  "-2 -2 -2 -3 -2 -1 -2 -3 2 -1 -1 -2 -1 3 -3 -2 -2 2 7 -1 -3 -2 -1 -4",
  "0 -3 -3 -3 -1 -2 -2 -3 -3 3 1 -2 1 -1 -2 -2 0 -3 -1 4 -3 -2 -1 -4",
  "-2 -1 3 4 -3 0 1 -1 0 -3 -4 0 -3 -3 -2 0 -1 -4 -3 -3 4 1 -1 -4",
  "-1 0 0 1 -3 3 4 -2 0 -3 -3 1 -1 -3 -1 0 -1 -3 -2 -2 1 4 -1 -4",
  "0 -1 -1 -1 -2 -1 -1 -1 -1 -1 -1 -1 -1 -1 -2 0 0 -2 -1 -1 -1 -1 -1 -4",
  "-4 -4 -4 -4 -4 -4 -4 -4 -4 -4 -4 -4 -4 -4 -4 -4 -4 -4 -4 -4 -4 -4 -4 1",
].map((row) => row.split(" ").map(Number));

function substitution(left: string, right: string) {
  const unknownIndex = alphabet.indexOf("X");
  const leftIndex =
    alphabet.indexOf(left) < 0 ? unknownIndex : alphabet.indexOf(left);
  const rightIndex =
    alphabet.indexOf(right) < 0 ? unknownIndex : alphabet.indexOf(right);
  return blosumRows[leftIndex]?.[rightIndex] ?? -4;
}

function choose(values: number[]) {
  let index = 0;
  for (let cursor = 1; cursor < values.length; cursor += 1) {
    if (values[cursor] > values[index]) index = cursor;
  }
  return index;
}

function gotoh(
  oldSequence: string,
  newSequence: string,
  terminal: boolean,
): { oldAligned: string; newAligned: string; warning?: string } {
  if (!oldSequence) {
    return {
      oldAligned: "-".repeat(newSequence.length),
      newAligned: newSequence,
    };
  }
  if (!newSequence) {
    return {
      oldAligned: oldSequence,
      newAligned: "-".repeat(oldSequence.length),
    };
  }
  if (
    oldSequence.length > 2_000 ||
    newSequence.length > 2_000 ||
    oldSequence.length * newSequence.length > 2_000_000
  ) {
    return {
      oldAligned: oldSequence + "-".repeat(newSequence.length),
      newAligned: "-".repeat(oldSequence.length) + newSequence,
      warning: `A ${oldSequence.length} × ${newSequence.length} residue segment exceeded the deterministic refinement limit and is shown as explicitly unaligned.`,
    };
  }

  const columns = newSequence.length + 1;
  const cells = (oldSequence.length + 1) * columns;
  const negative = -1e15;
  const match = new Float64Array(cells).fill(negative);
  const deleteNew = new Float64Array(cells).fill(negative);
  const deleteOld = new Float64Array(cells).fill(negative);
  const traceMatch = new Uint8Array(cells);
  const traceDeleteNew = new Uint8Array(cells);
  const traceDeleteOld = new Uint8Array(cells);
  const gapOpen = terminal ? 0 : 10;
  const gapExtend = terminal ? 0 : 0.5;
  match[0] = 0;
  for (let oldIndex = 1; oldIndex <= oldSequence.length; oldIndex += 1) {
    const cell = oldIndex * columns;
    deleteNew[cell] = -(gapOpen + (oldIndex - 1) * gapExtend);
    traceDeleteNew[cell] = oldIndex === 1 ? 0 : 1;
  }
  for (let newIndex = 1; newIndex <= newSequence.length; newIndex += 1) {
    deleteOld[newIndex] = -(gapOpen + (newIndex - 1) * gapExtend);
    traceDeleteOld[newIndex] = newIndex === 1 ? 0 : 2;
  }

  for (let oldIndex = 1; oldIndex <= oldSequence.length; oldIndex += 1) {
    for (let newIndex = 1; newIndex <= newSequence.length; newIndex += 1) {
      const cell = oldIndex * columns + newIndex;
      const diagonal = cell - columns - 1;
      const matchOptions = [
        match[diagonal],
        deleteNew[diagonal],
        deleteOld[diagonal],
      ];
      const matchState = choose(matchOptions);
      match[cell] =
        matchOptions[matchState] +
        substitution(oldSequence[oldIndex - 1], newSequence[newIndex - 1]);
      traceMatch[cell] = matchState;

      const above = cell - columns;
      const deleteNewOptions = [
        match[above] - gapOpen,
        deleteNew[above] - gapExtend,
        deleteOld[above] - gapOpen,
      ];
      const deleteNewState = choose(deleteNewOptions);
      deleteNew[cell] = deleteNewOptions[deleteNewState];
      traceDeleteNew[cell] = deleteNewState;

      const left = cell - 1;
      const deleteOldOptions = [
        match[left] - gapOpen,
        deleteNew[left] - gapOpen,
        deleteOld[left] - gapExtend,
      ];
      const deleteOldState = choose(deleteOldOptions);
      deleteOld[cell] = deleteOldOptions[deleteOldState];
      traceDeleteOld[cell] = deleteOldState;
    }
  }

  let oldIndex = oldSequence.length;
  let newIndex = newSequence.length;
  let state = choose([
    match[oldIndex * columns + newIndex],
    deleteNew[oldIndex * columns + newIndex],
    deleteOld[oldIndex * columns + newIndex],
  ]);
  const oldAligned: string[] = [];
  const newAligned: string[] = [];
  while (oldIndex > 0 || newIndex > 0) {
    const cell = oldIndex * columns + newIndex;
    if (state === 0 && oldIndex > 0 && newIndex > 0) {
      oldAligned.push(oldSequence[--oldIndex]);
      newAligned.push(newSequence[--newIndex]);
      state = traceMatch[cell];
    } else if ((state === 1 && oldIndex > 0) || newIndex === 0) {
      oldAligned.push(oldSequence[--oldIndex]);
      newAligned.push("-");
      state = traceDeleteNew[cell];
    } else {
      oldAligned.push("-");
      newAligned.push(newSequence[--newIndex]);
      state = traceDeleteOld[cell];
    }
  }
  return {
    oldAligned: oldAligned.reverse().join(""),
    newAligned: newAligned.reverse().join(""),
  };
}

type AnchorBlock = RefinedAnchor & {
  oldAligned: string;
  newAligned: string;
  priority: number;
};

function selectedHspAnchors(row: ComparisonRow): AnchorBlock[] {
  return (row.metrics?.hsps ?? [])
    .filter((hsp) => hsp.selected)
    .map((hsp: BlastHsp) => ({
      kind: "blast-hsp" as const,
      label: `BLAST HSP ${hsp.oldStart}–${hsp.oldEnd} / ${hsp.newStart}–${hsp.newEnd}`,
      oldStart: hsp.oldStart,
      oldEnd: hsp.oldEnd,
      newStart: hsp.newStart,
      newEnd: hsp.newEnd,
      oldAligned: hsp.oldAligned,
      newAligned: hsp.newAligned,
      priority: 2,
    }))
    .sort(
      (left, right) =>
        left.oldStart - right.oldStart || left.newStart - right.newStart,
    );
}

function peptideAnchors(row: ComparisonRow): AnchorBlock[] {
  if (!row.oldProtein || !row.newProtein) return [];
  const anchors: AnchorBlock[] = [];
  for (const sequence of row.peptideMetrics.sharedSequences) {
    const oldPositions = [
      ...new Set(
        row.oldProtein.peptides
          .filter((peptide) => peptide.sequence === sequence)
          .map((peptide) => `${peptide.start}:${peptide.end}`),
      ),
    ];
    const newPositions = [
      ...new Set(
        row.newProtein.peptides
          .filter((peptide) => peptide.sequence === sequence)
          .map((peptide) => `${peptide.start}:${peptide.end}`),
      ),
    ];
    if (oldPositions.length !== 1 || newPositions.length !== 1) continue;
    const [oldStart, oldEnd] = oldPositions[0].split(":").map(Number);
    const [newStart, newEnd] = newPositions[0].split(":").map(Number);
    anchors.push({
      kind: "shared-peptide",
      label: `Shared detected peptide ${sequence}`,
      oldStart,
      oldEnd,
      newStart,
      newEnd,
      oldAligned: sequence,
      newAligned: sequence,
      priority: 1,
    });
  }
  return anchors;
}

function fitsBetween(
  anchor: AnchorBlock,
  previous: AnchorBlock | undefined,
  next: AnchorBlock | undefined,
) {
  return (
    (!previous ||
      (previous.oldEnd < anchor.oldStart &&
        previous.newEnd < anchor.newStart)) &&
    (!next || (anchor.oldEnd < next.oldStart && anchor.newEnd < next.newStart))
  );
}

function buildAnchors(row: ComparisonRow) {
  const hsps = selectedHspAnchors(row);
  const anchors = [...hsps];
  for (const peptide of peptideAnchors(row).sort(
    (left, right) => left.oldStart - right.oldStart,
  )) {
    const insertion = anchors.findIndex(
      (anchor) => anchor.oldStart > peptide.oldStart,
    );
    const index = insertion < 0 ? anchors.length : insertion;
    if (fitsBetween(peptide, anchors[index - 1], anchors[index])) {
      anchors.splice(index, 0, peptide);
    }
  }
  return anchors;
}

function alignWithAnchors(
  row: ComparisonRow,
  anchors: AnchorBlock[],
): RefinedAlignment {
  const oldSequence = row.oldProtein?.sequence ?? "";
  const newSequence = row.newProtein?.sequence ?? "";
  const oldParts: string[] = [];
  const newParts: string[] = [];
  const warnings: string[] = [];
  let oldCursor = 0;
  let newCursor = 0;

  for (const anchor of anchors) {
    const between = gotoh(
      oldSequence.slice(oldCursor, anchor.oldStart - 1),
      newSequence.slice(newCursor, anchor.newStart - 1),
      oldCursor === 0 && newCursor === 0,
    );
    oldParts.push(between.oldAligned, anchor.oldAligned);
    newParts.push(between.newAligned, anchor.newAligned);
    if (between.warning) warnings.push(between.warning);
    oldCursor = anchor.oldEnd;
    newCursor = anchor.newEnd;
  }
  const suffix = gotoh(
    oldSequence.slice(oldCursor),
    newSequence.slice(newCursor),
    true,
  );
  oldParts.push(suffix.oldAligned);
  newParts.push(suffix.newAligned);
  if (suffix.warning) warnings.push(suffix.warning);

  const oldAligned = oldParts.join("");
  const newAligned = newParts.join("");
  return {
    oldAligned,
    newAligned,
    matchLine: [...oldAligned]
      .map((residue, index) =>
        residue !== "-" && residue === newAligned[index] ? "|" : " ",
      )
      .join(""),
    anchors: anchors.map(
      ({
        priority: _priority,
        oldAligned: _old,
        newAligned: _new,
        ...anchor
      }) => anchor,
    ),
    warnings,
  };
}

export function buildRefinedAlignment(row: ComparisonRow): RefinedAlignment {
  return alignWithAnchors(row, buildAnchors(row));
}

export function buildPeptideAnchoredAlignment(
  row: ComparisonRow,
): RefinedAlignment {
  const anchors: AnchorBlock[] = [];
  for (const anchor of peptideAnchors(row).sort(
    (left, right) =>
      left.oldStart - right.oldStart || left.newStart - right.newStart,
  )) {
    if (fitsBetween(anchor, anchors.at(-1), undefined)) anchors.push(anchor);
  }
  return alignWithAnchors(row, anchors);
}

export function buildFullLengthBlastAlignment(
  oldSequence: string,
  newSequence: string,
  hsps: BlastHsp[],
): RefinedAlignment {
  const row = {
    oldProtein: { sequence: oldSequence },
    newProtein: { sequence: newSequence },
    metrics: {
      hsps: hsps.map((hsp) => ({ ...hsp, selected: true })),
    },
    peptideMetrics: { sharedSequences: [] },
  } as unknown as ComparisonRow;
  const anchors: AnchorBlock[] = [];
  for (const anchor of selectedHspAnchors(row)) {
    const oldResidues = anchor.oldAligned.replaceAll("-", "");
    const newResidues = anchor.newAligned.replaceAll("-", "");
    const exactCoordinates =
      oldResidues === oldSequence.slice(anchor.oldStart - 1, anchor.oldEnd) &&
      newResidues === newSequence.slice(anchor.newStart - 1, anchor.newEnd);
    if (!exactCoordinates || !fitsBetween(anchor, anchors.at(-1), undefined))
      continue;
    anchors.push(anchor);
  }
  const alignment = alignWithAnchors(row, anchors);
  if (
    alignment.oldAligned.replaceAll("-", "") === oldSequence &&
    alignment.newAligned.replaceAll("-", "") === newSequence
  ) {
    return alignment;
  }
  return alignWithAnchors(row, []);
}
