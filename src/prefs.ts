import AsyncStorage from '@react-native-async-storage/async-storage';

export type Mode = 'saver' | 'normal';
export type Prefs = { mode: Mode; ghost: boolean };
const KEY = 'friendradar.prefs';
const DEFAULTS: Prefs = { mode: 'normal', ghost: false };

export async function loadPrefs(): Promise<Prefs> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    const p = JSON.parse(raw);
    return { mode: p.mode === 'saver' ? 'saver' : 'normal', ghost: p.ghost === true };
  } catch {
    return DEFAULTS;
  }
}
export async function savePrefs(p: Prefs) {
  await AsyncStorage.setItem(KEY, JSON.stringify(p));
}

/** 背景回報的頻率。數字越大越省電，也越省 Firestore 寫入次數 */
export const MODES: Record<Mode, { label: string; minutes: number; meters: number; hint: string }> = {
  saver: { label: '省電', minutes: 10, meters: 300, hint: '約 10 分鐘或移動 300 公尺回報一次' },
  normal: { label: '標準', minutes: 3, meters: 80, hint: '約 3 分鐘或移動 80 公尺回報一次' },
};
