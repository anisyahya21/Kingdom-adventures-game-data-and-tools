import { ArrowDown, ArrowLeft, ArrowRight } from "lucide-react";
import { Link } from "wouter";
import { CharacterPreviewCanvas } from "@/components/character-preview-canvas";
import { RankBadge } from "@/components/ka/badges";
import { EntityLink } from "@/components/ka/entity-link";
import { PageHeader } from "@/components/ka/page-header";
import { ToolIdentityArtwork } from "@/components/ka/tool-identity";
import { ToolNavigationCard } from "@/components/ka/tool-navigation-card";
import { KA_CATEGORY_BADGE_CLASS } from "@/design-system/category-styles";
import { normalizeJobCategory, type JobBattleType } from "@/game-data/job-normalization";
import { TREASURE_ROOM_LEVEL, VALUABLE_GROUPS, type ValuableVariant } from "@/game-data/valuable-catalog";
import { getFacilityIconByName, getItemIcon } from "@/lib/equipment-icons";
import { localSharedData } from "@/lib/local-shared-data";

const sectionClass = "mt-12 space-y-4 border-t border-border pt-8";
const headingClass = "scroll-mt-24 text-xl font-semibold leading-snug tracking-tight sm:text-2xl";
const linkClass = "text-primary underline underline-offset-4";
const spriteClass = "shrink-0 object-contain [image-rendering:pixelated]";

const jobGroups = [
  { key: "fighter", label: "Battle-Type", featuredJob: "Knight", tone: "job" },
  { key: "trader", label: "Traders", featuredJob: "Mage", tone: "shop" },
  { key: "worker", label: "Workers", featuredJob: "Carpenter", tone: "service" },
] as const;

const groupedJobs: Record<(typeof jobGroups)[number]["key"], string[]> = { fighter: [], trader: [], worker: [] };
const jobs = localSharedData.jobs as Record<string, { category?: string; type?: JobBattleType }>;
for (const [name, job] of Object.entries(jobs)) {
  const group = normalizeJobCategory(job.category) ?? (job.type === "combat" ? "fighter" : undefined);
  if (group) groupedJobs[group].push(name);
}
for (const names of Object.values(groupedJobs)) names.sort((a, b) => a.localeCompare(b));

const sections = [
  ["jobs-types", "Jobs"],
  ["acquiring-allies", "Getting allies"],
  ["skills-slots", "Skill slots"],
  ["ranks", "Ranks and stats"],
  ["level-cap-growth", "Level caps"],
  ["awakening", "Awakening"],
  ["book-of-awakening", "Books and caps"],
] as const;

const startingAwakeningCap = 5;
const bookGroup = VALUABLE_GROUPS.find(group => group.key === "book-of-awakening");
const books = bookGroup?.variants ?? [];
const obtainableBooks = books
  .filter(book => (book.shop && !book.shop.aboveRankCap) || book.arena || book.chests.length > 0)
  .sort((a, b) => Number(Boolean(a.arena)) - Number(Boolean(b.arena)));
const unavailableBook = books.find(book => book.shop?.aboveRankCap);
const maxAwakeningCap = obtainableBooks.reduce((cap, book) => cap + (book.awakeningLimitIncrease ?? 0), startingAwakeningCap);
const arenaBonus = obtainableBooks.reduce((sum, book) => sum + (book.arena ? book.awakeningLimitIncrease ?? 0 : 0), 0);
const skillSlotsUpIcon = getItemIcon("Skill Slots Up");
// Typical starting slots from the Job.csv slotsNum column. The guide calls out the job exceptions.
const startingSlotsByRank = [
  ["F", 1], ["D", 1], ["C", 2], ["B", 3], ["A", 4], ["S", 5],
] as const;
const recruitmentMethods = [
  {
    label: "Job gacha",
    href: "/gacha-events",
    icon: getItemIcon("Job Trade Ticket"),
    text: "Recruit first-generation allies with Job Trade Tickets. Avoid spending diamonds on gacha.",
  },
  {
    label: "Job Center",
    href: "/job-center",
    icon: getFacilityIconByName("Job Center"),
    text: "Buy first-generation allies directly with diamonds. The available jobs change by day.",
  },
  {
    label: "Map Rewards",
    href: "/map-rewards",
    artworkKey: "/map-rewards",
    text: "Some allies are awarded when you clear the fog in specific map areas.",
  },
  {
    label: "Marriage",
    href: "/marriage/compatibility",
    artworkKey: "/match-finder",
    text: "Marriage-exclusive jobs can only be acquired by marrying two first-generation allies. See which children each pair can have.",
  },
] as const;
const awakeningSteps = [
  ["100", "feeding points"],
  ["+1", "awakening level"],
  ["+30", "levels to every stat cap"],
] as const;

function BookSource({ book }: { book: ValuableVariant }) {
  return (
    <div className="space-y-1">
      {book.shop && (
        <div>
          <Link href="/facilities?facilityTab=map&search=Treasure%20Room" className={linkClass}>Treasure Room</Link>
          {book.shop.requirements.length > 0 && (
            <p className="text-xs text-muted-foreground sm:text-sm">{book.shop.requirements.join(" · ")}</p>
          )}
        </div>
      )}
      {book.chests.map(({ level, terrain }) => (
        <p key={level}>
          <Link href={`/map-rewards?level=${level}`} className={linkClass}>Level {level} {terrain} area chest</Link>
        </p>
      ))}
      {book.arena && (
        <div>
          <Link href="/facilities?facilityTab=map&search=Underground%20Arena" className={linkClass}>Underground Arena</Link>
          <p className="text-xs text-muted-foreground sm:text-sm">Level {book.arena.level} reward · Optional late-game goal</p>
        </div>
      )}
    </div>
  );
}

export default function JobsMarriagePage() {
  return (
    <article className="mx-auto max-w-[52rem] px-4 py-6 leading-relaxed sm:px-6 sm:py-10">
      <Link href="/guides" className="mb-6 inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> All guides
      </Link>
      <div className="overflow-hidden rounded-2xl border border-primary/20 bg-card">
        <PageHeader title="Jobs, Ranks & Awakening Guide" className="bg-linear-to-br from-primary/12 via-primary/5 to-transparent px-5 py-6 sm:px-7 sm:py-8 [&_h1]:text-2xl sm:[&_h1]:text-3xl">
          <p className="mt-2 sm:text-base">Choose the right job, find more skill slots, and see how far you can awaken a resident.</p>
        </PageHeader>
      </div>

      <nav id="guide-tools" aria-label="Guide tools" className="mt-4 grid gap-3 sm:grid-cols-2">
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

      <nav aria-label="In this guide" className="mt-4 flex flex-wrap gap-x-5 gap-y-2 border-b border-border py-3 text-sm">
        {sections.map(([id, label]) => (
          <a key={id} href={`#${id}`} className="font-medium text-primary underline-offset-4 hover:underline">{label}</a>
        ))}
      </nav>

      <section className="mt-8 space-y-4" aria-labelledby="jobs-types">
        <h2 id="jobs-types" className={headingClass}>Job types</h2>
        <p>A resident’s job affects the buildings they can run, the skills and gear they can use, and the children they can have. See <Link href="/guides/what-is-the-best-job" className={linkClass}>What is the best job?</Link> for how those differences play out.</p>
        <div className="grid gap-3">
          {jobGroups.map(({ key, label, featuredJob, tone }) => (
            <section key={key} aria-labelledby={`job-group-${key}`} className="grid overflow-hidden rounded-xl border border-border bg-card sm:grid-cols-[10rem_minmax(0,1fr)]">
              <div className={`flex min-h-16 items-center gap-3 border-b px-4 py-1 sm:flex-col sm:justify-center sm:gap-2 sm:border-r sm:border-b-0 sm:px-2 sm:py-3 ${KA_CATEGORY_BADGE_CLASS[tone]}`}>
                <div className="relative h-14 w-12 shrink-0 sm:h-[68px] sm:w-16">
                  <CharacterPreviewCanvas jobName={featuredJob} rank="A" variant={1} equipState="right" scale={4} poseFrame={0} label={featuredJob} className="absolute inset-0 h-full w-full object-contain" />
                </div>
                <h3 id={`job-group-${key}`} className="font-semibold whitespace-nowrap">{label} <span className="text-sm font-normal">({groupedJobs[key].length})</span></h3>
              </div>
              <div className="space-y-2 p-4 sm:p-5">
                <ul className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-sm sm:grid-cols-3">
                  {groupedJobs[key].map(name => (
                    <li key={name}><EntityLink type="job" name={name} className="text-primary" /></li>
                  ))}
                </ul>
                {key === "trader" && <p className="text-sm text-muted-foreground">Traders can open <Link href="/shops" className={linkClass}>shops</Link> when given a <Link href="/houses" className={linkClass}>plot</Link>.</p>}
              </div>
            </section>
          ))}
        </div>
        <p className="text-sm text-muted-foreground">Groups follow the category column in the <a href="https://docs.google.com/spreadsheets/d/1e5t0CMBgw2MOv1NRE-vNk3229p7dYg6yJAQ8YbhYnWk" className={linkClass}>KA GameData Job sheet</a>.</p>
      </section>

      <section className={sectionClass} aria-labelledby="acquiring-allies">
        <h2 id="acquiring-allies" className={headingClass}>Acquiring allies</h2>
        <ul className="grid gap-3 sm:grid-cols-2">
          {recruitmentMethods.map(method => (
            <li key={method.href}>
              <Link href={method.href} className="group flex h-full items-start gap-3 rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary/45 hover:bg-primary/5 focus-visible:ring-2 focus-visible:ring-ring">
                <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-muted/70" aria-hidden="true">
                  {"icon" in method && method.icon && <img src={method.icon} alt="" width={36} height={36} className={spriteClass} />}
                  {"artworkKey" in method && <ToolIdentityArtwork artworkKey={method.artworkKey} size={36} />}
                </span>
                <div>
                  <h3 className="flex items-center gap-2 font-semibold group-hover:text-primary">{method.label} <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden="true" /></h3>
                  <p className="mt-1 text-sm text-muted-foreground">{method.text}</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
        <ul className="space-y-3">
          <li className="flex items-start gap-3">
            <span className="relative size-8 shrink-0" aria-hidden="true">
              <CharacterPreviewCanvas jobName="Scholar" rank="F" variant={1} equipState="right" scale={3} poseFrame={0} className="absolute inset-0 size-full object-contain" />
            </span>
            <p><EntityLink type="job" name="Scholar" className={linkClass} /> can be acquired through <Link href="/survey" className={linkClass}>surveys</Link> or from treasure crates.</p>
          </li>
          <li className="flex items-start gap-3">
            <span className="relative size-8 shrink-0" aria-hidden="true">
              <CharacterPreviewCanvas jobName="Monarch" rank="S" variant={1} equipState="right" scale={3} poseFrame={0} className="absolute inset-0 size-full object-contain" />
            </span>
            <p><EntityLink type="job" name="Monarch" className={linkClass} /> is a unique job, and you can only have one in your kingdom. Monarch rank increases as you level up your <Link href="/town-rank" className={linkClass}>Town Hall</Link>.</p>
          </li>
        </ul>
      </section>

      <section className={sectionClass} aria-labelledby="skills-slots">
        <h2 id="skills-slots" className={headingClass}>Skills and skill slots</h2>
        <div className="max-w-md overflow-hidden rounded-lg border border-border">
          <table aria-label="Starting skill slots by rank" className="w-full table-fixed text-center text-sm tabular-nums">
            <thead className="border-b border-border bg-muted">
              <tr>
                <th scope="col" className="w-[42%] px-3 py-2 text-left sm:w-32">Rank</th>
                {startingSlotsByRank.map(([rank]) => <th key={rank} scope="col" className="py-2">{rank}</th>)}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row" className="px-3 py-2 text-left font-medium">Starting slots</th>
                {startingSlotsByRank.map(([rank, slots]) => <td key={rank} className="py-2">{slots}</td>)}
              </tr>
            </tbody>
          </table>
        </div>
        <p className="text-sm text-muted-foreground">F rank is unique to <EntityLink type="job" name="Scholar" className={linkClass} />. <EntityLink type="job" name="Monarch" className={linkClass} /> has 3 base slots at every rank.</p>
        <div className="flex items-start gap-2.5 text-sm">
          {skillSlotsUpIcon && <img src={skillSlotsUpIcon} alt="" width={24} height={24} className={spriteClass} />}
          <p><strong>Skill Slots Up</strong> adds one slot to a resident, up to a maximum of <strong>9</strong>. Find it in <Link href="/daily-rank-rewards" className={linkClass}>Daily Rank Rewards</Link>.</p>
        </div>
        <p className="text-sm">Children inherit skill slots from their parents. You can remove or replace a resident’s <Link href="/skills" className={linkClass}>starting skills</Link>.</p>
      </section>

      <section className={sectionClass} aria-labelledby="ranks">
        <h2 id="ranks" className={headingClass}>Ranks and stat growth</h2>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border border-border bg-card p-4">
          <ol aria-label="Standard job ranks" className="flex gap-1.5 sm:gap-2">
            {["D", "C", "B", "A", "S"].map(rank => (
              <li key={rank}><RankBadge rank={rank} className="min-w-8 justify-center px-2 text-sm" /></li>
            ))}
          </ol>
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><RankBadge rank="F" className="min-w-8 justify-center px-2 text-sm" /> <EntityLink type="job" name="Scholar" className={linkClass} /> has its own rank</p>
        </div>
        <h3 id="level-cap-growth" className="scroll-mt-24 font-semibold">Base stat level caps and growth</h3>
        <p>Each stat has its own starting level cap. Base caps and the amount gained per level can vary by job and rank. The <Link href="/jobs" className={linkClass}>Job Database</Link> shows the values for each job.</p>
      </section>

      <section className={sectionClass} aria-labelledby="awakening">
        <h2 id="awakening" className={headingClass}>How awakening works</h2>
        <p>Feed an ally an unrecruited copy of the same job, of any rank, or feed them a <EntityLink type="job" name="Scholar" className={linkClass} />. Copies used as food must still be in stock. See the <Link href="/job-center" className={linkClass}>Job Center</Link> for prices and awakening points per copy.</p>
        <figure className="overflow-hidden rounded-xl border border-primary/20 bg-card">
          <ol className="grid gap-2 bg-primary/7 p-4 sm:grid-cols-3 sm:gap-4">
            {awakeningSteps.map(([amount, label], index) => (
              <li key={label} className="relative flex min-w-0 items-center gap-3 py-1 sm:flex-col sm:justify-center sm:gap-1 sm:py-2 sm:text-center">
                <strong className="min-w-14 text-2xl leading-tight font-bold text-primary tabular-nums sm:text-3xl">{amount}</strong>
                <span className="text-sm font-medium">{label}</span>
                {index < awakeningSteps.length - 1 && <ArrowRight aria-hidden="true" className="absolute top-1/2 -right-4 hidden size-4 -translate-y-1/2 text-primary/65 sm:block" />}
                {index < awakeningSteps.length - 1 && <ArrowDown aria-hidden="true" className="absolute right-0 -bottom-3 size-3.5 text-primary/65 sm:hidden" />}
              </li>
            ))}
          </ol>
          <figcaption className="border-t border-primary/20 px-4 py-2.5 text-sm text-muted-foreground">The maximum level of any stat is <strong className="text-foreground">999</strong>.</figcaption>
        </figure>

        <section className="space-y-4 border-t border-border pt-6" aria-labelledby="book-of-awakening">
          <h3 id="book-of-awakening" className={`flex items-center gap-3 ${headingClass}`}>
            {bookGroup && <img src={bookGroup.iconSrc} width={32} height={32} alt="" className="size-8 shrink-0 object-contain [image-rendering:pixelated]" />}
            Book of Awakening
          </h3>
          <p>To find the awakening cap for each first-generation resident, add the bonuses from the books you own to the starting cap. You can collect the level 88 area chest independently of the Town Hall purchases.</p>
          <dl className="grid grid-cols-3 divide-x divide-primary/20 overflow-hidden rounded-xl border border-primary/20 bg-primary/7 text-center">
            {[
              ["Starting cap", startingAwakeningCap],
              ["Max without Arena book", maxAwakeningCap - arenaBonus],
              ["Max with Arena book", maxAwakeningCap],
            ].map(([label, cap]) => (
              <div key={label} className="flex flex-col-reverse items-center justify-end gap-1 px-2 py-3 sm:py-4">
                <dt className="text-xs leading-snug font-medium text-muted-foreground sm:text-sm">{label}</dt>
                <dd className="text-2xl leading-tight font-bold text-primary tabular-nums">{cap}</dd>
              </div>
            ))}
          </dl>
          <div className="overflow-hidden rounded-lg border border-border">
            <table className="w-full table-fixed text-left text-sm">
              <caption className="sr-only">Book of Awakening bonuses and sources</caption>
              <thead className="border-b border-border bg-muted">
                <tr>
                  <th scope="col" className="w-16 px-3 py-2.5 sm:w-24">Book</th>
                  <th scope="col" className="px-2 py-2.5 sm:px-4">Where to get it</th>
                  <th scope="col" className="w-[4.75rem] px-2 py-2.5 text-center sm:w-28">Cap bonus</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {obtainableBooks.map(book => (
                  <tr key={book.id}>
                    <th scope="row" className="px-3 py-2.5 align-top font-semibold">{book.name.replace("Book of Awakening ", "")}</th>
                    <td className="px-2 py-2.5 sm:px-4"><BookSource book={book} /></td>
                    <td className="bg-muted/40 px-2 py-2.5 text-center align-top font-semibold tabular-nums">+{book.awakeningLimitIncrease}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>The Treasure Room unlocks at <Link href={`/map-rewards?level=${TREASURE_ROOM_LEVEL}`} className={linkClass}>map level {TREASURE_ROOM_LEVEL}</Link>. See <Link href="/valuables" className={linkClass}>Valuables</Link> for trophy and Crown of Courage costs.</p>
          <p className="text-sm">When planning a marriage, use your current awakening cap for each parent. See <Link href="/marriage-diamond-cost" className={linkClass}>Marriage Diamond Cost</Link> to estimate the diamonds and copper a pair will need.</p>
          {unavailableBook && <p className="text-sm text-muted-foreground">{unavailableBook.name} gives +{unavailableBook.awakeningLimitIncrease} in the game data and requires Town Hall rank 999. The Town Hall rank cap is 99.</p>}
        </section>
      </section>

    </article>
  );
}
