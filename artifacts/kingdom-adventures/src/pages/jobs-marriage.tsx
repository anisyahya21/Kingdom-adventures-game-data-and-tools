import { useMemo } from "react";
import { ToolNavigationCard } from "@/components/ka/tool-navigation-card";
import { Link } from "wouter";
import { localSharedData } from "@/lib/local-shared-data";
import { PageHeader } from "@/components/ka/page-header";

type SharedJob = {
  category?: string;
  type?: "combat" | "non-combat";
};

type SharedData = {
  jobs?: Record<string, SharedJob>;
};

function getGroupFromCategory(job: SharedJob): "battle" | "trader" | "worker" | null {
  const category = job.category?.trim().toLowerCase();
  if (category === "fighter" || category === "1") return "battle";
  if (category === "trader" || category === "2") return "trader";
  if (category === "worker" || category === "0") return "worker";
  if (job.type === "combat") return "battle";
  return null;
}

export default function JobsMarriagePage() {
  const data = localSharedData as SharedData;

  const groupedJobs = useMemo(() => {
    const grouped: Record<"battle" | "trader" | "worker", string[]> = {
      battle: [],
      trader: [],
      worker: [],
    };

    Object.entries(data?.jobs ?? {}).forEach(([name, job]) => {
      const group = getGroupFromCategory(job ?? {});
      if (!group) return;
      grouped[group].push(name);
    });

    grouped.battle.sort((a, b) => a.localeCompare(b));
    grouped.trader.sort((a, b) => a.localeCompare(b));
    grouped.worker.sort((a, b) => a.localeCompare(b));
    return grouped;
  }, [data]);

  return (
    <div className="mx-auto max-w-[1100px] space-y-4 px-4 py-6 sm:px-7 sm:py-[30px]">
      <PageHeader
        title="Jobs, Ranks & Awakening Guide"
        className="!mb-[22px] [&_h1]:text-[22px] sm:[&_h1]:text-[27px] [&_h1]:leading-tight [&_p]:mt-[7px] [&_p]:text-foreground/80"
      >
        <p>Learn how jobs, ranks, and awakening work.</p>
      </PageHeader>

      <div className="space-y-[18px]">
        <nav aria-label="Guide tools" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <ToolNavigationCard
            href="/jobs"
            title="Job Database"
            description="Compare jobs, stats, skills, and gear."
            layout="compact"
          />
          <ToolNavigationCard
            href="/marriage/compatibility"
            title="Marriage Compatibility"
            description="Find compatible pairs and preview child jobs and awakening."
            layout="compact"
          />
        </nav>

        <nav className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 border-b border-border pb-3.5 text-[13px]" aria-labelledby="guide-jump-heading">
          <h2 id="guide-jump-heading" className="shrink-0 font-semibold">Jump to</h2>
          <ul className="flex flex-wrap items-center gap-x-3 gap-y-1.5 [&_a]:block [&_a]:rounded-md [&_a]:px-[7px] [&_a]:py-[5px] [&_a:hover]:bg-primary/10 [&_a:focus-visible]:ring-2 [&_a:focus-visible]:ring-ring">
            <li><a href="#jobs-types">Jobs</a></li>
            <li><a href="#skills-slots">Skills</a></li>
            <li><a href="#acquiring-allies">Acquiring Allies</a></li>
            <li><a href="#ranks">Ranks</a></li>
            <li><a href="#level-cap-growth">Level Caps</a></li>
            <li><a href="#awakening">Awakening</a></li>
          </ul>
        </nav>
      </div>

      <article>
        <section id="jobs-types" className="pb-3 scroll-mt-24">
          <h2 className="text-[22px] font-bold text-foreground">Jobs and Profession Types</h2>
          <div className="mt-2 space-y-2 text-sm leading-relaxed text-muted-foreground">
            <p>Jobs/professions are the residents/allies of your town.</p>
            <p>There are three types of jobs.</p>
            <p>
              <span className="text-base font-bold text-foreground">Battle-Type ({groupedJobs.battle.length}):</span>{" "}
              {groupedJobs.battle.length > 0
                ? groupedJobs.battle.map((name, index) => (
                    <span key={`battle-${name}`}>
                      <Link href={`/jobs/${encodeURIComponent(name)}`} className="underline underline-offset-2 hover:opacity-80 transition-opacity">
                        {name}
                      </Link>
                      {index < groupedJobs.battle.length - 1 ? ", " : ""}
                    </span>
                  ))
                : "None"}
            </p>
            <p>
              <span className="text-base font-bold text-foreground">Traders ({groupedJobs.trader.length}):</span>{" "}
              {groupedJobs.trader.length > 0
                ? groupedJobs.trader.map((name, index) => (
                    <span key={`trader-${name}`}>
                      <Link href={`/jobs/${encodeURIComponent(name)}`} className="underline underline-offset-2 hover:opacity-80 transition-opacity">
                        {name}
                      </Link>
                      {index < groupedJobs.trader.length - 1 ? ", " : ""}
                    </span>
                  ))
                : "None"}
              . Traders can open shops when given a <Link href="/houses" className="underline underline-offset-2 hover:opacity-80 transition-opacity">plot</Link>.
            </p>
            <p>
              <span className="text-base font-bold text-foreground">Workers ({groupedJobs.worker.length}):</span>{" "}
              {groupedJobs.worker.length > 0
                ? groupedJobs.worker.map((name, index) => (
                    <span key={`worker-${name}`}>
                      <Link href={`/jobs/${encodeURIComponent(name)}`} className="underline underline-offset-2 hover:opacity-80 transition-opacity">
                        {name}
                      </Link>
                      {index < groupedJobs.worker.length - 1 ? ", " : ""}
                    </span>
                  ))
                : "None"}
            </p>
          </div>
        </section>

        <section id="skills-slots" className="border-t border-border py-3 scroll-mt-24">
          <h2 className="text-xl font-bold text-foreground">Skills and Skill Slots</h2>
          <div className="mt-2 space-y-2 text-sm leading-relaxed text-muted-foreground">
            <p>Each ally comes with <Link href="/skills" className="underline underline-offset-2 hover:opacity-80 transition-opacity">skills</Link> based on the ally. These can be removed or changed freely.</p>
            <p>The number of skill slots depends on rank.</p>
            <p>Using the Skill Slot Up item grants the ally more skill slots.</p>
            <p>Children inherit skill slots from their parents.</p>
            <p>The maximum number of skills an ally can have is nine.</p>
          </div>
        </section>

        <section id="acquiring-allies" className="border-t border-border py-3 scroll-mt-24">
          <h2 className="text-xl font-bold text-foreground">Acquiring Allies</h2>
          <div className="mt-2 space-y-2 text-sm leading-relaxed text-muted-foreground">
            <p>Non-marriage allies can be acquired by rolling gacha using Job Trade Tickets or Diamonds.</p>
            <p>They can also be bought with Diamonds from <Link href="/job-center" className="underline underline-offset-2 hover:opacity-80 transition-opacity">Job Center Facility</Link>, some are acquired by unlocking the map, and finally you can breed by marrying first-generation allies.</p>
            <p>Marriage-exclusive jobs can only be acquired from marrying two first-generation allies.</p>
            <p><Link href="/jobs/Scholar" className="underline underline-offset-2 hover:opacity-80 transition-opacity">Scholar</Link> can be acquired through survey or from treasure crates.</p>
            <p><Link href="/jobs/Monarch" className="underline underline-offset-2 hover:opacity-80 transition-opacity">Monarch</Link> is a unique job, and you can only have one <Link href="/jobs/Monarch" className="underline underline-offset-2 hover:opacity-80 transition-opacity">Monarch</Link>. Monarch rank increases as you level up your <Link href="/town-rank" className="underline underline-offset-2 hover:opacity-80 transition-opacity">Town Hall</Link>.</p>
          </div>
        </section>

        <section id="ranks" className="border-t border-border py-3 scroll-mt-24">
          <h2 className="text-xl font-bold text-foreground">Ranks</h2>
          <div className="mt-2 space-y-2 text-sm leading-relaxed text-muted-foreground">
            <p>There are 6 ranks a job can have: S, A, B, C, D, and F.</p>
            <p>Stat growth per level is different for every rank.</p>
            <p>F rank is unique to Scholar.</p>
          </div>
        </section>

        <section id="level-cap-growth" className="border-t border-border py-3 scroll-mt-24">
          <h2 className="text-xl font-bold text-foreground">Level Cap and Growth</h2>
          <div className="mt-2 space-y-2 text-sm leading-relaxed text-muted-foreground">
            <p>Allies have a level cap that is the same for all ranks.</p>
            <p>Different jobs have different max levels in every stat.</p>
            <p>Different jobs and different ranks have different growth values per level in every stat.</p>
            <p>Max level cap can be increased by awakening allies.</p>
          </div>
        </section>

        <section id="awakening" className="border-t border-border py-3 scroll-mt-24">
          <h2 className="text-xl font-bold text-foreground">Awakening</h2>
          <div className="mt-2 space-y-2 text-sm leading-relaxed text-muted-foreground">
            <p>Every 100 points of awakening grants the ally +30 max level in all stats.</p>
            <p>The max level of all stats is 999.</p>
            <p>Allies can be awakened by feeding them the same kind of job of any rank.</p>
            <p>You can only feed allies that have not yet been assigned to a town.</p>
            <p>Allies can also be awakened by feeding them scholars.</p>
          </div>
        </section>
      </article>
    </div>
  );
}
