import type { GiftAmounts } from '../game/gifts';
import type { GameState } from '../game/types';
import { decodeSave, encodeSave } from './codec';
import type { Account, AdminPlayer, CloudSave, Gift, OnlineBackend, PushResult } from './types';
import { ADMIN_UID, normalizeUsername, OnlineError, UID_START } from './types';

/** Shared fake "server" — several MemoryBackend instances behave like several devices. */
export class MemoryServer {
  next = UID_START;
  users = new Map<string, { password: string; account: Account }>();
  saves = new Map<string, { rev: number; savedAt: number; data: string }>();
  /** users/{authId}/gifts */
  gifts = new Map<string, Gift[]>();
  giftSeq = 1;
  online = true;
}

/** In-memory backend used by unit tests (same contract as the Firebase backend). */
export class MemoryBackend implements OnlineBackend {
  kind = 'memory' as const;
  private current: Account | null = null;
  constructor(public server: MemoryServer) {}

  private net() {
    if (!this.server.online) throw new OnlineError('서버에 연결할 수 없습니다. 인터넷 연결을 확인해 주세요.');
  }
  private need() {
    if (!this.current) throw new OnlineError('로그인이 필요합니다.');
    return this.current;
  }
  async init() {
    return this.current;
  }
  async signUp(username: string, password: string) {
    this.net();
    const u = normalizeUsername(username);
    if (this.server.users.has(u)) throw new OnlineError('이미 사용 중인 아이디입니다.');
    const account: Account = { authId: 'auth_' + u, uid: this.server.next++, username: u, createdAt: Date.now() };
    this.server.users.set(u, { password, account });
    this.current = account;
    return account;
  }
  async signIn(username: string, password: string) {
    this.net();
    const rec = this.server.users.get(normalizeUsername(username));
    if (!rec || rec.password !== password) throw new OnlineError('아이디 또는 비밀번호가 올바르지 않습니다.');
    this.current = rec.account;
    return rec.account;
  }
  async signOut() {
    this.current = null;
  }
  async changePassword(current: string, next: string) {
    this.net();
    const a = this.need();
    const rec = this.server.users.get(a.username)!;
    if (rec.password !== current) throw new OnlineError('아이디 또는 비밀번호가 올바르지 않습니다.');
    rec.password = next;
  }
  async pull(): Promise<CloudSave | null> {
    this.net();
    const d = this.server.saves.get(this.need().authId);
    return d ? { rev: d.rev, savedAt: d.savedAt, state: decodeSave(d.data) } : null;
  }
  async adminListPlayers(): Promise<AdminPlayer[]> {
    this.net();
    if (this.need().uid !== ADMIN_UID) throw new OnlineError('서버가 목록 조회를 거부했어요.');
    return [...this.server.users.values()]
      .map(({ account }) => ({ ...account, save: this.server.saves.get(account.authId) ?? null }))
      .sort((a, b) => a.uid - b.uid);
  }
  private admin() {
    if (this.need().uid !== ADMIN_UID) throw new OnlineError('서버가 요청을 거부했습니다. (보안 규칙 확인 필요)');
  }
  private giftsOf(authId: string) {
    let list = this.server.gifts.get(authId);
    if (!list) this.server.gifts.set(authId, (list = []));
    return list;
  }
  async adminSendGift(authId: string, gift: GiftAmounts & { note: string }): Promise<Gift> {
    this.net();
    this.admin();
    const g: Gift = { id: 'gift' + this.server.giftSeq++, gold: gift.gold, gems: gift.gems, diamonds: gift.diamonds, note: gift.note, createdAt: Date.now(), claimedAt: null };
    this.giftsOf(authId).push(g);
    return { ...g };
  }
  async adminListGifts(authId: string): Promise<Gift[]> {
    this.net();
    this.admin();
    return this.giftsOf(authId)
      .map((g) => ({ ...g }))
      .sort((a, b) => b.createdAt - a.createdAt);
  }
  async adminCancelGift(authId: string, giftId: string) {
    this.net();
    this.admin();
    const list = this.giftsOf(authId);
    const i = list.findIndex((g) => g.id === giftId);
    if (i < 0) return;
    if (list[i].claimedAt !== null) throw new OnlineError('이미 받은 선물이라 취소할 수 없어요.');
    list.splice(i, 1);
  }
  async pendingGifts(): Promise<Gift[]> {
    this.net();
    return this.giftsOf(this.need().authId)
      .filter((g) => g.claimedAt === null)
      .map((g) => ({ ...g }));
  }
  async markGiftReceived(giftId: string) {
    this.net();
    const g = this.giftsOf(this.need().authId).find((x) => x.id === giftId);
    if (!g || g.claimedAt !== null) return false;
    g.claimedAt = Date.now();
    return true;
  }
  async push(state: GameState, baseRev: number): Promise<PushResult> {
    this.net();
    const id = this.need().authId;
    const d = this.server.saves.get(id);
    const cur = d?.rev ?? 0;
    if (cur !== baseRev) return { ok: false, conflict: d ? { rev: d.rev, savedAt: d.savedAt, state: decodeSave(d.data) } : null };
    this.server.saves.set(id, { rev: cur + 1, savedAt: Date.now(), data: encodeSave(state) });
    return { ok: true, rev: cur + 1 };
  }
}
