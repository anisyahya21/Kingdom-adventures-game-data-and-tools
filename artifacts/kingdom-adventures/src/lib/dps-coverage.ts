export const axes = ["hp", "mp", "def", "dex", "atk", "spd", "lck"] as const;
type Tree = number | [number, number, Tree, Tree];
export type DpsCoverage = {
  version: 1;
  encounter: number;
  screened: number;
  references: number[][];
  train: number;
  test: number;
  p90?: number;
  mae?: number;
  baseline?: number;
  domain?: [number, number][];
  forest?: Tree[];
};

export function validCoverage(data: DpsCoverage, encounter: number) {
  return data?.version === 1 && data.encounter === encounter && Array.isArray(data.references) &&
    data.references.length > 0 && data.references.every(r => Array.isArray(r) && r.length === 9 &&
      r.every(n => Number.isFinite(n) && n >= 0) && r[7] >= 128 && Number.isInteger(r[7]));
}

function predict(tree: Tree, input: number[]): number {
  while (Array.isArray(tree)) tree = input[tree[0]] <= tree[1] ? tree[2] : tree[3];
  return tree;
}

// Survey rows are displayed only for exact matches. Build the lookup once per downloaded survey.
const referenceIndexes = new WeakMap<DpsCoverage, Map<string, number[]>>();
export function dpsReference(data: DpsCoverage, stats: Record<string, number>) {
  const values = axes.map(k => stats[k]);
  if (values.some(n => !Number.isFinite(n) || n <= 0)) return null;
  let index = referenceIndexes.get(data);
  if (!index) {
    index = new Map();
    for (const row of data.references) {
      const key = row.slice(0, axes.length).join(",");
      if (!index.has(key)) index.set(key, row);
    }
    referenceIndexes.set(data, index);
  }
  const row = index.get(values.join(","));
  if (row) return { exact: true as const, row, estimate: null };
  let estimate: number | null = null;
  if (data.forest?.length && data.domain?.length === 7 &&
      data.test >= 60 && data.train >= 1500 && data.p90 != null && data.p90 <= 4 &&
      data.mae != null && data.mae <= 1.5 && data.baseline != null && data.mae < .85 * data.baseline &&
      data.domain.every(([min, max], i) => values[i] >= min && values[i] <= max)) {
    const mean = data.forest.reduce<number>((s, tree) => s + predict(tree, values), 0) / data.forest.length;
    if (Number.isFinite(mean) && mean >= 0) estimate = mean;
  }
  return { exact: false as const, row: null, estimate };
}
