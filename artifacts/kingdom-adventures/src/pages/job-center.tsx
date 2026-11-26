import { useEffect, useState } from "react";
import { BriefcaseBusiness, CalendarDays, ChevronDown } from "lucide-react";
import { RankBadge } from "@/components/ka/badges";
import { PageHeader } from "@/components/ka/page-header";
import { ReferenceTable } from "@/components/ka/reference-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FACILITIES } from "@/game-data/facilities";
import { JOB_CENTER_DIAMOND_DISCOUNT_PER_GUIDE, JOB_CENTER_OFFERS, JOB_CENTER_RESTOCK_SIZE, jobCenterDiamondPrice } from "@/game-data/job-center";
import { PLAYER_VALUABLES } from "@/game-data/player-valuables";
import { JOB_CENTER_DRAFTS } from "@/lib/en-event-drafts";
import { Link } from "wouter";
import { getOffsetAdjustedNow, useEventHourOffset } from "@/lib/event-time";
import { eventStatusCardClass, eventStatusClass, eventStatusLabel } from "@/lib/event-status";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const jobCenter = FACILITIES.find((facility) => facility.name === "Job Center");
const diamondGuide = PLAYER_VALUABLES.find((valuable) => valuable.key === "diamond-guide");
const diamondGuideCounts = Array.from({ length: (diamondGuide?.variantCount ?? 0) + 1 }, (_, count) => count);
const numberFormat = new Intl.NumberFormat("en");

export default function JobCenterPage() {
  const [now, setNow] = useState(() => new Date());
  const [diamondGuideCount, setDiamondGuideCount] = useState(0);
  const [eventOffset] = useEventHourOffset();
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const currentEventDay = WEEKDAYS[getOffsetAdjustedNow(now, eventOffset).getDay()];

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 space-y-6">
      <PageHeader
        title="Job Center"
        icon={<BriefcaseBusiness className="size-5" aria-hidden="true" />}
      >
        <p>Buy D–A rank job rights{jobCenter?.mapUnlock && ` after clearing Lv ${jobCenter.mapUnlock} fog`}.</p>
      </PageHeader>

      <section aria-labelledby="job-center-costs" className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="job-center-costs" className="text-lg font-semibold">Recruitment and restock costs</h2>
          {diamondGuide && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="outline" size="sm" className="gap-2">
                  <img src={diamondGuide.iconSrc} alt="" className="size-5 object-contain [image-rendering:pixelated]" />
                  Diamond Guides {diamondGuideCount}/{diamondGuide.variantCount}
                  <ChevronDown className="size-4" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuRadioGroup value={String(diamondGuideCount)} onValueChange={(value) => setDiamondGuideCount(Number(value))}>
                  {diamondGuideCounts.map((count) => (
                    <DropdownMenuRadioItem key={count} value={String(count)}>
                      {count} {count === 1 ? "guide" : "guides"} · {count * JOB_CENTER_DIAMOND_DISCOUNT_PER_GUIDE}% off
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
        <ReferenceTable label="Job Center recruitment and restock costs">
          <thead>
            <tr>
              <th scope="col">Rank</th>
              <th scope="col" className="whitespace-normal text-right">Diamonds per copy</th>
              <th scope="col" className="whitespace-normal text-right">Starting stock</th>
              <th scope="col" className="whitespace-normal text-right">Copper per {JOB_CENTER_RESTOCK_SIZE}-copy restock</th>
              <th scope="col" className="whitespace-normal text-right">Awakening points per copy</th>
            </tr>
          </thead>
          <tbody>
            {JOB_CENTER_OFFERS.map((offer) => (
              <tr key={offer.rank}>
                <th scope="row"><RankBadge rank={offer.rank} /></th>
                <td className="text-right font-semibold tabular-nums">{numberFormat.format(jobCenterDiamondPrice(offer.diamondsPerCopy, diamondGuideCount))}</td>
                <td className="text-right tabular-nums">{offer.startingStock}</td>
                <td className="text-right tabular-nums">{numberFormat.format(offer.copperPerRestock)}</td>
                <td className="text-right tabular-nums">{offer.awakeningPointsPerCopy}</td>
              </tr>
            ))}
          </tbody>
        </ReferenceTable>
      </section>

      <section aria-labelledby="job-center-rotation" className="space-y-3">
        <h2 id="job-center-rotation" className="text-lg font-semibold">Weekly job rotation</h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {JOB_CENTER_DRAFTS.map((entry) => {
            const isCurrentDay = entry.day === currentEventDay;
            return (
              <Card key={entry.day} className={`shadow-sm ${isCurrentDay ? eventStatusCardClass("live") : eventStatusCardClass("inactive")}`}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-3">
                    <CardTitle className="text-base flex items-center gap-2">
                      <CalendarDays className="w-4 h-4 text-primary" />
                      {entry.day}
                    </CardTitle>
                    <Badge variant="outline" className={eventStatusClass(isCurrentDay ? "live" : "inactive")}>
                      {eventStatusLabel(isCurrentDay ? "live" : "inactive")}
                    </Badge>
                  </div>
                  <CardDescription>{entry.professions.length} professions listed for this rotation.</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-wrap gap-2">
                  {entry.professions.map((profession) => (
                    <Link
                      key={profession}
                      href={`/jobs/${encodeURIComponent(profession)}`}
                      className="inline-flex rounded-md border border-border px-2.5 py-0.5 text-xs font-semibold transition-colors hover:border-primary hover:bg-primary/10 focus:outline-none"
                    >
                      {profession}
                    </Link>
                  ))}
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>
    </div>
  );
}

