import type { CandidateBasis, ProteinGroup } from "../shared/domain";

export type CandidatePair = {
  key: string;
  oldProtein: ProteinGroup;
  newProtein: ProteinGroup;
  basis: Set<CandidateBasis>;
};

export function pairKey(oldProteinId: string, newProteinId: string) {
  return `${oldProteinId}\u0000${newProteinId}`;
}

export function buildSharedPeptidePairs(
  oldProteins: ProteinGroup[],
  newProteins: ProteinGroup[],
): Map<string, CandidatePair> {
  const oldByPeptide = new Map<string, ProteinGroup[]>();
  const newByPeptide = new Map<string, ProteinGroup[]>();
  const index = (
    proteins: ProteinGroup[],
    target: Map<string, ProteinGroup[]>,
  ) => {
    for (const protein of proteins) {
      for (const sequence of new Set(
        protein.peptides.map((peptide) => peptide.sequence),
      )) {
        const entries = target.get(sequence);
        if (entries) entries.push(protein);
        else target.set(sequence, [protein]);
      }
    }
  };
  index(oldProteins, oldByPeptide);
  index(newProteins, newByPeptide);

  const pairs = new Map<string, CandidatePair>();
  for (const [sequence, oldOwners] of oldByPeptide) {
    const newOwners = newByPeptide.get(sequence);
    if (!newOwners) continue;
    for (const oldProtein of oldOwners) {
      for (const newProtein of newOwners) {
        const key = pairKey(oldProtein.id, newProtein.id);
        const current = pairs.get(key);
        if (current) current.basis.add("shared-peptide");
        else {
          pairs.set(key, {
            key,
            oldProtein,
            newProtein,
            basis: new Set(["shared-peptide"]),
          });
        }
      }
    }
  }
  return pairs;
}
