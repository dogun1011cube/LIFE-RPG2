// ─────────────────────────────────────────────────────────────
// Skill voices (스킬 음성): the shared switch, volume and stop for the voices the player put on the
// Marvel skills themselves (recorded or picked as files — customVoice.ts). There is no machine
// voice: a skill without a voice of the player's own shows its line as a subtitle only.
// ─────────────────────────────────────────────────────────────

let enabled = true;
let volume = 0.6;

/** Turns the skill voices on or off (Settings → 스킬 음성) and sets their volume. */
export function setVoice(on: boolean, vol: number) {
  enabled = on;
  volume = Math.max(0, Math.min(1, vol));
  if (!on) stopVoice();
}

/** The voice settings as they are now. */
export function voiceOn() {
  return { enabled, volume };
}

const stoppers = new Set<() => void>();
/** Run `fn` whenever the voices are silenced (the player's clips stop with them). */
export function onStopVoice(fn: () => void) {
  stoppers.add(fn);
}

/** Silences the voice playing (leaving a battle, a new line starting). */
export function stopVoice() {
  for (const fn of stoppers) fn();
}

/** A skill's line being said in the player's own voice: the scene's subtitle and length follow it. */
export interface LineVoice {
  /** Length of the line (ms, real time). */
  ms: number;
  /** When it started (performance.now()), once it has — the subtitle types along from there. */
  startedAt?: number;
  /** When it was over (performance.now()), once it is. */
  endedAt?: number;
  /** Whether it is actually heard (false: it could not play — the subtitle runs for as long). */
  spoken: boolean;
  /** Resolves once the line has been said. */
  done: Promise<void>;
}
