import { describe, expect, it } from 'vitest';
import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth } from 'firebase/auth';
import { addDoc, collection, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs, getFirestore, setDoc, updateDoc } from 'firebase/firestore/lite';
import { createNewGame } from '../game/state';
import { FIREBASE_CONFIG } from './config';
import { createFirebaseBackend, emailOf } from './firebaseBackend';

// Admin rules — needs a FRESH emulator so the first sign-up gets UID 10000001:
//   firebase emulators:start --only auth,firestore --project demo-liferpg
//   VITE_FIREBASE_EMULATOR=127.0.0.1 VITE_FIREBASE_API_KEY=demo-key VITE_FIREBASE_PROJECT_ID=demo-liferpg VITE_FIREBASE_APP_ID=demo-app npx vitest run src/online/firebase.admin.emulator.test.ts
const ON = !!process.env.VITE_FIREBASE_EMULATOR;
const run = Date.now().toString(36).slice(-6);
let adminOk = false;
let playerId = '';

function client(name: string) {
  const app = initializeApp(FIREBASE_CONFIG, name + run);
  const auth = getAuth(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  return { auth, db };
}

async function denied(p: Promise<unknown>) {
  try {
    await p;
    return false;
  } catch (e) {
    return String((e as { code?: string }).code || e).includes('permission-denied');
  }
}

describe.skipIf(!ON)('admin rules (emulator)', () => {
  it('UID 10000001 can read every profile and save; others cannot; nobody writes others', async () => {
    const be = await createFirebaseBackend();
    const admin = await be.signUp(`ad${run}`, 'secret1');
    if (admin.uid !== 10000001) {
      console.warn('emulator is not fresh — first sign-up got', admin.uid, '(restart the emulator to run this test)');
      return;
    }
    await be.push(createNewGame('관리자'), 0);
    await be.signOut();
    // a normal player with a save
    const p2 = await be.signUp(`pl${run}`, 'secret2');
    expect(p2.uid).toBe(10000002);
    await be.push(createNewGame('일반유저'), 0);
    // the normal player cannot list or read others
    await expect(be.adminListPlayers()).rejects.toThrow('보안 규칙');
    await be.signOut();
    // the admin can list everyone (with saves)
    await be.signIn(`ad${run}`, 'secret1');
    const list = await be.adminListPlayers();
    expect(list.map((p) => p.uid).slice(0, 2)).toEqual([10000001, 10000002]);
    expect(list.find((p) => p.uid === 10000002)?.save?.summary?.name).toBe('일반유저');
    await be.signOut();
    // ...but even the admin cannot WRITE another player's save or profile
    const a = client('admin');
    const { signInWithEmailAndPassword } = await import('firebase/auth');
    await signInWithEmailAndPassword(a.auth, emailOf(`ad${run}`), 'secret1');
    expect((await getDoc(doc(a.db, 'saves', p2.authId))).exists()).toBe(true);
    expect(await denied(setDoc(doc(a.db, 'saves', p2.authId), { rev: 2, savedAt: 1, data: 'x' }))).toBe(true);
    // a third account cannot list
    const c = client('third');
    await createUserWithEmailAndPassword(c.auth, emailOf(`th${run}`), 'secret3');
    expect(await denied(getDocs(collection(c.db, 'saves')))).toBe(true);
    expect(await denied(getDocs(collection(c.db, 'users')))).toBe(true);
    adminOk = true;
    playerId = p2.authId;
  });

  it('gifts: only the admin leaves them (valid amounts only), the player reads and marks them once, nobody else touches them', async () => {
    if (!adminOk) return; // needs the admin from the test above (fresh emulator)
    const { signInWithEmailAndPassword } = await import('firebase/auth');
    const be = await createFirebaseBackend();
    await be.signIn(`ad${run}`, 'secret1');
    const g1 = await be.adminSendGift(playerId, { gold: 123_456_789_000, gems: 5000, diamonds: 7, note: '이벤트' });
    const g2 = await be.adminSendGift(playerId, { gold: 0, gems: 1, diamonds: 0, note: '' });
    // raw writes the rules must refuse, even from the admin
    const a = client('admin-g');
    const cred = await signInWithEmailAndPassword(a.auth, emailOf(`ad${run}`), 'secret1');
    const gifts = collection(a.db, 'users', playerId, 'gifts');
    const ok = { gold: 1, gems: 0, diamonds: 0, note: '', createdAt: 1, claimedAt: null, from: cred.user.uid };
    expect(await denied(addDoc(gifts, { ...ok, gold: -1 }))).toBe(true);
    expect(await denied(addDoc(gifts, { ...ok, gold: 1.5 }))).toBe(true);
    expect(await denied(addDoc(gifts, { ...ok, gold: 0 }))).toBe(true); // nothing in it
    expect(await denied(addDoc(gifts, { ...ok, gold: 2_000_000_000_000_000 }))).toBe(true);
    expect(await denied(addDoc(gifts, { ...ok, note: 'x'.repeat(101) }))).toBe(true);
    expect(await denied(addDoc(gifts, { ...ok, claimedAt: 5 }))).toBe(true); // born received
    expect(await denied(addDoc(gifts, { ...ok, from: 'someone' }))).toBe(true);
    expect(await denied(addDoc(gifts, { ...ok, item: 'x' }))).toBe(true);
    expect(await denied(addDoc(gifts, ok))).toBe(false); // the valid one passes
    await be.signOut();

    // the player: reads their gifts and marks each one received exactly once
    await be.signIn(`pl${run}`, 'secret2');
    const pending = await be.pendingGifts();
    expect(pending.map((g) => g.id).sort()).toEqual(expect.arrayContaining([g1.id, g2.id].sort()));
    expect(pending.find((g) => g.id === g1.id)).toMatchObject({ gold: 123_456_789_000, gems: 5000, diamonds: 7, note: '이벤트', claimedAt: null });
    expect(await be.markGiftReceived(g1.id)).toBe(true);
    expect(await be.markGiftReceived(g1.id)).toBe(false);
    expect((await be.pendingGifts()).some((g) => g.id === g1.id)).toBe(false);
    const p = client('player-g');
    const pc = await signInWithEmailAndPassword(p.auth, emailOf(`pl${run}`), 'secret2');
    const mine = (id: string) => doc(p.db, 'users', playerId, 'gifts', id);
    expect(await denied(updateDoc(mine(g2.id), { gold: 999 }))).toBe(true); // can't change the amount
    expect(await denied(updateDoc(mine(g2.id), { claimedAt: 5, gold: 999 }))).toBe(true);
    expect(await denied(updateDoc(mine(g1.id), { claimedAt: 6 }))).toBe(true); // already received
    expect(await denied(deleteDoc(mine(g2.id)))).toBe(true);
    expect(await denied(addDoc(collection(p.db, 'users', playerId, 'gifts'), { ...ok, from: pc.user.uid }))).toBe(true); // no gifts to yourself
    await expect(be.adminSendGift(playerId, { gold: 1, gems: 0, diamonds: 0, note: '' })).rejects.toThrow('보안 규칙'); // players can't send
    await be.signOut();

    // a third account can't read or leave gifts
    const c = client('third-g');
    const tc = await signInWithEmailAndPassword(c.auth, emailOf(`th${run}`), 'secret3');
    expect(await denied(getDocs(collection(c.db, 'users', playerId, 'gifts')))).toBe(true);
    expect(await denied(addDoc(collection(c.db, 'users', playerId, 'gifts'), { ...ok, from: tc.user.uid }))).toBe(true);

    // the admin sees what was received, can take back a waiting gift but not a received one
    await be.signIn(`ad${run}`, 'secret1');
    const list = await be.adminListGifts(playerId);
    expect(list.find((g) => g.id === g1.id)?.claimedAt).toBeGreaterThan(0);
    expect(list.find((g) => g.id === g2.id)?.claimedAt).toBeNull();
    await expect(be.adminCancelGift(playerId, g1.id)).rejects.toThrow('이미 받은');
    expect(await denied(deleteDoc(doc(a.db, 'users', playerId, 'gifts', g1.id)))).toBe(true);
    await be.adminCancelGift(playerId, g2.id);
    expect((await be.adminListGifts(playerId)).some((g) => g.id === g2.id)).toBe(false);
    await be.signOut();
  });
});
