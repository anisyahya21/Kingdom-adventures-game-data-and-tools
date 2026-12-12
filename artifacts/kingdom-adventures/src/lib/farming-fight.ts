import {battleSetupFromLoadouts, type SharedLoadoutData, type SavedLoadout} from "@/lib/battle-legality";
import {CANONICAL_RECOVERY_ITEMS, ENCOUNTER_BY_ID, declaredItemRows, isPlayerFacingBattleIssue, validateBattleSetup} from "@/lib/battle-setup";
import {runBattleSetup} from "@/lib/battle-setup-runner";
import {startBrowserBattle} from "@/lib/browser-battle";
import {writeGeneratedBattle} from "@/lib/generated-battle-store";
import {draftCharacterFromLoadout} from "@/lib/battle-team-draft";
import {applyFarmingResearchSupports, farmingResearchSupportLoadouts} from "@/lib/farming-research-supports";
import {loadoutsWithResidentValuables} from "@/lib/resident-valuable-settings";
import type {FarmingSimulationHandoff} from "@/lib/farming-planner";

// Build a transient party with the same converter as PlayerBattlePage.
// Never write the user's simulator draft or save a copy of the attacker.
export async function runFarmingFight(input: Omit<FarmingSimulationHandoff,"schema">, shared:SharedLoadoutData) {
  const supports = input.placeholderSupports ? farmingResearchSupportLoadouts() : input.startingRoster?.slice(1);
  if (!supports || supports.length!==5) throw Error("Pick a team of six in Setup or use example supports.");
  const party = [input.loadout, ...supports].map((c,i)=>draftCharacterFromLoadout(c,i+1));
  const result=battleSetupFromLoadouts(loadoutsWithResidentValuables(party,input.loadout.residentStatItems ?? {}) as SavedLoadout[], shared, {
    encounterId: input.encounterId, tickLimit: (input.battleSeconds ?? 900)*20,
    holyHerbStock:input.consumables.holyHerbStock, itemStock:input.consumables.itemStock,
    items:declaredItemRows(CANONICAL_RECOVERY_ITEMS.filter(r=>r.name!=="Holy Herb")),
    partyMax:input.placeholderSupports?6:input.partyBonus===undefined?undefined:2+input.partyBonus
  });
  const errors = result.issues.filter(i=>i.category==="ERROR");
  if (!result.setup || errors.length) throw Error(errors.map(i=>i.message).join(" ")||"This team cannot be prepared.");
  const ready=input.placeholderSupports?applyFarmingResearchSupports(result.setup):result.setup;
  const invalid=validateBattleSetup(ready).filter(i=>i.category==="ERROR");
  if(invalid.length)throw Error(invalid.map(i=>i.message).join(" "));
  const run=await runBattleSetup(ready,startBrowserBattle);
  writeGeneratedBattle(run.result,run.visualSetup,run.warnings.filter(isPlayerFacingBattleIssue).map(i=>i.category+": "+i.code),ENCOUNTER_BY_ID.get(input.encounterId)!.title,run.scenarioJson);
}
