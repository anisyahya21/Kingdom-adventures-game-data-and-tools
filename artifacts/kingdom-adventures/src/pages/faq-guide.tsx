import { GuideDocumentPage } from "@/components/guides/guide-document-page";
import { SpawnMaps } from "@/components/guides/spawn-maps";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SURVEY_TERRAIN_PREVIEW_IMAGES } from "@/game-data/terrain-labels";
import { freshTileHp, ordinarySpawnCaps } from "@/game-data/digging-and-spawns";
import markdown from "@/data/tips-tricks-and-faq.md?raw";

function TerrainIcon({ id }: { id: number }) {
  return <img alt="" src={SURVEY_TERRAIN_PREVIEW_IMAGES[id]} width={46} height={29}
    className="mr-2 inline-block h-7 w-11 object-contain align-middle [image-rendering:pixelated]" />;
}

function TerrainList() {
  const tiles = [
    [2, "Grass"], [5, "Lava/volcano"], [4, "Rock"], [6, "Snow"], [7, "Swamp"],
    [3, "Sand"], [1, "Ground/dirt"], [15, "Wasteland: Any dug up map chip becomes wasteland."],
  ] as const;
  return (
    <ol className="list-decimal space-y-2 pl-6 text-sm leading-7">
      {tiles.map(([id, label]) => <li key={id}><TerrainIcon id={id} />{label}</li>)}
    </ol>
  );
}

function TileHp() {
  return (
    <div className="max-w-md overflow-clip rounded-lg border">
      <Table aria-label="Fresh terrain digging HP">
        <TableHeader><TableRow><TableHead>Fresh tile</TableHead><TableHead className="text-right">HP</TableHead></TableRow></TableHeader>
        <TableBody>
          {freshTileHp.map(({ terrain, label, hp }) => (
            <TableRow key={terrain}>
              <TableCell className="py-2"><TerrainIcon id={terrain} />{label}</TableCell>
              <TableCell className="py-2 text-right tabular-nums">{hp}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function SpawnCaps() {
  const middle = Math.ceil(ordinarySpawnCaps.length / 2);
  return (
    <div className="grid items-start gap-3 tabular-nums md:grid-cols-2">
      {[ordinarySpawnCaps.slice(0, middle), ordinarySpawnCaps.slice(middle)].map(rows => (
        <div className="overflow-clip rounded-lg border" key={rows[0][0]}>
          <Table aria-label="Ordinary monster spawn cap by highest Town Hall rank">
            <TableHeader>
              <TableRow>
                <TableHead className="w-1/2">Highest Town Hall rank</TableHead>
                <TableHead className="text-right">Ordinary spawn cap</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(([rank, cap]) => (
                <TableRow key={rank}>
                  <TableCell className="py-1.5">{rank}</TableCell>
                  <TableCell className="py-1.5 text-right font-medium">{cap}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ))}
    </div>
  );
}

function ExampleImage({ name, alt, height }: { name: string; alt: string; height: number }) {
  const src = "/guides/faq/" + name + ".png";
  return (
    <a className="block w-fit max-w-full overflow-hidden rounded-xl border shadow-sm" href={src} target="_blank" rel="noopener noreferrer">
      <img src={src} width={624} height={height} loading="lazy" alt={alt} className="h-auto max-w-full" />
    </a>
  );
}

const blocks = {
  apples: <ExampleImage name="apples" height={220} alt="Orchard products and their Intelligence requirements" />,
  "beast-tamer": <ExampleImage name="beast-tamer" height={81} alt="Beast Tamer and Champion comparison" />,
  "terrain-list": <TerrainList />,
  "spawn-maps": <SpawnMaps />,
  "tile-hp": <TileHp />,
  wasteland: (
    <p className="text-sm leading-7 text-foreground/95">
      <TerrainIcon id={15} />Wasteland has 4 stages, <strong>85 → 35 → 15 → 5 HP</strong>. Every time you finish a stage you get another <strong>15% chance</strong> of spawning a monster. Extra damage does not carry over, so even if your ally does 100 damage to the 85 HP stage you still have to dig up all 35 HP of the next one.
    </p>
  ),
  "spawn-cap": <SpawnCaps />,
};

export default function FaqGuidePage() {
  return <GuideDocumentPage title="Tips, Tricks and FAQ" description="By Anis" bundledMarkdown={markdown} blocks={blocks} />;
}
