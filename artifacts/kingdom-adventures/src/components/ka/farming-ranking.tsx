import { useMemo, useRef, useState, type ReactNode } from "react";
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Search,
  X,
  Play,
  Pin,
} from "lucide-react";
import { CharacterPreviewCanvas } from "@/components/character-preview-canvas";
import { EquipmentSprite } from "@/components/ka/equipment-sprite";
import { getEquipmentIcon } from "@/lib/equipment-icons";
import { mean, standardError } from "@/lib/dps-comparison";
import { farmingDpsSkills } from "@/lib/farming-planner";
import type { ProfileGoalBuild } from "@/lib/profile-loadout-goal-planner";
import type { PlayerProfile } from "@/lib/player-profile";
import type { useDpsComparison } from "./use-dps-comparison";
import { Button } from "@/components/ui/button";
import "./farming-ranking.css";

type Row = {
  performanceRank: number | null;
  tied: boolean;
  build: ProfileGoalBuild;
  dedupeFingerprint: string;
};
type Comparison = ReturnType<typeof useDpsComparison>;
const slots = ["Head", "Weapon", "Shield", "Armor", "Accessory"];
const stats = ["atk", "spd", "lck", "dex", "hp", "mp", "def"];
const format = (n: number) =>
  Number.isFinite(n) ? n.toLocaleString("en-US") : "–";
const name = (s?: string) => s?.replace(/^[A-Z]\x2f\s*/, "") || "Empty";
const weapon = (b: ProfileGoalBuild) =>
  b.picks.find((p) => p.slot === "Weapon")?.item;
const signed = (n: number, digits = 2) =>
  (n > 0 ? "+" : "") + n.toFixed(digits);
const pct = (wins: number, n: number) =>
  ((wins / n) * 100).toFixed(wins === n || wins === 0 ? 0 : 1) + "%";

export function RankingProgress({
  comparison: c,
  clear,
  count,
}: {
  comparison: Comparison;
  clear: boolean;
  count: number;
}) {
  const progress = c.state,
    goal = progress?.goal ?? 4,
    done = progress?.done ?? 0,
    round = progress?.round ?? 0;
  const scored = useMemo(
    () => [...c.results.values()].filter((r) => mean(r.sample) != null).length,
    [c.results],
  );
  const rounds = [4, 16, 32, 128, 512].filter((n) => n <= c.limit);
  const title = progress?.checking ? "Checking shared results" : c.complete
    ? scored
      ? "Comparison complete"
      : "No conclusive results"
    : c.paused
      ? "Comparison paused"
      : progress?.error
        ? "Comparison interrupted"
        : "Comparing builds";
  const progressValue = c.complete
    ? 1
    : (round + ((goal - round) * done) / count) / c.limit;
  const rate = progress?.rate;
  const eta = rate
    ? Math.ceil((count * c.limit * (1 - progressValue)) / rate)
    : null;
  return (
    <section className="rankProgress" aria-label="Battle progress">
      <div className="rankFlex">
        <div>
          <strong>{title}</strong>
          <span className="rankSub" role="status">
            {progress?.error ||
              (c.complete
                ? format(scored) +
                  " of " +
                  format(count) +
                  " builds scored · " +
                  c.limit +
                  " fights each"
                : "Round " +
                  (rounds.indexOf(goal) + 1) +
                  " of " +
                  rounds.length +
                  " · " +
                  format(done) +
                  " / " +
                  format(count) +
                  " builds at " +
                  goal +
                  " fights each")}
          </span>
        </div>
        <div className="rankControls">
          {!c.complete &&
            !progress?.error &&
            !c.paused &&
            rate &&
            eta != null && (
              <span className="rankSub">
                {Math.round(rate)} fights/s · ~
                {eta > 90
                  ? Math.ceil(eta / 60) + " min"
                  : Math.max(1, eta) + " sec"}{" "}
                left
              </span>
            )}
          {c.complete ? (
            c.limit < 512 &&
            scored > 0 && (
              <Button variant="outline" onClick={c.extend}>
                Test {c.limit === 32 ? 128 : 512} fights each
              </Button>
            )
          ) : (
            <Button
              variant="outline"
              onClick={c.paused || progress?.error ? c.resume : c.pause}
            >
              {progress?.error ? "Retry" : c.paused ? "Resume" : "Pause"}
            </Button>
          )}
        </div>
      </div>
      {!c.complete && (
        <>
          <progress
            value={progressValue}
            max={1}
            aria-label="Overall comparison progress"
          />
          <div className="rankSub">
            {round
              ? "Showing the last full round · " +
                round +
                (round < 32
                  ? " fights each. Ranks appear at 32."
                  : " fights per build.")
              : scored
                ? "Early scores · Ranks appear after 32 fights per build."
                : "The first scores will appear after four fights."}{" "}
            {format(c.limit * count)} fights including shared results.
          </div>
        </>
      )}
      {!!progress?.reused && <p className="rankSub">{format(progress.reused)} builds reused at {goal} fights each.</p>}
      <details>
        <summary>How these builds are ranked</summary>
        <p>
          {clear
            ? "Win rate first, then average chests."
            : "Average chests per fight, including losses."}{" "}
          Ranks compare all tested builds on the same seeds after 32 fights
          each. Equal scores share a rank. Unfinished fights leave a build
          unranked.{" "}
          {c.herbs
            ? "Up to " + c.herbs + " Holy Herbs trigger at 3% DPS MP or lower."
            : "No items."}{" "}
          Fixed supports, continuous healer MP and no potions. Small differences
          may change with more fights.
        </p>
      </details>
    </section>
  );
}

export function FarmingRanking<T extends Row>({
  rows,
  allRows,
  resetView,
  comparison: c,
  clear,
  profile,
  icons,
  actions,
  extra,
  onRun,
  inspect,
  setInspect,
  manual,
}: {
  rows: T[];
  allRows: T[];
  resetView: () => void;
  comparison: Comparison;
  clear: boolean;
  profile: PlayerProfile;
  icons?: Record<string, string>;
  actions: (row: T) => ReactNode;
  extra: (row: T) => ReactNode;
  onRun: (b: ProfileGoalBuild) => void;
  inspect: string | null;
  setInspect: (value: string | null) => void;
  manual: string;
}) {
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [pinned, pin] = useState<string | null>(null);
  const focus = useRef<HTMLElement>(null);
  const list = useRef<HTMLElement>(null);
  const jump = (section: HTMLElement | null) => {
    if (!section) return;
    section.focus({ preventScroll: true });
    section.scrollIntoView({ block: "start", behavior: "instant" });
  };
  const sample = (row?: T) =>
    row ? c.results.get(row.dedupeFingerprint)?.sample : undefined;
  const get = (id: string | null) =>
    rows.find((r) => r.dedupeFingerprint === id);
  const current = get(inspect) ?? rows[0],
    b = current.build,
    unit = profile.characters.find((x) => x.id === b.characterId);
  const s = sample(current),
    av = mean(s),
    rank = current.performanceRank;
  const owned = allRows.find(
    (r) => !r.build.addedLevels && r.performanceRank != null,
  );
  const ownedMean = mean(sample(owned));
  const avgText = (n: number) => n.toFixed((c.state?.round ?? 0) > 32 ? 3 : 2);
  const base = get(pinned),
    ref = sample(base),
    refMean = mean(ref);
  const filtered = useMemo(() => {
    const words = query.toLowerCase().trim().split(/\s+/);
    return rows.flatMap((r) => {
      const x = r.build;
      const label = [
        x.jobName,
        ...x.picks.map((p) => p.item),
        ...(x.skills ?? []),
        ...stats.map((k) => k + " " + x.stats[k]),
      ]
        .join(" ")
        .toLowerCase();
      return words.every((w) => label.includes(w)) ? [{ r }] : [];
    });
  }, [rows, query]);
  const size = 5,
    start = Math.min(
      offset,
      Math.max(0, Math.floor((filtered.length - 1) / size) * size),
    );
  const select = (id: string | null) => {
    setInspect(id);
    if (window.innerWidth <= 900)
      requestAnimationFrame(() => jump(focus.current));
  };
  const pk = (build: ProfileGoalBuild, slot: string) =>
    build.picks.find((p) => p.slot === slot);
  const sprite = (item: string, sz: number) => {
    const icon = getEquipmentIcon(icons, item);
    return icon ? (
      <EquipmentSprite
        src={icon}
        alt=""
        className={sz === 30 ? "kitIcon" : "miniIcon"}
      />
    ) : (
      <span>{name(item)[0]}</span>
    );
  };
  const active = !!base && base !== current;
  const compare =
    active && av != null && refMean != null && ref && s && ref.n === s.n;
  return (
    <div className="rankLayout">
      <article
        className="focusBuild"
        ref={focus}
        tabIndex={-1}
        aria-label="Selected equipment"
      >
        <div className="focusHero">
          <div className="rankFlex">
            <div className="rankCharacter">
              <div className="rankPortrait">
                <CharacterPreviewCanvas
                  jobName={b.jobName ?? unit?.jobName ?? "Guard"}
                  rank={b.rank ?? unit?.rank}
                  variant={unit?.gender === 1 ? 2 : 1}
                  equipState="right"
                  scale={2}
                  poseFrame={0}
                  weaponName={weapon(b)}
                  shieldName={pk(b, "Shield")?.item}
                  label={b.jobName || "DPS"}
                  className="h-16 w-16 object-contain"
                />
              </div>
              <div>
                <p className="rankKicker">
                  {rank == null
                    ? av == null
                      ? "Unranked"
                      : "Early score"
                    : (current.tied ? "Tied at #" : "Rank #") + rank}
                </p>
                <h3>
                  {b.jobName ?? unit?.jobName}{" "}
                  <span>Grade {b.rank ?? unit?.rank}</span>
                </h3>
                <p>
                  {b.addedLevels
                    ? b.addedLevels + " gear levels needed"
                    : "Owned gear"}
                  {s ? " · " + s.n + " fights" : ""}
                </p>
              </div>
            </div>
            {current !== allRows[0] && allRows[0].performanceRank === 1 ? (
              <button
                className="returnLeader"
                onClick={() => {
                  setOffset(0);
                  setQuery("");
                  resetView();
                  select(null);
                }}
              >
                Back to #1
              </button>
            ) : (
              <img width="66" height="66" src="/treasure-icons/54.png" alt="" />
            )}
          </div>
          {s && av != null ? (
            <div className="rankScores">
              <div>
                <strong>{clear ? pct(s.wins, s.n) : avgText(av)}</strong>
                <span>{clear ? "Win rate" : "Avg. chests"}</span>
              </div>
              <div>
                <strong>{clear ? avgText(av) : s.best}</strong>
                <span>{clear ? "Avg. chests" : "Best fight"}</span>
              </div>
              <div>
                <strong>{clear ? s.best : s.wins + "/" + s.n}</strong>
                <span>{clear ? "Best fight" : "Wins"}</span>
              </div>
            </div>
          ) : (
            <p className="waiting">
              {c.results.get(current.dedupeFingerprint)?.error ||
                (s
                  ? s.unresolved + " unfinished fights · no score"
                  : "Waiting for a complete sample…")}
            </p>
          )}
        </div>
        <div className="focusBody">
          {rank != null &&
            b.addedLevels > 0 &&
            owned &&
            ownedMean != null &&
            av != null && (
              <button
                type="button"
                className="rankDelta"
                onClick={() => {
                  resetView();
                  setOffset(0);
                  setQuery("");
                  select(owned.dedupeFingerprint);
                }}
              >
                {clear
                  ? pct(sample(owned)!.wins, sample(owned)!.n) + " wins · "
                  : ""}
                Best tested owned gear #{owned.performanceRank} ·{" "}
                {avgText(ownedMean)} avg. ·{" "}
                {signed(av - ownedMean, s!.n > 32 ? 3 : 2)} with upgrades
              </button>
            )}
          {compare && (
            <div className="rankDelta">
              vs.{" "}
              {base!.performanceRank
                ? "#" + base!.performanceRank
                : "pinned build"}{" "}
              · {signed(av! - refMean!, s!.n > 32 ? 3 : 2)} avg. chests ·{" "}
              {s!.wins === ref!.wins
                ? "Same wins"
                : signed(s!.wins - ref!.wins, 0) +
                  (Math.abs(s!.wins - ref!.wins) === 1 ? " win" : " wins")}
            </div>
          )}
          <button className="mobileRankJump" onClick={() => jump(list.current)}>
            View ranked builds <ChevronDown size={15} />
          </button>
          <div className="rankStats">
            {stats.map((k) => (
              <div key={k}>
                <span>{k.toUpperCase()}</span>
                <strong>{format(b.stats[k])}</strong>
                {active && (
                  <small>
                    {b.stats[k] === base!.build.stats[k]
                      ? "–"
                      : (b.stats[k] > base!.build.stats[k] ? "+" : "") +
                        format(b.stats[k] - base!.build.stats[k])}
                  </small>
                )}
              </div>
            ))}
          </div>
          <div className="rankFlex">
            <h4>Equipment</h4>
            <button
              className="pinBuild"
              disabled={av == null && !base}
              aria-pressed={!!base}
              onClick={() => {
                if (base) {
                  pin(null);
                  return;
                }
                setInspect(current.dedupeFingerprint);
                pin(current.dedupeFingerprint);
                if (window.innerWidth <= 900)
                  requestAnimationFrame(() => jump(list.current));
              }}
            >
              {base ? <X size={15} /> : <Pin size={15} />}
              {base ? "Clear comparison" : "Compare to this build"}
            </button>
          </div>
          {base === current && (
            <p className="rankSub">
              Select another build to see the differences.
            </p>
          )}
          <div className="rankKit">
            {slots.map((slot) => {
              const p = pk(b, slot),
                other = base && pk(base.build, slot);
              const change =
                active &&
                (other?.item !== p?.item || other?.level !== p?.level);
              const up = b.requiredUpgrades.find((v) => v.item === p?.item);
              return (
                <div key={slot} className={change ? "different" : ""}>
                  <span className="rankSub">{slot}</span>
                  <div className="kitItem">
                    {p && sprite(p.item, 30)}
                    <strong>{p?.item ?? "Empty"}</strong>
                  </div>
                  <span>
                    {p &&
                      (up
                        ? "Lv" + up.currentLevel + " → " + p.level
                        : "Lv" + p.level)}
                  </span>
                  {change && (
                    <small>
                      vs.{" "}
                      {other ? name(other.item) + " Lv" + other.level : "empty"}
                    </small>
                  )}
                </div>
              );
            })}
          </div>
          {!!b.skills?.length && (
            <p className="rankSub">
              Check skill ownership · {b.skills.join(", ")}
            </p>
          )}
          <details>
            <summary>
              Skills & fight details <ChevronDown size={14} />
            </summary>
            <p>{farmingDpsSkills(b.skills).join(" · ")}</p>
            {s && av != null && s.n > 1 && (
              <p>
                Standard error · {standardError(s).toFixed(2)} chests per fight
              </p>
            )}
            <p>
              One fight uses {manual}. Use items manually during the replay.
            </p>
          </details>
          {extra(current)}
          <div className="rankActions">
            {actions(current)}
            <Button variant="outline" onClick={() => onRun(b)}>
              <Play size={14} /> Run one fight
            </Button>
          </div>
        </div>
      </article>
      <section
        className="rankList"
        ref={list}
        tabIndex={-1}
        aria-label="Compare builds"
      >
        <div className="rankFlex">
          <h3>Compare builds</h3>
          <span className="rankSub">
            {query.trim() ? format(filtered.length) + " of " : ""}
            {format(rows.length)} builds
          </span>
        </div>
        <div className="rankSearch">
          <Search size={16} />
          <input
            aria-label="Filter builds"
            placeholder="Find gear, job, skill or stat"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOffset(0);
            }}
          />
          {query && (
            <button
              aria-label="Clear filter"
              onClick={() => {
                setOffset(0);
                setQuery("");
              }}
            >
              <X size={16} />
            </button>
          )}
        </div>
        <div className="rankLine rankLabels">
          <span>#</span>
          <span>Build</span>
          <span>{clear ? "Win %" : "Avg."}</span>
          <span>{clear ? "Avg." : "Best"}</span>
          <span>{clear ? "Best" : "Win %"}</span>
        </div>
        {filtered.slice(start, start + size).map(({ r }) => {
          const build = r.build,
            t = sample(r),
            m = mean(t),
            armed = r === base;
          const win = t && m != null ? pct(t.wins, t.n) : "–",
            avg = m == null ? "–" : avgText(m),
            best = m == null ? "–" : t?.best;
          return (
            <button
              key={r.dedupeFingerprint}
              aria-label={[
                r.performanceRank == null
                  ? "Unranked"
                  : (r.tied ? "Tied #" : "#") + r.performanceRank,
                build.jobName,
                build.rank,
                armed ? "Pinned" : "",
                ...slots.map((k) => pk(build, k)?.item ?? "Empty " + k),
                avg + " average chests",
                best + " best",
                win + " wins",
              ]
                .filter(Boolean)
                .join(", ")}
              className="rankLine rankChoice"
              aria-current={r === current ? "true" : undefined}
              onClick={() => select(r.dedupeFingerprint)}
            >
              <span>{r.performanceRank ?? "–"}</span>
              <span className="rowIdentity">
                <strong>
                  {armed && (
                    <Pin size={14} className="inline" aria-label="Pinned" />
                  )}
                  {build.jobName ??
                    profile.characters.find((x) => x.id === build.characterId)
                      ?.jobName}{" "}
                  · {weapon(build) ? name(weapon(build)) : "Unarmed"}
                </strong>
                <span className="miniGear">
                  {slots.map((k) => {
                    const p = pk(build, k);
                    return (
                      <span
                        key={k}
                        title={p ? p.item + " Lv" + p.level : "Empty " + k}
                      >
                        {p ? sprite(p.item, 22) : "–"}
                      </span>
                    );
                  })}
                </span>
              </span>
              <b>{clear ? win : avg}</b>
              <span>{clear ? avg : best}</span>
              <span>{clear ? best : win}</span>
            </button>
          );
        })}
        {!filtered.length && (
          <p className="rankSub py-5">
            No matching builds. Try a different item or stat.
          </p>
        )}
        <div className="rankFlex rankPaging">
          <span className="rankSub">
            {filtered.length
              ? format(start + 1) +
                "–" +
                format(Math.min(filtered.length, start + size)) +
                " of " +
                format(filtered.length)
              : "0 matches"}
          </span>
          <div>
            <Button
              variant="outline"
              size="icon"
              aria-label="Previous builds"
              disabled={!start}
              onClick={() => setOffset(start - size)}
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label="Next builds"
              disabled={start + size >= filtered.length}
              onClick={() => setOffset(start + size)}
            >
              <ChevronRight />
            </Button>
          </div>
        </div>
        {base && (
          <div className="rankDelta">
            Comparing with{" "}
            {base.performanceRank ? "#" + base.performanceRank : "pinned build"}{" "}
            · {base.build.jobName} ·{" "}
            {weapon(base.build) ? name(weapon(base.build)) : "Unarmed"}
          </div>
        )}
        <p className="rankSub">
          {clear ? "Highest win rate first." : "Highest average chests first."}{" "}
          {c.complete
            ? "Close results can change with more fights."
            : "The order can change as testing continues."}
        </p>
      </section>
    </div>
  );
}
