import "./farming-setup.css";
import { getItemIcon } from "@/lib/equipment-icons";
import { MAX_COMPARISON_HERBS, comparisonHerbs } from "@/lib/dps-comparison-policy";
import { ENCOUNTER_FAMILIES } from "@/lib/battle-setup";
import { switchEncounterFamily } from "@/lib/farming-planner";
import { CharacterPreviewCanvas } from "@/components/character-preview-canvas";
import { ToolIdentityArtwork } from "./tool-identity";
import { useState } from "react";
import { Link } from "wouter";
import { Check, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useLocalFeature } from "@/hooks/sync/use-local-feature";
import { usePlayerProfile } from "@/lib/player-profile";
import { ENCOUNTER_BY_ID } from "@/lib/battle-setup";
import type { SavedRoster } from "@/lib/account-rosters";
import { DEFAULT_FARMING_SETTINGS, FARMING_PLANNER_KEY, normalizeFarmingSettings, type FarmingPlannerSettings } from "@/lib/farming-planner";
import { ResearchStrategyBank } from "@/components/ka/research-strategy-bank";

export function FarmingPlannerSetup({ onSearch, onSettingsChange, children }: { onSearch: (settings: FarmingPlannerSettings) => void; onSettingsChange: () => void; children?: React.ReactNode }) {
  const [rawSettings, setRawSettings] = useLocalFeature<unknown>(FARMING_PLANNER_KEY, DEFAULT_FARMING_SETTINGS);
  const settings = normalizeFarmingSettings(rawSettings);
  const [profile] = usePlayerProfile();
  const [rawRosters] = useLocalFeature<unknown>("ka_battle_rosters", []);
  const rosters = Array.isArray(rawRosters) ? rawRosters.filter((row): row is SavedRoster => Boolean(row && typeof row === "object" && typeof row.id === "string" && typeof row.name === "string" && Array.isArray(row.characters))) : [];
  const [rosterOpen, setRosterOpen] = useState(false);
  const [rosterTab, setRosterTab] = useState<"characters" | "equipment">("characters");
  const [filter, setFilter] = useState("");
  const [moreOpen, setMoreOpen] = useState(false);
  const selected = ENCOUNTER_BY_ID.get(settings.encounterId)!;

  const eligible=profile.characters.filter(row=>!settings.excludedCharacters.includes(row.id));
  const eligibleCount=eligible.length;
  const excludedCount=settings.excludedCharacters.length+settings.reservedEquipment.length;
  const consumables=settings.allowConsumables&&[settings.holyHerbLimit && settings.holyHerbLimit+" herbs",settings.recoveryPotionLimit && settings.recoveryPotionLimit+" potions"].filter(Boolean).join(" · ") || "None";
  const herbs = comparisonHerbs(settings);
  const searchButton=eligibleCount?<Button className="run" onClick={requestSearch}>Find DPS</Button>:profile.characters.length?<Button className="run" onClick={()=>setRosterOpen(true)}>Review exclusions</Button>:<Link className="run flex items-center justify-center px-3" href="/player-profile?from=multi-box&tab=characters">Add a character</Link>;
  const lockCount = profile.lockedEquipment?.filter(name => !settings.reservedEquipment.includes(name)).length ?? 0;
  const inventoryCount = Object.keys(profile.equipment).filter((name) => !settings.reservedEquipment.includes(name)).length;
  const currentRoster = rosters.find((row) => row.id === settings.startingTeamId);

  function update(patch: Partial<FarmingPlannerSettings>) {
    setRawSettings((previous: unknown) => ({ ...normalizeFarmingSettings(previous), ...patch }));
    if (children) onSettingsChange();
  }
  function toggleList(key: "excludedCharacters" | "reservedEquipment", value: string) {
    const list = settings[key]; update({ [key]: list.includes(value) ? list.filter((entry) => entry !== value) : [...list, value] });
  }
  function requestSearch() {

    onSearch({ ...settings, useProfile: true, trainCharacters: false });
  }
  const family = ENCOUNTER_FAMILIES.find(f=>f.id===selected.familyId)!;
  const reviewing=Boolean(children);
  const title=family.name.split(" — ").at(-1);
  const noTeam=!settings.placeholderSupports&&currentRoster?.characters.length!==6;
  const goalLabel=settings.goal==="clear"?"Clear encounter":"Farm rewards";
  const setGoal=(goal:"rewards"|"clear")=>update({goal});
  const switchSupports=(example:boolean)=>update({placeholderSupports:example,startingTeamId:example?"":currentRoster?.id??rosters.find(r=>r.characters.length===6)?.id??""});
  return <div className="kaFarm">
    {reviewing ? <>
      <div className="row split resultsHead">
        <div className="row"><ToolIdentityArtwork artworkKey="/combat/multi-box" size={45}/>
          <div><h2 className="sectionTitle">{title} · {selected.difficultyName}</h2>
          <p className="meta">{goalLabel} · {settings.levelUpGear ? "Upgrades allowed" : "Owned gear"} · {herbs ? "Up to "+herbs+" Holy Herbs" : "No items"} · Fixed supports, continuous healer MP</p></div>
        </div>
        <Button variant="outline" onClick={onSettingsChange}>Edit setup</Button>
      </div>
      {children}
    </> : <>
    <div className="layout">
      <section className="blockBox encounters">
        <div className="row split">
          <h2 className="sectionTitle">Encounter</h2>
          <span className="meta">{selected.enemyTotal} enemies · Lv. {selected.levelField}</span>
        </div>
        <div className="selects">
          <select aria-label="Encounter" value={family.id} onChange={e=>update({encounterId:switchEncounterFamily(settings,e.target.value).encounterId})}>
            {ENCOUNTER_FAMILIES.map(f=><option key={f.id} value={f.id}>{f.name.split(" — ").at(-1)}</option>)}
          </select>
          <select aria-label="Difficulty" value={selected.id} onChange={e=>update({encounterId:Number(e.target.value)})}>
            {family.variants.map(v=><option key={v.id} value={v.id}>{v.difficultyName}</option>)}
          </select>
        </div>
        <div className="seg" role="group" aria-label="Goal">
          <button type="button" className="pick" aria-pressed={settings.goal==="rewards"} onClick={()=>setGoal("rewards")}>Farm rewards</button>
          <button type="button" className="pick" aria-pressed={settings.goal==="clear"} onClick={()=>setGoal("clear")}>Clear encounter</button>
        </div>
        <div className="rule"/>
        <div className="row split">
          <h3>Team &amp; equipment</h3>
          <button type="button" className="linkButton" onClick={()=>setMoreOpen(!moreOpen)} aria-expanded={moreOpen}>More settings <ChevronDown className="size-4"/></button>
        </div>
        {moreOpen&&<label className="compact smallTitle">Target matching<select aria-label="Target matching" value={settings.targetMatching} onChange={e=>update({targetMatching:e.target.value as FarmingPlannerSettings["targetMatching"]})}><option value="nearby">Closest available builds</option><option value="exact">Exact ATK, SPD, LCK and DEX</option></select></label>}
        <div className="teamOptions">
          <label className="check"><input type="checkbox" checked={settings.levelUpGear} onChange={e=>update({levelUpGear:e.target.checked})}/>Allow gear upgrades</label>
          {settings.levelUpGear && <p className="meta">Lock an item’s level in <Link className="underline underline-offset-2 text-primary" href="/player-profile?from=multi-box">My Profile → Equipment</Link> to keep using it without upgrading it.</p>}
          <label className="check"><input type="checkbox" checked={settings.placeholderSupports} onChange={e=>switchSupports(e.target.checked)}/>Use a sample healer and 4 Scholars for replay</label>
          {!settings.placeholderSupports&&<div className="compact"><label className="compact smallTitle">Replay team<select value={currentRoster?.id??""} onChange={e=>update({startingTeamId:e.target.value})}><option value="">Choose a saved team</option>{rosters.map(r=><option key={r.id} value={r.id}>{r.name} · {r.characters.length} members</option>)}</select></label><p className="meta">{noTeam?"You can search now. Choose a six-character team to run a fight.":"The DPS replaces slot 1 for this fight. Slots 2–6 stay the same."}</p>{!rosters.length&&<Link className="linkButton" href="/combat/multi-box/simulator">Create a team in Simulator</Link>}</div>}
        </div>
        <div className="compact">
          <p className="meta">Prioritize these stats when finding candidates</p>
          <div className="row stats">{(["hp","mp","def"] as const).map(stat=><label key={stat} className="check"><input type="checkbox" checked={settings.maximizeStats.includes(stat)} onChange={e=>update({maximizeStats:e.target.checked?[...settings.maximizeStats,stat]:settings.maximizeStats.filter(v=>v!==stat)})}/>{stat.toUpperCase()}</label>)}</div>
        </div>
        <div className="rule"/>
        <div className="compact">
          <label className="check"><input type="checkbox" checked={settings.allowConsumables} onChange={e=>update({allowConsumables:e.target.checked})}/>Allow consumables</label>
          {settings.allowConsumables && <>
            <div className="fields">
              {([["holyHerbLimit", "Holy Herbs", "Holy Herb"], ["recoveryPotionLimit", "Recovery Potions (L)", "Recovery Potion (L)"]] as const).map(([field, label, name]) =>
                <label key={field} className="compact smallTitle">
                  <span className="supplyLabel">
                    <img alt="" width={32} height={32} src={getItemIcon(name)} />
                    <span>{label}<small>{field === "holyHerbLimit" ? "Ranking + replay" : "Replay only"}</small></span>
                  </span>
                  <Input type="number" min={0} max={999} aria-label={label+" per encounter"} value={settings[field]}
                    onChange={e=>update({[field]:Math.min(999,Math.max(0,Math.floor(Number(e.target.value)||0)))})}/>
                </label>)}
            </div>
            <p className="meta supplyHint">
              {herbs ? <>At 3% MP or less, the DPS automatically uses up to <strong>{herbs} {herbs === 1 ? "herb" : "herbs"} per fight</strong> during ranking. </> :
                <>With zero herbs, ranking uses no items. </>}
              {settings.holyHerbLimit > MAX_COMPARISON_HERBS && <>The ranking limit is {MAX_COMPARISON_HERBS}. </>}
              In a replay, you use both items manually.
            </p>
          </>}
        </div>
      </section>
      <aside className="overview">
        <section className="blockBox profile">
          <div className="row split"><h3>My profile</h3><Link href="/player-profile?from=multi-box&tab=characters" className="linkButton">Edit profile</Link></div>
          <div className="row profileRow">
            {eligible.slice(0,3).map(c=><CharacterPreviewCanvas key={c.id} jobName={c.jobName} rank={c.rank} variant={c.gender===1?2:1} equipState="right" scale={2} poseFrame={0} label={c.jobName} className="h-12 w-12 object-contain"/>)}
            <div><strong>{eligibleCount} eligible {eligibleCount===1?"character":"characters"}</strong>
            <p className="meta">{eligibleCount===1?eligible[0].jobName+" · Rank "+eligible[0].rank+" · ":""}{inventoryCount} gear {inventoryCount===1?"type":"types"}</p></div>
          </div>
          {profile.characters.length>0&&<button type="button" className="linkButton exclude" onClick={()=>setRosterOpen(true)}>Exclude characters &amp; gear{excludedCount>0&&<Badge>{excludedCount}</Badge>}</button>}
          <div className="action">{searchButton}</div>
        </section>
        <section className="summary" aria-label="Current setup" aria-live="polite">
          <div className="row">
            <ToolIdentityArtwork artworkKey="/combat/multi-box" size={72}/>
            <div><p className="goalLabel">{goalLabel}</p><h2>{title}</h2><p>{selected.difficultyName} difficulty</p></div>
          </div>
          <dl>
            <dt>Gear</dt><dd>{settings.levelUpGear ? (lockCount ? "Upgrades allowed · "+lockCount+" locked" : "Upgrades allowed") : "Owned levels"}</dd>
            <dt>Replay team</dt><dd>{settings.placeholderSupports?"1 Wizard + 4 Scholars":currentRoster?.name||"Choose a team"}</dd>
            <dt>Survival</dt><dd>{settings.maximizeStats.join(" · ").toUpperCase()||"No extra priority"}</dd>
            <dt>Replay items</dt><dd>{consumables}</dd>
          </dl>
        </section>
        <p className="meta note"><strong>Rank by {settings.goal==="rewards"?"average chests":"win rate"}</strong> with fixed supports, continuous healer MP and {herbs ? "up to "+herbs+" Holy Herbs per fight" : "no items"}. Replays use your chosen team.</p>
      </aside>
    </div>
    <div className="mobileAction"><div><strong>{title} · {selected.difficultyName}</strong><p className="meta">{goalLabel}</p></div>{searchButton}</div>
    </>}
    <ResearchStrategyBank encounter={settings.encounterId} />

    <details className="text-xs text-muted-foreground"><summary className="min-h-11 cursor-pointer py-3">How comparisons and replays work</summary>
      <div className="space-y-2 pb-4 leading-6"><p>Comparisons use a fixed healer with continuous MP and four Scholars. {herbs ? "Holy Herbs trigger at 3% DPS MP or lower, up to "+herbs+" per fight. The comparison engine supports up to 16." : "No Holy Herbs are used."} Recovery Potions are excluded.</p>
      <p>A replay is a fresh fight with {settings.placeholderSupports?"the sample supports":currentRoster?.name||"a saved team"}. Items are manual. Available items · {consumables}.</p></div>
    </details>
    <Dialog open={rosterOpen} onOpenChange={setRosterOpen}><DialogContent className="max-w-xl"><DialogHeader><DialogTitle>Exclude characters & gear</DialogTitle><DialogDescription>Keep characters or gear out of this search.</DialogDescription></DialogHeader><div className="grid grid-cols-2 gap-2">{["characters", "equipment"].map((tab) => <Button key={tab} variant={rosterTab === tab ? "default" : "outline"} className="min-h-11" onClick={() => { setRosterTab(tab as typeof rosterTab); setFilter(""); }}>{tab === "characters" ? "Characters" : "Equipment"}</Button>)}</div><Input aria-label="Filter roster" placeholder={rosterTab === "characters" ? "Search characters…" : "Search equipment…"} value={filter} onChange={(event) => setFilter(event.target.value)} /><div className="max-h-80 space-y-2 overflow-y-auto pr-1">{rosterTab === "characters" ? profile.characters.length ? profile.characters.filter((row) => `${row.jobName} ${row.rank} ${row.id}`.toLowerCase().includes(filter.toLowerCase())).map((row) => <label key={row.id} className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-lg border p-3"><span className="text-sm">{row.jobName} · {row.rank}<span className="ml-2 text-xs text-muted-foreground">#{row.id}</span></span><span className="flex items-center gap-2 text-xs text-muted-foreground">Exclude<input type="checkbox" className="h-4 w-4 accent-primary" checked={settings.excludedCharacters.includes(row.id)} onChange={() => toggleList("excludedCharacters", row.id)} /></span></label>) : <p className="py-8 text-center text-sm text-muted-foreground">No profile characters yet.</p> : Object.keys(profile.equipment).length ? Object.entries(profile.equipment).filter(([name]) => name.toLowerCase().includes(filter.toLowerCase())).map(([name, level]) => <label key={name} className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-lg border p-3"><span className="text-sm">{name}<span className="ml-2 text-xs text-muted-foreground">Lv{level}</span></span><span className="flex items-center gap-2 text-xs text-muted-foreground">Exclude<input type="checkbox" className="h-4 w-4 accent-primary" checked={settings.reservedEquipment.includes(name)} onChange={() => toggleList("reservedEquipment", name)} /></span></label>) : <p className="py-8 text-center text-sm text-muted-foreground">No profile equipment yet.</p>}</div><Button className="min-h-11" onClick={() => setRosterOpen(false)}><Check className="mr-2 h-4 w-4" />Done</Button></DialogContent></Dialog>
  </div>;
}
