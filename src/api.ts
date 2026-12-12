import {
  arrayUnion, collection, deleteDoc, doc, getDoc, getDocs, onSnapshot, query, runTransaction,
  serverTimestamp, setDoc, Timestamp, where, type Unsubscribe,
} from 'firebase/firestore';
import { auth, db } from './firebase';

export type Profile = { name: string; emoji: string; color: string };
export type Spot = {
  lat: number | null;
  lng: number | null;
  acc: number | null;
  battery: number; // 0–100，-1 代表讀不到
  charging: boolean;
  ghost: boolean;
  updatedAt: Date | null;
};
export type Friend = { uid: string; profile: Profile | null; spot: Spot | null };

export const pairId = (a: string, b: string) => (a < b ? `${a}_${b}` : `${b}_${a}`);
const me = () => {
  const u = auth.currentUser;
  if (!u) throw new Error('尚未登入');
  return u.uid;
};

// ── 個人資料 ─────────────────────────────
export async function loadProfile(uid: string) {
  const s = await getDoc(doc(db, 'users', uid));
  return s.exists() ? (s.data() as Profile) : null;
}
export function saveProfile(p: Profile) {
  return setDoc(doc(db, 'users', me()), { ...p, updatedAt: serverTimestamp() });
}

// ── 位置 ────────────────────────────────
export function writeSpot(uid: string, s: Omit<Spot, 'updatedAt'>) {
  return setDoc(doc(db, 'locations', uid), { ...s, updatedAt: serverTimestamp() });
}
function toSpot(d: Record<string, unknown> | undefined): Spot | null {
  if (!d) return null;
  const t = d.updatedAt as Timestamp | null | undefined;
  return {
    lat: (d.lat as number) ?? null,
    lng: (d.lng as number) ?? null,
    acc: (d.acc as number) ?? null,
    battery: typeof d.battery === 'number' ? d.battery : -1,
    charging: !!d.charging,
    ghost: !!d.ghost,
    updatedAt: t ? t.toDate() : null,
  };
}

// ── 邀請碼 ──────────────────────────────
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // 去掉 0 O 1 I L
export const INVITE_HOURS = 24;
export const INVITE_MAX_USES = 5;

export async function createInvite() {
  for (let i = 0; i < 5; i++) {
    let code = '';
    for (let j = 0; j < 6; j++) code += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
    const ref = doc(db, 'invites', code);
    if ((await getDoc(ref)).exists()) continue;
    const expiresAt = Timestamp.fromMillis(Date.now() + INVITE_HOURS * 3600_000);
    await setDoc(ref, { owner: me(), usedBy: [], maxUses: INVITE_MAX_USES, expiresAt, createdAt: serverTimestamp() });
    return { code, expiresAt: expiresAt.toDate() };
  }
  throw new Error('邀請碼產生失敗，再試一次');
}

export async function redeemInvite(raw: string) {
  const code = raw.trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) throw new Error('邀請碼是 6 個英數字');
  const uid = me();
  await runTransaction(db, async (tx) => {
    const invRef = doc(db, 'invites', code);
    const inv = await tx.get(invRef);
    if (!inv.exists()) throw new Error('找不到這組邀請碼');
    const d = inv.data();
    if (d.owner === uid) throw new Error('這是你自己的邀請碼');
    if ((d.expiresAt as Timestamp).toMillis() < Date.now()) throw new Error('邀請碼已過期');
    if ((d.usedBy as string[]).includes(uid)) throw new Error('你已經用過這組邀請碼');
    if ((d.usedBy as string[]).length >= d.maxUses) throw new Error('邀請碼次數用完了');
    const pid = pairId(uid, d.owner);
    const fRef = doc(db, 'friendships', pid);
    if ((await tx.get(fRef)).exists()) throw new Error('你們已經是好友了');
    tx.update(invRef, { usedBy: arrayUnion(uid) });
    tx.set(fRef, { members: [uid, d.owner].sort(), invite: code, createdAt: serverTimestamp() });
  });
}

export function removeFriend(friendUid: string) {
  return deleteDoc(doc(db, 'friendships', pairId(me(), friendUid)));
}

/** 刪掉自己所有雲端資料與匿名帳號（Google Play 要求 App 內可刪除帳號） */
export async function deleteEverything() {
  const uid = me();
  const fr = await getDocs(query(collection(db, 'friendships'), where('members', 'array-contains', uid)));
  const inv = await getDocs(query(collection(db, 'invites'), where('owner', '==', uid)));
  await Promise.all([...fr.docs, ...inv.docs].map((d) => deleteDoc(d.ref)));
  await deleteDoc(doc(db, 'locations', uid));
  await deleteDoc(doc(db, 'users', uid));
  await auth.currentUser?.delete();
}

// ── 即時訂閱好友 ─────────────────────────
export function watchFriends(onChange: (list: Friend[]) => void, onError: (e: Error) => void): Unsubscribe {
  const uid = me();
  const friends = new Map<string, Friend>();
  const subs = new Map<string, Unsubscribe[]>();
  const emit = () => onChange([...friends.values()]);

  const stopOne = (f: string) => {
    subs.get(f)?.forEach((u) => u());
    subs.delete(f);
    friends.delete(f);
  };

  const q = query(collection(db, 'friendships'), where('members', 'array-contains', uid));
  const unsubList = onSnapshot(
    q,
    (snap) => {
      const now = new Set<string>();
      snap.forEach((d) => {
        const other = (d.data().members as string[]).find((m) => m !== uid);
        if (other) now.add(other);
      });
      for (const f of [...subs.keys()]) if (!now.has(f)) stopOne(f);
      for (const f of now) {
        if (subs.has(f)) continue;
        friends.set(f, { uid: f, profile: null, spot: null });
        const a = onSnapshot(doc(db, 'users', f), (s) => {
          const cur = friends.get(f);
          if (cur) { friends.set(f, { ...cur, profile: (s.data() as Profile) ?? null }); emit(); }
        }, () => {});
        // 好友關係剛被刪掉時這裡會收到權限錯誤，忽略即可
        const b = onSnapshot(doc(db, 'locations', f), (s) => {
          const cur = friends.get(f);
          if (cur) { friends.set(f, { ...cur, spot: toSpot(s.data()) }); emit(); }
        }, () => {});
        subs.set(f, [a, b]);
      }
      emit();
    },
    onError,
  );

  return () => {
    unsubList();
    for (const f of [...subs.keys()]) stopOne(f);
  };
}

export function watchMySpot(onChange: (s: Spot | null) => void): Unsubscribe {
  return onSnapshot(doc(db, 'locations', me()), (s) => onChange(toSpot(s.data())), () => {});
}
