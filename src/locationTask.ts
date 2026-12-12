import * as Battery from 'expo-battery';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { writeSpot } from './api';
import { ensureUser } from './firebase';
import { isConfigured } from './firebaseConfig';
import { loadPrefs, MODES, type Mode } from './prefs';

export const TASK = 'friendradar-location';
let lastWrite = 0;
let ghostNow = false;
/** 切隱身時同步設定，讓正在路上的回報不會蓋掉隱身狀態 */
export function setGhostNow(v: boolean) { ghostNow = v; }

async function battery() {
  try {
    const [level, state] = await Promise.all([Battery.getBatteryLevelAsync(), Battery.getBatteryStateAsync()]);
    return {
      battery: level < 0 ? -1 : Math.round(level * 100),
      charging: state === Battery.BatteryState.CHARGING || state === Battery.BatteryState.FULL,
    };
  } catch {
    return { battery: -1, charging: false };
  }
}

/** 寫一筆位置；minGapMs 內重複的會略過，避免狂寫 Firestore */
export async function report(loc: Location.LocationObject, minGapMs: number) {
  if (!isConfigured) return;
  const now = Date.now();
  if (ghostNow || now - lastWrite < minGapMs) return;
  const user = await ensureUser(false);
  if (!user) return;
  const prefs = await loadPrefs();
  if (prefs.ghost) return;
  const b = await battery();
  if (ghostNow) return;
  await writeSpot(user.uid, {
    lat: loc.coords.latitude,
    lng: loc.coords.longitude,
    acc: loc.coords.accuracy ?? null,
    ...b,
    ghost: false,
  });
  lastWrite = now;
}

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(TASK, async ({ data, error }) => {
  if (error || !data?.locations?.length) return;
  const latest = data.locations[data.locations.length - 1];
  const prefs = await loadPrefs();
  // 背景來的點至少間隔設定時間的一半，避免系統一次塞一堆
  await report(latest, (MODES[prefs.mode].minutes * 60_000) / 2).catch(() => {});
});

export async function startBackground(mode: Mode) {
  const m = MODES[mode];
  if (await Location.hasStartedLocationUpdatesAsync(TASK)) await Location.stopLocationUpdatesAsync(TASK);
  await Location.startLocationUpdatesAsync(TASK, {
    accuracy: Location.Accuracy.Balanced,
    timeInterval: m.minutes * 60_000,
    distanceInterval: m.meters,
    deferredUpdatesInterval: m.minutes * 60_000,
    foregroundService: {
      notificationTitle: '好友雷達分享中',
      notificationBody: `${m.label}模式・可在 App 裡開隱身或停止`,
      notificationColor: '#5B5BF0',
      killServiceOnDestroy: false,
    },
  });
}

export async function stopBackground() {
  if (await Location.hasStartedLocationUpdatesAsync(TASK)) await Location.stopLocationUpdatesAsync(TASK);
}

export async function backgroundRunning() {
  return Location.hasStartedLocationUpdatesAsync(TASK);
}
