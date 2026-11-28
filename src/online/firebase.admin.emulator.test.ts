import { describe, expect, it } from 'vitest';
import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth } from 'firebase/auth';
import { collection, connectFirestoreEmulator, doc, getDoc, getDocs, getFirestore, setDoc } from 'firebase/firestore/lite';
import { createNewGame } from '../game/state';
import { FIREBASE_CONFIG } from './config';
import { createFirebaseBackend, emailOf } from './firebaseBackend';

// Admin rules — needs a FRESH emulator so the first sign-up gets UID 10000001:
//   firebase emulators:start --only auth,firestore --project demo-liferpg
//   VITE_FIREBASE_EMULATOR=127.0.0.1 VITE_FIREBASE_API_KEY=demo-key VITE_FIREBASE_PROJECT_ID=demo-liferpg VITE_FIREBASE_APP_ID=demo-app npx vitest run src/online/firebase.admin.emulator.test.ts
const ON = !!process.env.VITE_FIREBASE_EMULATOR;
const run = Date.now().toString(36).slice(-6);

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
  });
});
