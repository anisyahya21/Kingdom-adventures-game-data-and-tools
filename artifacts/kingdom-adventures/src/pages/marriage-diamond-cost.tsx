import { useId, useState } from "react";
import { Link } from "wouter";
import { Minus, Plus } from "lucide-react";
import { AffinityBadge, RankBadge } from "@/components/ka/badges";
import { PageHeader } from "@/components/ka/page-header";
import { ReferenceTable, referenceSelectClass } from "@/components/ka/reference-table";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { AWAKENING_TEXT } from "@/design-system/category-styles";
import { getJobCenterOffer, jobCenterDiamondPrice } from "@/game-data/job-center";
import type { SharedJobProfileData } from "@/game-data/job-profile";
import {
  MARRIAGE_COST_RANKS, QUICK_REFERENCE_CHILD_AWAKENINGS,
  getMarriageDiamondCost, getMarriageQuickCosts, type CostParent, type CostRank,
} from "@/game-data/marriage-diamond-cost";
import { calcSim, getSimRanks, type AwakeningRequirement } from "@/game-data/marriage-simulation";
import { PLAYER_VALUABLES } from "@/game-data/player-valuables";
import { getItemIcon } from "@/lib/equipment-icons";
import { localSharedData } from "@/lib/local-shared-data";

const { jobs = {}, pairs = [] } = localSharedData as SharedJobProfileData;
const parents = Object.keys(jobs).filter((job) => jobs[job].generation === 1 && getCostRanks(job).length > 0).sort();
const diamondGuide = PLAYER_VALUABLES.find((valuable) => valuable.key === "diamond-guide");
const numberFormat = new Intl.NumberFormat("en");
const format = (value: number) => numberFormat.format(value);
const formatCopper = (value: number) => value >= 1_000 ? `${format(value / 1_000)}k` : format(value);
const mobileTableClass = "max-sm:table-fixed max-sm:[&_td]:!px-1.5 max-sm:[&_th]:!px-1.5";
const currencyIcons = { diamonds: getItemIcon("Diamonds"), copper: getItemIcon("Copper Coin") };

function CurrencyIcon({ currency }: { currency: keyof typeof currencyIcons }) {
  const label = currency === "diamonds" ? "diamonds" : "copper coins";
  const src = currencyIcons[currency];
  if (!src) return <span>{label}</span>;

  return (
    <span className="inline-flex h-[1.25em] w-[1.5em] shrink-0 items-center justify-center">
      <img
        src={src}
        alt={label}
        title={label}
        className={`max-w-none shrink-0 object-contain [image-rendering:pixelated] ${currency === "diamonds" ? "size-[2em]" : "size-[1.25em]"}`}
      />
    </span>
  );
}

const initialParent: CostParent = {
  job: "",
  rank: "S",
  includePurchase: false,
};

function getCostRanks(job: string) {
  const ranks = getSimRanks(job, jobs);
  return MARRIAGE_COST_RANKS.filter((rank) => ranks.includes(rank));
}

function ParentInputs({ label, value, onChange, diamondGuides }: {
  label: string;
  value: CostParent;
  onChange: (parent: CostParent) => void;
  diamondGuides: number;
}) {
  const offer = getJobCenterOffer(value.job, value.rank);
  const ranks = getCostRanks(value.job);
  const purchaseToggleId = useId();

  return (
    <fieldset className="min-w-0 space-y-3 rounded-lg border bg-card px-4 pb-4 pt-2">
      <legend className="px-1 text-sm font-semibold">{label}</legend>
      <div className="grid grid-cols-[minmax(0,1fr)_4.75rem] gap-3">
        <label className="grid min-w-0 gap-1 text-sm">
          Job
          <select aria-label="Job" className={referenceSelectClass + " min-w-0"} value={value.job} onChange={(event) => {
            const job = event.target.value;
            const availableRanks = getCostRanks(job);
            const rank = availableRanks.includes(value.rank) ? value.rank : availableRanks[availableRanks.length - 1];
            onChange({ ...initialParent, job, rank, includePurchase: value.includePurchase && Boolean(getJobCenterOffer(job, rank)) });
          }}>
            <option value="">Select job</option>
            {parents.map((job) => <option key={job}>{job}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Rank
          <select aria-label="Rank" className={referenceSelectClass} disabled={!value.job} value={value.rank} onChange={(event) => {
            const rank = event.target.value as CostRank;
            onChange({ ...value, rank, includePurchase: value.includePurchase && Boolean(getJobCenterOffer(value.job, rank)) });
          }}>
            {ranks.map((rank) => <option key={rank}>{rank}</option>)}
          </select>
        </label>
      </div>
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-2 text-sm">
        <label htmlFor={purchaseToggleId} className="flex min-h-9 items-center gap-2">
          <Switch id={purchaseToggleId} checked={value.includePurchase} disabled={!offer}
            onCheckedChange={(checked) => onChange({ ...value, includePurchase: checked })} />
          Buy parent
        </label>
        {value.job && (
          <span className="inline-flex items-center gap-1 tabular-nums text-muted-foreground">
            {value.includePurchase && offer ? (
              <>{format(jobCenterDiamondPrice(offer.diamondsPerCopy, diamondGuides))} <CurrencyIcon currency="diamonds" /></>
            ) : "Owned / free"}
          </span>
        )}
      </div>
    </fieldset>
  );
}

function AwakeningKey() {
  return (
    <p className="flex flex-wrap items-baseline gap-x-1 text-sm font-medium">
      <span className={AWAKENING_TEXT.parents}>Parents combined</span>
      <span>+ <span className={AWAKENING_TEXT.bonus}>Rank bonus</span></span>
      <span>= <span className={AWAKENING_TEXT.required}>Required</span></span>
    </p>
  );
}

function AwakeningNumbers({ value }: { value: AwakeningRequirement }) {
  const { parents, bonus, requiredBeforeAffinity } = value;
  return (
    <span className="whitespace-nowrap font-semibold tabular-nums">
      <span className="sr-only">{parents} combined parent awakenings plus {bonus} rank bonus gives {parents + bonus} before affinity. Minimum required {requiredBeforeAffinity}.</span>
      <span aria-hidden="true">
        <strong className={AWAKENING_TEXT.parents}>{parents}</strong>
        {" + "}<span className={AWAKENING_TEXT.bonus}>{bonus}</span>
        {parents + bonus > requiredBeforeAffinity ? " ≥ " : " = "}<span className={AWAKENING_TEXT.required}>{requiredBeforeAffinity}</span>
      </span>
    </span>
  );
}

function QuickCostTable({ label, columns, rows }: {
  label: string;
  columns: readonly string[];
  rows: ReturnType<typeof getMarriageQuickCosts>["ownedRows"];
}) {
  return (
    <>
      <AwakeningKey />
      <ReferenceTable label={label} compact tableClassName={mobileTableClass}>
        <thead>
          <tr>
            <th scope="col" className="max-sm:w-16">Affinity</th>
            {columns.map((column) => <th key={column} scope="col" className="whitespace-normal text-right">{column}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ affinity, letter, costs }) => (
            <tr key={affinity}>
              <th scope="row">
                <span className="inline-flex items-center gap-1 sm:gap-2">
                  <AffinityBadge affinity={letter} className="max-sm:px-1" /> {affinity}%
                </span>
              </th>
              {costs.map((cost, index) => (
                <td key={columns[index]} className="text-right tabular-nums">
                  <div className="mb-0.5 text-sm"><AwakeningNumbers value={cost.awakenings} /></div>
                  <div className="flex items-center justify-end gap-1 font-semibold">
                    {format(cost.diamonds)} <CurrencyIcon currency="diamonds" />
                  </div>
                  <div className="flex items-center justify-end gap-1 text-muted-foreground">
                    {formatCopper(cost.differentJobCopper)} / {formatCopper(cost.sameJobCopper)} <CurrencyIcon currency="copper" />
                  </div>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </ReferenceTable>
    </>
  );
}

export default function MarriageDiamondCost() {
  const [father, setFather] = useState(initialParent);
  const [mother, setMother] = useState(initialParent);
  const [diamondGuides, setDiamondGuides] = useState(0);
  const quickCosts = getMarriageQuickCosts(diamondGuides);

  const simulation = father.job && mother.job
    ? calcSim(father.job, mother.job, father.rank, mother.rank, 0, 0, pairs, jobs)
    : null;
  const child = simulation && !("error" in simulation) ? simulation : null;
  const quote = child?.parentAwakeningsForMaxLevel != null
    ? getMarriageDiamondCost([father, mother], child.parentAwakeningsForMaxLevel, diamondGuides)
    : null;
  const estimate = quote && !("error" in quote) ? quote : null;
  const error = simulation && "error" in simulation ? simulation.error
    : child && child.parentAwakeningsForMaxLevel === null ? "The child's stat caps are unavailable for this rank."
    : quote && "error" in quote ? quote.error
    : null;

  return (
    <div className="mx-auto max-w-5xl space-y-5 px-4 py-6">
      <Link href="/marriage/compatibility" className="inline-block text-sm text-primary hover:underline">← Marriage compatibility</Link>
      <PageHeader title="Marriage Diamond Cost" icon={diamondGuide && <img src={diamondGuide.iconSrc} alt="" className="size-10 object-contain [image-rendering:pixelated]" />}>
        <p>Find the awakenings and Job Center cost for a Lv 999 child. <a className="font-medium text-primary underline underline-offset-2" href="#marriage-quick-costs">Look up by rank and affinity</a></p>
      </PageHeader>

      <div className="grid gap-3 sm:grid-cols-2">
        <ParentInputs label="Father" value={father} onChange={setFather} diamondGuides={diamondGuides} />
        <ParentInputs label="Mother" value={mother} onChange={setMother} diamondGuides={diamondGuides} />
      </div>

      {diamondGuide && (
        <div className="flex flex-wrap items-center gap-3" role="group" aria-label="Diamond Guides">
          <span className="inline-flex items-center gap-2 text-sm font-medium">
            <img src={diamondGuide.iconSrc} alt="" className="size-6 object-contain [image-rendering:pixelated]" />
            Diamond Guides
          </span>
          <div className="inline-flex items-center gap-1">
            <Button type="button" variant="outline" size="icon" className="size-8" aria-label="Remove one Diamond Guide"
              disabled={diamondGuides === 0} onClick={() => setDiamondGuides((count) => Math.max(0, count - 1))}>
              <Minus className="size-4" aria-hidden="true" />
            </Button>
            <output aria-label="Diamond Guide count" className="w-14 text-center text-sm tabular-nums">
              {diamondGuides} / {diamondGuide.variantCount}
            </output>
            <Button type="button" variant="outline" size="icon" className="size-8" aria-label="Add one Diamond Guide"
              disabled={diamondGuides === diamondGuide.variantCount}
              onClick={() => setDiamondGuides((count) => Math.min(diamondGuide.variantCount, count + 1))}>
              <Plus className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      )}

      <Card>
        <CardHeader className="px-3 pb-3 sm:px-6">
          <CardTitle className="text-lg">Cost estimate</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 px-3 sm:px-6">
          {child && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <strong>{child.childJob}</strong>
              <RankBadge rank={child.childRank} />
              <AffinityBadge affinity={child.affinityLetter} /> <span>{child.affinityNum}% compatibility</span>
            </div>
          )}
          {child?.maxLevelAwakenings && (
            <div className="space-y-1 rounded-md border bg-muted/30 px-3 py-2" aria-live="polite">
              <AwakeningKey />
              <div className="text-lg"><AwakeningNumbers value={child.maxLevelAwakenings} /></div>
              <p className="text-sm">At {child.affinityNum}% compatibility, this gives the {child.maxLevelAwakenings.childTarget} awakenings needed for Lv 999.</p>
            </div>
          )}
          {!simulation && <p className="text-sm text-muted-foreground">Choose both parents to estimate the cost.</p>}
          {error && <p className="text-sm text-destructive" role="status">{error}</p>}
          {estimate && (
            <>
              <ReferenceTable label="Diamond cost by parent" compact tableClassName={mobileTableClass}>
                <thead>
                  <tr>
                    <th scope="col" className="max-sm:w-[34%]">Parent</th>
                    <th scope="col" className="whitespace-normal text-right max-sm:w-[22%]">D copies</th>
                    <th scope="col" className="text-right">
                      <span className="sr-only">Diamond costs</span>
                      <span className="inline-flex items-center"><CurrencyIcon currency="diamonds" /></span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {estimate.parentCosts.map((parent, index) => (
                    <tr key={index === 0 ? "father" : "mother"}>
                      <th scope="row" className="whitespace-normal">
                        <span className="block">{parent.job}</span>
                        <span className="font-normal text-muted-foreground">+{parent.addedAwakenings} awakenings</span>
                      </th>
                      <td className="text-right tabular-nums">{parent.copies}</td>
                      <td className="text-right tabular-nums">
                        <div>Buy {format(parent.purchaseDiamonds)}</div>
                        <div>Awaken {format(parent.awakeningDiamonds)}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </ReferenceTable>
              <div className="flex flex-wrap items-baseline justify-between gap-2" aria-live="polite">
                <span className="font-semibold">Job Center total</span>
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <strong className="inline-flex items-center gap-1 text-lg tabular-nums">
                    {format(estimate.diamondTotal)} <CurrencyIcon currency="diamonds" />
                  </strong>
                  <span className="inline-flex items-center gap-1 text-sm tabular-nums text-muted-foreground">
                    {formatCopper(estimate.copper)} <CurrencyIcon currency="copper" />
                  </span>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">Copper assumes full starting stock. Parents with the same job share their D-rank stock.</p>
            </>
          )}
        </CardContent>
      </Card>

      <section aria-labelledby="marriage-quick-costs" className="space-y-2">
        <h2 id="marriage-quick-costs" className="scroll-mt-24 text-lg font-semibold">Quick awakening and cost table</h2>
        <p className="text-sm text-muted-foreground">
          For a child needing {QUICK_REFERENCE_CHILD_AWAKENINGS} awakenings. Give the parents the first number between them.
          Their rank bonus counts toward the total required before affinity applies.
        </p>
        <p className="text-sm text-muted-foreground">
          Costs assume owned parents and full starting stock. Copper is shown for <strong className="font-semibold text-foreground">different jobs / same job</strong>.
          Use the estimate above for Royal.
        </p>
        <QuickCostTable
          label="Quick marriage costs with owned parents"
          columns={["A + A", "S + S"]}
          rows={quickCosts.ownedRows}
        />
      </section>

      <section aria-labelledby="marriage-purchase-costs" className="space-y-2">
        <h2 id="marriage-purchase-costs" className="text-lg font-semibold">Quick costs with parent purchases</h2>
        <QuickCostTable
          label="Quick marriage costs including parent purchases"
          columns={["A + A · Buy one", "A + A · Buy both"]}
          rows={quickCosts.purchaseRows}
        />
      </section>

      <section aria-labelledby="marriage-mixed-costs" className="space-y-2">
        <h2 id="marriage-mixed-costs" className="text-lg font-semibold">Mixed ranks · S + A</h2>
        <QuickCostTable
          label="Quick marriage costs for S + A"
          columns={["Both owned", "Buy A parent"]}
          rows={quickCosts.mixedRows}
        />
      </section>
    </div>
  );
}
