// ─────────────────────────────────────────────────────────────
// The player's own skill voices (내 음성): for each Marvel skill the player can record a line with the
// microphone or pick an audio file. It plays instead of the machine voice, and the skill's scene is
// timed to it. The clips stay on this device (IndexedDB) — never in the save file or the cloud save.
// Silence at either end is cut off, quiet recordings are brought up, and a clip plays at most
// MAX_CLIP_MS. Everything degrades quietly: without IndexedDB / WebAudio / a microphone the game
// simply keeps the machine voice.
// ─────────────────────────────────────────────────────────────

import { onStopVoice, stopVoice, voiceOn, type LineVoice } from './voice';

/** The longest a clip plays (ms) — a longer file plays its first MAX_CLIP_MS. */
export const MAX_CLIP_MS = 12000;
/** Longest recording (ms): the clip's length plus room for the silence at either end, which is cut. */
export const MAX_RECORD_MS = MAX_CLIP_MS + 3000;
/** Biggest audio file accepted (bytes). */
export const MAX_FILE_BYTES = 15 * 1024 * 1024;
/** Clips are decoded to mono at this rate — plenty for a voice, and a quarter of the memory. */
const DECODE_RATE = 24000;

export type ClipSource = 'record' | 'file';

export interface ClipInfo {
  skillId: string;
  source: ClipSource;
  /** The file's name (a recording: '녹음'). */
  name: string;
  /** How long it plays (ms), after the silence is cut and the MAX_CLIP_MS cap. */
  ms: number;
  /** Whether it was longer than MAX_CLIP_MS (only the start plays). */
  cut?: boolean;
  /** The player's own subtitle (empty: the skill's line). */
  caption?: string;
  savedAt: number;
}

interface StoredClip extends ClipInfo {
  blob: Blob;
}

// ── silence trim + loudness ──────────────────────────────────

/**
 * Where the sound in `data` (mono samples at `rate`) starts and ends, with a little air either side,
 * and the gain that brings its peak up to about 0.9 (×4 at most, never down). null: no sound at all.
 */
export function trimSilence(data: Float32Array, rate: number) {
  let peak = 0;
  for (let i = 0; i < data.length; i++) {
    const a = Math.abs(data[i]);
    if (a > peak) peak = a;
  }
  if (peak < 0.012) return null;
  const thr = Math.max(0.01, peak * 0.07);
  // the first / last 10 ms window loud enough (a click is not a voice)
  const win = Math.max(1, Math.round(rate * 0.01));
  const loud = (i: number) => {
    let sum = 0;
    const end = Math.min(data.length, i + win);
    for (let j = i; j < end; j++) sum += Math.abs(data[j]);
    return sum / (end - i) > thr * 0.5;
  };
  let first = 0;
  while (first < data.length && !(Math.abs(data[first]) > thr && loud(first))) first++;
  let last = data.length - 1;
  while (last > first && !(Math.abs(data[last]) > thr && loud(Math.max(0, last - win + 1)))) last--;
  const start = Math.max(0, first - Math.round(rate * 0.06));
  const end = Math.min(data.length, last + Math.round(rate * 0.18));
  const gain = Math.max(1, Math.min(4, 0.9 / peak));
  return { start, end, gain };
}

// ── decoding ─────────────────────────────────────────────────

type DecodeCtx = BaseAudioContext;
let decodeCtx: DecodeCtx | null = null;
function decoder(): DecodeCtx | null {
  if (decodeCtx) return decodeCtx;
  try {
    const w = window as unknown as { OfflineAudioContext?: typeof OfflineAudioContext; webkitOfflineAudioContext?: typeof OfflineAudioContext };
    const OAC = w.OfflineAudioContext || w.webkitOfflineAudioContext;
    if (OAC) decodeCtx = new OAC(1, 1, DECODE_RATE);
  } catch {
    decodeCtx = null;
  }
  return decodeCtx ?? playCtx();
}

function decodeData(ctx: DecodeCtx, data: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise((res, rej) => {
    // the callback form for old Safari, the promise form for the rest
    const p = ctx.decodeAudioData(data, res, rej) as Promise<AudioBuffer> | undefined;
    if (p && typeof p.then === 'function') p.then(res, rej);
  });
}

/** `blob` decoded, cut to its sound, brought up and capped: a mono buffer ready to play. */
async function prepare(blob: Blob): Promise<{ buffer: AudioBuffer; ms: number; cut: boolean } | null> {
  const ctx = decoder();
  if (!ctx) throw new Error('이 기기는 오디오 재생을 지원하지 않아요.');
  let decoded: AudioBuffer;
  try {
    decoded = await decodeData(ctx, await blob.arrayBuffer());
  } catch {
    throw new Error('이 파일은 재생할 수 없어요. mp3 · m4a · wav · ogg 같은 음성 파일을 넣어 주세요.');
  }
  const rate = decoded.sampleRate;
  const n = decoded.length;
  const mono = new Float32Array(n);
  for (let c = 0; c < decoded.numberOfChannels; c++) {
    const ch = decoded.getChannelData(c);
    for (let i = 0; i < n; i++) mono[i] += ch[i] / decoded.numberOfChannels;
  }
  const t = trimSilence(mono, rate);
  if (!t) return null;
  const maxLen = Math.round((rate * MAX_CLIP_MS) / 1000);
  const len = Math.min(t.end - t.start, maxLen);
  const fade = Math.min(len >> 1, Math.round(rate * 0.04));
  const out = ctx.createBuffer(1, Math.max(1, len), rate);
  const o = out.getChannelData(0);
  for (let i = 0; i < len; i++) {
    // a short fade out if the cap cuts it mid-word
    const f = t.end - t.start > maxLen && i > len - fade ? (len - i) / fade : 1;
    o[i] = Math.max(-1, Math.min(1, mono[t.start + i] * t.gain * f));
  }
  return { buffer: out, ms: Math.round((len / rate) * 1000), cut: t.end - t.start > maxLen };
}

// ── the clip store (IndexedDB) ───────────────────────────────

const DB_NAME = 'life-rpg-voices';
const STORE = 'clips';
const clips = new Map<string, ClipInfo>();
const blobs = new Map<string, Blob>();
const buffers = new Map<string, AudioBuffer>();
const decoding = new Map<string, Promise<AudioBuffer | null>>();
let version = 0;
const listeners = new Set<() => void>();
function changed() {
  version++;
  for (const fn of listeners) fn();
}
/** For useSyncExternalStore: re-render when a clip is added, changed or removed. */
export function subscribeClips(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export function clipsVersion() {
  return version;
}

let dbp: Promise<IDBDatabase | null> | null = null;
function db(): Promise<IDBDatabase | null> {
  if (dbp) return dbp;
  dbp = new Promise((res) => {
    try {
      if (typeof indexedDB === 'undefined') return res(null);
      const rq = indexedDB.open(DB_NAME, 1);
      rq.onupgradeneeded = () => {
        if (!rq.result.objectStoreNames.contains(STORE)) rq.result.createObjectStore(STORE, { keyPath: 'skillId' });
      };
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => res(null);
      rq.onblocked = () => res(null);
    } catch {
      res(null);
    }
  });
  return dbp;
}

function tx<T>(mode: IDBTransactionMode, fn: (st: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((res, rej) => {
        if (!d) return rej(new Error('이 브라우저는 음성을 저장할 수 없어요. (개인정보 보호 모드에서는 저장이 막혀 있을 수 있어요)'));
        try {
          const t = d.transaction(STORE, mode);
          const rq = fn(t.objectStore(STORE));
          t.oncomplete = () => res(rq.result);
          t.onerror = () => rej(new Error('음성을 저장하지 못했어요. 기기 저장 공간을 확인해 주세요.'));
          t.onabort = t.onerror;
        } catch {
          rej(new Error('음성을 저장하지 못했어요.'));
        }
      }),
  );
}

function info(c: StoredClip): ClipInfo {
  const { blob: _b, ...rest } = c;
  return rest;
}

let loaded: Promise<void> | null = null;
/** Reads the clips saved on this device (once, at start-up). */
export function loadClips(): Promise<void> {
  if (loaded) return loaded;
  loaded = tx<StoredClip[]>('readonly', (st) => st.getAll() as IDBRequest<StoredClip[]>)
    .then((all) => {
      for (const c of all ?? []) {
        if (!c?.skillId || !(c.blob instanceof Blob)) continue;
        clips.set(c.skillId, info(c));
        blobs.set(c.skillId, c.blob);
      }
      changed();
    })
    .catch(() => undefined);
  return loaded;
}

/** The player's own clip for `skillId`, if there is one. */
export function customClip(skillId: string): ClipInfo | undefined {
  return clips.get(skillId);
}

/** The clip to play when `skillId` is cast now: only while the skill voices are on. */
export function activeClip(skillId: string | undefined): ClipInfo | undefined {
  if (!skillId) return undefined;
  const v = voiceOn();
  return v.enabled && v.volume > 0 ? clips.get(skillId) : undefined;
}

/**
 * Saves `blob` (a recording or a file) as `skillId`'s voice, replacing the one before. Throws an Error
 * with a message for the player when it cannot (not audio, silent, too big, storage refused).
 */
export async function saveClip(skillId: string, blob: Blob, source: ClipSource, name: string): Promise<ClipInfo> {
  if (blob.size > MAX_FILE_BYTES) throw new Error(`파일이 너무 커요. ${Math.round(MAX_FILE_BYTES / 1024 / 1024)}MB 이하로 넣어 주세요.`);
  if (blob.size < 64) throw new Error('녹음된 소리가 없어요. 다시 녹음해 주세요.');
  const p = await prepare(blob);
  if (!p) throw new Error('소리가 거의 들리지 않아요. 마이크에 조금 더 가까이 대고 다시 녹음해 주세요.');
  const prev = clips.get(skillId);
  const c: StoredClip = { skillId, source, name: name.slice(0, 80), ms: p.ms, cut: p.cut || undefined, caption: prev?.caption, savedAt: Date.now(), blob };
  await tx('readwrite', (st) => st.put(c));
  clips.set(skillId, info(c));
  blobs.set(skillId, blob);
  buffers.set(skillId, p.buffer);
  decoding.delete(skillId);
  changed();
  return info(c);
}

/** Removes `skillId`'s own voice (the machine voice reads its line again). */
export async function deleteClip(skillId: string) {
  await tx('readwrite', (st) => st.delete(skillId));
  clips.delete(skillId);
  blobs.delete(skillId);
  buffers.delete(skillId);
  decoding.delete(skillId);
  changed();
}

/** Sets the subtitle shown with `skillId`'s own voice (empty: the skill's line). */
export async function setClipCaption(skillId: string, caption: string) {
  const c = clips.get(skillId);
  const blob = blobs.get(skillId);
  if (!c || !blob) return;
  const next: ClipInfo = { ...c, caption: caption.trim().slice(0, 120) || undefined };
  await tx('readwrite', (st) => st.put({ ...next, blob }));
  clips.set(skillId, next);
  changed();
}

/** `skillId`'s clip ready to play (decoded once, then kept). */
function buffer(skillId: string): Promise<AudioBuffer | null> {
  const b = buffers.get(skillId);
  if (b) return Promise.resolve(b);
  const busy = decoding.get(skillId);
  if (busy) return busy;
  const blob = blobs.get(skillId);
  if (!blob) return Promise.resolve(null);
  const p = prepare(blob)
    .then((r) => {
      if (r && blobs.get(skillId) === blob) buffers.set(skillId, r.buffer);
      return r?.buffer ?? null;
    })
    .catch(() => null)
    .finally(() => decoding.delete(skillId));
  decoding.set(skillId, p);
  return p;
}

/** Decodes the clips ahead of time (a battle starting), so the first cast is not late. */
export function warmClips(skillIds: Iterable<string> = blobs.keys()) {
  for (const id of [...skillIds]) if (blobs.has(id) && !buffers.has(id)) void buffer(id);
}

// ── playing ──────────────────────────────────────────────────

let ac: AudioContext | null = null;
function playCtx(): AudioContext | null {
  try {
    if (!ac) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      ac = new AC();
    }
    if (ac.state === 'suspended') void ac.resume().catch(() => undefined);
    return ac;
  } catch {
    return null;
  }
}

// phones only let sound start after a tap: open the player's audio on the first touch or key
if (typeof window !== 'undefined') {
  const wake = () => {
    window.removeEventListener('pointerdown', wake);
    window.removeEventListener('keydown', wake);
    if (!clips.size) return;
    const a = playCtx();
    try {
      if (a) {
        const src = a.createBufferSource();
        src.buffer = a.createBuffer(1, 1, a.sampleRate);
        src.connect(a.destination);
        src.start();
      }
    } catch {
      /* nothing to wake */
    }
  };
  window.addEventListener('pointerdown', wake);
  window.addEventListener('keydown', wake);
}

const playing = new Set<AudioBufferSourceNode>();
function stopClips() {
  for (const src of playing) {
    try {
      src.stop();
    } catch {
      /* already over */
    }
  }
  playing.clear();
}
onStopVoice(stopClips);

/** Plays `buf` `delayMs` from now; `onStart` / `onEnd` get the real times. Returns false if it cannot. */
function play(buf: AudioBuffer, vol: number, delayMs: number, onStart: (at: number) => void, onEnd: () => void) {
  const a = playCtx();
  if (!a) return false;
  try {
    const src = a.createBufferSource();
    src.buffer = buf;
    const g = a.createGain();
    g.gain.value = vol;
    src.connect(g);
    g.connect(a.destination);
    const lead = Math.max(0, delayMs) / 1000;
    src.onended = () => {
      playing.delete(src);
      onEnd();
    };
    src.start(a.currentTime + lead);
    playing.add(src);
    onStart(performance.now() + lead * 1000);
    return true;
  } catch {
    return false;
  }
}

/**
 * Plays the player's own voice for `clip`'s skill `delay` ms from now — the scene's line, like
 * sayLine(). The line lasts the clip's length; if it cannot play, the subtitle runs for as long.
 */
export function playClip(clip: ClipInfo, opts: { delay?: number } = {}): LineVoice {
  stopVoice();
  const t0 = performance.now();
  const delay = Math.max(0, opts.delay ?? 0);
  const out: LineVoice = { ms: clip.ms, spoken: true, done: Promise.resolve() };
  let settled = false;
  out.done = new Promise<void>((res) => {
    const finish = () => {
      if (settled) return;
      settled = true;
      out.endedAt = performance.now();
      res();
    };
    // if the device never reports the end (sound blocked until a tap), the line still ends in time
    setTimeout(finish, delay + clip.ms + 1500);
    void buffer(clip.skillId).then((buf) => {
      if (settled) return;
      const left = delay - (performance.now() - t0);
      const ok = buf && play(buf, voiceOn().volume, left, (at) => (out.startedAt = at), finish);
      if (!ok) {
        // nothing to play: the subtitle alone, for the clip's length
        out.spoken = false;
        out.startedAt = t0 + delay;
        setTimeout(finish, Math.max(0, left) + clip.ms);
      }
    });
  });
  return out;
}

/** Plays `skillId`'s clip once in Settings (듣기). Resolves when it is over. */
export async function previewClip(skillId: string): Promise<void> {
  stopVoice();
  const buf = await buffer(skillId);
  if (!buf) throw new Error('음성을 재생할 수 없어요.');
  await new Promise<void>((res) => {
    const ok = play(buf, Math.max(0.15, voiceOn().volume), 0, () => undefined, res);
    if (!ok) res();
    setTimeout(res, buf.duration * 1000 + 1000);
  });
}

// ── recording ────────────────────────────────────────────────

export function recordingSupported() {
  try {
    return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';
  } catch {
    return false;
  }
}

function recordType() {
  for (const t of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/aac']) {
    try {
      if (MediaRecorder.isTypeSupported(t)) return t;
    } catch {
      /* try the next */
    }
  }
  return '';
}

export interface Recording {
  /** Ends the recording; the clip arrives in `onDone`. */
  stop(): void;
  /** Ends it and throws it away. */
  cancel(): void;
}

/**
 * Starts recording from the microphone (asks for permission the first time). `onTick` gets the
 * elapsed ms; it stops on its own after MAX_RECORD_MS. Throws an Error with a message for the player
 * when the microphone cannot be used.
 */
export async function startRecording(onTick: (ms: number) => void, onDone: (blob: Blob) => void): Promise<Recording> {
  if (!recordingSupported()) throw new Error('이 브라우저는 녹음을 지원하지 않아요. 음성 파일로 넣어 주세요.');
  stopVoice();
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (e) {
    const n = (e as DOMException)?.name;
    if (n === 'NotAllowedError' || n === 'SecurityError') throw new Error('마이크 사용이 허용되지 않았어요. 브라우저(또는 기기) 설정에서 이 사이트의 마이크를 허용해 주세요.');
    if (n === 'NotFoundError' || n === 'OverconstrainedError') throw new Error('마이크를 찾을 수 없어요.');
    if (n === 'NotReadableError') throw new Error('다른 앱이 마이크를 쓰고 있어요. 그 앱을 닫고 다시 해 주세요.');
    throw new Error('마이크를 켤 수 없어요.');
  }
  const type = recordType();
  let rec: MediaRecorder;
  try {
    rec = type ? new MediaRecorder(stream, { mimeType: type }) : new MediaRecorder(stream);
  } catch {
    stream.getTracks().forEach((t) => t.stop());
    throw new Error('이 브라우저는 녹음을 지원하지 않아요. 음성 파일로 넣어 주세요.');
  }
  const chunks: Blob[] = [];
  let keep = true;
  const t0 = performance.now();
  const tick = setInterval(() => onTick(performance.now() - t0), 100);
  const auto = setTimeout(() => end(), MAX_RECORD_MS);
  const end = () => {
    clearInterval(tick);
    clearTimeout(auto);
    if (rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        /* already stopped */
      }
    }
  };
  rec.ondataavailable = (e) => {
    if (e.data && e.data.size) chunks.push(e.data);
  };
  rec.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());
    if (keep) onDone(new Blob(chunks, { type: rec.mimeType || type || 'audio/webm' }));
  };
  rec.start(250);
  onTick(0);
  return {
    stop: end,
    cancel: () => {
      keep = false;
      end();
    },
  };
}
