// ─────────────────────────────────────────────────────────────
// Spoken skill lines (대사 음성): the Marvel characters say their skill's line out loud with the
// device's own speech synthesis (Web Speech API) — no audio files. Each character has its own pitch
// and pace (and a female or male voice where the device offers one). The skill's scene is timed to
// the line: sayLine() returns how long it will take and resolves when it has been said.
// Everything is optional — without speech support (or with the voice turned off) the line is shown
// as a subtitle for the same length of time.
// ─────────────────────────────────────────────────────────────

export interface VoiceProfile {
  /** 0 … 2 (1 = the voice's own). */
  pitch: number;
  /** Speaking pace (1 = normal). */
  rate: number;
  female?: boolean;
}

/** Per character, by the skill-effect prefix (cw_orb → cw). */
export const VOICE_PROFILES: Record<string, VoiceProfile> = {
  cw: { pitch: 1.05, rate: 0.9, female: true }, // Scarlet Witch
  vd: { pitch: 0.5, rate: 0.8 }, // Void
  ar: { pitch: 1.0, rate: 1.08 }, // Iron Man
  dm: { pitch: 0.6, rate: 0.85 }, // Doctor Doom
  tt: { pitch: 0.3, rate: 0.78 }, // Thanos
  tm: { pitch: 0.85, rate: 0.95 }, // Kang
};

export function voiceProfileFor(fx: string): VoiceProfile {
  return VOICE_PROFILES[fx.split('_')[0]] ?? { pitch: 1, rate: 1 };
}

/** Letters a second at rate 1 (≈ 170 words a minute). */
const LETTERS_PER_SEC = 14;

/**
 * Expected length (ms) of `line` spoken at `rate`: its letters at LETTERS_PER_SEC, plus the pauses
 * at "…", sentence ends and commas, plus the voice's start-up.
 */
export function lineMs(line: string, rate = 1) {
  const letters = line.replace(/[^\p{L}\p{N}]/gu, '').length;
  const ellipses = (line.match(/\.\.\.|…/g) || []).length;
  const stops = (line.replace(/\.\.\.|…/g, '').match(/[.!?](?=\s)/g) || []).length;
  const commas = (line.match(/[,;:]/g) || []).length;
  const ms = (letters / LETTERS_PER_SEC) * 1000 + ellipses * 500 + stops * 320 + commas * 200;
  return Math.round(250 + ms / Math.max(0.1, rate));
}

let enabled = true;
let volume = 0.6;
/** Skills without a voice of the player's own are read out by the device (Settings → 기계 음성). */
let tts = true;
/** Real ÷ expected length of the lines said so far (the device's voices run faster or slower). */
let pace = 1;
let voices: SpeechSynthesisVoice[] = [];

function synth(): SpeechSynthesis | null {
  try {
    return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined' ? window.speechSynthesis : null;
  } catch {
    return null;
  }
}

function loadVoices() {
  const sy = synth();
  if (!sy) return;
  try {
    voices = sy.getVoices().filter((v) => /^en/i.test(v.lang));
  } catch {
    voices = [];
  }
}
{
  const sy = synth();
  if (sy) {
    loadVoices();
    try {
      sy.addEventListener('voiceschanged', loadVoices);
    } catch {
      /* old browsers: the voices are read on each line instead */
    }
    // some phones (iOS) only let speech start from a tap: wake it, silently, on the first touch or key
    const wake = () => {
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
      try {
        const u = new SpeechSynthesisUtterance(' ');
        u.volume = 0;
        sy.speak(u);
      } catch {
        /* nothing to wake */
      }
    };
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
  }
}

const FEMALE = /female|woman|zira|samantha|karen|victoria|susan|moira|tessa|fiona|allison|ava|serena|kate|libby|sonia|aria|jenny|emma|hazel|linda|natasha|michelle/i;
const MALE = /male|man\b|david|daniel|alex|fred|george|guy|mark|james|ryan|thomas|aaron|arthur|gordon|oliver|rishi|christopher|eric|brian|roger|steffan/i;

function pickVoice(female?: boolean): SpeechSynthesisVoice | null {
  if (!voices.length) loadVoices();
  if (!voices.length) return null;
  const want = voices.filter((v) => (female ? FEMALE.test(v.name) : MALE.test(v.name) && !FEMALE.test(v.name)));
  const pool = want.length ? want : voices;
  // a voice that runs on the device starts right away; prefer US / UK English
  return pool.find((v) => v.localService && /en-(US|GB)/i.test(v.lang)) ?? pool.find((v) => /en-(US|GB)/i.test(v.lang)) ?? pool[0];
}

/**
 * Turns the spoken lines on or off (Settings → 스킬 대사 음성) and sets their volume. `machine`: the
 * skills without a voice of the player's own (customVoice.ts) are read out by the device.
 */
export function setVoice(on: boolean, vol: number, machine = true) {
  enabled = on;
  volume = Math.max(0, Math.min(1, vol));
  tts = machine;
  if (!on) stopVoice();
}

/** The voice settings as they are now (the player's own clips follow them too). */
export function voiceOn() {
  return { enabled, volume };
}

export function voiceAvailable() {
  return !!synth();
}

/** Silences the line being said (leaving a battle, a new line starting) — spoken or played. */
export function stopVoice() {
  try {
    synth()?.cancel();
  } catch {
    /* nothing to stop */
  }
  for (const t of pending) clearTimeout(t);
  pending.clear();
  for (const fn of stoppers) fn();
}
const pending = new Set<ReturnType<typeof setTimeout>>();
const stoppers = new Set<() => void>();
/** Also run `fn` whenever the voices are silenced (the player's own clips stop with them). */
export function onStopVoice(fn: () => void) {
  stoppers.add(fn);
}

export interface LineVoice {
  /** Expected length of the line (ms, real time, after the scene's speed). */
  ms: number;
  /** When it started (performance.now()), once it has — the subtitle types along from there. */
  startedAt?: number;
  /** When it was over (performance.now()), once it is. */
  endedAt?: number;
  /** Whether a voice is saying it (false: subtitle only, for the same time). */
  spoken: boolean;
  /** Resolves once the line has been said (or, unspoken, after its expected length). */
  done: Promise<void>;
}

/** Speaking pace for `fx`'s character at battle speed `speed` (the voice speeds up with it, up to ×2). */
function voiceRate(fx: string, speed = 1) {
  return Math.max(0.5, Math.min(2.4, voiceProfileFor(fx).rate * Math.min(2, Math.max(1, speed))));
}

/** How long `line` will take in `fx`'s character's voice at battle speed `speed` (ms, real time). */
export function lineLength(line: string, fx: string, speed = 1) {
  return Math.round(lineMs(line, voiceRate(fx, speed)) * pace);
}

/**
 * Says `line` in the voice of the character whose skill effect is `fx`, `delay` ms from now. `speed`
 * is the battle's speed (the voice speeds up with it, up to ×2).
 */
export function sayLine(line: string, fx: string, opts: { speed?: number; delay?: number } = {}): LineVoice {
  const p = voiceProfileFor(fx);
  const rate = voiceRate(fx, opts.speed);
  const expected = lineMs(line, rate);
  const delay = Math.max(0, opts.delay ?? 0);
  const sy = enabled && tts && volume > 0 ? synth() : null;
  const out: LineVoice = { ms: Math.round(expected * pace), spoken: false, done: Promise.resolve() };
  const later = (ms: number, fn: () => void) => {
    const t = setTimeout(() => {
      pending.delete(t);
      fn();
    }, ms);
    pending.add(t);
  };
  if (!sy) {
    out.done = new Promise((res) =>
      setTimeout(() => {
        out.endedAt = performance.now();
        res();
      }, delay + out.ms),
    );
    later(delay, () => (out.startedAt = performance.now()));
    return out;
  }
  stopVoice();
  out.spoken = true;
  out.done = new Promise<void>((res) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      out.endedAt = performance.now();
      res();
    };
    // if the device never reports the end (some do not), the line still ends a while after it should
    setTimeout(finish, delay + out.ms * 2 + 2500);
    later(delay, () => {
      try {
        const u = new SpeechSynthesisUtterance(line);
        const v = pickVoice(p.female);
        if (v) u.voice = v;
        u.lang = v?.lang || 'en-US';
        u.pitch = p.pitch;
        u.rate = rate;
        u.volume = volume;
        u.onstart = () => (out.startedAt = performance.now());
        u.onend = () => {
          // learn how fast this device's voices really are, so the next scenes fit better
          if (out.startedAt) pace = Math.max(0.6, Math.min(1.8, pace * 0.7 + ((performance.now() - out.startedAt) / expected) * 0.3));
          finish();
        };
        u.onerror = finish;
        sy.speak(u);
        // no voice at all on this device: nothing will be said
        if (!voices.length && !sy.getVoices().length) setTimeout(finish, out.ms);
      } catch {
        finish();
      }
    });
  });
  return out;
}
