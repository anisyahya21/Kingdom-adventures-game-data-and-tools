import type { ReactNode } from "react";
import { Link } from "wouter";
import { ArrowLeft, Check, Minus, LockKeyhole } from "lucide-react";
import { EntityLink } from "@/components/ka/entity-link";
import { AffinityBadge } from "@/components/ka/badges";
import { CombatSkillBadge, combatSkills } from "@/components/guides/combat-skill-access";
import { JobBuildingArt } from "@/components/ka/job-profile-art";
import { JobRangeDiagrams } from "@/components/ka/job-range-diagrams";
import { getJobGroupSkillAccess } from "@/game-data/job-skills";
import { splitBuildingRankNote } from "@/game-data/job-buildings";
import { WEAPON_ACCESS_CLASS, type WeaponValue } from "@/game-data/job-equipment";
import type { JobProfile, JobProfilePair } from "@/game-data/job-profile";
import { getOwnedPairLevel999Estimate } from "@/game-data/marriage-diamond-cost";
import { KA_AFFINITY_ROW_CLASS } from "@/design-system/category-styles";
import { getSkillIcon } from "@/lib/skill-icons";

export type OverviewStat = { name: string; icon?: string; value: number | null; base?: number; growth?: number; exp?: number; level: number; input: string };
type Props = {
  profile: JobProfile; rank: string; levelInput: string; stats: OverviewStat[];
  onRank: (rank: string) => void; onLevelInput: (value: string) => void; onLevelCommit: (value: string) => void;
  onStatInput: (name: string, value: string) => void; onStatCommit: (name: string, value: string) => void;
  character: ReactNode; pairs: JobProfilePair[]; filters: ReactNode; totalPairs: number;
};
const panel = "min-w-0 rounded-xl border border-border bg-card px-3 py-2";
const heading = "mb-2 text-sm font-semibold text-muted-foreground";
const formatDiamonds = new Intl.NumberFormat("en");
const format = (value: number | undefined | null) => value == null ? "—" : Math.round(value * 100) / 100;

function Access({ name, value }: { name: string; value: WeaponValue | undefined }) {
  const Symbol = value === "can" ? Check : value === "weak" ? Minus : LockKeyhole;
  const label = value === "can" ? "Can equip" : value === "weak" ? "Weak" : value === "cannot" ? "Cannot equip" : "Unknown";
  return <span title={`${name}: ${label}`} className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-xs ${value ? WEAPON_ACCESS_CLASS[value] : "border-border text-muted-foreground"}`}>
    {name}{value ? <Symbol className="size-3" aria-hidden="true" /> : "?"}<span className="sr-only">{label}</span>
  </span>;
}

export function JobDetailOverview({ profile, rank, levelInput, stats, onRank, onLevelInput, onLevelCommit, onStatInput, onStatCommit, character, pairs, filters, totalPairs }: Props) {
  const skillAccess = getJobGroupSkillAccess(profile.name) ?? profile.skillAccess;
  const estimates = new Map(pairs.map((pair) => [pair.id, getOwnedPairLevel999Estimate(profile.marriage.source, profile.name, rank, pair.partner)]));
  const parts = Math.min(3, Math.max(1, Math.ceil(pairs.length / 10)));
  const chunkSize = Math.ceil(pairs.length / parts);
  const groups = Array.from({ length: parts }, (_, index) => pairs.slice(index * chunkSize, (index + 1) * chunkSize));
  return <article aria-label={`${profile.name} job overview`} className="space-y-2">
    <div className="grid items-stretch gap-3 lg:grid-cols-[minmax(0,1fr)_11rem]">
      <div className="min-w-0 space-y-2">
    <header className={`${panel} flex flex-wrap items-center justify-between gap-3 !py-1.5`}>
      <div>
        <Link href="/jobs" className="mb-1 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3" />Jobs Database</Link>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><h2 className="text-xl font-bold text-primary">{profile.name}</h2>
          <span className="text-sm text-muted-foreground">{profile.generation === 1 ? "Non-Marriage" : "Marriage Exclusive"} · {profile.battleType === "combat" ? "Battle-Type" : "Non Battle-Type"}</span>
        </div>
      </div>
      <div className="flex items-center gap-4">
        <label className="flex items-center gap-2 text-sm text-muted-foreground">Rank<select aria-label="Job rank" value={rank} onChange={event => onRank(event.target.value)} className="h-7 rounded border border-border bg-background px-2 text-sm text-foreground">{profile.rankNames.map(r => <option key={r}>{r}</option>)}</select></label>
      </div>
    </header>
    <section aria-label="Job stats" className={panel}>
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">Stats · {rank} rank</h3>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">All levels<input aria-label="All stat levels" inputMode="numeric" value={levelInput} onChange={event => onLevelInput(event.target.value)} onBlur={event => onLevelCommit(event.target.value)} onKeyDown={event => { if (event.key === "Enter") { onLevelCommit(event.currentTarget.value); event.currentTarget.blur(); } }} className="h-6 w-14 rounded border border-border bg-background px-1 text-center text-sm text-foreground" /></label>
      </div>
      <div className="overflow-x-auto"><table className="w-full min-w-[920px] table-fixed border-collapse text-center text-sm [&_td]:px-1 [&_td]:!py-0.5 [&_th]:px-1 [&_th]:!py-0.5 [&_td]:!leading-5 [&_th]:!leading-5">
        <thead><tr className="border-b border-border"><th scope="col" className="w-16 text-left text-sm font-medium text-muted-foreground">Stat</th>{stats.map(stat => <th key={stat.name} scope="col" className="text-xs font-medium"><span className="inline-flex items-center gap-1">{stat.icon && <img src={stat.icon} alt="" className="size-4 object-contain" />}{stat.name}</span></th>)}</tr></thead>
        <tbody className="divide-y divide-border/40">
          <tr className="bg-muted/30"><th scope="row" className="text-left text-sm font-medium text-muted-foreground">Value</th>{stats.map(stat => <td key={stat.name} className="text-lg font-semibold tabular-nums">{format(stat.value)}</td>)}</tr>
          <tr><th scope="row" className="text-left text-sm font-medium text-muted-foreground">Start</th>{stats.map(stat => <td key={stat.name} className="tabular-nums">{format(stat.base)}</td>)}</tr>
          <tr><th scope="row" className="text-left text-sm font-medium text-muted-foreground">+/Lv</th>{stats.map(stat => <td key={stat.name} className="tabular-nums">{stat.growth == null ? "—" : `+${format(stat.growth)}`}</td>)}</tr>
          <tr><th scope="row" className="text-left text-sm font-medium text-muted-foreground">EXP</th>{stats.map(stat => <td key={stat.name} className="tabular-nums text-primary">{stat.exp == null ? "—" : `${stat.exp}%`}</td>)}</tr>
          <tr><th scope="row" className="text-left text-sm font-medium text-muted-foreground">Level</th>{stats.map(stat => <td key={stat.name}><input aria-label={`${stat.name} preview level`} inputMode="numeric" disabled={stat.base == null} value={stat.input} onChange={event => onStatInput(stat.name, event.target.value)} onBlur={event => onStatCommit(stat.name, event.target.value)} onKeyDown={event => { if (event.key === "Enter") { onStatCommit(stat.name, event.currentTarget.value); event.currentTarget.blur(); } }} className="h-6 w-12 rounded border border-border bg-background px-1 text-center text-sm" /></td>)}</tr>
        </tbody>
      </table></div>
    </section>
      </div>
      <aside aria-label="Character artwork" className="flex min-w-0 items-center justify-center px-2">
        {character}
      </aside>
    </div>
    <div className={`grid items-start gap-2.5 ${profile.shops.length ? "lg:grid-cols-2 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,.7fr)_minmax(0,1.25fr)]" : "lg:grid-cols-2"}`}>
      <section aria-label="Equipment and skills" className={panel}>
        <h3 className={heading}>Equipment & skills</h3>
        <div className="flex flex-wrap gap-1">{Object.entries(profile.equipmentAccess.weapons).map(([name, value]) => <Access key={name} name={name} value={value} />)}<Access name="Shield" value={profile.equipmentAccess.shield} /></div>
        <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground"><span className="inline-flex items-center gap-1"><Check className="size-3" aria-hidden="true" /> Can equip</span><span className="inline-flex items-center gap-1"><Minus className="size-3" aria-hidden="true" /> Weak</span><span className="inline-flex items-center gap-1"><LockKeyhole className="size-3" aria-hidden="true" /> Cannot equip</span></p>
        <div className="mt-2 flex flex-wrap gap-1 [&>span]:px-1.5 [&>span]:py-0.5 [&>span]:text-xs [&_img]:size-5">{combatSkills.map(skill => <CombatSkillBadge key={skill.key} skill={skill} allowed={skillAccess[skill.key] === "can"} />)}</div>
        {profile.learnedSkillGroups.length > 0 && <div className="mt-2 space-y-1 border-t border-border pt-2">{profile.learnedSkillGroups.map(group => <div key={group.label} className="flex items-start gap-2 text-sm">
          <span className="w-16 shrink-0 pt-0.5 font-semibold text-primary">{group.label}</span><div className="flex flex-wrap gap-x-3 gap-y-1">{group.skills.map(skill => <EntityLink key={skill} type="skill" name={skill} className="inline-flex items-center gap-1">{getSkillIcon(skill) && <img src={getSkillIcon(skill)} alt="" className="size-4 object-contain [image-rendering:pixelated]" />}{skill}</EntityLink>)}</div>
        </div>)}</div>}
        {profile.job.notes && <p className="mt-2 border-t border-border pt-2 text-sm text-muted-foreground">{profile.job.notes}</p>}
      </section>
      {profile.shops.length > 0 && <section aria-label="Lands and shops" className={panel}>
        <h3 className={heading}>Lands & shops · S plots</h3>
        <div className="grid grid-cols-2 gap-2">{profile.shops.map(shop => <EntityLink key={shop} type="building" name={splitBuildingRankNote(shop).buildingName} className="text-center text-sm leading-tight"><span className="block [&_img]:h-20"><JobBuildingArt name={shop} /></span>{shop}</EntityLink>)}</div>
      </section>}
      <JobRangeDiagrams compact jobName={profile.name} rank={rank} ranks={profile.rankNames} onRankChange={onRank} />
    </div>
    <section aria-label="Marriage compatibility" className={panel}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">Marriage compatibility <span className="ml-1 font-normal text-muted-foreground">{profile.generation === 1 ? `${pairs.length} / ${totalPairs} partners` : ""}</span></h3>{profile.generation === 1 && <div className="[&_button]:min-h-11 [&_button]:min-w-11 [&_button]:rounded-md [&_button]:text-sm [&_span]:text-sm">{filters}</div>}</div>
      {profile.generation === 1 && pairs.length > 0 && <p className="mb-2 text-xs text-muted-foreground">
        Lv 999: Awk. is both parents’ combined awakenings. Estimates use {profile.name} ({rank}) and the partner’s highest rank for the pair’s usual child job.
        <strong>Diamonds are for awakenings only.</strong> Both parents are assumed owned; no Diamond Guides applied. <Link href="/marriage-diamond-cost" className="text-primary underline-offset-2 hover:underline">Customize the cost</Link>.
      </p>}
      {profile.generation === 2 ? <p className="text-sm text-muted-foreground">Marriage Exclusive jobs cannot be parents.</p> : pairs.length ? <div className={`grid gap-2 ${parts === 3 ? "lg:grid-cols-2 2xl:grid-cols-3" : parts === 2 ? "lg:grid-cols-2" : ""}`}>
        {groups.map((group, index) => <table key={index} aria-label={`Marriage partners ${index + 1}`} className="w-full table-fixed border-collapse text-left text-xs sm:text-sm [&_td]:px-1 [&_td]:!py-0.5 [&_th]:px-1 [&_th]:!py-0.5 [&_td]:!leading-5 [&_th]:!leading-5">
          <thead className="text-muted-foreground"><tr>
            <th scope="col" className="w-[25%] font-medium">Partner</th>
            <th scope="col" className="w-[14%] font-medium">Match</th>
            <th scope="col" className="font-medium">Child job(s)</th>
            <th scope="col" className="w-[13%] text-right font-medium" title="Combined parent awakenings to reach Lv 999">Awk.<span className="sr-only"> combined for Lv 999</span></th>
            <th scope="col" className="w-[20%] text-right font-medium">Diamonds</th>
          </tr></thead>
          <tbody>{group.map(pair => {
            const estimate = estimates.get(pair.id);
            return <tr key={pair.id} className={pair.affinity ? KA_AFFINITY_ROW_CLASS[pair.affinity as keyof typeof KA_AFFINITY_ROW_CLASS] : undefined}>
              <td className="break-words"><EntityLink type="job" name={pair.partner}>{pair.partner}</EntityLink>{estimate && <span className="ml-1 text-[10px] text-muted-foreground" title={`Partner rank ${estimate.partnerRank}`}>{estimate.partnerRank}</span>}</td>
              <td>{pair.affinity ? <AffinityBadge affinity={pair.affinity} className="px-1 py-0 text-xs sm:text-sm" /> : "—"}</td>
              <td className="break-words"><div className="flex flex-wrap gap-x-2">{pair.children.length ? pair.children.map(child => <EntityLink key={child} type="job" name={child}>{child}</EntityLink>) : "—"}</div></td>
              <td className="text-right tabular-nums" title={estimate ? `Combined parent awakenings for Lv 999 ${estimate.childJob}` : "Lv 999 estimate unavailable"}>{estimate?.awakenings ?? "—"}</td>
              <td className="whitespace-nowrap text-right tabular-nums" title={estimate?.unavailableReason}>{estimate?.diamonds != null ? formatDiamonds.format(estimate.diamonds) : "—"}</td>
            </tr>;
          })}</tbody>
        </table>)}
      </div> : <p className="text-sm text-muted-foreground">No pairs match the current filter.</p>}
    </section>
  </article>;
}
