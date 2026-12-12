import {
  restoreProfileWorkerInput,
  type ProfileWorkerInput,
} from "./profile-goal-worker-protocol";
import type { ProfileGoalBuild } from "./profile-loadout-goal-planner";
import {
  compareProfileStrategies,
  isExactStrategyBuild,
  strategyMatchDeviation,
  type ProfileStrategyMatch,
  type StrategyMatchTarget,
} from "./profile-strategy-matches";

const axes = ["atk", "spd", "lck", "dex", "hp", "mp", "def"];
const slots = ["Head", "Weapon", "Shield", "Armor", "Accessory"];
type Character = ProfileWorkerInput["characters"][number];
type Choice = {
  item: string;
  slot: string;
  level: number;
  cost: number;
  skills: string[];
  v: number[];
  survival: number;
};
type Pool = {
  base: number[];
  contexts: Character[];
  choices: Choice[][];
};
type Survival = "hp" | "mp" | "def";
const targetVector = (t: StrategyMatchTarget) => [
  t.atk,
  t.spd,
  t.lck,
  t.dex ?? 18,
];
const cheap = (a: Choice, b: Choice) =>
  a.cost - b.cost ||
  a.skills.length - b.skills.length ||
  b.v[6] - a.v[6] ||
  b.v[5] - a.v[5] ||
  b.v[4] - a.v[4];

function makePool(
  contexts: Character[],
  levels: Map<string, number>,
  preferred: Survival[],
): Pool {
  const c = contexts[0],
    base = axes.map((k) => c.input.baseStats[k] ?? 0);
  // A proficiency applies only to its matching equipment. Consolidate the
  // contexts here and verify the combined skills against a real context later.
  const seen = new Set<string>();
  const weights = axes
    .slice(4)
    .map(
      (k, i) =>
        (preferred.includes(k as Survival) ? 2 : 1) / Math.max(1, base[i + 4]),
    );
  const choices: Choice[][] = slots.map((slot) => [
    {
      item: "",
      slot,
      level: 0,
      cost: 0,
      skills: [],
      v: axes.map(() => 0),
      survival: 0,
    },
  ]);
  for (const ctx of contexts)
    for (const { slot, items } of ctx.input.slots) {
      const out = choices[slots.indexOf(slot)];
      if (!out) continue;
      for (const item of items) {
        const curve = ctx.curves?.[item],
          first = levels.get(item);
        if (!curve || !first) continue;
        const skills =
          ctx.skills?.filter((s) => ctx.skillItems?.[s]?.includes(item)) ?? [];
        const key = JSON.stringify([item, skills]);
        if (seen.has(key)) continue;
        seen.add(key);
        curve.forEach((stats, cost) => {
          const v = axes.map((k) => stats[k] ?? 0);
          out.push({
            item,
            slot,
            level: first + cost,
            cost,
            skills,
            v,
            survival: v[4] * weights[0] + v[5] * weights[1] + v[6] * weights[2],
          });
        });
      }
    }
  return { base, contexts, choices };
}

function assemble(pool: Pool, items: Choice[]): ProfileGoalBuild | null {
  const all = items.filter((x) => x.item);
  const skills = all.flatMap((x) => x.skills);
  const ctx = pool.contexts.find(
    (c) =>
      (c.skills ?? []).length === skills.length &&
      skills.every((s) => c.skills?.includes(s)),
  );
  if (!ctx) return null;
  const stats = { ...ctx.input.baseStats };
  for (const x of all) {
    const contribution = ctx.curves?.[x.item]?.[x.cost];
    if (!contribution || axes.some((k, i) => (contribution[k] ?? 0) !== x.v[i]))
      return null;
    for (const [k, v] of Object.entries(contribution))
      stats[k] = (stats[k] ?? 0) + v;
  }
  const requiredUpgrades = all
    .filter((x) => x.cost)
    .map(({ item, cost, level }) => ({
      item,
      currentLevel: level - cost,
      requiredLevel: level,
      addedLevels: cost,
    }));
  return {
    characterId: ctx.id,
    characterName: ctx.name,
    jobName: ctx.jobName,
    rank: ctx.rank,
    skills: ctx.skills,
    picks: all.map(({ item, level, slot }) => ({ item, level, slot })),
    stats,
    requiredUpgrades,
    addedLevels: all.reduce((a, x) => a + x.cost, 0),
  };
}

// A cheap version and a survival-focused version can fight very differently
// at identical ATK/SPD/LCK/DEX. The selection weights never enter the ranking.
function compact(pool: Pool, durable: boolean) {
  return pool.choices.map((options) => {
    const best = new Map<string, Choice>();
    for (const x of options) {
      const key = x.v.slice(0, 4).join(),
        old = best.get(key);
      if (
        !old ||
        (durable && old.survival !== x.survival
          ? x.survival > old.survival
          : cheap(x, old) < 0)
      )
        best.set(key, x);
    }
    return [...best.values()].sort(cheap);
  });
}

type Budget = { left: number };
function exact(
  pool: Pool,
  choices: Choice[][],
  t: StrategyMatchTarget,
  durable: boolean,
  budget: Budget,
) {
  const [a, s, l, d] = targetVector(t).map((n, i) => n - pool.base[i]);
  if (Math.min(a, s, l, d) < 0) return null;
  const [heads, weapons, shields, armors, accessories] = choices.map((list) =>
    list.filter(({ v }) => v[0] <= a && v[1] <= s && v[2] <= l && v[3] <= d),
  );
  // Neither armor nor shields contribute ATK in this catalog. Keep a bounded
  // index of their complementary stats, then join with weapon, head and accessory.
  const index = new Map<
    number,
    { armor: Choice; shield: Choice; value: number; cost: number }
  >();
  const stride = s + 1,
    width = l + 1;
  const score = (x: Choice) => (durable ? x.survival : -x.cost);
  for (const armor of armors)
    for (const shield of shields) {
      if (--budget.left < 0) return null;
      if (armor.v[0] || shield.v[0]) continue;
      const y = armor.v[1] + shield.v[1],
        z = armor.v[2] + shield.v[2],
        x = armor.v[3] + shield.v[3];
      if (y > s || z > l || x > d) continue;
      const key = (x * stride + y) * width + z,
        old = index.get(key),
        value = score(armor) + score(shield),
        cost = armor.cost + shield.cost;
      if (!old || value > old.value || (value === old.value && cost < old.cost))
        index.set(key, { armor, shield, value, cost });
    }
  const byAttack = new Map<number, Choice[]>();
  for (const w of weapons) {
    if (!byAttack.has(w.v[0])) byAttack.set(w.v[0], []);
    byAttack.get(w.v[0])!.push(w);
  }
  let best = -Infinity,
    price = Infinity,
    build: ProfileGoalBuild | null = null;
  outer: for (const h of heads)
    for (const p of accessories) {
      if (--budget.left < 0) break outer;
      const atk = a - h.v[0] - p.v[0],
        dex = d - h.v[3] - p.v[3],
        spd = s - h.v[1] - p.v[1],
        lck = l - h.v[2] - p.v[2];
      if (atk < 0 || dex < 0 || spd < 0 || lck < 0) continue;
      const viable = byAttack.get(atk);
      if (!viable) continue;
      for (const w of viable) {
        if (--budget.left < 0) break outer;
        const x = dex - w.v[3],
          y = spd - w.v[1],
          z = lck - w.v[2];
        if (x < 0 || y < 0 || z < 0) continue;
        const pair = index.get((x * stride + y) * width + z);
        if (!pair) continue;
        const value = score(h) + score(w) + score(p) + pair.value,
          fee = h.cost + w.cost + p.cost + pair.cost;
        if (value < best || (value === best && fee >= price)) continue;
        const candidate = assemble(pool, [h, w, pair.shield, pair.armor, p]);
        if (candidate && isExactStrategyBuild(candidate, t)) {
          best = value;
          price = fee;
          build = candidate;
        }
      }
    }
  return build;
}

// Coordinate search gives smaller inventories useful alternatives even when
// the exact research tuple is unreachable. Two passes allow slot substitutions.
function nearby(pool: Pool, t: StrategyMatchTarget, current: boolean) {
  const goal = targetVector(t),
    total = pool.base.slice(0, 4),
    picks = pool.choices.map((list) => list[0]);
  for (let pass = 0; pass < 2; pass++)
    for (const i of [1, 0, 4, 3, 2]) {
      for (let j = 0; j < 4; j++) total[j] -= picks[i].v[j];
      let best = Infinity;
      for (const x of pool.choices[i]) {
        if (current && x.cost) continue;
        let value = 0;
        for (let j = 0; j < 4; j++)
          value += ((total[j] + x.v[j] - goal[j]) / Math.max(1, goal[j])) ** 2;
        value -= 0.002 * x.survival;
        if (value < best || (value === best && cheap(x, picks[i]) < 0)) {
          best = value;
          picks[i] = x;
        }
      }
      for (let j = 0; j < 4; j++) total[j] += picks[i].v[j];
    }
  return assemble(pool, picks);
}

export async function upgradeShortlist(
  input: ProfileWorkerInput,
  targets: StrategyMatchTarget[],
  preferred: Survival[] = [],
  exactOnly = false,
) {
  const levels = new Map(
    input.inventory.map((x) => [x.item, x.currentLevel ?? 0]),
  );
  const groups = new Map<string, Character[]>();
  for (const c of input.characters)
    if (c.available && c.eligible) {
      if (!groups.has(c.id)) groups.set(c.id, []);
      groups.get(c.id)!.push(c);
    }
  const matches: ProfileStrategyMatch[] = [];
  const seen = new Set<string>();
  const budget = { left: 32_000_000 };
  const selected = targets.slice(0, 24);
  const pools = [...groups.values()].map((contexts) => {
    const pool = makePool(contexts, levels, preferred);
    return { pool, low: compact(pool, false), high: compact(pool, true) };
  });
  // Cover alternative DEX values of the leading ATK/SPD/LCK combination.
  // They can unlock strong current-level gear well down the research list.
  const leader = targets[0];
  const variants = leader
    ? targets
        .filter(
          (t) =>
            t.id !== leader.id &&
            t.atk === leader.atk &&
            t.spd === leader.spd &&
            t.lck === leader.lck,
        )
        .slice(0, 2)
    : [];
  const baselineTargets = [...new Set([...selected.slice(0, 2), ...variants])];
  const owned = new Map<string, ProfileStrategyMatch>();
  if (!exactOnly)
    for await (const progress of compareProfileStrategies(
      restoreProfileWorkerInput(input),
      baselineTargets,
      false,
      80000,
      preferred,
    )) {
      if (progress.complete)
        for (const m of progress.matches) owned.set(m.id, m);
    }
  const includeOwned = (m: ProfileStrategyMatch) => {
    const remaining = Math.max(0, 84 - seen.size);
    const builds = (m.builds ?? (m.build ? [m.build] : []))
      .filter((b) => !seen.has(identity(b)))
      .slice(0, Math.min(remaining, 6));
    for (const b of builds) seen.add(identity(b));
    return builds;
  };
  function identity(b: ProfileGoalBuild) {
    return JSON.stringify([
      b.characterId,
      b.skills ?? [],
      b.picks.map((x) => [x.item, x.level]).sort(),
    ]);
  }
  let hits = 0;
  for (const [i, t] of selected.entries()) {
    const canExplore = budget.left > 0;
    const builds: ProfileGoalBuild[] = [];
    const start = budget.left;
    const add = (b: ProfileGoalBuild | null) => {
      if (!b || (exactOnly && !isExactStrategyBuild(b, t))) return;
      const key = identity(b);
      if (seen.has(key) || seen.size >= 84) return;
      seen.add(key);
      builds.push(b);
    };
    for (const { pool, low, high } of pools) {
      if (budget.left > 0) {
        const candidate = exact(pool, low, t, false, budget);
        add(candidate);
        if (candidate && budget.left > 0)
          add(exact(pool, high, t, true, budget));
      }
      if (!exactOnly && i < 5) {
        add(nearby(pool, t, true));
        add(nearby(pool, t, false));
      }
    }
    const baseline = owned.get(t.id);
    if (!canExplore && !baseline && !builds.length) break;
    if (baseline) builds.push(...includeOwned(baseline));
    if (builds.some((b) => isExactStrategyBuild(b, t))) hits++;
    const distance = (build: ProfileGoalBuild) =>
      strategyMatchDeviation(
        { id: t.id, build, complete: false, searchNodes: 0 },
        t,
      );
    builds.sort(
      (a, b) => distance(a) - distance(b) || a.addedLevels - b.addedLevels,
    );
    matches.push({
      id: t.id,
      build: builds[0] ?? null,
      builds,
      complete: false,
      searchNodes: start - budget.left + (baseline?.searchNodes ?? 0),
    });
    if (
      hits >= 5 ||
      seen.size >= 84 ||
      (budget.left <= 0 && (exactOnly || i >= 4))
    )
      break;
  }
  for (const baseline of owned.values()) {
    if (matches.some((m) => m.id === baseline.id)) continue;
    const builds = includeOwned(baseline);
    matches.push({
      ...baseline,
      builds,
      build: builds[0] ?? null,
      complete: false,
    });
  }
  return matches;
}
