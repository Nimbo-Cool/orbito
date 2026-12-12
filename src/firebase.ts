import AsyncStorage from '@react-native-async-storage/async-storage';
import { getApp, getApps, initializeApp } from 'firebase/app';
import { getReactNativePersistence, initializeAuth, signInAnonymously, type Auth } from 'firebase/auth';
import { initializeFirestore, type Firestore } from 'firebase/firestore';
import { firebaseConfig } from './firebaseConfig';

const fresh = getApps().length === 0;
export const app = fresh ? initializeApp(firebaseConfig) : getApp();

let _auth: Auth;
let _db: Firestore;
if (fresh) {
  _auth = initializeAuth(app, { persistence: getReactNativePersistence(AsyncStorage) });
  // RN 環境 WebChannel 不穩，固定用 long polling
  _db = initializeFirestore(app, { experimentalForceLongPolling: true });
} else {
  // 背景任務與前景共用同一個 JS 環境時會走到這裡
  const { getAuth } = require('firebase/auth') as typeof import('firebase/auth');
  const { getFirestore } = require('firebase/firestore') as typeof import('firebase/firestore');
  _auth = getAuth(app);
  _db = getFirestore(app);
}
export const auth = _auth;
export const db = _db;

/** 等登入狀態從手機儲存還原；沒有帳號就建立匿名帳號 */
export async function ensureUser(): Promise<import('firebase/auth').User>;
export async function ensureUser(createIfMissing: false): Promise<import('firebase/auth').User | null>;
export async function ensureUser(createIfMissing = true) {
  await auth.authStateReady();
  if (auth.currentUser) return auth.currentUser;
  if (!createIfMissing) return null;
  const cred = await signInAnonymously(auth);
  return cred.user;
}
