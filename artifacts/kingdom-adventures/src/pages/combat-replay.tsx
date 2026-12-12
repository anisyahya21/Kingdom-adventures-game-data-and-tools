import { useState } from "react";
import { GeneratedBattleReplay } from "@/components/generated-battle-replay";
import { takeSimulatorAudio } from "@/lib/farming-replay-sound";

export default function CombatReplay() {
  const [audio] = useState(takeSimulatorAudio);
  return <GeneratedBattleReplay farmingAudio={audio} />;
}
