import { CombatSoundPlayer } from "./combat-sounds";

// Keep the player's explicit choices for subsequent fights on this page.
export const farmingAudioSettings = { enabled: true, volume: 127 };

export function startFarmingAudio() {
  const player = new CombatSoundPlayer();
  player.setVolume(farmingAudioSettings.volume);
  // Start/resume Web Audio synchronously with the Run one fight gesture.
  // Loading runs alongside simulation and never blocks the replay.
  const ready = farmingAudioSettings.enabled
    ? player.prepare().then(
        () => true,
        () => false,
      )
    : undefined;
  return { player, ready };
}
export type FarmingAudio = ReturnType<typeof startFarmingAudio>;

// The full simulator navigates after generating a replay. Retain the audio context
// unlocked by that click only until the replay takes ownership.
let nextReplay: FarmingAudio | undefined;
export function queueSimulatorAudio(audio: FarmingAudio) {
  nextReplay?.player.close();
  nextReplay = audio;
  window.setTimeout(() => {
    if (nextReplay === audio) {
      nextReplay = undefined;
      audio.player.close();
    }
  }, 30000);
}
export function takeSimulatorAudio() {
  const audio = nextReplay;
  nextReplay = undefined;
  return audio;
}
