import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, Check, Minus, LockKeyhole } from "lucide-react";
import { Link } from "wouter";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EntityLink } from "@/components/ka/entity-link";
import { JobBuildingArt } from "@/components/ka/job-profile-art";
import { CombatSkillBadge, combatSkills } from "@/components/guides/combat-skill-access";
import { localSharedData } from "@/lib/local-shared-data";
import { getJobProfile, getJobRangeValue, JOB_RANGE_LABELS, type JobProfile, type SharedJobProfileData } from "@/game-data/job-profile";
import { getJobGroupSkillAccess } from "@/game-data/job-skills";
import { WEAPON_ACCESS_CLASS, type WeaponValue } from "@/game-data/job-equipment";
import { splitBuildingRankNote } from "@/game-data/job-buildings";

const PREVIEW_DIALOG_CLASS = "w-[calc(100vw-1rem)] max-w-[560px] max-h-[calc(100dvh-2rem)] gap-0 overflow-hidden rounded-2xl border border-border bg-card p-0 text-card-foreground";

function EquipmentAccess({ name, access }: { name: string; access: WeaponValue | undefined }) {
  const Symbol = access === "can" ? Check : access === "weak" ? Minus : LockKeyhole;
  const label = access === "can" ? "Can equip" : access === "weak" ? "Weak" : access === "cannot" ? "Cannot equip" : "Unknown";
  return <span title={`${name}: ${label}`} className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs ${access ? WEAPON_ACCESS_CLASS[access] : "border-border text-muted-foreground"}`}>
    <span>{name}</span>{access ? <Symbol className="size-3" aria-hidden="true" /> : <span>?</span>}<span className="sr-only">{label}</span>
  </span>;
}

function decodeJobNameFromAnchor(anchor: HTMLAnchorElement): string | null {
  const href = anchor.getAttribute("href");
  if (!href) return null;
  const url = new URL(anchor.href, window.location.origin);
  if (url.origin !== window.location.origin) return null;

  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  const prefix = `${base}/jobs/`;
  if (!url.pathname.startsWith(prefix)) return null;

  const encodedName = url.pathname.slice(prefix.length);
  if (!encodedName) return null;

  try {
    return decodeURIComponent(encodedName).trim();
  } catch {
    return encodedName.trim();
  }
}

function JobQuickPreviewDialog({ jobName, open, onOpenChange }: {
  jobName: string | null; open: boolean; onOpenChange: (open: boolean) => void;
}) {
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const profile = useMemo<JobProfile | null>(() => jobName ? getJobProfile(localSharedData as SharedJobProfileData, jobName) : null, [jobName]);
  if (!profile) return null;
  const skillAccess = getJobGroupSkillAccess(profile.name) ?? profile.skillAccess;
  const rangeRows = new Map<string, { ranks: string[]; values: (number | null)[] }>();
  for (const rank of profile.rankNames) {
    const values = JOB_RANGE_LABELS.map(({ index }) => getJobRangeValue(profile.name, rank, index));
    const key = JSON.stringify(values);
    const row = rangeRows.get(key) ?? { ranks: [], values };
    row.ranks.push(rank);
    rangeRows.set(key, row);
  }
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className={PREVIEW_DIALOG_CLASS} onOpenAutoFocus={event => { event.preventDefault(); titleRef.current?.focus({ preventScroll: true }); }}>
      <DialogHeader className="border-b border-border px-5 pb-4 pt-5 text-left">
        <DialogTitle ref={titleRef} tabIndex={-1} className="flex items-center gap-2 pr-7 text-xl">
          {profile.job.icon && <img src={profile.job.icon} alt="" className="size-8 object-contain [image-rendering:pixelated]" />}{profile.name}
        </DialogTitle>
        <DialogDescription className="sr-only">Quick job reference. Open the full job page for stats and more details.</DialogDescription>
        <div className="flex flex-wrap gap-1.5 pt-1">
          <Badge variant="outline" className="text-[11px] font-normal">{profile.generation === 1 ? "Non-Marriage" : "Marriage Exclusive"}</Badge>
          {profile.battleType && <Badge variant="outline" className="text-[11px] font-normal">{profile.battleType === "combat" ? "Battle-Type" : "Non Battle-Type"}</Badge>}
        </div>
      </DialogHeader>
      <div className="min-h-0 overflow-y-auto px-5 py-4" style={{ maxHeight: "calc(100dvh - 13rem)" }}>
        <section aria-label="Equipment access">
          <h3 className="mb-2 text-xs font-semibold text-muted-foreground">Equipment</h3>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(profile.equipmentAccess.weapons).map(([name, access]) => <EquipmentAccess key={name} name={name} access={access} />)}
            <EquipmentAccess name="Shield" access={profile.equipmentAccess.shield} />
          </div>
          <p className="mt-1.5 flex flex-wrap gap-3 text-[10px] text-muted-foreground"><span className="inline-flex items-center gap-1"><Check className="size-3" aria-hidden="true" /> Can equip</span><span className="inline-flex items-center gap-1"><Minus className="size-3" aria-hidden="true" /> Weak</span><span className="inline-flex items-center gap-1"><LockKeyhole className="size-3" aria-hidden="true" /> Cannot equip</span></p>
        </section>
        <section aria-label="Skill access" className="mt-4">
          <h3 className="mb-2 text-xs font-semibold text-muted-foreground">Combat skills</h3>
          <div className="flex flex-wrap gap-1.5 [&>span]:px-2 [&>span]:py-1 [&>span]:text-xs [&_img]:size-5">
            {combatSkills.map(skill => skillAccess[skill.key] === undefined
              ? <span key={skill.key} className="rounded-md border border-border text-muted-foreground">{skill.label}: Unknown</span>
              : <CombatSkillBadge key={skill.key} skill={skill} allowed={skillAccess[skill.key] === "can"} />)}
          </div>
        </section>
        {profile.shops.length > 0 && <section aria-label="Lands and shops" className="mt-4">
          <h3 className="mb-2 text-xs font-semibold text-muted-foreground">Lands & shops</h3>
          <div className="flex flex-wrap gap-2">{profile.shops.map(shop => <EntityLink key={shop} type="building" name={splitBuildingRankNote(shop).buildingName} onClick={() => onOpenChange(false)} className="flex min-w-0 items-center gap-2 rounded-lg border border-border bg-background/30 py-1 pl-1 pr-2 text-xs hover:bg-muted/40">
            <span className="w-14 shrink-0 [&_img]:h-12"><JobBuildingArt name={shop} /></span><span>{shop}</span>
          </EntityLink>)}</div>
        </section>}
        <section aria-label="Job ranges" className="mt-4 border-t border-border pt-3">
          <h3 className="mb-2 text-xs font-semibold text-muted-foreground">Action ranges</h3>
          <table aria-label={`${profile.name} action ranges by rank`} className="w-full table-fixed border-collapse text-left text-xs [&_th]:px-2 [&_th]:py-1.5 [&_td]:px-2 [&_td]:py-1.5">
            <thead className="border-b border-border text-[10px] text-muted-foreground"><tr>
              <th scope="col" className="w-[22%] font-medium">Rank</th>
              <th scope="col" className="font-medium">Searching</th>
              <th scope="col" className="font-medium">Deployment</th>
              <th scope="col" className="font-medium">Defog AoE</th>
            </tr></thead>
            <tbody className="divide-y divide-border/60">{[...rangeRows].map(([key, row]) => <tr key={key}>
              <th scope="row" className="font-medium">{row.ranks.length === profile.rankNames.length && row.ranks.length > 1 ? "All ranks" : row.ranks.join(" / ")}</th>
              {row.values.map((value, index) => <td key={index} className="tabular-nums">{value ?? "—"}</td>)}
            </tr>)}</tbody>
          </table>
        </section>
      </div>
      <div className="border-t border-border bg-muted/20 p-3">
        <Link href={`/jobs/${encodeURIComponent(profile.name)}`} data-job-preview-bypass="true" onClick={() => onOpenChange(false)} className="flex min-h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90">Open full job page<ArrowUpRight className="size-4" aria-hidden="true" /></Link>
      </div>
    </DialogContent>
  </Dialog>;
}

export function GlobalJobPreview() {
  const [open, setOpen] = useState(false);
  const [jobName, setJobName] = useState<string | null>(null);

  useEffect(() => {
    const onDocumentClick = (event: MouseEvent) => {
      if (event.defaultPrevented) return;
      if (event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

      const target = event.target as HTMLElement | null;
      if (!target) return;
      const anchor = target.closest("a") as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.dataset.jobPreviewBypass === "true") return;
      if (anchor.target === "_blank" || anchor.hasAttribute("download")) return;

      const decodedJobName = decodeJobNameFromAnchor(anchor);
      if (!decodedJobName) return;

      event.preventDefault();
      setJobName(decodedJobName);
      setOpen(true);
    };

    document.addEventListener("click", onDocumentClick, true);
    return () => document.removeEventListener("click", onDocumentClick, true);
  }, []);

  return <JobQuickPreviewDialog jobName={jobName} open={open} onOpenChange={setOpen} />;
}
