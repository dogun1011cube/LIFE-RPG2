import { stopVoice } from '../audio/voice';
import type { LineVoice } from '../audio/voice';
import { getMonster } from '../data/monsters';
import type { BgId } from '../data/world';
import type { BattleEvent, MonsterInstance } from '../game/battle';
import { drawAmbient, getBackground, GROUND_Y, VH, VW } from './backgrounds';
import { dens, iconCanvas, makeCanvas, monsterCanvas, RES, sh, silhouette, spriteCanvas, sw } from './draw';
import { PETS } from '../data/pets';
import type { PetKind } from '../data/pets';
import { ATK_INFO } from '../data/characters';
import type { HeroSpriteId } from './sprites';
import type { HeroLook } from './heroFx';
import { drawEpicFx, drawHeroBack, drawHeroFront, EPIC_COLORS, epicCast, epicHit, epicOutro, isChaos, isEpicFx, playTransform } from './heroFx';
import { drawVfx, vfxDuration } from './fxSheets';
import type { VfxName } from './fxSheets';
import type { SceneTrait } from './traitFx';
import { drawMonsterTraits, drawTraitFx, drawTraitsBack, drawTraitsFront, emptyTrait, playBotBlock, playFollowUp, playForesight, playTrait } from './traitFx';
import { Camera, easeInOut as camEase } from './camera';
import type { Ease, Shot } from './camera';
import { Cine } from './cine';
import * as direct from './direct';

// ─────────────────────────────────────────────────────────────
// Canvas battle renderer (logical 320×180, scaled up pixelated).
// The battle engine produces BattleEvents; `play(ev)` animates each
// one and resolves when the animation is done.
// ─────────────────────────────────────────────────────────────

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: string;
  size: number;
  grav: number;
  /** Additive glow with a soft halo. */
  glow?: boolean;
  shape?: 'sq' | 'plus' | 'spark' | 'ring';
  /** Velocity damping per second (0 = none). */
  drag?: number;
}

interface FloatText {
  text: string;
  x: number;
  y: number;
  t0: number;
  dur: number;
  color: string;
  size: number;
  label?: string;
}

export interface Fx {
  kind: string;
  t0: number;
  dur: number;
  x: number;
  y: number;
  x2?: number;
  y2?: number;
  color?: string;
  color2?: string;
  crit?: boolean;
  /** Radius / start-end radius, angles, width, vertical squash, variant seed. */
  r?: number;
  r2?: number;
  a?: number;
  a2?: number;
  w?: number;
  squash?: number;
  seed?: number;
  layer?: 'back';
  /** Sprite drawn by the phantom / clone effects. */
  sprite?: string;
}

export interface SkillCtx {
  fx: string;
  ult: boolean;
  color: string;
  /** pAttack events already played for this cast. */
  n: number;
  /** Hits the skill will land (when the engine says so). */
  hits?: number;
}

/** Cinematic letterbox of a chaos skill: the skill's name on top and the character's line as a subtitle. */
export interface Caption {
  t0: number;
  /** Set when the skill ends: the bars close over a short fade. */
  end?: number;
  name: string;
  key: string;
  line?: string;
  color: string;
  color2: string;
  ult: boolean;
  /** When the subtitle starts typing (ms after t0, already divided by speed). */
  lineAt: number;
  /** The line said out loud (대사 음성): the subtitle types along with it, and the scene lasts as long. */
  voice?: LineVoice;
  /** Letters of the line typed so far (never goes back). */
  typed?: number;
}

interface CutIn {
  t0: number;
  dur: number;
  name: string;
  key: string;
  color: string;
  /** Layered cut-in of evolved / chaos ultimates and transformations. */
  epic?: boolean;
  color2?: string;
  label?: string;
}

interface SceneMonster {
  inst: MonsterInstance;
  img: HTMLCanvasElement;
  scale: number;
  slime: boolean;
  float: boolean;
  crown: boolean;
  x: number;
  y: number;
  alpha: number;
  offX: number;
  offY: number;
  flashUntil: number;
  shakeUntil: number;
  cut: { t0: number; alive: boolean } | null;
  dying: { t0: number; kind: 'cut' | 'dissolve' } | null;
  enterT0: number;
  charging: boolean;
  gone: boolean;
  /** Actions the monster still loses (stun stars over its head). */
  stun: number;
}

export const FX_COLOR: Record<string, string> = {
  slash: '#a5d8ff', gravity: '#b197fc', cleave: '#ff8787', insight: '#ffe066',
  orb: '#74c0fc', formula: '#9775fa', chain: '#66f0ff', nova: '#ffe066',
  fire: '#ff922b', firepillar: '#ff922b', blaze: '#ff5a1f', meteor: '#ff6b35',
  poison: '#94d82d', venom: '#82c91e', mist: '#a9e34b', plague: '#b2f542',
  holy: '#ffe066', holypillar: '#fff3bf', heal: '#8ce99a', judge: '#ffd43b',
};
/** Second colour of each skill (rings, sparks, cut-in banner). */
export const FX_COLOR2: Record<string, string> = {
  slash: '#ffffff', gravity: '#5f3dc4', cleave: '#ffe3e3', insight: '#ffffff',
  orb: '#d0ebff', formula: '#4dabf7', chain: '#ffffff', nova: '#ffffff',
  fire: '#ffe066', firepillar: '#ffe066', blaze: '#ffd43b', meteor: '#ffe066',
  poison: '#d8f5a2', venom: '#9c36b5', mist: '#e9fac8', plague: '#9c36b5',
  holy: '#ffffff', holypillar: '#ffe066', heal: '#ffffff', judge: '#ffffff',
};
for (const [k, [a, b]] of Object.entries(EPIC_COLORS)) {
  FX_COLOR[k] = a;
  FX_COLOR2[k] = b;
}
export const MELEE_FX: string[] = ['slash', 'cleave', 'insight', 'gravity', 'melee', 'tt_fist'];

const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

interface ScenePet {
  kind: PetKind;
  secret: boolean;
  /** The GOD pet: drawn bigger, with rays, a rainbow halo and orbiting sparkles. */
  god: boolean;
  /** The World Creator: drawn at 48px with angel / demon light, gold halo and two orbs. */
  creator: boolean;
  /** Which PET_SPOTS entry it floats at (the World Creator takes the high spot above the hero). */
  spot: number;
  awaken: number;
  img: HTMLCanvasElement;
  offX: number;
  offY: number;
}

/** Rainbow used by the GOD pet's effects. */
const GOD_RAINBOW = ['#ff4d6d', '#ff922b', '#ffe066', '#69db7c', '#4dd8ff', '#5c7cfa', '#b197fc', '#f783ac'];
/** World Creator colours: light (angel side) and dark (demon side). */
const CREATOR_LIGHT = ['#ffffff', '#fff3bf', '#ffe066', '#ffe98a'];
const CREATOR_DARK = ['#ff2d55', '#a3123a', '#8f3dff', '#ff3dbe'];
/** Extra offset of the World Creator from its pet spot (it is twice a normal pet's size). */
const CREATOR_LIFT = { x: -8, y: -10 };

/** Where each deployed pet floats, relative to the hero's feet (lead, 2nd, 3rd). */
const PET_SPOTS = [
  { x: -30, y: -54 },
  { x: -56, y: -26 },
  { x: 4, y: -84 },
];

export class BattleScene {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  raf = 0;
  start0 = performance.now();
  bg: BgId = 'forest';
  heroImg: HTMLCanvasElement;
  heroAura: string | null = null;
  /** Evolution stage / witch form look (glow, wings, crown, form decorations). */
  heroLook: HeroLook | null = null;
  /** Marvel form traits on the field (Doombots, Kang variants, stones, shield, reactor, debuffs). */
  trait: SceneTrait = emptyTrait();
  /** Deployed pets, lead first (each floats at its own spot next to the hero). */
  pets: ScenePet[] = [];
  hero = { x: 72, y: GROUND_Y + 8, offX: 0, offY: 0, flashUntil: 0, flashColor: '#ff4d4d', guardUntil: 0, alpha: 1, down: false, castUntil: 0, castColor: '#ffffff' };
  /** The skill being cast (between its pSkill event and the monster's turn). */
  skill: SkillCtx | null = null;
  /** Darkens the background behind the fighters while a skill plays. */
  dimAlpha = 0;
  private dimTarget = 0;
  cutin: CutIn | null = null;
  caption: Caption | null = null;
  /** Called at the moment a skill hit lands (sound + HP bar in the UI). */
  onImpact: ((big: boolean) => void) | null = null;
  monster: SceneMonster | null = null;
  particles: Particle[] = [];
  texts: FloatText[] = [];
  fx: Fx[] = [];
  shakeUntil = 0;
  shakeMag = 0;
  flash: { until: number; t0: number; color: string } | null = null;
  glitchUntil = 0;
  reduceMotion = false;
  /** Camera work, hit-stops and impact frames (the "전투 카메라 연출" setting). */
  cinematic = true;
  /** The battle camera (zoom, pan, tilt, reverse shot) the world is drawn through. */
  cam = new Camera();
  /** Screen-space layers: focus / speed lines, zoom blur, RGB split, bars, stamped words. */
  cine = new Cine();
  /** Anime impact frames: a few frames of the scene inverted / as white silhouettes on black (real-time). */
  impactFx: { t0: number; frames: ('invert' | 'mono')[]; ms: number; color: string; x: number; y: number } | null = null;
  /** Where the hero / monster were drawn last frame (world units), for silhouettes in impact frames. */
  private heroRect: { img: HTMLCanvasElement; x: number; y: number; w: number; h: number } | null = null;
  private monsterRect: { img: HTMLCanvasElement; x: number; y: number; w: number; h: number } | null = null;
  /** The scene clock: it runs at `rate` (0 during a hit-stop, < 1 in slow motion). */
  private clk = { v: performance.now(), r: performance.now(), rate: 1 };
  private freezeUntil = 0;
  private slowUntil = 0;
  private slowRate = 1;
  private rateTimer = 0;
  /** The battle speed (×1, ×2 …) picked on the battle screen. */
  battleSpeed = 1;
  /** A chaos skill's tempo: its scene runs this much faster so it ends with a short line (1 = normal). */
  tempo = 1;
  /** Everything in the scene runs at this speed; setting it sets the battle speed. */
  get speed() {
    return this.battleSpeed * this.tempo;
  }
  set speed(v: number) {
    this.battleSpeed = v;
  }
  private destroyed = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    // the backing store is RES× the logical 320×180 so double-detail sprites keep every pixel
    canvas.width = VW * RES;
    canvas.height = VH * RES;
    this.ctx = canvas.getContext('2d')!;
    this.ctx.imageSmoothingEnabled = false;
    this.heroImg = spriteCanvas('hero');
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.rateTimer);
    if (this.caption?.voice) stopVoice();
  }

  get t() {
    return (this.now() - this.start0) / 1000;
  }

  /** Scene time (ms): stands still during a hit-stop and crawls in slow motion. */
  now() {
    return this.clk.v + (performance.now() - this.clk.r) * this.clk.rate;
  }

  /** A performance.now() timestamp (voice clips) on the scene clock. */
  fromReal(ts: number) {
    return this.now() - (performance.now() - ts);
  }

  /** Waits `ms` of scene time at ×1 (shorter at higher battle speeds, longer through hit-stops / slow motion). */
  wait(ms: number) {
    const end = this.now() + ms / this.speed;
    return new Promise<void>((r) => {
      const tick = () => {
        if (this.destroyed) return r();
        const left = end - this.now();
        if (left <= 0) return r();
        setTimeout(tick, this.clk.rate > 0 ? Math.max(1, left / this.clk.rate) : 16);
      };
      tick();
    });
  }

  private setRate(rate: number) {
    if (rate === this.clk.rate) return;
    const v = this.now();
    this.clk = { v, r: performance.now(), rate };
  }

  /** Re-derives the clock rate from the running hit-stop / slow motion, and wakes up when one ends. */
  private updateRate() {
    clearTimeout(this.rateTimer);
    const t = performance.now();
    const rate = t < this.freezeUntil ? 0 : t < this.slowUntil ? this.slowRate : 1;
    this.setRate(rate);
    const next = [this.freezeUntil, this.slowUntil].filter((x) => x > t);
    if (next.length && !this.destroyed) this.rateTimer = window.setTimeout(() => this.updateRate(), Math.min(...next) - t + 1);
  }

  /** Freezes the scene for `ms` (real ms at ×1) on an impact — the screen shake keeps going. */
  hitStop(ms: number) {
    if (!this.camOn || ms <= 0) return;
    this.freezeUntil = Math.max(this.freezeUntil, performance.now() + ms / this.battleSpeed);
    this.updateRate();
  }

  /** Slow motion: the scene runs at `rate` for `ms` real ms (at ×1). */
  slowMo(rate: number, ms: number) {
    if (!this.camOn || ms <= 0) return;
    this.slowRate = rate;
    this.slowUntil = Math.max(this.slowUntil, performance.now() + ms / this.battleSpeed);
    this.updateRate();
  }

  /** Camera work is on (setting) and motion isn't reduced. */
  get camOn() {
    return this.cinematic && !this.reduceMotion;
  }

  /** Moves the camera to a shot over `ms` (scene ms at ×1; 0 = a cut). */
  shot(s: Shot, ms = 0, ease: Ease = camEase) {
    if (!this.camOn) return;
    this.cam.go(s, ms / this.speed, this.now(), ease);
  }

  /** Back to the whole stage. */
  wide(ms = 420, ease: Ease = camEase) {
    if (!this.camOn) {
      this.cam.reset();
      return;
    }
    this.cam.go({ x: VW / 2, y: VH / 2, zoom: 1, rot: 0, flip: 1 }, ms / this.speed, this.now(), ease);
  }

  /** Impact frames: `frames` (each ~`ms` real ms at ×1) flashed over the scene. */
  impactFrames(frames: ('invert' | 'mono')[], color: string, x: number, y: number, ms = 45) {
    if (!this.camOn) return;
    this.impactFx = { t0: performance.now(), frames, ms: ms / this.battleSpeed, color, x, y };
  }

  setBackground(bg: BgId) {
    this.bg = bg;
  }

  setHero(sprite: HeroSpriteId, palette: Record<string, string>, aura: string | null, look: HeroLook | null = null) {
    this.heroImg = spriteCanvas(sprite, palette);
    this.heroAura = aura;
    this.heroLook = look;
  }

  /** Matches the trait figures / gauges to the battle state. */
  syncTrait(t: SceneTrait) {
    this.trait = { ...t, snap: this.trait.snap };
  }

  /** The pet floating next to the hero (null = none) — kept for single-pet callers. */
  setPet(kind: PetKind | null, secret = false, awakened = false) {
    this.setPets(kind ? [{ kind, secret, awaken: awakened ? 1 : 0 }] : []);
  }

  /** Every deployed pet, lead first. */
  setPets(list: { kind: PetKind; secret?: boolean; awaken?: number }[]) {
    this.pets = list
      .slice(0, PET_SPOTS.length)
      .map((p, i) => ({ kind: p.kind, secret: !!p.secret, god: !!PETS[p.kind]?.god, creator: !!PETS[p.kind]?.creator, spot: i, awaken: p.awaken ?? 0, img: iconCanvas('pet_' + p.kind, PETS[p.kind].color), offX: 0, offY: 0 }));
    // the 48px World Creator floats above the hero's head (the 3rd spot); the pet there swaps with it
    const c = this.pets.findIndex((p) => p.creator);
    const top = PET_SPOTS.length - 1;
    if (c >= 0 && c !== top) {
      const other = this.pets.find((p) => p.spot === top);
      if (other) other.spot = c;
      this.pets[c].spot = top;
    }
  }

  private petAt(slot = 0): ScenePet | null {
    return this.pets[slot] ?? this.pets[0] ?? null;
  }

  petCenter(slot = 0) {
    const p = this.petAt(slot);
    const spot = PET_SPOTS[p?.spot ?? Math.min(slot, PET_SPOTS.length - 1)];
    // the 48px World Creator floats a little higher still so it clears the hero's head
    const lift = p?.creator ? CREATOR_LIFT : { x: 0, y: 0 };
    return { x: this.hero.x + spot.x + lift.x + (p?.offX ?? 0), y: this.hero.y + spot.y + lift.y + (p?.offY ?? 0) };
  }

  setMonster(inst: MonsterInstance, entering = true) {
    const def = getMonster(inst.defId);
    const scale = Math.round(4 * (def.scale ?? 1) * 2) / 2;
    this.monster = {
      inst,
      img: monsterCanvas(inst.defId),
      scale,
      slime: def.family === 'slime' || def.sprite === 'slime',
      float: !!def.float,
      crown: !!def.crown,
      x: 228,
      y: GROUND_Y + 10,
      alpha: entering ? 0 : 1,
      offX: 0,
      offY: 0,
      flashUntil: 0,
      shakeUntil: 0,
      cut: null,
      dying: null,
      enterT0: entering ? this.now() : 0,
      charging: false,
      gone: false,
      stun: 0,
    };
    if (entering) direct.entrance(this);
  }

  monsterCenter() {
    const m = this.monster;
    if (!m) return { x: 228, y: 110, w: 40, h: 40 };
    const w = sw(m.img) * m.scale;
    const h = sh(m.img) * m.scale;
    return { x: m.x, y: m.y - h / 2 + (m.float ? -8 : 0), w, h };
  }

  heroCenter() {
    return { x: this.hero.x + this.hero.offX, y: this.hero.y - 26 };
  }

  // ── particles & texts ──
  burst(x: number, y: number, color: string | string[], n: number, speed = 60, grav = 80, size = 2, life = 0.7, glow = false, shape: Particle['shape'] = 'sq', drag = 0) {
    if (this.reduceMotion) n = Math.ceil(n / 3);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.3 + Math.random() * 0.7);
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - speed * 0.3,
        life: life * (0.6 + Math.random() * 0.6),
        max: life,
        color: Array.isArray(color) ? color[i % color.length] : color,
        size,
        grav,
        glow,
        shape,
        drag,
      });
    }
  }

  /** Glowing sparks flying out in all directions (streaks). */
  sparks(x: number, y: number, colors: string[], n: number, speed = 140, life = 0.45) {
    this.burst(x, y, colors, n, speed, 60, 1, life, true, 'spark', 2.5);
  }

  /** Particles pulled in toward (x, y) from a ring around it. */
  converge(x: number, y: number, colors: string[], n: number, radius = 50, ms = 350) {
    if (this.reduceMotion) n = Math.ceil(n / 3);
    const t = ms / 1000 / this.speed;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = radius * (0.6 + Math.random() * 0.5);
      this.particles.push({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r * 0.8, vx: (-Math.cos(a) * r) / t, vy: (-Math.sin(a) * r * 0.8) / t, life: t, max: t, color: colors[i % colors.length], size: 2, grav: 0, glow: true });
    }
  }

  dimTo(alpha: number) {
    this.dimTarget = alpha;
  }

  endSkill() {
    this.skill = null;
    this.dimTo(0);
    if (!this.holdKill) direct.skillDone(this);
    else if (this.cine.bars) this.cine.bars.until = Math.min(this.cine.bars.until, performance.now() + 300);
    if (this.caption && !this.caption.end) this.caption.end = this.now() + 380 / this.speed;
    this.tempo = 1;
  }

  /** Ends the running skill, letting a chaos skill's afterglow play out first. */
  async finishSkill() {
    const sk = this.skill;
    if (!sk) return;
    this.skill = null;
    if (isChaos(sk.fx) && !this.holdKill && this.camOn) {
      // the aftermath: drift back to a medium shot while it glows out
      const c = this.monsterCenter();
      this.shot({ x: c.x - 40, y: c.y, zoom: 1.25, rot: 0, flip: 1 }, 900);
    }
    await epicOutro(this, sk);
    this.skill = sk;
    this.endSkill();
    this.onSkillDone?.();
  }

  /** Called when a skill's scene (cast, hits, aftermath) has finished playing. */
  onSkillDone?: () => void;

  /** Called once a turn's events are all played. */
  async settle() {
    if (this.skill) await this.finishSkill();
  }

  text(text: string, x: number, y: number, color: string, size = 12, label?: string, dur = 950) {
    this.texts.push({ text, x, y, t0: this.now(), dur, color, size, label });
  }

  /** Like text(), but rises above any floating text it would overlap (announcements, not damage numbers). */
  say(text: string, x: number, y: number, color: string, size = 12, label?: string, dur = 950) {
    const now = this.now();
    const wOf = (t: string, sz: number) => [...t].reduce((a, ch) => a + (ch.charCodeAt(0) > 0x1100 ? sz : sz * 0.62), 0);
    const box = (t: string, sz: number, lb?: string) => ({ w: Math.max(wOf(t, sz), lb ? wOf(lb, 8) : 0), h: sz + (lb ? 9 : 0) });
    const me = box(text, size, label);
    for (let guard = 0; guard < 10; guard++) {
      let top = Infinity;
      for (const ft of this.texts) {
        const k = (now - ft.t0) / ft.dur;
        if (k < 0 || k >= 1) continue;
        const fy = ft.y - ease(k) * 16;
        const o = box(ft.text, ft.size, ft.label);
        if (Math.abs(ft.x - x) < (me.w + o.w) / 2 && y - me.h < fy + 2 && fy - o.h < y + 2) top = Math.min(top, fy - o.h);
      }
      if (top === Infinity) break;
      y = top - 3;
    }
    this.text(text, x, Math.max(me.h + 18, y), color, size, label, dur); // room to float up without leaving the canvas
  }

  shake(ms: number, mag: number) {
    if (this.reduceMotion) return;
    this.shakeUntil = this.now() + ms;
    this.shakeMag = mag;
  }

  screenFlash(color: string, ms: number) {
    this.flash = { until: this.now() + ms, t0: this.now(), color };
  }

  addFx(f: Omit<Fx, 't0'>) {
    const fx = { ...f, t0: this.now() };
    this.fx.push(fx);
    direct.onFx(this, fx);
  }

  /** A hand-drawn pixel effect sheet played at (x, y) in `color` (`delay` ms at ×1 before it starts; `sy` squashes it onto the ground). */
  vfx(name: VfxName, x: number, y: number, color: string, scale = 1, rot = 0, opts: { delay?: number; sy?: number; back?: boolean } = {}) {
    this.fx.push({
      kind: 'vfx',
      sprite: name,
      t0: this.now() + (opts.delay ?? 0) / this.speed,
      dur: vfxDuration(name),
      x,
      y,
      color,
      r: scale,
      a: rot,
      squash: opts.sy,
      layer: opts.back ? 'back' : undefined,
    });
  }

  /** The finishing blow's shot is holding on the monster (don't pull out until it is gone). */
  holdKill = false;
  /** Bumped at every beat of the fight (cast, hit, impact …): scripted camera moves from an older beat are dropped. */
  camBeat = 0;

  // ── tweens ──
  tween(ms: number, fn: (k: number) => void) {
    return new Promise<void>((resolve) => {
      const t0 = this.now();
      const dur = ms / this.speed;
      const step = () => {
        if (this.destroyed) return resolve();
        const k = Math.min(1, (this.now() - t0) / dur);
        fn(k);
        if (k >= 1) resolve();
        else requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }

  async heroDash(out: number) {
    await this.tween(150, (k) => (this.hero.offX = ease(k) * out));
  }

  async heroBack() {
    const from = this.hero.offX;
    await this.tween(180, (k) => (this.hero.offX = from * (1 - easeInOut(k))));
  }

  async monsterLunge() {
    const m = this.monster;
    if (!m) return;
    await this.tween(130, (k) => (m.offX = -ease(k) * 34));
  }

  async monsterBack() {
    const m = this.monster;
    if (!m) return;
    const from = m.offX;
    await this.tween(170, (k) => (m.offX = from * (1 - easeInOut(k))));
  }

  monsterHit(crit: boolean, dies: boolean) {
    const m = this.monster;
    if (!m) return;
    const now = this.now();
    m.flashUntil = now + 120;
    m.shakeUntil = now + (crit ? 300 : 180);
    if (m.slime) m.cut = { t0: now, alive: !dies };
    const c = this.monsterCenter();
    this.burst(c.x, c.y, crit ? ['#ffe066', '#ffffff', '#ff922b'] : ['#ffffff', '#dee2e6'], crit ? 22 : 12, crit ? 110 : 70, 120);
    if (crit) {
      this.shake(260, 4);
      this.screenFlash('rgba(255,240,180,0.35)', 140);
    } else this.shake(120, 2);
  }

  // ── main entry ──
  async play(ev: BattleEvent): Promise<void> {
    const m = this.monster;
    if (this.skill && ev.k !== 'pAttack' && ev.k !== 'pHeal' && ev.k !== 'pBuff' && ev.k !== 'pSkill' && ev.k !== 'trait') await this.finishSkill();
    switch (ev.k) {
      case 'pSkill': {
        await this.castSkill(ev.fx, ev.name, ev.key, ev.ult, ev.hits, ev.line, ev.id);
        break;
      }
      case 'trait': {
        await playTrait(this, ev);
        break;
      }
      case 'followUp': {
        await playFollowUp(this, ev, () => {
          const cb = this.onImpact;
          this.onImpact = null;
          cb?.(ev.kind === 'botBlast');
        });
        break;
      }
      case 'pAttack': {
        if (this.skill) {
          const sk = this.skill;
          await this.skillHit(ev, sk);
          sk.n++;
          break;
        }
        const c = this.monsterCenter();
        const melee = MELEE_FX.includes(ev.fx);
        const dies = ev.mHp <= 0;
        const col = FX_COLOR[ev.fx] || '#74c0fc';
        if (melee) {
          if (ev.hitIndex === 0) await this.heroDash(48);
          if (ev.fx === 'insight') {
            this.addFx({ kind: 'reticle', dur: 260, x: c.x, y: c.y });
            await this.wait(220);
          }
          if (ev.fx === 'gravity') {
            this.addFx({ kind: 'gravity', dur: 520, x: c.x, y: c.y });
            await this.wait(260);
          }
          this.addFx({ kind: 'slash', dur: 240, x: c.x, y: c.y, crit: ev.crit, color: ev.fx === 'gravity' ? '#b197fc' : ev.fx === 'insight' ? '#ffe066' : ev.fx === 'cleave' ? '#ffa8a8' : '#ffffff' });
        } else if (ev.fx === 'firepillar' || ev.fx === 'holypillar') {
          this.addFx({ kind: 'pillar', dur: 520, x: c.x, y: c.y + c.h / 2, color: col });
          await this.wait(300);
          this.burst(c.x, c.y, [col, '#ffffff'], 18, 80, -30);
        } else if (ev.fx === 'nova' || ev.fx === 'meteor' || ev.fx === 'judge' || ev.fx === 'plague' || ev.fx === 'mist') {
          if (ev.fx === 'meteor') {
            this.addFx({ kind: 'pillar', dur: 450, x: c.x, y: c.y + c.h / 2, color: '#ff6b35' });
            await this.wait(240);
          }
          this.addFx({ kind: 'nova', dur: ev.fx === 'mist' ? 900 : 700, x: c.x, y: c.y, color: col });
          if (ev.fx !== 'mist') this.screenFlash(ev.fx === 'plague' ? 'rgba(160,230,60,0.35)' : ev.fx === 'meteor' ? 'rgba(255,140,60,0.5)' : 'rgba(255,250,220,0.6)', 260);
          await this.wait(300);
        } else {
          // projectile from the hero
          const h = this.heroCenter();
          this.addFx({ kind: 'orb', dur: 260, x: h.x + 10, y: h.y, x2: c.x, y2: c.y, color: col });
          await this.wait(250);
          this.burst(c.x, c.y, [col, '#ffffff'], 16, 90, 40);
        }
        if (ev.miss) {
          this.text('MISS', c.x, c.y - c.h / 2, '#adb5bd', 11);
          this.monsterDodge();
          await this.wait(220);
        } else {
          this.monsterHit(ev.crit, dies);
          direct.basicHit(this, ev, col, melee);
          const label = ev.crit ? 'CRITICAL!' : ev.aff === 'weak' ? 'WEAK!' : ev.aff === 'resist' ? 'RESIST' : ev.aff === 'immune' ? 'IMMUNE' : undefined;
          const color = ev.crit ? '#ffe066' : ev.aff === 'weak' ? '#ffa94d' : ev.aff === 'resist' || ev.aff === 'immune' ? '#adb5bd' : '#ffffff';
          this.text(String(ev.dmg), c.x + (ev.hitIndex - 1) * 10, c.y - c.h / 2 + 4, color, ev.crit ? 17 : 13, label);
          await this.wait(m?.slime ? 380 : 260);
        }
        if (melee && this.hero.offX !== 0) await this.heroBack();
        if (!dies && !this.holdKill) direct.settle(this, 300);
        break;
      }
      case 'petSkill': {
        // awakening cut-in: the pet flares up and calls its skill name
        const pet = this.petAt(ev.slot);
        const p = this.petCenter(ev.slot);
        direct.petCall(this, p, PETS[ev.kind].color, !!(pet?.god || pet?.creator));
        if (pet?.creator) {
          await this.creatorSkill(pet, p, ev.name, ev.level ?? 1);
          direct.settle(this, 420);
          break;
        }
        if (pet?.god) {
          await this.godSkill(pet, p, ev.name, ev.level ?? 1);
          direct.settle(this, 420);
          break;
        }
        const color = PETS[ev.kind].color;
        const lv = ev.level ?? 1;
        this.burst(p.x, p.y, [color, '#ffffff', '#e599f7'], 22 + lv * 6, 100 + lv * 12, -20, 2, 0.8, true, 'spark');
        this.text(ev.name, p.x + 20, p.y - 26, '#f3d9fa', 15, lv > 1 ? `AWAKEN Lv.${lv}` : 'AWAKEN', 1300);
        await this.tween(260, (k) => pet && (pet.offY = -Math.sin(k * Math.PI) * 14));
        await this.wait(220);
        direct.settle(this, 360);
        break;
      }
      case 'petAct': {
        const c = this.monsterCenter();
        const color = PETS[ev.kind].color;
        const pet = this.petAt(ev.slot);
        direct.petHit(this, ev.hitIndex === 0);
        if (pet?.creator) {
          this.creatorHit(ev.slot ?? 0, c, ev.dmg, ev.hitIndex);
          await this.wait(130);
          break;
        }
        if (pet?.god) {
          this.godHit(ev.slot ?? 0, c, ev.type ? ATK_INFO[ev.type].color : '#ffe066', ev.dmg, ev.hitIndex);
          await this.wait(150);
          break;
        }
        if (ev.hitIndex === 0) await this.tween(140, (k) => pet && (pet.offX = ease(k) * 70));
        if (this.monster) this.monster.flashUntil = this.now() + 90;
        this.burst(c.x - 6 + ev.hitIndex * 8, c.y, [color, '#ffffff'], 12, 70, 20);
        this.text(String(ev.dmg), c.x + ev.hitIndex * 10, c.y - c.h / 2, color, 12, 'PET');
        await this.wait(200);
        const from = pet?.offX ?? 0;
        await this.tween(160, (k) => pet && (pet.offX = from * (1 - easeInOut(k))));
        if (!this.holdKill) direct.settle(this, 300);
        break;
      }
      case 'mDot': {
        const c = this.monsterCenter();
        const col = ev.kind === 'burn' ? ['#ff922b', '#ffe066', '#e03131'] : ['#94d82d', '#5c940d', '#b57bff'];
        if (this.monster) this.monster.flashUntil = this.now() + 90;
        this.burst(c.x, c.y + c.h / 4, col, 12, 40, ev.kind === 'burn' ? -50 : -20);
        this.text(String(ev.dmg), c.x, c.y - c.h / 2, ev.kind === 'burn' ? '#ffa94d' : '#b2f542', 12, ev.kind === 'burn' ? 'BURN' : 'POISON');
        await this.wait(420);
        break;
      }
      case 'pHeal': {
        const h = this.heroCenter();
        this.addFx({ kind: 'heal', dur: 700, x: h.x, y: h.y });
        this.addFx({ kind: 'glow', dur: 600, x: h.x, y: h.y, r: 30, color: '#69db7c' });
        for (let i = 0; i < (this.reduceMotion ? 4 : 12); i++)
          this.particles.push({ x: h.x + (Math.random() - 0.5) * 34, y: h.y + 18 - Math.random() * 10, vx: 0, vy: -26 - Math.random() * 30, life: 0.9, max: 0.9, color: i % 3 ? '#8ce99a' : '#ffffff', size: 2, grav: 0, glow: true, shape: 'plus' });
        if (ev.hp > 0) this.text('+' + ev.hp, h.x, h.y - 28, '#69db7c', 13);
        if (ev.mp > 0) this.text('+' + ev.mp + ' MP', h.x + 4, h.y - 16, '#74c0fc', 10);
        await this.wait(560);
        break;
      }
      case 'pBuff': {
        const h = this.heroCenter();
        this.addFx({ kind: 'buff', dur: 700, x: h.x, y: h.y + 20, color: '#ffd43b' });
        await this.wait(520);
        break;
      }
      case 'pDot': {
        const h = this.heroCenter();
        this.hero.flashUntil = this.now() + 140;
        this.hero.flashColor = '#9be15d';
        this.burst(h.x, h.y, ['#9be15d', '#5c940d', '#b57bff'], 10, 40, -20);
        this.text(String(ev.dmg), h.x, h.y - 30, '#b2f2bb', 12, 'POISON');
        await this.wait(420);
        break;
      }
      case 'pDefend': {
        this.hero.guardUntil = this.now() + 99999;
        const h = this.heroCenter();
        this.burst(h.x + 14, h.y, ['#74c0fc', '#d0ebff'], 10, 40, 0);
        await this.wait(300);
        break;
      }
      case 'mCharge': {
        if (m && ev.charge) m.charging = true;
        direct.monsterCharge(this);
        const c = this.monsterCenter();
        this.burst(c.x, c.y, ['#7048e8', '#212529', '#ff4d6d'], 18, 50, -30);
        this.text('!', c.x, c.y - c.h / 2 - 6, '#ff4d6d', 20, undefined, 800);
        await this.wait(650);
        direct.settle(this, 300);
        break;
      }
      case 'mAttack': {
        if (!m) break;
        const h = this.heroCenter();
        const c = this.monsterCenter();
        if (m.charging) m.charging = false;
        direct.monsterWindup(this, ev.fx);
        if (ev.fx === 'magic' || ev.fx === 'death') {
          m.flashUntil = this.now() + 80;
          const col = ev.fx === 'death' ? '#9775fa' : '#ff6b6b';
          this.addFx({ kind: 'orb', dur: 280, x: c.x - 10, y: c.y, x2: h.x, y2: h.y, color: col });
          await this.wait(270);
        } else if (ev.fx === 'breath') {
          this.addFx({ kind: 'breath', dur: 600, x: c.x - 12, y: c.y, x2: h.x, y2: h.y });
          await this.wait(450);
        } else if (ev.fx === 'doom') {
          this.addFx({ kind: 'doom', dur: 900, x: VW / 2, y: VH / 2 - 10 });
          this.screenFlash('rgba(255,0,40,0.55)', 500);
          await this.wait(500);
        } else if (ev.fx === 'glitch') {
          this.glitchUntil = this.now() + 520;
          await this.wait(360);
        } else if (ev.fx === 'gold') {
          this.addFx({ kind: 'coins', dur: 600, x: h.x, y: 20 });
          await this.wait(380);
        } else {
          await this.monsterLunge();
        }
        const guarded = ev.guarded;
        if (ev.blocked) {
          await playBotBlock(this);
        } else if (ev.miss) {
          if (ev.foresight) await playForesight(this);
          else {
            this.text('MISS', h.x, h.y - 30, '#adb5bd', 11);
            await this.tween(160, (k) => (this.hero.offX = -Math.sin(k * Math.PI) * 10));
          }
        } else {
          if (ev.absorbed) {
            // the nano shield takes it
            this.addFx({ kind: 'hex', dur: 500, x: h.x, y: h.y, r: 26, color: '#4dd8ff', color2: '#ffd43b' });
            this.sparks(h.x + 16, h.y, ['#4dd8ff', '#ffffff', '#ffd43b'], 16, 120);
            this.text('-' + ev.absorbed, h.x + 10, h.y - 44, '#4dd8ff', 12, 'SHIELD');
          }
          if (ev.dmg > 0 || !ev.absorbed) {
            direct.heroHurt(this, ev.dmg, !!ev.crit, ev.fx === 'doom' || ev.fx === 'dark' || ev.fx === 'death');
            this.hero.flashUntil = this.now() + 160;
            this.hero.flashColor = ev.fx === 'dark' || ev.fx === 'death' ? '#9775fa' : '#ff4d4d';
            this.burst(h.x, h.y, guarded ? ['#74c0fc', '#ffffff'] : ['#ff6b6b', '#ffffff'], 12, 70, 120);
            this.shake(ev.crit || ev.dmg > 0 ? 200 : 100, ev.fx === 'doom' || ev.fx === 'dark' ? 5 : 3);
            this.text(String(ev.dmg), h.x, h.y - 30, guarded ? '#a5d8ff' : '#ff8787', ev.crit ? 16 : 13, guarded ? 'GUARD' : ev.crit ? 'CRITICAL!' : undefined);
            if (ev.fx === 'dark') this.addFx({ kind: 'slash', dur: 240, x: h.x, y: h.y, color: '#9775fa' });
          }
        }
        if (m.offX !== 0) await this.monsterBack();
        await this.wait(200);
        this.hero.guardUntil = 0;
        direct.settle(this, 360);
        break;
      }
      case 'mHeal': {
        const c = this.monsterCenter();
        this.burst(c.x, c.y, ['#69db7c', '#d3f9d8'], 14, 40, -40);
        this.text('+' + ev.hp, c.x, c.y - c.h / 2, '#69db7c', 12);
        await this.wait(450);
        break;
      }
      case 'mBuff': {
        const c = this.monsterCenter();
        this.addFx({ kind: 'buff', dur: 600, x: c.x, y: c.y + c.h / 2, color: '#ff6b6b' });
        await this.wait(500);
        break;
      }
      case 'mRevive': {
        if (!m) break;
        m.cut = null;
        m.dying = null;
        m.gone = false;
        m.alpha = 0;
        await this.tween(500, (k) => {
          m.alpha = k;
          m.offX = Math.sin(k * 40) * (1 - k) * 4;
        });
        m.offX = 0;
        break;
      }
      case 'mDefeated': {
        if (!m) break;
        m.charging = false;
        if (m.slime) {
          m.dying = { t0: this.now(), kind: 'cut' };
          setTimeout(() => {
            const c = this.monsterCenter();
            const pal = getMonster(m.inst.defId).colors?.b || '#51cf66';
            this.burst(c.x, m.y - 6, [pal, '#ffffff'], 26, 80, 160, 2, 0.9);
          }, 260 / this.speed);
          await this.wait(900);
        } else {
          this.dissolve();
          await this.wait(800);
        }
        m.gone = true;
        this.holdKill = false;
        direct.settle(this, 650);
        break;
      }
      case 'pTransform': {
        direct.transform(this, EPIC_COLORS[ev.form]?.[0] ?? '#e0aaff');
        await playTransform(this, ev.form, ev.from);
        break;
      }
      case 'mStun': {
        if (!m) break;
        m.stun = ev.turns;
        const c = this.monsterCenter();
        if (ev.skip) {
          this.text('행동 불가', c.x, c.y - c.h / 2 - 8, '#ffe066', 11, 'STUN', 900);
          this.burst(c.x, c.y - c.h / 2, ['#ffe066', '#ffffff'], 10, 50, 0, 1, 0.6, true, 'plus');
          m.shakeUntil = this.now() + 200;
          await this.wait(520);
        } else {
          this.text('STUN!', c.x, c.y - c.h / 2 - 10, '#ffe066', 14, `${ev.turns}턴`, 1000);
          this.addFx({ kind: 'shock', dur: 420, x: c.x, y: c.y - c.h / 2, r: 4, r2: 26, w: 2, color: '#ffe066', color2: '#ffffff' });
          this.burst(c.x, c.y - c.h / 2, ['#ffe066', '#ffffff'], 16, 70, 0, 1, 0.6, true, 'plus');
          await this.wait(420);
        }
        break;
      }
      case 'wave': {
        this.setMonster(ev.monster, true);
        await this.wait(500);
        break;
      }
      case 'escape': {
        if (ev.ok) {
          await this.tween(380, (k) => {
            this.hero.offX = -k * 90;
            this.hero.alpha = 1 - k;
          });
        }
        break;
      }
      case 'defeat': {
        this.hero.down = true;
        direct.defeat(this);
        this.screenFlash('rgba(120,0,0,0.5)', 600);
        await this.wait(700);
        break;
      }
      case 'victory':
        this.holdKill = false;
        direct.victory(this);
        await this.wait(200);
        break;
      default:
        break;
    }
  }

  // ── skills ─────────────────────────────────────────────────
  /** Cast animation: a name pop-up (or a full cut-in for R ultimates), dimmed background, glowing hero. */
  async castSkill(fx: string, name: string, key: string, ult: boolean, hits?: number, line?: string, skillId?: string) {
    const col = FX_COLOR[fx] || '#74c0fc';
    const col2 = FX_COLOR2[fx] || '#ffffff';
    this.skill = { fx, ult, color: col, n: 0, hits };
    direct.cast(this, fx, ult, col, col2, isChaos(fx));
    if (isEpicFx(fx)) return epicCast(this, fx, name, key, ult, line, skillId);
    const h = this.heroCenter();
    const melee = MELEE_FX.includes(fx);
    this.hero.castUntil = this.now() + (ult ? 1500 : 700) / this.speed;
    this.hero.castColor = col;
    if (ult) {
      this.dimTo(0.62);
      this.cutin = { t0: this.now(), dur: 1050 / this.speed, name, key, color: col };
      this.converge(h.x, h.y, [col, col2, '#ffffff'], 36, 56, 600);
      this.addFx({ kind: 'circle', dur: 1300, x: h.x, y: this.hero.y - 1, r: 30, squash: 0.32, color: col, color2: col2, layer: 'back' });
      this.shake(900, 1.5);
      await this.wait(1000);
      this.burst(h.x, h.y, [col, col2, '#ffffff'], 26, 120, 0, 2, 0.6, true, 'sq', 2);
    } else {
      this.dimTo(0.3);
      this.text(name, h.x + 8, h.y - 44, col, 10, `[${key}]`, 900);
      if (!melee || fx === 'gravity') this.addFx({ kind: 'circle', dur: 750, x: h.x, y: this.hero.y - 1, r: 22, squash: 0.32, color: col, color2: col2, layer: 'back' });
      for (let i = 0; i < (this.reduceMotion ? 4 : 14); i++)
        this.particles.push({ x: h.x + (Math.random() - 0.5) * 30, y: this.hero.y - Math.random() * 6, vx: 0, vy: -40 - Math.random() * 50, life: 0.6, max: 0.6, color: i % 2 ? col : col2, size: 1, grav: 0, glow: true });
      if (fx === 'heal') {
        this.addFx({ kind: 'beam', dur: 900, x: h.x, y: this.hero.y, w: 26, color: '#b2f2bb', color2: '#ffffff' });
        await this.wait(380);
      } else await this.wait(240);
    }
  }

  /** Damage text / monster reaction shared by every skill hit. */
  async impact(ev: Extract<BattleEvent, { k: 'pAttack' }>, sk: SkillCtx, opts: { big?: boolean; hold?: number } = {}) {
    const c = this.monsterCenter();
    const m = this.monster;
    const cb = this.onImpact;
    this.onImpact = null;
    cb?.(!!(opts.big || sk.ult));
    direct.impact(this, ev, sk, !!opts.big);
    if (ev.miss) {
      this.text('MISS', c.x, c.y - c.h / 2, '#adb5bd', 11);
      this.monsterDodge();
      await this.wait(220);
      return;
    }
    this.monsterHit(ev.crit, ev.mHp <= 0);
    if (opts.big || sk.ult) {
      this.shake(380, ev.crit ? 7 : 5);
      this.sparks(c.x, c.y, [sk.color, '#ffffff', FX_COLOR2[sk.fx] || '#ffffff'], 26, 170);
    }
    const label = ev.crit ? 'CRITICAL!' : ev.aff === 'weak' ? 'WEAK!' : ev.aff === 'resist' ? 'RESIST' : ev.aff === 'immune' ? 'IMMUNE' : sk.ult ? 'ULTIMATE' : undefined;
    const color = ev.crit ? '#ffe066' : ev.aff === 'weak' ? '#ffa94d' : ev.aff === 'resist' || ev.aff === 'immune' ? '#adb5bd' : sk.ult ? sk.color : '#ffffff';
    const size = sk.ult ? (ev.crit ? 22 : 19) : ev.crit ? 18 : 14;
    this.text(String(ev.dmg), c.x + (ev.hitIndex - 1) * 10, c.y - c.h / 2 + 4, color, size, label, sk.ult ? 1300 : 1000);
    await this.wait(opts.hold ?? (m?.slime ? 360 : 240));
  }

  /** Hero afterimages between two x offsets. */
  ghosts(fromX: number, toX: number, n: number, color: string) {
    for (let i = 0; i < n; i++) {
      const k = (i + 1) / (n + 1);
      this.fx.push({ kind: 'ghost', t0: this.now() + i * 18, dur: 320, x: this.hero.x + fromX + (toX - fromX) * k, y: this.hero.y, color });
    }
  }

  private async skillHit(ev: Extract<BattleEvent, { k: 'pAttack' }>, sk: SkillCtx) {
    direct.hitStart(this, ev, sk);
    if (await epicHit(this, ev, sk)) return;
    const c = this.monsterCenter();
    const h = this.heroCenter();
    const col = sk.color;
    const col2 = FX_COLOR2[sk.fx] || '#ffffff';
    const first = sk.n === 0;
    const back = { layer: 'back' as const };
    switch (sk.fx) {
      // ── Swordsman ──
      case 'slash': {
        if (first) {
          this.ghosts(0, 48, 3, col);
          await this.heroDash(48);
        }
        this.addFx({ kind: 'arc', dur: 300, x: c.x, y: c.y, r: 30, a: -2.6, a2: 0.7, w: 7, color: col, color2: col2 });
        this.addFx({ kind: 'glow', dur: 260, x: c.x, y: c.y, r: 34, color: col });
        await this.wait(110);
        this.sparks(c.x, c.y, [col, '#ffffff'], 16);
        await this.impact(ev, sk);
        break;
      }
      case 'gravity': {
        if (first) {
          this.ghosts(0, 40, 2, col);
          await this.heroDash(40);
          await this.tween(170, (k) => (this.hero.offY = -Math.sin(k * Math.PI * 0.5) * 34));
        }
        this.addFx({ kind: 'arc', dur: 280, x: c.x, y: c.y - 6, r: 34, a: -1.9, a2: 1.4, w: 8, color: col, color2: '#ffffff' });
        await this.tween(90, (k) => (this.hero.offY = -34 * (1 - k)));
        this.hero.offY = 0;
        const gy = (this.monster?.y ?? GROUND_Y + 10) - 2;
        this.addFx({ kind: 'crack', dur: 900, x: c.x, y: gy, r: 46, color: col, seed: Math.random() * 1000, ...back });
        this.addFx({ kind: 'shock', dur: 500, x: c.x, y: gy, r: 6, r2: 70, w: 4, squash: 0.3, color: col, color2: col2, ...back });
        this.burst(c.x, gy - 4, ['#ced4da', '#868e96', col], 22, 120, 260, 2, 0.8);
        this.screenFlash('rgba(151,117,250,0.35)', 160);
        await this.impact(ev, sk, { big: true });
        break;
      }
      case 'cleave': {
        if (first) {
          this.ghosts(0, 48, 3, col);
          await this.heroDash(48);
        }
        const dirs = [
          { a: -2.6, a2: 0.6 },
          { a: 2.5, a2: -0.7 },
          { a: -3.1, a2: 0.1 },
        ][sk.n % 3];
        this.hero.offX += sk.n % 2 ? -6 : 6;
        this.addFx({ kind: 'arc', dur: 240, x: c.x, y: c.y, r: 28 + sk.n * 3, a: dirs.a, a2: dirs.a2, w: 6, color: sk.n === 2 ? '#ffd43b' : col, color2: col2 });
        if (sk.n === 2) this.addFx({ kind: 'arc', dur: 260, x: c.x, y: c.y, r: 22, a: dirs.a2 + Math.PI, a2: dirs.a + Math.PI, w: 4, color: col, color2: '#ffffff' });
        await this.wait(80);
        this.sparks(c.x, c.y, [col, '#ffffff', '#ffd43b'], 12);
        await this.impact(ev, sk, { hold: 150 });
        break;
      }
      case 'insight': {
        // 일섬: vanish, a single line across the screen, then everything is cut
        const behind = (this.monster?.x ?? 228) + 46 - this.hero.x;
        this.ghosts(0, behind, 7, col);
        await this.tween(70, (k) => (this.hero.alpha = 1 - k));
        this.hero.offX = behind;
        this.addFx({ kind: 'line', dur: 820, x: c.x, y: c.y, color: col, color2: '#ffffff' });
        await this.tween(70, (k) => (this.hero.alpha = k));
        await this.wait(420);
        this.screenFlash('rgba(255,255,255,0.6)', 220);
        this.addFx({ kind: 'glow', dur: 500, x: c.x, y: c.y, r: 70, color: col });
        this.addFx({ kind: 'shock', dur: 600, x: c.x, y: c.y, r: 8, r2: 110, w: 3, color: '#ffffff', color2: col });
        this.addFx({ kind: 'shock', dur: 700, x: c.x, y: c.y, r: 4, r2: 70, w: 5, color: col, color2: '#ffffff' });
        await this.impact(ev, sk, { big: true, hold: 420 });
        await this.tween(80, (k) => (this.hero.alpha = 1 - k));
        this.hero.offX = 0;
        await this.tween(120, (k) => (this.hero.alpha = k));
        break;
      }
      // ── Mage ──
      case 'orb': {
        this.addFx({ kind: 'proj', dur: 300, x: h.x + 10, y: h.y, x2: c.x, y2: c.y, r: 5, color: col, color2: col2, seed: 1 });
        await this.wait(290);
        this.addFx({ kind: 'glow', dur: 380, x: c.x, y: c.y, r: 36, color: col });
        this.addFx({ kind: 'shock', dur: 420, x: c.x, y: c.y, r: 4, r2: 44, w: 3, color: col, color2: '#ffffff' });
        this.burst(c.x, c.y, [col, '#ffffff'], 20, 110, 0, 2, 0.5, true, 'sq', 3);
        await this.impact(ev, sk);
        break;
      }
      case 'formula': {
        this.addFx({ kind: 'circle', dur: 900, x: c.x, y: c.y, r: 30, squash: 1, color: col, color2: col2 });
        this.converge(c.x, c.y, [col, col2, '#ffffff'], 26, 54, 420);
        await this.wait(440);
        this.addFx({ kind: 'glow', dur: 450, x: c.x, y: c.y, r: 56, color: '#d0bfff' });
        this.addFx({ kind: 'shock', dur: 480, x: c.x, y: c.y, r: 6, r2: 74, w: 4, color: col, color2: col2 });
        this.screenFlash('rgba(208,191,255,0.45)', 180);
        this.burst(c.x, c.y, [col, col2, '#ffffff'], 30, 150, 0, 2, 0.6, true, 'sq', 3);
        await this.impact(ev, sk, { big: true });
        break;
      }
      case 'chain': {
        const ox = (Math.random() - 0.5) * c.w * 0.6;
        const oy = (Math.random() - 0.5) * c.h * 0.6;
        const from = first ? { x: h.x + 10, y: h.y - 4 } : { x: c.x + (Math.random() - 0.5) * 60, y: c.y - 60 };
        this.addFx({ kind: 'bolt', dur: 240, x: from.x, y: from.y, x2: c.x + ox, y2: c.y + oy, color: col, color2: '#ffffff' });
        await this.wait(70);
        this.screenFlash('rgba(160,240,255,0.3)', 90);
        this.addFx({ kind: 'glow', dur: 300, x: c.x + ox, y: c.y + oy, r: 30, color: col });
        this.addFx({ kind: 'shock', dur: 320, x: c.x + ox, y: c.y + oy, r: 3, r2: 34, w: 2, color: '#ffffff', color2: col });
        this.sparks(c.x + ox, c.y + oy, [col, '#ffffff'], 14, 150);
        await this.impact(ev, sk, { hold: 170 });
        break;
      }
      case 'nova': {
        const gy = (this.monster?.y ?? GROUND_Y + 10) - 1;
        this.addFx({ kind: 'circle', dur: 1300, x: c.x, y: gy, r: 54, squash: 0.32, color: col, color2: '#ffffff', ...back });
        this.addFx({ kind: 'rays', dur: 1100, x: c.x, y: c.y, r: 120, color: col, seed: Math.random() * 10 });
        this.converge(c.x, c.y, [col, '#ffffff', '#fff3bf'], 40, 80, 520);
        await this.wait(560);
        this.screenFlash('rgba(255,252,230,0.7)', 320);
        this.addFx({ kind: 'glow', dur: 700, x: c.x, y: c.y, r: 110, color: '#fff3bf' });
        for (let i = 0; i < 3; i++) this.fx.push({ kind: 'shock', t0: this.now() + i * 110, dur: 650, x: c.x, y: c.y, r: 6, r2: 120 + i * 20, w: 5 - i, color: i === 1 ? '#ffffff' : col, color2: '#ffffff' });
        this.burst(c.x, c.y, [col, '#ffffff', '#fff3bf'], 50, 200, 0, 2, 0.9, true, 'sq', 2);
        await this.impact(ev, sk, { big: true, hold: 480 });
        break;
      }
      // ── Pyromancer ──
      case 'fire': {
        this.addFx({ kind: 'proj', dur: 330, x: h.x + 10, y: h.y, x2: c.x, y2: c.y, r: 6, color: col, color2: col2, seed: 2 });
        await this.wait(320);
        this.addFx({ kind: 'glow', dur: 420, x: c.x, y: c.y, r: 42, color: '#ff922b' });
        this.addFx({ kind: 'shock', dur: 420, x: c.x, y: c.y, r: 4, r2: 46, w: 4, color: '#ff922b', color2: '#ffe066' });
        this.burst(c.x, c.y, ['#ff922b', '#ffe066', '#e03131', '#ffffff'], 26, 110, -60, 2, 0.8, true);
        await this.impact(ev, sk);
        break;
      }
      case 'firepillar': {
        const gy = (this.monster?.y ?? GROUND_Y + 10) - 1;
        this.addFx({ kind: 'circle', dur: 900, x: c.x, y: gy, r: 26, squash: 0.32, color: '#ff4500', color2: '#ffe066', ...back });
        await this.wait(260);
        this.addFx({ kind: 'flame', dur: 800, x: c.x, y: gy, w: 30, color: '#ff6b35', color2: '#ffe066' });
        this.screenFlash('rgba(255,140,60,0.35)', 200);
        await this.wait(200);
        this.addFx({ kind: 'shock', dur: 500, x: c.x, y: gy, r: 6, r2: 60, w: 4, squash: 0.3, color: '#ff922b', color2: '#ffe066', ...back });
        await this.impact(ev, sk, { big: true });
        break;
      }
      case 'blaze': {
        if (first) {
          this.converge(c.x, c.y, ['#ff922b', '#ffe066', '#e03131'], 40, 64, 380);
          this.addFx({ kind: 'circle', dur: 700, x: c.x, y: c.y, r: 34, squash: 1, color: '#ff4500', color2: '#ffd43b' });
          await this.wait(400);
          this.addFx({ kind: 'glow', dur: 450, x: c.x, y: c.y, r: 60, color: '#ff922b' });
          this.addFx({ kind: 'shock', dur: 500, x: c.x, y: c.y, r: 6, r2: 70, w: 5, color: '#ff4500', color2: '#ffe066' });
          this.burst(c.x, c.y, ['#ff922b', '#ffe066', '#e03131'], 34, 150, -40, 2, 0.8, true);
          await this.impact(ev, sk, { big: true });
        } else {
          // detonating every burn on the monster: a chain of explosions
          for (let i = 0; i < 4; i++) {
            const ex = c.x + (Math.random() - 0.5) * c.w * 0.9;
            const ey = c.y + (Math.random() - 0.5) * c.h * 0.8;
            this.addFx({ kind: 'glow', dur: 380, x: ex, y: ey, r: 34, color: '#ff922b' });
            this.addFx({ kind: 'shock', dur: 380, x: ex, y: ey, r: 3, r2: 38, w: 3, color: '#ffe066', color2: '#ff4500' });
            this.burst(ex, ey, ['#ff922b', '#ffe066', '#e03131'], 14, 120, -40, 2, 0.6, true);
            this.shake(120, 3);
            await this.wait(90);
          }
          this.screenFlash('rgba(255,120,40,0.55)', 240);
          await this.impact(ev, sk, { big: true });
        }
        break;
      }
      case 'meteor': {
        const gy = (this.monster?.y ?? GROUND_Y + 10) - 1;
        this.addFx({ kind: 'circle', dur: 1100, x: c.x, y: gy, r: 40, squash: 0.32, color: '#ff4500', color2: '#ffe066', ...back });
        this.addFx({ kind: 'meteor', dur: 650, x: c.x + 150, y: -50, x2: c.x, y2: c.y, r: 15, color: '#ff6b35', color2: '#fff3bf' });
        await this.wait(640);
        this.screenFlash('rgba(255,200,120,0.7)', 380);
        this.addFx({ kind: 'glow', dur: 900, x: c.x, y: c.y, r: 130, color: '#ff922b' });
        this.addFx({ kind: 'flame', dur: 900, x: c.x, y: gy, w: 54, color: '#ff4500', color2: '#ffe066' });
        for (let i = 0; i < 3; i++) this.fx.push({ kind: 'shock', t0: this.now() + i * 120, dur: 700, x: c.x, y: gy, r: 8, r2: 150 + i * 20, w: 6 - i * 1.5, squash: 0.35, color: i ? '#ffe066' : '#ff4500', color2: '#ffffff', layer: 'back' });
        this.addFx({ kind: 'embers', dur: 1400, x: VW / 2, y: -10 });
        this.burst(c.x, c.y, ['#ff922b', '#ffe066', '#e03131', '#ffffff'], 60, 230, 120, 3, 1.0, true);
        await this.impact(ev, sk, { big: true, hold: 520 });
        break;
      }
      // ── Toxicologist ──
      case 'poison': {
        this.addFx({ kind: 'proj', dur: 200, x: h.x + 10, y: h.y, x2: c.x, y2: c.y, r: 2, color: col, color2: col2, seed: 3 });
        await this.wait(190);
        this.addFx({ kind: 'glow', dur: 320, x: c.x, y: c.y, r: 26, color: col });
        this.burst(c.x, c.y, ['#94d82d', '#d8f5a2', '#5c940d'], 16, 90, 160, 2, 0.7);
        this.bubbles(c.x, c.y, 8);
        await this.impact(ev, sk);
        break;
      }
      case 'venom': {
        this.addFx({ kind: 'proj', dur: 300, x: c.x + 6, y: -16, x2: c.x, y2: c.y - 6, r: 7, color: '#82c91e', color2: '#9c36b5', seed: 4 });
        await this.wait(290);
        this.addFx({ kind: 'splat', dur: 900, x: c.x, y: c.y, r: 30, color: '#82c91e', color2: '#9c36b5', seed: Math.random() * 100 });
        this.burst(c.x, c.y, ['#82c91e', '#a9e34b', '#9c36b5', '#5c940d'], 30, 140, 260, 2, 0.9);
        this.bubbles(c.x, c.y, 14);
        this.screenFlash('rgba(130,201,30,0.3)', 160);
        await this.impact(ev, sk, { big: true });
        break;
      }
      case 'mist': {
        this.addFx({ kind: 'cloud', dur: 1300, x: c.x, y: c.y + 6, r: 40, color: '#a9e34b', color2: '#5c940d', seed: Math.random() * 100 });
        this.bubbles(c.x, c.y, 16);
        await this.wait(380);
        this.sparks(c.x, c.y, ['#e9fac8', '#a9e34b'], 12, 80);
        await this.impact(ev, sk);
        break;
      }
      case 'plague': {
        if (first) {
          this.addFx({ kind: 'skull', dur: 1100, x: c.x, y: c.y - c.h / 2 - 22, color: '#b2f542', color2: '#9c36b5' });
          this.addFx({ kind: 'cloud', dur: 1500, x: c.x, y: c.y + 8, r: 60, color: '#b2f542', color2: '#9c36b5', seed: Math.random() * 100 });
          await this.wait(560);
          this.screenFlash('rgba(150,230,40,0.5)', 300);
          for (let i = 0; i < 3; i++) this.fx.push({ kind: 'shock', t0: this.now() + i * 120, dur: 650, x: c.x, y: c.y, r: 6, r2: 110 + i * 15, w: 4, color: i % 2 ? '#9c36b5' : '#b2f542', color2: '#ffffff' });
          this.addFx({ kind: 'glow', dur: 700, x: c.x, y: c.y, r: 90, color: '#b2f542' });
          this.bubbles(c.x, c.y, 30);
          this.burst(c.x, c.y, ['#b2f542', '#9c36b5', '#d8f5a2'], 40, 180, 60, 2, 0.9, true);
          await this.impact(ev, sk, { big: true, hold: 420 });
        } else {
          for (let i = 0; i < 5; i++) {
            const ex = c.x + (Math.random() - 0.5) * c.w;
            const ey = c.y + (Math.random() - 0.5) * c.h * 0.9;
            this.addFx({ kind: 'glow', dur: 380, x: ex, y: ey, r: 30, color: i % 2 ? '#9c36b5' : '#b2f542' });
            this.addFx({ kind: 'shock', dur: 380, x: ex, y: ey, r: 3, r2: 34, w: 3, color: '#b2f542', color2: '#9c36b5' });
            this.bubbles(ex, ey, 6);
            await this.wait(80);
          }
          await this.impact(ev, sk, { big: true });
        }
        break;
      }
      // ── Cleric ──
      case 'holy': {
        this.addFx({ kind: 'proj', dur: 260, x: h.x + 10, y: h.y, x2: c.x, y2: c.y, r: 4, color: col, color2: '#ffffff', seed: 5 });
        await this.wait(250);
        this.addFx({ kind: 'cross', dur: 450, x: c.x, y: c.y, r: 34, color: col });
        this.addFx({ kind: 'glow', dur: 380, x: c.x, y: c.y, r: 36, color: '#fff3bf' });
        this.burst(c.x, c.y, ['#ffe066', '#ffffff'], 18, 100, 0, 2, 0.6, true, 'plus', 3);
        await this.impact(ev, sk);
        break;
      }
      case 'holypillar': {
        const gy = (this.monster?.y ?? GROUND_Y + 10) - 1;
        this.addFx({ kind: 'circle', dur: 1000, x: c.x, y: gy, r: 30, squash: 0.32, color: '#ffd43b', color2: '#ffffff', ...back });
        await this.wait(200);
        this.addFx({ kind: 'beam', dur: 750, x: c.x, y: gy, w: 30, color: '#fff3bf', color2: '#ffffff' });
        this.screenFlash('rgba(255,250,220,0.55)', 220);
        await this.wait(180);
        this.addFx({ kind: 'shock', dur: 520, x: c.x, y: gy, r: 6, r2: 64, w: 3, squash: 0.3, color: '#ffe066', color2: '#ffffff', ...back });
        this.burst(c.x, c.y, ['#ffe066', '#ffffff'], 24, 90, -30, 2, 0.8, true, 'plus', 2);
        await this.impact(ev, sk, { big: true });
        break;
      }
      case 'judge': {
        const gy = (this.monster?.y ?? GROUND_Y + 10) - 1;
        this.addFx({ kind: 'rays', dur: 1300, x: c.x, y: -20, r: 200, color: '#fff3bf', seed: Math.random() * 10 });
        this.addFx({ kind: 'circle', dur: 1300, x: c.x, y: gy, r: 46, squash: 0.32, color: '#ffd43b', color2: '#ffffff', ...back });
        this.addFx({ kind: 'sword', dur: 560, x: c.x, y: -80, y2: c.y + 6, color: '#ffd43b', color2: '#ffffff' });
        await this.wait(540);
        this.screenFlash('rgba(255,255,240,0.7)', 380);
        this.addFx({ kind: 'cross', dur: 800, x: c.x, y: c.y, r: 90, color: '#ffe066' });
        this.addFx({ kind: 'glow', dur: 800, x: c.x, y: c.y, r: 120, color: '#fff3bf' });
        for (let i = 0; i < 3; i++) this.fx.push({ kind: 'shock', t0: this.now() + i * 110, dur: 650, x: c.x, y: gy, r: 6, r2: 140 + i * 18, w: 5 - i, squash: 0.35, color: '#ffe066', color2: '#ffffff', layer: 'back' });
        this.burst(c.x, c.y, ['#ffe066', '#ffffff', '#fff3bf'], 50, 200, 30, 2, 1.0, true, 'plus', 2);
        await this.impact(ev, sk, { big: true, hold: 500 });
        break;
      }
      default: {
        this.addFx({ kind: 'glow', dur: 300, x: c.x, y: c.y, r: 30, color: col });
        await this.impact(ev, sk);
      }
    }
    if (this.hero.offX !== 0 && sk.fx !== 'insight') {
      // multi-hit melee skills come back after the last hit (next event is not a hit) — return now if this was the last
      const last = ev.mHp <= 0 || sk.fx !== 'cleave' || ev.hitIndex >= 2;
      if (last) {
        this.ghosts(this.hero.offX, 0, 2, col);
        await this.heroBack();
      }
    }
  }

  /** Rising poison bubbles. */
  bubbles(x: number, y: number, n: number) {
    if (this.reduceMotion) n = Math.ceil(n / 3);
    for (let i = 0; i < n; i++)
      this.particles.push({ x: x + (Math.random() - 0.5) * 40, y: y + (Math.random() - 0.3) * 30, vx: (Math.random() - 0.5) * 10, vy: -12 - Math.random() * 26, life: 0.8 + Math.random() * 0.6, max: 1.2, color: i % 3 ? '#a9e34b' : '#cc5de8', size: 2 + Math.round(Math.random() * 2), grav: 0, shape: 'ring' });
  }

  monsterDodge() {
    const m = this.monster;
    if (!m) return;
    void this.tween(220, (k) => (m.offX = Math.sin(k * Math.PI) * 14));
  }

  dissolve() {
    const m = this.monster;
    if (!m) return;
    const img = m.img;
    const data = img.getContext('2d')!.getImageData(0, 0, img.width, img.height).data;
    const w = sw(img) * m.scale;
    const h = sh(img) * m.scale;
    const x0 = m.x - w / 2;
    const y0 = m.y - h + (m.float ? -8 : 0);
    // one particle per logical pixel (double-detail art samples every other source pixel)
    const px = m.scale / dens(img);
    const step = (this.reduceMotion ? 2 : 1) * dens(img);
    for (let y = 0; y < img.height; y += step) {
      for (let x = 0; x < img.width; x += step) {
        const i = (y * img.width + x) * 4;
        if (data[i + 3] < 10) continue;
        const color = `rgb(${data[i]},${data[i + 1]},${data[i + 2]})`;
        this.particles.push({
          x: x0 + x * px + m.scale / 2,
          y: y0 + y * px + m.scale / 2,
          vx: (Math.random() - 0.5) * 50,
          vy: -20 - Math.random() * 60,
          life: 0.5 + Math.random() * 0.7,
          max: 1.2,
          color,
          size: m.scale,
          grav: -10,
        });
      }
    }
    m.alpha = 0;
    this.screenFlash('rgba(255,255,255,0.35)', 120);
  }

  // ── rendering ──
  private loop() {
    if (this.destroyed) return;
    this.render();
    this.raf = requestAnimationFrame(this.loop);
  }

  private lastFrame = this.now();

  render() {
    const ctx = this.ctx;
    const now = this.now();
    const dt = Math.min(0.05, Math.max(0, (now - this.lastFrame) / 1000));
    this.lastFrame = now;
    const t = this.t;
    if (!this.camOn && this.cam.busy) this.cam.reset();
    this.cam.update(now, dt);
    // ── world, through the camera ──
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    let shx = 0;
    let shy = 0;
    if (now < this.shakeUntil || performance.now() < this.freezeUntil) {
      const mag = now < this.shakeUntil ? this.shakeMag : 2;
      shx = Math.round((Math.random() - 0.5) * mag * 2);
      shy = Math.round((Math.random() - 0.5) * mag * 2);
    }
    if (this.cam.flip !== 1) {
      // swinging round: the stage is narrower than the screen for a moment
      ctx.fillStyle = '#05040c';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }
    this.cam.apply(ctx, RES, shx, shy);
    ctx.drawImage(getBackground(this.bg), 0, 0);
    drawAmbient(ctx, this.bg, t);
    // skill dimming (eases toward its target)
    this.dimAlpha += (this.dimTarget - this.dimAlpha) * Math.min(1, dt * 9);
    if (this.dimAlpha > 0.01) {
      ctx.fillStyle = `rgba(4,3,14,${this.dimAlpha.toFixed(3)})`;
      ctx.fillRect(-10, -10, VW + 20, VH + 20);
    }
    this.drawFx(ctx, now, 'back');

    // shadows
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    this.ellipse(ctx, this.hero.x + this.hero.offX, this.hero.y - 2, 14, 3);
    if (this.monster && !this.monster.gone && this.monster.alpha > 0.05) {
      const mw = sw(this.monster.img) * this.monster.scale;
      this.ellipse(ctx, this.monster.x + this.monster.offX, this.monster.y - 2, mw * 0.38, 4);
    }

    this.drawMonster(ctx, now, t);
    this.drawHero(ctx, now, t);
    this.drawPet(ctx, t);
    this.drawFx(ctx, now, 'front');

    // particles
    for (const p of this.particles) {
      p.life -= dt;
      p.vy += p.grav * dt;
      if (p.drag) {
        const f = Math.max(0, 1 - p.drag * dt);
        p.vx *= f;
        p.vy *= f;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const a = Math.max(0, Math.min(1, p.life / (p.max * 0.5)));
      const x = Math.round(p.x);
      const y = Math.round(p.y);
      ctx.fillStyle = p.color;
      if (p.glow) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = a * 0.3;
        ctx.fillRect(x - p.size, y - p.size, p.size * 3, p.size * 3);
      }
      ctx.globalAlpha = a;
      if (p.shape === 'plus') {
        ctx.fillRect(x - p.size, y, p.size * 3, p.size);
        ctx.fillRect(x, y - p.size, p.size, p.size * 3);
      } else if (p.shape === 'spark') {
        const sp = Math.hypot(p.vx, p.vy) || 1;
        const len = Math.min(10, 2 + sp * 0.04);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size + 0.5;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - (p.vx / sp) * len, p.y - (p.vy / sp) * len);
        ctx.stroke();
      } else if (p.shape === 'ring') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, p.size, p.size);
      } else ctx.fillRect(x, y, p.size, p.size);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.globalAlpha = 1;
    this.particles = this.particles.filter((p) => p.life > 0);
    ctx.restore();

    const toScreen = (x: number, y: number) => {
      const p = this.cam.toScreen(x, y);
      return { x: p.x + shx, y: p.y + shy };
    };
    // ── post effects on the finished world frame ──
    if (this.cine.post) this.cine.drawPost(ctx, this.canvas, toScreen);
    if (this.impactFx) this.drawImpactFrame(ctx);

    // ── screen layers ──
    ctx.save();
    ctx.setTransform(RES, 0, 0, RES, 0, 0);
    ctx.imageSmoothingEnabled = false;
    this.cine.drawScreen(ctx, toScreen);

    // floating numbers (anchored in the world, drawn upright on the screen)
    const zs = Math.min(1.6, Math.sqrt(this.cam.scale));
    // numbers pushed onto the top edge by a close-up stack downward instead of piling up
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    for (const ft of this.texts) {
      const k = (now - ft.t0) / ft.dur;
      if (k >= 1) continue;
      const pop = k < 0.12 ? 1.5 - (k / 0.12) * 0.5 : 1;
      const p = toScreen(ft.x, ft.y - ease(k) * 16);
      ctx.globalAlpha = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
      const size = Math.round(ft.size * pop * zs);
      const tx = Math.round(Math.max(20, Math.min(VW - 20, p.x)));
      let ty = Math.round(Math.max(size + 10, Math.min(VH - 4, p.y)));
      if (ty !== Math.round(p.y)) {
        const bw = ft.text.length * size * 0.62;
        const bh = size + (ft.label ? 8 : 0);
        for (let guard = 0; guard < 6; guard++) {
          const hit = placed.find((q) => Math.abs(q.x - tx) < (q.w + bw) / 2 && Math.abs(q.y - ty) < (q.h + bh) / 2);
          if (!hit) break;
          ty = hit.y + (hit.h + bh) / 2 + 1;
        }
        placed.push({ x: tx, y: ty, w: bw, h: bh });
      }
      ctx.font = `bold ${size}px Galmuri11, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#0b0b14';
      ctx.strokeText(ft.text, tx, ty);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, tx, ty);
      if (ft.label) {
        ctx.font = 'bold 8px Galmuri11, monospace';
        ctx.lineWidth = 2;
        ctx.strokeText(ft.label, tx, ty - size);
        ctx.fillStyle = ft.label === 'GUARD' ? '#a5d8ff' : '#ff922b';
        ctx.fillText(ft.label, tx, ty - size);
      }
    }
    ctx.globalAlpha = 1;
    this.texts = this.texts.filter((ft) => now - ft.t0 < ft.dur);

    if (this.flash && now < this.flash.until) {
      const k = (now - this.flash.t0) / (this.flash.until - this.flash.t0);
      ctx.globalAlpha = 1 - k;
      ctx.fillStyle = this.flash.color;
      ctx.fillRect(-10, -10, VW + 20, VH + 20);
      ctx.globalAlpha = 1;
    }
    if (this.caption) this.drawCaption(ctx, now, t);
    if (this.cutin) this.drawCutIn(ctx, now, t);
    ctx.restore();

    if (now < this.glitchUntil) this.applyGlitch();
  }

  /** Anime impact frames over the finished scene: inverted, or white silhouettes on black with a burst of the hit colour. */
  private drawImpactFrame(ctx: CanvasRenderingContext2D) {
    const im = this.impactFx!;
    const i = Math.floor((performance.now() - im.t0) / im.ms);
    if (i >= im.frames.length) {
      this.impactFx = null;
      return;
    }
    const W = this.canvas.width;
    const H = this.canvas.height;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (im.frames[i] === 'invert') {
      ctx.globalCompositeOperation = 'difference';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);
    } else {
      ctx.fillStyle = '#05040c';
      ctx.fillRect(0, 0, W, H);
      this.cam.apply(ctx, RES);
      // a spiky burst of the hit colour from the point of impact
      ctx.fillStyle = im.color;
      ctx.beginPath();
      const n = 14;
      for (let j = 0; j <= n * 2; j++) {
        const a = (j / (n * 2)) * Math.PI * 2 + i * 0.3;
        const r = j % 2 ? 16 + ((j * 37) % 11) : 150 + ((j * 53) % 60);
        ctx.lineTo(im.x + Math.cos(a) * r, im.y + Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      for (const r of [this.monsterRect, this.heroRect]) if (r) ctx.drawImage(silhouette(r.img, '#ffffff'), r.x, r.y, r.w, r.h);
    }
    ctx.restore();
  }

  private ellipse(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number) {
    for (let dy = -ry; dy <= ry; dy++) {
      const w = Math.round(rx * Math.sqrt(1 - (dy * dy) / (ry * ry)));
      ctx.fillRect(Math.round(cx - w), Math.round(cy + dy), w * 2, 1);
    }
  }

  private drawPet(ctx: CanvasRenderingContext2D, t: number) {
    if (this.hero.down) return;
    this.pets.forEach((pet, i) => this.drawOnePet(ctx, t, pet, i));
  }

  private drawOnePet(ctx: CanvasRenderingContext2D, t: number, pet: ScenePet, slot: number) {
    if (pet.creator) return this.drawCreatorPet(ctx, t, pet, slot);
    if (pet.god) return this.drawGodPet(ctx, t, pet, slot);
    const c = this.petCenter(slot);
    const bob = this.reduceMotion ? 0 : Math.sin(t * 3 + slot * 1.7) * 3;
    const x = Math.round(c.x - 12);
    const y = Math.round(c.y - 12 + bob);
    if (pet.awaken > 0) {
      // awakened: a pulsing violet halo (bigger with the awakening level)
      const pulse = this.reduceMotion ? 0.5 : 0.5 + Math.sin(t * 4) * 0.2;
      const r = 20 + pet.awaken * 2;
      const g = ctx.createRadialGradient(c.x, c.y + bob, 3, c.x, c.y + bob, r);
      g.addColorStop(0, `rgba(229,153,247,${pulse})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(c.x - r - 2, c.y - r - 2 + bob, r * 2 + 4, r * 2 + 4);
    }
    if (pet.secret) {
      const g = ctx.createRadialGradient(c.x, c.y + bob, 2, c.x, c.y + bob, 20);
      g.addColorStop(0, pet.kind === 'devil' ? 'rgba(255,60,60,0.55)' : 'rgba(255,245,200,0.6)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(c.x - 22, c.y - 22 + bob, 44, 44);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    this.ellipse(ctx, c.x, this.hero.y - 4 + (pet.spot === 1 ? 4 : 0), 7, 2);
    ctx.drawImage(pet.img, x, y, 24, 24);
  }

  // ── GOD pet ──
  /** One GOD hit: an element-coloured lightning lance from the GOD to the monster + rainbow impact. */
  private godHit(slot: number, c: { x: number; y: number; h: number }, color: string, dmg: number, hit: number) {
    const p = this.petCenter(slot);
    const tx = c.x - 8 + (hit % 3) * 8;
    const ty = c.y - 6 + ((hit * 7) % 3) * 6;
    this.addFx({ kind: 'bolt', x: p.x, y: p.y, x2: tx, y2: ty, dur: 240, color });
    this.addFx({ kind: 'glow', x: tx, y: ty, r: 26, dur: 260, color });
    this.addFx({ kind: 'shock', x: tx, y: ty, r: 4, r2: 22, dur: 320, color, color2: GOD_RAINBOW[hit % GOD_RAINBOW.length], w: 2 });
    if (this.monster) this.monster.flashUntil = this.now() + 90;
    this.burst(tx, ty, [color, '#ffffff', '#ffe066', GOD_RAINBOW[(hit * 3) % GOD_RAINBOW.length]], 16, 95, 10, 2, 0.6, true, 'spark');
    // 5–7 hits in a row: fan the numbers out so they don't pile up
    this.text(String(dmg), c.x + ((hit % 3) - 1) * 22, c.y - c.h / 2 - (hit % 4) * 9, color, 13, hit === 0 ? 'GOD' : undefined, 800);
  }

  /** GOD awakening: white flash, rainbow rays, a pillar of light on the monster, rings and a rain of sparks. */
  private async godSkill(pet: ScenePet, p: { x: number; y: number }, name: string, lv: number) {
    const c = this.monsterCenter();
    this.screenFlash('#fff3bf', 280);
    this.shake(450, 3);
    this.converge(p.x, p.y, GOD_RAINBOW, 26, 60, 380);
    this.addFx({ kind: 'rays', x: p.x, y: p.y, r: 140, dur: 1500, color: '#ffe066', seed: 0 });
    this.addFx({ kind: 'rays', x: p.x, y: p.y, r: 110, dur: 1500, color: '#f783ac', seed: 0.26 });
    this.text(name, p.x + 18, p.y - 30, '#fff3bf', 16, lv > 1 ? `GOD · AWAKEN Lv.${lv}` : 'GOD · AWAKEN', 1600);
    await this.tween(300, (k) => (pet.offY = -Math.sin(k * Math.PI * 0.5) * 16));
    this.addFx({ kind: 'beam', x: c.x, y: c.y + c.h / 2, w: 30, dur: 900, color: '#ffe066', color2: '#ffffff' });
    GOD_RAINBOW.forEach((col, i) => this.addFx({ kind: 'shock', x: c.x, y: c.y, r: 6, r2: 40 + i * 9, dur: 520 + i * 70, color: col, color2: '#ffffff', w: 3 }));
    this.burst(c.x, c.y, [...GOD_RAINBOW, '#ffffff'], 26 + lv * 8, 150 + lv * 10, 30, 2, 0.9, true, 'spark');
    this.burst(p.x, p.y, ['#ffe066', '#ffffff'], 20, 90, -20, 2, 0.8, true, 'ring');
    await this.wait(260);
    await this.tween(260, (k) => (pet.offY = -16 * (1 - easeInOut(k))));
  }

  /** The GOD floating next to the hero: rays, glow, rainbow halo, orbiting sparkles, 32px sprite. */
  private drawGodPet(ctx: CanvasRenderingContext2D, t: number, pet: ScenePet, slot: number) {
    const c = this.petCenter(slot);
    const still = this.reduceMotion;
    const bob = still ? 0 : Math.sin(t * 2.4 + slot * 1.7) * 3;
    const cx = c.x;
    const cy = c.y + bob;
    // slowly turning light rays
    ctx.save();
    ctx.translate(cx, cy);
    ctx.globalCompositeOperation = 'lighter';
    const n = 10;
    const rot = still ? 0 : t * 0.6;
    for (let i = 0; i < n; i++) {
      const a = rot + (i / n) * Math.PI * 2;
      const len = 30 + (still ? 0 : Math.sin(t * 3 + i) * 5);
      ctx.globalAlpha = i % 2 ? 0.16 : 0.26;
      ctx.fillStyle = i % 2 ? GOD_RAINBOW[(i + Math.floor(t * 2)) % GOD_RAINBOW.length] : '#ffe066';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a - 0.09) * len, Math.sin(a - 0.09) * len);
      ctx.lineTo(Math.cos(a + 0.09) * len, Math.sin(a + 0.09) * len);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    // glow cycling gold → pink → cyan
    const glowCol = still ? '#ffd84a' : ['#ffd84a', '#f783ac', '#4dd8ff'][Math.floor(t / 0.8) % 3];
    this.glow(ctx, cx, cy, 30 + (still ? 0 : Math.sin(t * 4) * 3), glowCol, 0.5);
    if (pet.awaken > 0) this.glow(ctx, cx, cy, 22 + pet.awaken * 2, '#e599f7', 0.35);
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    this.ellipse(ctx, cx, this.hero.y - 4 + (pet.spot === 1 ? 4 : 0), 10, 2);
    // orbiting sparkles (behind)
    const orbit = (front: boolean) => {
      for (let i = 0; i < 6; i++) {
        const a = (still ? 0 : t * 2.2) + (i * Math.PI) / 3;
        if (Math.sin(a) > 0 !== front) continue;
        const ox = cx + Math.cos(a) * 22;
        const oy = cy + 4 + Math.sin(a) * 7;
        ctx.globalAlpha = front ? 1 : 0.5;
        ctx.fillStyle = GOD_RAINBOW[i % GOD_RAINBOW.length];
        ctx.fillRect(Math.round(ox) - 1, Math.round(oy) - 1, 3, 3);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(Math.round(ox), Math.round(oy), 1, 1);
      }
      ctx.globalAlpha = 1;
    };
    orbit(false);
    // the GOD (16×16 sprite at 2×)
    ctx.drawImage(pet.img, Math.round(cx - 16), Math.round(cy - 16), 32, 32);
    // rainbow halo ring above its crown
    const hy = Math.round(cy - 19);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + (still ? 0 : t * 3);
      ctx.fillStyle = GOD_RAINBOW[i % GOD_RAINBOW.length];
      ctx.fillRect(Math.round(cx + Math.cos(a) * 10) - 1, Math.round(hy + Math.sin(a) * 3), 2, 1);
    }
    orbit(true);
    // a drifting sparkle now and then
    if (!still && Math.random() < 0.18)
      this.particles.push({ x: cx + (Math.random() - 0.5) * 30, y: cy + (Math.random() - 0.5) * 20, vx: (Math.random() - 0.5) * 10, vy: -18 - Math.random() * 20, life: 0.8, max: 0.8, color: GOD_RAINBOW[Math.floor(Math.random() * GOD_RAINBOW.length)], size: 1, grav: 0, glow: true });
  }

  // ── World Creator ──
  /** One Creator hit: light and dark lances in turn (gold from the angel side, crimson from the demon side). */
  private creatorHit(slot: number, c: { x: number; y: number; h: number }, dmg: number, hit: number) {
    const p = this.petCenter(slot);
    const light = hit % 2 === 0;
    const col = light ? '#ffe066' : '#ff2d55';
    const col2 = light ? '#ffffff' : '#8f3dff';
    const sx = p.x + (light ? -10 : 10);
    const tx = c.x - 10 + (hit % 4) * 7;
    const ty = c.y - 8 + ((hit * 5) % 3) * 6;
    this.addFx({ kind: 'bolt', x: sx, y: p.y - 4, x2: tx, y2: ty, dur: 240, color: col });
    this.addFx({ kind: 'glow', x: tx, y: ty, r: 30, dur: 280, color: col });
    this.addFx({ kind: 'shock', x: tx, y: ty, r: 4, r2: 26, dur: 340, color: col, color2: col2, w: 2 });
    if (this.monster) this.monster.flashUntil = this.now() + 90;
    this.burst(tx, ty, light ? [...CREATOR_LIGHT, col2] : [...CREATOR_DARK, col2], 18, 105, 10, 2, 0.6, true, 'spark');
    this.text(String(dmg), c.x + ((hit % 3) - 1) * 22, c.y - c.h / 2 - (hit % 4) * 9, light ? '#fff3bf' : '#ff8fa3', 13, hit === 0 ? 'CREATOR' : undefined, 800);
  }

  /**
   * Creator awakening (or its revive, 창조의 가호): white flash, gold + crimson rays, light and dark
   * pillars on the monster, double rings. The revive instead pours light onto the hero.
   */
  private async creatorSkill(pet: ScenePet, p: { x: number; y: number }, name: string, lv: number) {
    const revive = name === '창조의 가호';
    const c = this.monsterCenter();
    const h = this.heroCenter();
    this.screenFlash('#ffffff', 320);
    this.shake(revive ? 300 : 550, revive ? 2 : 4);
    this.converge(p.x, p.y, [...CREATOR_LIGHT, ...CREATOR_DARK], 30, 70, 420);
    this.addFx({ kind: 'rays', x: p.x, y: p.y, r: 160, dur: 1700, color: '#ffe066', seed: 0 });
    this.addFx({ kind: 'rays', x: p.x, y: p.y, r: 130, dur: 1700, color: '#ff2d55', seed: 0.31 });
    this.text(name, p.x + 74, p.y + 6, revive ? '#fff3bf' : '#ffd6f5', 16, revive ? 'WORLD CREATOR · GENESIS' : lv > 1 ? `CREATOR · AWAKEN Lv.${lv}` : 'CREATOR · AWAKEN', 1800);
    await this.tween(320, (k) => (pet.offY = -Math.sin(k * Math.PI * 0.5) * 18));
    if (revive) {
      // a pillar of light on the hero and gold sparks raining up
      this.addFx({ kind: 'beam', x: h.x, y: this.hero.y, w: 34, dur: 1100, color: '#ffe066', color2: '#ffffff' });
      this.addFx({ kind: 'glow', x: h.x, y: h.y, r: 60, dur: 1000, color: '#fff3bf' });
      [...CREATOR_LIGHT, '#ff9cf2'].forEach((col, i) => this.addFx({ kind: 'shock', x: h.x, y: h.y, r: 6, r2: 34 + i * 10, dur: 560 + i * 80, color: col, color2: '#ffffff', w: 3 }));
      this.burst(h.x, h.y + 10, [...CREATOR_LIGHT, '#ff9cf2'], 40, 120, -60, 2, 1, true, 'spark');
    } else {
      // light pillar + dark pillar crossing on the monster
      this.addFx({ kind: 'beam', x: c.x - 10, y: c.y + c.h / 2, w: 26, dur: 1000, color: '#ffe066', color2: '#ffffff' });
      this.addFx({ kind: 'beam', x: c.x + 10, y: c.y + c.h / 2, w: 26, dur: 1000, color: '#a3123a', color2: '#ff3dbe' });
      [...CREATOR_LIGHT, ...CREATOR_DARK].forEach((col, i) => this.addFx({ kind: 'shock', x: c.x, y: c.y, r: 6, r2: 40 + i * 8, dur: 520 + i * 60, color: col, color2: '#ffffff', w: 3 }));
      this.burst(c.x, c.y, [...CREATOR_LIGHT, ...CREATOR_DARK], 34 + lv * 8, 160 + lv * 10, 30, 2, 0.9, true, 'spark');
    }
    this.burst(p.x, p.y, ['#ffe066', '#ff2d55', '#ffffff'], 24, 100, -20, 2, 0.8, true, 'ring');
    await this.wait(320);
    await this.tween(280, (k) => (pet.offY = -18 * (1 - easeInOut(k))));
  }

  /** The World Creator: gold rays on the light side, crimson on the dark side, gold halo, light/dark orbs, 48px sprite. */
  private drawCreatorPet(ctx: CanvasRenderingContext2D, t: number, pet: ScenePet, slot: number) {
    const c = this.petCenter(slot);
    const still = this.reduceMotion;
    const bob = still ? 0 : Math.sin(t * 2 + slot * 1.7) * 3;
    const cx = c.x;
    const cy = c.y + bob;
    // turning rays: gold on the left (angel), crimson / violet on the right (demon)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.globalCompositeOperation = 'lighter';
    const n = 14;
    const rot = still ? 0 : t * 0.45;
    for (let i = 0; i < n; i++) {
      const a = rot + (i / n) * Math.PI * 2;
      const len = 42 + (still ? 0 : Math.sin(t * 2.6 + i) * 6);
      const left = Math.cos(a) < 0;
      ctx.globalAlpha = i % 2 ? 0.14 : 0.24;
      ctx.fillStyle = left ? (i % 2 ? '#ffffff' : '#ffe066') : i % 2 ? '#8f3dff' : '#ff2d55';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a - 0.08) * len, Math.sin(a - 0.08) * len);
      ctx.lineTo(Math.cos(a + 0.08) * len, Math.sin(a + 0.08) * len);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    // twin glow: light behind the angel wing, dark behind the demon wing
    const pulse = still ? 0 : Math.sin(t * 3) * 3;
    this.glow(ctx, cx - 10, cy, 32 + pulse, '#fff3bf', 0.5);
    this.glow(ctx, cx + 10, cy, 32 - pulse, '#ff2d55', 0.4);
    if (pet.awaken > 0) this.glow(ctx, cx, cy, 26 + pet.awaken * 2, '#ff9cf2', 0.35);
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    this.ellipse(ctx, cx, this.hero.y - 4 + (pet.spot === 1 ? 4 : 0), 13, 2);
    // the light and dark orbs circling (behind / front)
    const orbs = (front: boolean) => {
      for (let i = 0; i < 2; i++) {
        const a = (still ? 0.6 : t * 1.6) + i * Math.PI;
        if (Math.sin(a) > 0 !== front) continue;
        const ox = Math.round(cx + Math.cos(a) * 30);
        const oy = Math.round(cy + 10 + Math.sin(a) * 8);
        const core = i === 0 ? '#ffe066' : '#8f3dff';
        this.glow(ctx, ox, oy, 9, i === 0 ? '#ffe98a' : '#b57bff', front ? 0.7 : 0.4);
        ctx.globalAlpha = front ? 1 : 0.55;
        ctx.fillStyle = core;
        ctx.fillRect(ox - 2, oy - 2, 5, 5);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(ox - 1, oy - 1, 2, 2);
        ctx.globalAlpha = 1;
      }
    };
    orbs(false);
    // the Creator (24×24 sprite at 2×)
    ctx.drawImage(pet.img, Math.round(cx - 24), Math.round(cy - 24), 48, 48);
    // spiky golden halo above the head
    const hy = Math.round(cy - 25);
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2 + (still ? 0 : t * 1.8);
      const spike = i % 2 === 0 ? 2 : 0;
      ctx.fillStyle = i % 2 ? '#fff3bf' : '#ffd43b';
      ctx.fillRect(Math.round(cx + Math.cos(a) * (12 + spike)) - 1, Math.round(hy + Math.sin(a) * (4 + spike / 2)), 2, 1);
    }
    orbs(true);
    // drifting feathers of light / embers of dark
    if (!still && Math.random() < 0.22) {
      const left = Math.random() < 0.5;
      this.particles.push({ x: cx + (left ? -1 : 1) * (10 + Math.random() * 18), y: cy + (Math.random() - 0.5) * 24, vx: (left ? -1 : 1) * Math.random() * 8, vy: left ? -14 - Math.random() * 16 : 10 + Math.random() * 12, life: 0.9, max: 0.9, color: left ? CREATOR_LIGHT[Math.floor(Math.random() * 4)] : CREATOR_DARK[Math.floor(Math.random() * 4)], size: 1, grav: 0, glow: true });
    }
  }

  private drawHero(ctx: CanvasRenderingContext2D, now: number, t: number) {
    const h = this.hero;
    this.heroRect = null;
    const scale = 3;
    const img = this.heroImg;
    const w = sw(img) * scale;
    const hh = sh(img) * scale;
    const bob = Math.round(Math.sin(t * 3) * 1);
    const x = Math.round(h.x + h.offX - w / 2);
    const y = Math.round(h.y - hh + (h.down ? 0 : bob) + h.offY);
    ctx.globalAlpha = h.alpha;
    if (this.heroAura) this.drawAura(ctx, h.x + h.offX, h.y - hh / 2, t);
    drawTraitsBack(this, ctx);
    ctx.globalAlpha = h.alpha;
    drawHeroBack(this, ctx, t, img, x, y, w, hh);
    ctx.globalAlpha = h.alpha;
    if (now < h.castUntil && !h.down) {
      // casting: a pulsing glow outline in the skill's colour
      const pulse = 0.45 + 0.3 * Math.sin(t * 16);
      const sil = silhouette(img, h.castColor);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = pulse * h.alpha;
      for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2]]) ctx.drawImage(sil, x + dx, y + dy, w, hh);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = h.alpha;
    }
    if (h.down) {
      ctx.save();
      ctx.translate(x + w / 2, h.y - 6);
      ctx.rotate(-Math.PI / 2);
      ctx.drawImage(img, -hh / 2, -w / 2, w, hh);
      ctx.restore();
    } else {
      ctx.drawImage(img, x, y, w, hh);
      this.heroRect = h.alpha > 0.3 ? { img, x, y, w, h: hh } : null;
      if (now < h.flashUntil) {
        ctx.globalAlpha = 0.75;
        ctx.drawImage(silhouette(img, h.flashColor), x, y, w, hh);
      }
      ctx.globalAlpha = h.alpha;
      drawHeroFront(this, ctx, t, x, y, w, hh);
      drawTraitsFront(this, ctx, x, y, w, hh);
    }
    ctx.globalAlpha = 1;
    if (now < h.guardUntil) {
      const pulse = 0.5 + 0.3 * Math.sin(t * 10);
      ctx.strokeStyle = `rgba(116,192,252,${pulse})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x + w / 2 + 6, y + hh / 2, 26, -Math.PI / 2.4, Math.PI / 2.4);
      ctx.stroke();
    }
  }

  private drawAura(ctx: CanvasRenderingContext2D, cx: number, cy: number, t: number) {
    for (let i = 0; i < 10; i++) {
      const a = t * 1.6 + (i / 10) * Math.PI * 2;
      const r = 20 + Math.sin(t * 3 + i) * 3;
      const color = this.heroAura === 'rainbow' ? `hsl(${(t * 120 + i * 36) % 360} 90% 65%)` : this.heroAura!;
      ctx.globalAlpha = 0.5 + 0.5 * Math.sin(t * 4 + i);
      ctx.fillStyle = color;
      ctx.fillRect(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r * 1.3), 2, 2);
    }
    ctx.globalAlpha = 1;
  }

  private drawMonster(ctx: CanvasRenderingContext2D, now: number, t: number) {
    const m = this.monster;
    this.monsterRect = null;
    if (!m || m.gone) return;
    if (m.enterT0) {
      const k = (now - m.enterT0) / 450;
      if (k < 1) {
        m.alpha = ease(k);
        m.offX = (1 - ease(k)) * 40;
      } else {
        m.enterT0 = 0;
        m.alpha = 1;
        m.offX = 0;
      }
    }
    if (m.alpha <= 0.01 && !m.dying) return;
    const img = m.img;
    const sc = m.scale;
    let w = sw(img) * sc;
    let h = sh(img) * sc;
    let sx = 1;
    let sy = 1;
    if (m.slime && !m.dying) {
      const k = Math.sin(t * 4);
      sy = 1 + 0.06 * k;
      sx = 1 - 0.045 * k;
    }
    const offY = m.float ? Math.sin(t * 2.2) * 4 - 8 : m.slime ? 0 : Math.round(Math.sin(t * 2.5));
    let shakeX = 0;
    if (now < m.shakeUntil) shakeX = Math.round((Math.random() - 0.5) * 6);
    // squash after reforming
    if (m.cut) {
      const ct = now - m.cut.t0;
      if (m.cut.alive && ct > 420 && ct < 760) {
        const k = (ct - 420) / 340;
        sy *= 1 - 0.18 * Math.sin(k * Math.PI) * (1 - k);
        sx *= 1 + 0.16 * Math.sin(k * Math.PI) * (1 - k);
      }
      if (ct > 760) m.cut = null;
    }
    w *= sx;
    h *= sy;
    const x = m.x + m.offX + shakeX - w / 2;
    const y = m.y - h + offY;

    // charging aura
    if (m.charging) {
      // pulsing dark outline + rising embers
      const pulse = 0.45 + 0.35 * Math.sin(t * 12);
      const sil = silhouette(img, '#7048e8');
      ctx.globalAlpha = pulse;
      for (const [dx, dy] of [[-3, 0], [3, 0], [0, -3], [0, 3]]) ctx.drawImage(sil, Math.round(x + dx), Math.round(y + dy), Math.round(w), Math.round(h));
      ctx.globalAlpha = pulse * 0.6;
      ctx.drawImage(silhouette(img, '#ff4d6d'), Math.round(x - 1), Math.round(y - 1), Math.round(w + 2), Math.round(h + 2));
      ctx.globalAlpha = 1;
      if (Math.random() < 0.35) this.particles.push({ x: x + Math.random() * w, y: y + h, vx: 0, vy: -30 - Math.random() * 30, life: 0.7, max: 0.7, color: Math.random() < 0.5 ? '#7048e8' : '#ff4d6d', size: 2, grav: 0 });
    }

    ctx.globalAlpha = m.alpha;
    const cutState = this.cutState(m, now);
    if (cutState) {
      this.drawSplit(ctx, img, x, y, w, h, cutState.sep, cutState.fall, cutState.alpha, cutState.rot);
      if (cutState.puddle > 0) {
        const pal = getMonster(m.inst.defId).colors?.a || '#2b8a3e';
        ctx.globalAlpha = cutState.puddle * 0.9;
        ctx.fillStyle = pal;
        this.ellipse(ctx, m.x, m.y - 2, (w / 2) * (0.6 + 0.4 * cutState.puddle), 3);
        ctx.globalAlpha = 1;
      }
    } else {
      ctx.drawImage(img, Math.round(x), Math.round(y), Math.round(w), Math.round(h));
      this.monsterRect = m.alpha > 0.3 ? { img, x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) } : null;
      if (now < m.flashUntil) {
        ctx.globalAlpha = 0.85;
        ctx.drawImage(silhouette(img), Math.round(x), Math.round(y), Math.round(w), Math.round(h));
      }
    }
    ctx.globalAlpha = m.alpha;
    if (m.crown && !(m.dying && now - m.dying.t0 > 200)) {
      const crown = spriteCanvas('crown');
      const cs = Math.max(2, Math.round(sc * 0.75));
      const cw = sw(crown) * cs;
      const chh = sh(crown) * cs;
      ctx.drawImage(crown, Math.round(m.x + m.offX + shakeX - cw / 2), Math.round(y - chh + sc * 2), cw, chh);
    }
    ctx.globalAlpha = 1;
    if (m.stun > 0 && !m.dying && m.alpha > 0.5) drawEpicFx(this, ctx, { kind: 'stars', t0: 0, dur: 1, x: m.x + m.offX, y: y - 6 }, 0.5, now);
    drawMonsterTraits(this, ctx);
  }

  private cutState(m: SceneMonster, now: number) {
    if (m.dying && m.dying.kind === 'cut') {
      const ct = now - m.dying.t0;
      const sep = ct < 90 ? 0 : ease((ct - 90) / 220) * 12;
      const fall = ct < 300 ? 0 : ease((ct - 300) / 500) * 14;
      const rot = ct < 300 ? 0 : ease((ct - 300) / 500) * 0.35;
      const alpha = ct < 450 ? 1 : Math.max(0, 1 - (ct - 450) / 400);
      const puddle = ct < 300 ? 0 : Math.max(0, 1 - (ct - 300) / 700);
      return { sep, fall, rot, alpha, puddle };
    }
    if (m.cut) {
      const ct = now - m.cut.t0;
      if (ct < 90) return { sep: 0, fall: 0, rot: 0, alpha: 1, puddle: 0 };
      if (ct < 240) return { sep: ease((ct - 90) / 150) * 7, fall: 0, rot: 0, alpha: 1, puddle: 0 };
      if (!m.cut.alive) return { sep: 7, fall: 0, rot: 0, alpha: 1, puddle: 0 };
      if (ct < 420) return { sep: 7 + Math.sin((ct - 240) / 30) * 0.8, fall: 0, rot: 0, alpha: 1, puddle: 0 };
      if (ct < 640) return { sep: 7 * (1 - easeInOut((ct - 420) / 220)), fall: 0, rot: 0, alpha: 1, puddle: 0 };
    }
    return null;
  }

  /** Draws the sprite split in two along a diagonal (sword cut). */
  private drawSplit(ctx: CanvasRenderingContext2D, img: HTMLCanvasElement, x: number, y: number, w: number, h: number, sep: number, fall: number, alpha: number, rot: number) {
    const a = -0.6; // cut angle (rising to the right)
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    const nx = -uy;
    const ny = ux;
    const cx = x + w / 2;
    const cy = y + h / 2;
    const L = Math.max(w, h) * 2;
    ctx.globalAlpha = alpha;
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(nx * sep * side, ny * sep * side + (side > 0 ? fall : fall * 0.6));
      ctx.translate(cx, cy);
      ctx.rotate(rot * side);
      ctx.translate(-cx, -cy);
      ctx.beginPath();
      ctx.moveTo(cx - ux * L, cy - uy * L);
      ctx.lineTo(cx + ux * L, cy + uy * L);
      ctx.lineTo(cx + ux * L + nx * L * side, cy + uy * L + ny * L * side);
      ctx.lineTo(cx - ux * L + nx * L * side, cy - uy * L + ny * L * side);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(img, Math.round(x), Math.round(y), Math.round(w), Math.round(h));
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  /** Letterbox bars with the skill's name, and the character's line typed out as a subtitle. */
  private drawCaption(ctx: CanvasRenderingContext2D, now: number, t: number) {
    const cp = this.caption!;
    if (cp.end && now >= cp.end) {
      this.caption = null;
      return;
    }
    const open = ease(Math.min(1, (now - cp.t0) / (260 / this.speed)));
    const close = cp.end ? Math.max(0, (cp.end - now) / (380 / this.speed)) : 1;
    const a = open * close;
    const barH = Math.round(15 * a);
    if (barH < 1) return;
    ctx.save();
    ctx.globalAlpha = 0.88;
    ctx.fillStyle = '#05040c';
    ctx.fillRect(0, 0, VW, barH);
    ctx.fillRect(0, VH - barH, VW, barH);
    ctx.globalAlpha = a;
    ctx.fillStyle = cp.color;
    ctx.fillRect(0, barH, VW, 1);
    ctx.fillRect(0, VH - barH - 1, VW, 1);
    // light running along the bars
    ctx.globalCompositeOperation = 'lighter';
    const run = ((now * 0.12) % (VW + 60)) - 30;
    ctx.fillStyle = cp.color2;
    ctx.fillRect(Math.round(run), barH, 30, 1);
    ctx.fillRect(Math.round(VW - run - 30), VH - barH - 1, 30, 1);
    ctx.globalCompositeOperation = 'source-over';
    // the skill's name in the top bar
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 9px Galmuri11, monospace';
    const title = cp.ult ? `CHAOS ULTIMATE · ${cp.name}` : `[${cp.key}]  ${cp.name}`;
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#05040c';
    ctx.strokeText(title, VW / 2, barH - 7);
    ctx.fillStyle = cp.color;
    ctx.globalAlpha = a * (0.75 + 0.25 * Math.sin(t * 6));
    ctx.fillText(title, VW / 2 + 1, barH - 7);
    ctx.globalAlpha = a;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(title, VW / 2, barH - 7);
    // the line, typed out as a subtitle under the top bar
    if (cp.line && now >= cp.t0 + cp.lineAt) {
      const chars = [...cp.line];
      let shown: number;
      if (cp.voice) {
        // typed along with the voice (from when it really starts), done a little before the last word
        const v = cp.voice;
        const start = v.startedAt !== undefined ? this.fromReal(v.startedAt) : v.spoken && now < cp.t0 + cp.lineAt + 900 ? Infinity : cp.t0 + cp.lineAt;
        const k = v.endedAt ? 1 : Math.max(0, (now - start) / Math.max(1, v.ms * 0.85));
        cp.typed = Math.max(cp.typed ?? 0, Math.min(chars.length, Math.ceil(k * chars.length)));
        shown = cp.typed;
      } else {
        // type it out in about 1.8 s however long the line is (18~45 ms a letter)
        const perChar = Math.max(18, Math.min(45, 1800 / chars.length));
        shown = Math.min(chars.length, Math.floor(((now - cp.t0 - cp.lineAt) * this.speed) / perChar));
      }
      ctx.font = 'bold 8px Galmuri11, monospace';
      const lines: string[] = [];
      let cur = '';
      for (const w of cp.line.split(' ')) {
        const next = cur ? `${cur} ${w}` : w;
        if (ctx.measureText(`“${next}”`).width > 228 && cur) {
          lines.push(cur);
          cur = w;
        } else cur = next;
      }
      lines.push(cur);
      let left = shown;
      const y0 = barH + 9;
      const boxW = Math.min(236, Math.max(...lines.map((l) => ctx.measureText(`“${l}”`).width)) + 12);
      ctx.globalAlpha = a * 0.6;
      ctx.fillStyle = '#05040c';
      ctx.fillRect(Math.round(VW / 2 - boxW / 2), y0 - 7, Math.round(boxW), lines.length * 11 + 3);
      ctx.globalAlpha = a;
      lines.forEach((l, i) => {
        const part = [...l].slice(0, Math.max(0, left)).join('');
        left -= [...l].length + 1;
        const txt = (i === 0 ? '“' : '') + part + (i === lines.length - 1 && shown >= chars.length ? '”' : '');
        ctx.textAlign = 'left';
        const full = (i === 0 ? '“' : '') + l + (i === lines.length - 1 ? '”' : '');
        const x = Math.round(VW / 2 - ctx.measureText(full).width / 2);
        ctx.strokeText(txt, x, y0 + i * 11);
        ctx.fillStyle = '#fff4d6';
        ctx.fillText(txt, x, y0 + i * 11);
      });
    }
    ctx.restore();
  }

  /** The ultimate cut-in: a banner across the screen with the hero and the skill's name. */
  private drawCutIn(ctx: CanvasRenderingContext2D, now: number, t: number) {
    const ci = this.cutin!;
    const k = (now - ci.t0) / ci.dur;
    if (k >= 1) {
      this.cutin = null;
      return;
    }
    const open = ease(Math.min(1, k * 5));
    const close = k > 0.82 ? 1 - (k - 0.82) / 0.18 : 1;
    const bandH = Math.round((ci.epic ? 58 : 50) * open * close);
    if (bandH < 2) return;
    const cy = 64;
    const top = cy - bandH / 2;
    if (ci.epic) {
      // a second, skewed band in the other colour + shards of light behind the banner
      const c2 = ci.color2 || '#ffffff';
      ctx.save();
      ctx.globalAlpha = 0.75 * close;
      ctx.fillStyle = c2;
      ctx.beginPath();
      ctx.moveTo(0, top - 8);
      ctx.lineTo(VW, top - 2 - 10 * open);
      ctx.lineTo(VW, top + bandH + 10);
      ctx.lineTo(0, top + bandH + 4);
      ctx.closePath();
      ctx.fill();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 7; i++) {
        const sx = ((i * 53 + now * 0.25) % (VW + 60)) - 30;
        ctx.globalAlpha = 0.35 * close;
        ctx.fillStyle = i % 2 ? ci.color : c2;
        ctx.beginPath();
        ctx.moveTo(sx, top - 14);
        ctx.lineTo(sx + 10, top - 14);
        ctx.lineTo(sx - 20, top + bandH + 14);
        ctx.lineTo(sx - 26, top + bandH + 14);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, top, VW, bandH);
    ctx.clip();
    const g = ctx.createLinearGradient(0, top, VW, top + bandH);
    g.addColorStop(0, 'rgba(8,6,24,0.94)');
    g.addColorStop(0.5, 'rgba(20,14,48,0.94)');
    g.addColorStop(1, 'rgba(8,6,24,0.94)');
    ctx.fillStyle = g;
    ctx.fillRect(0, top, VW, bandH);
    // speed lines
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 18; i++) {
      const ly = top + ((i * 37) % Math.max(1, bandH));
      const lx = VW - ((now * 0.9 + i * 71) % (VW + 80));
      ctx.globalAlpha = 0.25 + (i % 3) * 0.15;
      ctx.fillStyle = i % 2 ? ci.color : '#ffffff';
      ctx.fillRect(Math.round(lx), Math.round(ly), 30 + (i % 4) * 14, 1);
    }
    // the hero, big, sliding in from the left
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    const hs = 5;
    const img = this.heroImg;
    const hx = Math.round(-60 + ease(Math.min(1, k * 4)) * 74 + k * 10);
    const sil = silhouette(img, ci.color);
    ctx.globalAlpha = 0.7;
    ctx.drawImage(sil, hx - 3, Math.round(cy - (sh(img) * hs) / 2 + 14), sw(img) * hs, sh(img) * hs);
    ctx.globalAlpha = 1;
    ctx.drawImage(img, hx, Math.round(cy - (sh(img) * hs) / 2 + 12), sw(img) * hs, sh(img) * hs);
    ctx.restore();
    // edge lines
    ctx.fillStyle = ci.color;
    ctx.fillRect(0, Math.round(top) - 2, VW, 2);
    ctx.fillRect(0, Math.round(top + bandH), VW, 2);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, Math.round(top) - 3, Math.round(VW * open), 1);
    // name text sliding in from the right
    const tk = ease(Math.min(1, Math.max(0, (k - 0.06) * 4)));
    const tx = Math.round(VW + 120 - tk * (VW + 120 - 206));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.globalAlpha = close;
    ctx.font = 'bold 8px Galmuri11, monospace';
    ctx.fillStyle = ci.color;
    ctx.fillText(`${ci.label ?? 'ULTIMATE'} · ${ci.key}`, tx, cy - (ci.epic ? 16 : 13));
    let fs = ci.epic ? 22 : 20;
    ctx.font = `bold ${fs}px Galmuri11, monospace`;
    while (fs > 11 && ctx.measureText(ci.name).width > 196) {
      fs -= 1;
      ctx.font = `bold ${fs}px Galmuri11, monospace`;
    }
    if (ci.epic) {
      ctx.fillStyle = ci.color2 || '#ffffff';
      ctx.globalAlpha = close * 0.8;
      ctx.fillText(ci.name, tx + 2, cy + 7);
      ctx.globalAlpha = close;
    }
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#0b0b14';
    ctx.strokeText(ci.name, tx, cy + 5);
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = ci.color;
    ctx.globalAlpha = close * (0.5 + 0.3 * Math.sin(t * 20));
    ctx.fillText(ci.name, tx + 1, cy + 6);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = close;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(ci.name, tx, cy + 5);
    ctx.globalAlpha = 1;
  }

  glow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, alpha: number) {
    if (r <= 0 || alpha <= 0) return;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.25, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha;
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  /** A rotating magic circle (squash < 1 lays it on the ground). */
  magicCircle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rot: number, squash: number, c1: string, c2: string, alpha: number) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, squash);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = c1;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2);
    ctx.stroke();
    // hexagram
    ctx.strokeStyle = c2;
    for (const off of [0, Math.PI / 3]) {
      ctx.beginPath();
      for (let i = 0; i <= 3; i++) {
        const a = rot + off + (i * Math.PI * 2) / 3;
        const px = Math.cos(a) * r * 0.78;
        const py = Math.sin(a) * r * 0.78;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    // rune ticks spinning the other way
    ctx.fillStyle = c1;
    for (let i = 0; i < 16; i++) {
      const a = -rot * 1.5 + (i * Math.PI * 2) / 16;
      ctx.fillRect(Math.round(Math.cos(a) * r * 0.89) - 1, Math.round(Math.sin(a) * r * 0.89) - 1, i % 2 ? 2 : 3, 2);
    }
    ctx.globalAlpha = alpha * 0.18;
    ctx.fillStyle = c1;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  private drawFx(ctx: CanvasRenderingContext2D, now: number, layer: 'back' | 'front' = 'front') {
    for (const f of this.fx) {
      if ((f.layer === 'back') !== (layer === 'back')) continue;
      const k = (now - f.t0) / f.dur;
      if (k < 0 || k >= 1) continue;
      switch (f.kind) {
        case 'glow': {
          this.glow(ctx, f.x, f.y, f.r! * (0.6 + 0.4 * ease(k * 2)), f.color!, (1 - k) * 0.9);
          break;
        }
        case 'shock': {
          const r = f.r! + (f.r2! - f.r!) * ease(k);
          const sq = f.squash ?? 1;
          ctx.save();
          ctx.translate(f.x, f.y);
          ctx.scale(1, sq);
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = (1 - k) * 0.9;
          ctx.strokeStyle = f.color!;
          ctx.lineWidth = Math.max(1, (f.w ?? 3) * (1 - k * 0.6));
          ctx.beginPath();
          ctx.arc(0, 0, r, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = f.color2 || '#ffffff';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(0, 0, r * 0.82, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = 1;
          break;
        }
        case 'circle': {
          const grow = ease(Math.min(1, k * 4));
          const fade = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
          this.magicCircle(ctx, f.x, f.y, f.r! * grow, k * 5, f.squash ?? 1, f.color!, f.color2 || '#ffffff', fade * 0.95);
          break;
        }
        case 'arc': {
          // crescent slash with a fading afterimage tail
          const head = Math.min(1, k * 2.2);
          const fade = k < 0.45 ? 1 : 1 - (k - 0.45) / 0.55;
          const a0 = f.a!;
          const a1 = f.a2!;
          const dir = a1 > a0 ? 1 : -1;
          const span = Math.abs(a1 - a0);
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const segs = 10;
          for (let i = 0; i < segs; i++) {
            const s0 = Math.max(0, head - 0.55 + (i / segs) * 0.55);
            const s1 = Math.max(0, head - 0.55 + ((i + 1) / segs) * 0.55);
            if (s1 <= 0) continue;
            const w = (f.w ?? 6) * (i / segs) * fade;
            ctx.globalAlpha = (0.25 + (0.75 * i) / segs) * fade;
            ctx.strokeStyle = f.color!;
            ctx.lineWidth = Math.max(1, w);
            ctx.beginPath();
            ctx.arc(f.x, f.y, f.r!, a0 + dir * span * s0, a0 + dir * span * s1, dir < 0);
            ctx.stroke();
          }
          ctx.globalAlpha = fade;
          ctx.strokeStyle = f.color2 || '#ffffff';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r! - 1, a0 + dir * span * Math.max(0, head - 0.3), a0 + dir * span * head, dir < 0);
          ctx.stroke();
          ctx.restore();
          ctx.globalAlpha = 1;
          if (k < 0.45 && Math.random() < 0.7) {
            const a = a0 + dir * span * head;
            this.particles.push({ x: f.x + Math.cos(a) * f.r!, y: f.y + Math.sin(a) * f.r!, vx: Math.cos(a) * 60, vy: Math.sin(a) * 60, life: 0.3, max: 0.3, color: f.color!, size: 1, grav: 0, glow: true });
          }
          break;
        }
        case 'line': {
          // 일섬: a thin line across the screen that tears open
          const grow = Math.min(1, k * 8);
          const open = k < 0.45 ? 0 : ease((k - 0.45) / 0.3);
          const fade = k > 0.75 ? 1 - (k - 0.75) / 0.25 : 1;
          const x0 = -10;
          const x1 = x0 + (VW + 20) * grow;
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = fade * 0.5;
          ctx.fillStyle = f.color!;
          ctx.fillRect(x0, Math.round(f.y - 2 - open * 6), x1 - x0, Math.round(4 + open * 12));
          ctx.globalAlpha = fade;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(x0, Math.round(f.y - 0.5 - open * 2), x1 - x0, Math.max(1, Math.round(1 + open * 4)));
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = 1;
          break;
        }
        case 'ghost': {
          ctx.globalAlpha = (1 - k) * 0.55;
          const img = this.heroImg;
          const w = sw(img) * 3;
          const hh = sh(img) * 3;
          ctx.globalCompositeOperation = 'lighter';
          ctx.drawImage(silhouette(img, f.color!), Math.round(f.x - w / 2), Math.round(f.y - hh), w, hh);
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = 1;
          break;
        }
        case 'proj': {
          // glowing projectile with a comet tail; seed picks the style
          const p = f.seed === 3 ? k : ease(k);
          const arc = f.seed === 3 || f.seed === 4 ? 0 : Math.sin(p * Math.PI) * 14;
          const px = f.x + (f.x2! - f.x) * p;
          const py = f.y + (f.y2! - f.y) * p - arc;
          for (let i = 6; i >= 1; i--) {
            const q = Math.max(0, p - i * 0.045);
            const tx = f.x + (f.x2! - f.x) * q;
            const ty = f.y + (f.y2! - f.y) * q - (arc ? Math.sin(q * Math.PI) * 14 : 0);
            this.glow(ctx, tx, ty, f.r! * (1.6 - i * 0.18), f.color!, 0.5 - i * 0.07);
          }
          this.glow(ctx, px, py, f.r! * 3, f.color!, 0.9);
          if (f.seed === 3) {
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(px - (f.x2! - f.x) * 0.12, py - (f.y2! - f.y) * 0.12);
            ctx.stroke();
          } else if (f.seed === 5) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(Math.round(px - 10), Math.round(py), 12, 1);
            ctx.beginPath();
            ctx.moveTo(px + 5, py + 0.5);
            ctx.lineTo(px, py - 3);
            ctx.lineTo(px, py + 4);
            ctx.closePath();
            ctx.fill();
          } else {
            ctx.fillStyle = f.color2 || '#ffffff';
            ctx.fillRect(Math.round(px - f.r! / 2), Math.round(py - f.r! / 2), Math.max(2, f.r!), Math.max(2, f.r!));
          }
          if (Math.random() < 0.9) {
            const fire = f.seed === 2;
            this.particles.push({ x: px, y: py, vx: (Math.random() - 0.5) * 24, vy: fire ? -20 - Math.random() * 30 : (Math.random() - 0.5) * 24, life: 0.35, max: 0.35, color: Math.random() < 0.5 ? f.color! : f.color2 || '#ffffff', size: fire ? 2 : 1, grav: 0, glow: true });
          }
          if (f.seed === 1 && !this.reduceMotion) {
            // magic orb: two sparkles spiralling around it
            for (const o of [0, Math.PI]) {
              const a = now / 50 + o;
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(Math.round(px + Math.cos(a) * 7), Math.round(py + Math.sin(a) * 7), 2, 2);
            }
          }
          break;
        }
        case 'bolt': {
          const fade = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
          const n = 9;
          const pts: [number, number][] = [];
          for (let i = 0; i <= n; i++) {
            const q = i / n;
            const j = i === 0 || i === n ? 0 : (Math.random() - 0.5) * 18;
            const dx = f.x2! - f.x;
            const dy = f.y2! - f.y;
            const len = Math.hypot(dx, dy) || 1;
            pts.push([f.x + dx * q + (-dy / len) * j, f.y + dy * q + (dx / len) * j]);
          }
          ctx.globalCompositeOperation = 'lighter';
          for (const [w, col, al] of [[5, f.color!, 0.35], [2, f.color!, 0.9], [1, '#ffffff', 1]] as [number, string, number][]) {
            ctx.globalAlpha = al * fade;
            ctx.strokeStyle = col;
            ctx.lineWidth = w;
            ctx.beginPath();
            pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
            ctx.stroke();
          }
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = 1;
          break;
        }
        case 'rays': {
          const fade = Math.sin(Math.min(1, k) * Math.PI);
          ctx.save();
          ctx.translate(f.x, f.y);
          ctx.globalCompositeOperation = 'lighter';
          const n = 12;
          for (let i = 0; i < n; i++) {
            const a = (i / n) * Math.PI * 2 + k * 0.8 + (f.seed ?? 0);
            const wid = 0.07 + 0.04 * Math.sin(i * 1.7 + k * 6);
            ctx.globalAlpha = fade * (i % 2 ? 0.22 : 0.35);
            ctx.fillStyle = f.color!;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(Math.cos(a - wid) * f.r!, Math.sin(a - wid) * f.r!);
            ctx.lineTo(Math.cos(a + wid) * f.r!, Math.sin(a + wid) * f.r!);
            ctx.closePath();
            ctx.fill();
          }
          ctx.restore();
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = 1;
          break;
        }
        case 'beam': {
          const w = (f.w ?? 24) * Math.sin(Math.min(1, k * 1.25) * Math.PI);
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = 0.35 * (1 - k * 0.5);
          ctx.fillStyle = f.color!;
          ctx.fillRect(Math.round(f.x - w), 0, Math.round(w * 2), Math.round(f.y));
          ctx.globalAlpha = 0.85 * (1 - k * 0.5);
          ctx.fillRect(Math.round(f.x - w / 2), 0, Math.round(w), Math.round(f.y));
          ctx.fillStyle = f.color2 || '#ffffff';
          ctx.fillRect(Math.round(f.x - w / 6), 0, Math.max(1, Math.round(w / 3)), Math.round(f.y));
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = 1;
          for (let i = 0; i < 2; i++) {
            const ry = ((now / 3 + i * 60) % f.y);
            this.glow(ctx, f.x, ry, w * 0.9, f.color!, 0.25);
          }
          if (Math.random() < 0.8) this.particles.push({ x: f.x + (Math.random() - 0.5) * w * 1.6, y: f.y - Math.random() * 30, vx: 0, vy: -50 - Math.random() * 60, life: 0.6, max: 0.6, color: Math.random() < 0.5 ? f.color! : '#ffffff', size: 1, grav: 0, glow: true });
          break;
        }
        case 'flame': {
          // a column of pixel fire with a flickering edge
          const w = (f.w ?? 30) * Math.sin(Math.min(1, k * 1.2) * Math.PI);
          const top = f.y - 170 * ease(Math.min(1, k * 3));
          ctx.globalCompositeOperation = 'lighter';
          for (let y = Math.max(0, Math.floor(top)); y < f.y; y += 3) {
            const q = (f.y - y) / 170;
            const flick = Math.sin(y * 0.35 + now / 40) * 3 + Math.sin(y * 0.11 - now / 70) * 4;
            const ww = w * (1 - q * 0.45) + flick;
            ctx.globalAlpha = 0.55 * (1 - k * 0.6);
            ctx.fillStyle = f.color!;
            ctx.fillRect(Math.round(f.x - ww / 2 + flick * 0.5), y, Math.round(ww), 3);
            ctx.globalAlpha = 0.8 * (1 - k * 0.6);
            ctx.fillStyle = f.color2!;
            ctx.fillRect(Math.round(f.x - ww / 4 + flick * 0.3), y, Math.round(ww / 2), 3);
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(Math.round(f.x - ww / 10), y, Math.max(1, Math.round(ww / 5)), 3);
          }
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = 1;
          for (let i = 0; i < 2; i++)
            if (Math.random() < 0.9) this.particles.push({ x: f.x + (Math.random() - 0.5) * w, y: f.y - Math.random() * 60, vx: (Math.random() - 0.5) * 30, vy: -60 - Math.random() * 70, life: 0.6, max: 0.6, color: Math.random() < 0.5 ? f.color! : f.color2!, size: 2, grav: 0, glow: true });
          break;
        }
        case 'meteor': {
          const p = k * k;
          const px = f.x + (f.x2! - f.x) * p;
          const py = f.y + (f.y2! - f.y) * p;
          for (let i = 10; i >= 1; i--) {
            const q = Math.max(0, p - i * 0.035);
            this.glow(ctx, f.x + (f.x2! - f.x) * q, f.y + (f.y2! - f.y) * q, f.r! * (1.5 - i * 0.09), i % 2 ? '#ff4500' : '#ffd43b', 0.55 - i * 0.04);
          }
          this.glow(ctx, px, py, f.r! * 3.2, f.color!, 1);
          ctx.fillStyle = '#fff3bf';
          ctx.beginPath();
          ctx.arc(px, py, f.r! * 0.75, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(px - 2, py - 2, f.r! * 0.4, 0, Math.PI * 2);
          ctx.fill();
          for (let i = 0; i < 3; i++) this.particles.push({ x: px + (Math.random() - 0.5) * f.r!, y: py + (Math.random() - 0.5) * f.r!, vx: 40 + Math.random() * 40, vy: -30 - Math.random() * 40, life: 0.5, max: 0.5, color: ['#ff4500', '#ffd43b', '#ff922b'][i], size: 2, grav: 0, glow: true });
          break;
        }
        case 'embers': {
          if (!this.reduceMotion)
            for (let i = 0; i < 3; i++) this.particles.push({ x: Math.random() * VW, y: -4, vx: -20 + Math.random() * 10, vy: 50 + Math.random() * 60, life: 1.6, max: 1.6, color: ['#ff922b', '#ffd43b', '#ff4500'][i], size: 2, grav: 10, glow: true });
          break;
        }
        case 'crack': {
          const grow = ease(Math.min(1, k * 4));
          const fade = k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1;
          ctx.globalAlpha = fade;
          let seed = f.seed ?? 1;
          const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
          for (let b = 0; b < 7; b++) {
            const a = Math.PI + (b / 6) * Math.PI + (rnd() - 0.5) * 0.3;
            let x = f.x;
            let y = f.y;
            const steps = 5;
            for (let i = 0; i < steps * grow; i++) {
              const len = (f.r! / steps) * (0.6 + rnd() * 0.6);
              const aa = a + (rnd() - 0.5) * 0.7;
              const nx = x + Math.cos(aa) * len;
              const ny = y - Math.abs(Math.sin(aa)) * len * 0.22;
              ctx.strokeStyle = '#120a24';
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.moveTo(x, y);
              ctx.lineTo(nx, ny);
              ctx.stroke();
              ctx.strokeStyle = f.color!;
              ctx.lineWidth = 1;
              ctx.globalCompositeOperation = 'lighter';
              ctx.beginPath();
              ctx.moveTo(x, y - 1);
              ctx.lineTo(nx, ny - 1);
              ctx.stroke();
              ctx.globalCompositeOperation = 'source-over';
              x = nx;
              y = ny;
            }
          }
          ctx.globalAlpha = 1;
          break;
        }
        case 'splat': {
          const grow = ease(Math.min(1, k * 5));
          const fade = k > 0.5 ? 1 - (k - 0.5) / 0.5 : 1;
          let seed = f.seed ?? 1;
          const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
          ctx.globalAlpha = fade * 0.85;
          for (let i = 0; i < 9; i++) {
            const a = rnd() * Math.PI * 2;
            const d = f.r! * grow * (0.3 + rnd() * 0.7);
            const rr = 3 + rnd() * 7;
            ctx.fillStyle = i % 3 ? f.color! : f.color2!;
            ctx.beginPath();
            ctx.arc(f.x + Math.cos(a) * d, f.y + Math.sin(a) * d * 0.7 + k * 10, rr * grow, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
          this.glow(ctx, f.x, f.y, f.r! * 1.3, f.color!, fade * 0.5);
          break;
        }
        case 'cloud': {
          let seed = f.seed ?? 1;
          const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
          const fade = Math.sin(Math.min(1, k) * Math.PI);
          for (let i = 0; i < 10; i++) {
            const a = rnd() * Math.PI * 2;
            const d = f.r! * (0.2 + rnd() * 0.8) * (0.5 + 0.5 * ease(k * 2));
            const wob = Math.sin(now / 300 + i) * 4;
            const rr = (10 + rnd() * 12) * (0.6 + 0.4 * ease(k * 2));
            const x = f.x + Math.cos(a) * d + wob;
            const y = f.y + Math.sin(a) * d * 0.55;
            const g = ctx.createRadialGradient(x, y, 0, x, y, rr);
            g.addColorStop(0, i % 3 ? f.color! : f.color2!);
            g.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.globalAlpha = fade * 0.45;
            ctx.fillStyle = g;
            ctx.fillRect(x - rr, y - rr, rr * 2, rr * 2);
          }
          ctx.globalAlpha = 1;
          break;
        }
        case 'skull': {
          const SK = ['..XXXXX..', '.XXXXXXX.', 'XXXXXXXXX', 'XX..X..XX', 'XX..X..XX', 'XXXXXXXXX', '.XXX.XXX.', '..X.X.X..', '..XXXXX..'];
          const sc = 3;
          const appear = ease(Math.min(1, k * 3));
          const fade = k > 0.65 ? 1 - (k - 0.65) / 0.35 : 1;
          const bob = Math.sin(now / 120) * 2;
          const x0 = Math.round(f.x - (SK[0].length * sc) / 2);
          const y0 = Math.round(f.y - (SK.length * sc) / 2 + bob - (1 - appear) * 10);
          this.glow(ctx, f.x, f.y + bob, 34, f.color!, fade * 0.7);
          ctx.globalAlpha = fade * appear;
          SK.forEach((row, ry) =>
            [...row].forEach((ch, rx) => {
              if (ch !== 'X') return;
              ctx.fillStyle = ry >= 6 ? f.color2! : f.color!;
              ctx.fillRect(x0 + rx * sc, y0 + ry * sc, sc, sc);
            }),
          );
          ctx.fillStyle = '#ff6b6b';
          ctx.fillRect(x0 + 2 * sc, y0 + 3 * sc, sc * 2, sc);
          ctx.fillRect(x0 + 5 * sc, y0 + 3 * sc, sc * 2, sc);
          ctx.globalAlpha = 1;
          break;
        }
        case 'cross': {
          const r = f.r! * ease(Math.min(1, k * 2.5));
          const fade = 1 - k;
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = fade * 0.5;
          ctx.fillStyle = f.color!;
          ctx.fillRect(Math.round(f.x - r), Math.round(f.y - 3), Math.round(r * 2), 6);
          ctx.fillRect(Math.round(f.x - 3), Math.round(f.y - r * 1.2), 6, Math.round(r * 2.2));
          ctx.globalAlpha = fade;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(Math.round(f.x - r), Math.round(f.y - 1), Math.round(r * 2), 2);
          ctx.fillRect(Math.round(f.x - 1), Math.round(f.y - r * 1.2), 2, Math.round(r * 2.2));
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = 1;
          break;
        }
        case 'sword': {
          // a giant holy sword plunging from the sky
          const p = ease(Math.min(1, k * 1.05));
          const tipY = f.y + (f.y2! - f.y) * p;
          const x = f.x;
          const L = 84;
          this.glow(ctx, x, tipY - L / 2, 46, f.color!, 0.6);
          ctx.fillStyle = '#5c3d00';
          ctx.fillRect(x - 6, tipY - L - 1, 12, 3);
          ctx.fillStyle = f.color2!;
          ctx.beginPath();
          ctx.moveTo(x, tipY);
          ctx.lineTo(x - 6, tipY - 12);
          ctx.lineTo(x - 6, tipY - L + 18);
          ctx.lineTo(x + 6, tipY - L + 18);
          ctx.lineTo(x + 6, tipY - 12);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#fff3bf';
          ctx.fillRect(x - 1, tipY - L + 18, 2, L - 26);
          ctx.fillStyle = f.color!;
          ctx.fillRect(x - 16, tipY - L + 12, 32, 6);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(x - 16, tipY - L + 12, 32, 1);
          ctx.fillStyle = '#c99700';
          ctx.fillRect(x - 3, tipY - L - 2, 6, 14);
          ctx.fillStyle = f.color!;
          ctx.fillRect(x - 4, tipY - L - 6, 8, 5);
          if (Math.random() < 0.9) this.particles.push({ x: x + (Math.random() - 0.5) * 14, y: tipY - Math.random() * L, vx: (Math.random() - 0.5) * 20, vy: -30, life: 0.4, max: 0.4, color: Math.random() < 0.5 ? f.color! : '#ffffff', size: 1, grav: 0, glow: true });
          break;
        }
        case 'slash': {
          const len = 34;
          const grow = Math.min(1, k * 3);
          const fade = 1 - k;
          const drawLine = (dir: number, col: string, width: number) => {
            ctx.strokeStyle = col;
            ctx.lineWidth = width;
            ctx.beginPath();
            ctx.moveTo(f.x - len * dir, f.y + len * 0.65);
            ctx.lineTo(f.x - len * dir + 2 * len * dir * grow, f.y + len * 0.65 - 2 * len * 0.65 * grow);
            ctx.stroke();
          };
          ctx.globalAlpha = fade;
          drawLine(1, f.color === '#ffffff' ? 'rgba(165,216,255,0.7)' : f.color!, 5);
          drawLine(1, '#ffffff', 2);
          if (f.crit) {
            drawLine(-1, 'rgba(255,224,102,0.8)', 5);
            drawLine(-1, '#ffffff', 2);
          }
          ctx.globalAlpha = 1;
          break;
        }
        case 'pillar': {
          const w = 18 * Math.sin(Math.min(1, k * 1.3) * Math.PI) + 2;
          ctx.globalAlpha = 0.85 * (1 - k * 0.6);
          ctx.fillStyle = f.color!;
          ctx.fillRect(Math.round(f.x - w / 2), 0, Math.round(w), Math.round(f.y));
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(Math.round(f.x - w / 5), 0, Math.max(1, Math.round(w / 2.5)), Math.round(f.y));
          ctx.globalAlpha = 1;
          if (Math.random() < 0.8) this.particles.push({ x: f.x + (Math.random() - 0.5) * w, y: f.y - Math.random() * 20, vx: (Math.random() - 0.5) * 30, vy: -40 - Math.random() * 40, life: 0.5, max: 0.5, color: Math.random() < 0.5 ? f.color! : '#ffffff', size: 2, grav: 0 });
          break;
        }
        case 'orb': {
          const p = ease(k);
          const x = f.x + (f.x2! - f.x) * p;
          const y = f.y + (f.y2! - f.y) * p - Math.sin(p * Math.PI) * 14;
          ctx.fillStyle = f.color!;
          ctx.fillRect(Math.round(x - 3), Math.round(y - 3), 6, 6);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(Math.round(x - 1), Math.round(y - 1), 2, 2);
          if (Math.random() < 0.8) this.particles.push({ x, y, vx: (Math.random() - 0.5) * 20, vy: (Math.random() - 0.5) * 20, life: 0.3, max: 0.3, color: f.color!, size: 2, grav: 0 });
          break;
        }
        case 'nova': {
          const r = ease(k) * 70;
          ctx.globalAlpha = 1 - k;
          ctx.strokeStyle = f.color!;
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(f.x, f.y, r, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(f.x, f.y, r * 0.6, 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = 1;
          break;
        }
        case 'reticle': {
          const r = 30 * (1 - ease(k)) + 8;
          ctx.strokeStyle = '#ffe066';
          ctx.lineWidth = 1;
          ctx.strokeRect(Math.round(f.x - r), Math.round(f.y - r), Math.round(r * 2), Math.round(r * 2));
          ctx.fillStyle = '#ffe066';
          ctx.fillRect(Math.round(f.x - 1), Math.round(f.y - r - 4), 2, 6);
          ctx.fillRect(Math.round(f.x - 1), Math.round(f.y + r - 2), 2, 6);
          break;
        }
        case 'gravity': {
          const r = 40 * (1 - ease(k));
          ctx.globalAlpha = 0.6;
          ctx.fillStyle = '#3b1f75';
          ctx.beginPath();
          ctx.arc(f.x, f.y, r + 6, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
          ctx.fillStyle = '#b197fc';
          for (let i = 0; i < 8; i++) ctx.fillRect(Math.round(f.x - 30 + i * 8), Math.round(f.y - 40 + k * 50), 1, 8);
          break;
        }
        case 'heal': {
          if (Math.random() < 0.6) this.particles.push({ x: f.x + (Math.random() - 0.5) * 28, y: f.y + 20, vx: 0, vy: -40, life: 0.6, max: 0.6, color: Math.random() < 0.5 ? '#69db7c' : '#d3f9d8', size: 2, grav: 0 });
          ctx.globalAlpha = (1 - k) * 0.25;
          ctx.fillStyle = '#69db7c';
          ctx.fillRect(Math.round(f.x - 16), Math.round(f.y - 24), 32, 50);
          ctx.globalAlpha = 1;
          break;
        }
        case 'buff': {
          const r = ease(k) * 28;
          ctx.globalAlpha = 1 - k;
          ctx.strokeStyle = f.color!;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.ellipse(f.x, f.y, r, r * 0.35, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = 1;
          if (Math.random() < 0.5) this.particles.push({ x: f.x + (Math.random() - 0.5) * 30, y: f.y, vx: 0, vy: -50, life: 0.5, max: 0.5, color: f.color!, size: 1, grav: 0 });
          break;
        }
        case 'breath': {
          for (let i = 0; i < 4; i++) {
            const p = Math.random();
            this.particles.push({
              x: f.x + (f.x2! - f.x) * p * 0.3,
              y: f.y + (Math.random() - 0.5) * 6,
              vx: (f.x2! - f.x) * 1.4,
              vy: (Math.random() - 0.5) * 40,
              life: 0.45,
              max: 0.45,
              color: ['#ff922b', '#ffe066', '#e03131'][i % 3],
              size: 3,
              grav: 0,
            });
          }
          break;
        }
        case 'doom': {
          const r = 22 + Math.sin(k * Math.PI) * 8;
          ctx.globalAlpha = Math.sin(k * Math.PI);
          ctx.strokeStyle = '#ff4d6d';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(f.x, f.y, r, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(f.x, f.y);
          ctx.lineTo(f.x, f.y - r + 4);
          ctx.moveTo(f.x, f.y);
          ctx.lineTo(f.x + r * 0.6, f.y);
          ctx.stroke();
          ctx.font = 'bold 10px Galmuri11, monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#ff4d6d';
          ctx.fillText('XIII', f.x, f.y + r + 12);
          ctx.globalAlpha = 1;
          break;
        }
        case 'vfx': {
          drawVfx(ctx, f.sprite as VfxName, f.color ?? '#ffffff', now - f.t0, f.x, f.y, f.r ?? 1, f.a ?? 0, f.squash ?? 1);
          break;
        }
        case 'coins': {
          if (Math.random() < 0.9) this.particles.push({ x: f.x + (Math.random() - 0.5) * 40, y: f.y, vx: 0, vy: 80, life: 0.9, max: 0.9, color: Math.random() < 0.5 ? '#ffd43b' : '#fab005', size: 3, grav: 200 });
          break;
        }
        default:
          if (!drawEpicFx(this, ctx, f, k, now)) drawTraitFx(this, ctx, f, k);
      }
    }
    this.fx = this.fx.filter((f) => now - f.t0 < f.dur);
  }

  private glitchBuf: HTMLCanvasElement | null = null;
  private applyGlitch() {
    const ctx = this.ctx;
    if (!this.glitchBuf) this.glitchBuf = makeCanvas(VW * RES, VH * RES);
    const g = this.glitchBuf.getContext('2d')!;
    g.clearRect(0, 0, VW * RES, VH * RES);
    g.drawImage(this.canvas, 0, 0);
    ctx.save();
    ctx.setTransform(RES, 0, 0, RES, 0, 0);
    for (let i = 0; i < 8; i++) {
      const y = Math.floor(Math.random() * VH);
      const hh = 2 + Math.floor(Math.random() * 10);
      const dx = Math.floor((Math.random() - 0.5) * 30);
      ctx.drawImage(this.glitchBuf, 0, y * RES, VW * RES, hh * RES, dx, y, VW, hh);
    }
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = Math.random() < 0.5 ? '#ff0040' : '#00e5ff';
    ctx.fillRect(0, Math.floor(Math.random() * VH), VW, 3);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();
  }
}
