import { Camera, Map, Marker, type CameraRef } from '@maplibre/maplibre-react-native';
import * as Clipboard from 'expo-clipboard';
import * as Location from 'expo-location';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, AppState, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  createInvite, deleteEverything, loadProfile, redeemInvite, removeFriend, saveProfile, watchFriends, watchMySpot, writeSpot,
  INVITE_HOURS, INVITE_MAX_USES, type Friend, type Profile, type Spot,
} from './src/api';
import { auth, ensureUser } from './src/firebase';
import { isConfigured } from './src/firebaseConfig';
import { backgroundRunning, report, setGhostNow, startBackground, stopBackground } from './src/locationTask';
import { loadPrefs, MODES, savePrefs, type Mode, type Prefs } from './src/prefs';
import { ago, Avatar, batteryText, Btn, C, COLORS, EMOJIS, Row, Segment, Sheet } from './src/ui';

// 免金鑰、免註冊的向量地圖（OpenFreeMap，資料來自 OpenStreetMap）
const MAP_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const VERSION = '0.1.0';
const FG_GAP_MS = 20_000; // App 開著時最快 20 秒寫一次

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <Root />
    </SafeAreaProvider>
  );
}

function Root() {
  const [stage, setStage] = useState<'loading' | 'noconfig' | 'onboard' | 'main' | 'error'>('loading');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!isConfigured) { setStage('noconfig'); return; }
    (async () => {
      try {
        const u = await ensureUser();
        const p = await loadProfile(u.uid);
        setProfile(p);
        setStage(p ? 'main' : 'onboard');
      } catch (e) {
        setErr(String((e as Error).message ?? e));
        setStage('error');
      }
    })();
  }, []);

  if (stage === 'loading') return <Center><ActivityIndicator color={C.brand} /></Center>;
  if (stage === 'noconfig') return <Center><Text style={st.msg}>還沒填 Firebase 設定{'\n'}請改 src/firebaseConfig.ts 後重新打包</Text></Center>;
  if (stage === 'error') return <Center><Text style={st.msg}>連線失敗：{err}</Text></Center>;
  if (stage === 'onboard' || !profile) {
    return <ProfileForm initial={null} onDone={(p) => { setProfile(p); setStage('main'); }} />;
  }
  return (
    <MainScreen
      profile={profile} setProfile={setProfile}
      onDeleted={async () => { setProfile(null); setStage('loading'); await ensureUser(); setStage('onboard'); }}
    />
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return <View style={st.center}>{children}</View>;
}

// ── 個人資料（第一次進來與設定共用）─────────────────────
function ProfileForm({ initial, onDone, compact }: { initial: Profile | null; onDone: (p: Profile) => void; compact?: boolean }) {
  const [name, setName] = useState(initial?.name ?? '');
  const [emoji, setEmoji] = useState(initial?.emoji ?? EMOJIS[0]);
  const [color, setColor] = useState(initial?.color ?? COLORS[0]);
  const [busy, setBusy] = useState(false);
  const inset = useSafeAreaInsets();

  const submit = async () => {
    const p = { name: name.trim(), emoji, color };
    if (!p.name) return;
    setBusy(true);
    try { await saveProfile(p); onDone(p); }
    catch (e) { Alert.alert('存檔失敗', String((e as Error).message)); }
    finally { setBusy(false); }
  };

  return (
    <View style={compact ? undefined : [st.form, { paddingTop: inset.top + 40 }]}>
      {!compact && <Text style={st.h1}>建立你的頭像</Text>}
      <Row style={{ marginBottom: 16 }}>
        <Avatar emoji={emoji} color={color} size={60} />
        <TextInput value={name} onChangeText={setName} placeholder="暱稱" maxLength={20} style={[st.input, { width: 200 }]} />
      </Row>
      <View style={st.grid}>
        {EMOJIS.map((e) => (
          <Pressable key={e} onPress={() => setEmoji(e)} style={[st.cell, emoji === e && { borderColor: C.brand }]}>
            <Text style={{ fontSize: 24 }}>{e}</Text>
          </Pressable>
        ))}
      </View>
      <View style={[st.grid, { marginTop: 10 }]}>
        {COLORS.map((c) => (
          <Pressable key={c} onPress={() => setColor(c)} style={[st.dot, { backgroundColor: c }, color === c && st.dotOn]} />
        ))}
      </View>
      <View style={{ marginTop: 20 }}>
        <Btn title={busy ? '儲存中…' : compact ? '儲存' : '開始'} onPress={submit} disabled={busy || !name.trim()} />
      </View>
    </View>
  );
}

// ── 主畫面 ────────────────────────────────
function MainScreen({ profile, setProfile, onDeleted }: { profile: Profile; setProfile: (p: Profile) => void; onDeleted: () => void }) {
  const inset = useSafeAreaInsets();
  const cam = useRef<CameraRef>(null);
  const [friends, setFriends] = useState<Friend[]>([]);
  const [mine, setMine] = useState<Spot | null>(null);
  const [prefs, setPrefs] = useState<Prefs>({ mode: 'normal', ghost: false });
  const [sheet, setSheet] = useState<null | 'friends' | 'add' | 'settings'>(null);
  const [disclosure, setDisclosure] = useState(false);
  const [bgOn, setBgOn] = useState(false);
  const [fgOk, setFgOk] = useState(false);
  const [now, setNow] = useState(Date.now());
  const centered = useRef(false);

  // 時間標籤每 30 秒更新
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);

  useEffect(() => {
    const a = watchFriends(setFriends, (e) => console.warn(e));
    const b = watchMySpot(setMine);
    return () => { a(); b(); };
  }, []);

  // 啟動：讀設定 → 要前景權限 → 需要的話跳背景定位說明
  useEffect(() => {
    (async () => {
      const p = await loadPrefs();
      setGhostNow(p.ghost);
      setPrefs(p);
      const fg = await Location.requestForegroundPermissionsAsync();
      setFgOk(fg.granted);
      if (!fg.granted || p.ghost) return;
      const bg = await Location.getBackgroundPermissionsAsync();
      if (bg.granted) { await startBackground(p.mode).catch(() => {}); }
      else setDisclosure(true);
      setBgOn(await backgroundRunning());
    })();
  }, []);

  // App 開著時用較高精度即時回報
  useEffect(() => {
    if (!fgOk || prefs.ghost) return;
    let sub: Location.LocationSubscription | null = null;
    let pending = false;
    let wanted = true;
    let alive = true;
    const start = async () => {
      wanted = true;
      if (sub || pending) return;
      pending = true;
      try {
        const s = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.High, timeInterval: 15_000, distanceInterval: 10 },
          (loc) => report(loc, FG_GAP_MS).catch(() => {}),
        );
        if (!alive || !wanted) s.remove(); else sub = s;
      } catch {} finally { pending = false; }
    };
    const stop = () => { wanted = false; sub?.remove(); sub = null; };
    start();
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).then((l) => report(l, 0)).catch(() => {});
    const app = AppState.addEventListener('change', (st) => (st === 'active' ? start() : stop()));
    return () => { alive = false; stop(); app.remove(); };
  }, [fgOk, prefs.ghost]);

  // 第一次拿到自己的位置時把地圖移過去
  useEffect(() => {
    if (!centered.current && mine?.lat != null && mine.lng != null) {
      centered.current = true;
      cam.current?.flyTo({ center: [mine.lng, mine.lat], zoom: 14, duration: 800 });
    }
  }, [mine]);

  const enableBackground = useCallback(async () => {
    setDisclosure(false);
    const bg = await Location.requestBackgroundPermissionsAsync();
    if (bg.granted) await startBackground(prefs.mode).catch((e) => Alert.alert('背景定位沒開成功', String(e)));
    setBgOn(await backgroundRunning());
  }, [prefs.mode]);

  const updatePrefs = async (next: Prefs) => {
    setGhostNow(next.ghost);
    setPrefs(next);
    await savePrefs(next);
    const uid = auth.currentUser?.uid;
    if (next.ghost) {
      await stopBackground();
      if (uid) await writeSpot(uid, { lat: null, lng: null, acc: null, battery: -1, charging: false, ghost: true }).catch(() => {});
    } else {
      const bg = await Location.getBackgroundPermissionsAsync();
      if (bg.granted) await startBackground(next.mode).catch(() => {});
      else setDisclosure(true);
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).then((l) => report(l, 0)).catch(() => {});
    }
    setBgOn(await backgroundRunning());
  };

  const confirmDelete = () =>
    Alert.alert('刪除我的資料', '會刪掉你的頭像、位置、好友關係和帳號，無法復原。', [
      { text: '取消', style: 'cancel' },
      {
        text: '刪除', style: 'destructive', onPress: async () => {
          try {
            setGhostNow(true);
            await stopBackground();
            await deleteEverything();
            await savePrefs({ mode: 'normal', ghost: false });
            setGhostNow(false);
            Alert.alert('已刪除', '資料已經刪除，重新開啟 App 會建立新的帳號。');
            onDeleted();
          } catch (e) { setGhostNow(false); Alert.alert('刪除失敗', String((e as Error).message)); }
        },
      },
    ]);

  const focus = (s: Spot | null) => {
    if (s?.lat == null || s.lng == null) return;
    setSheet(null);
    cam.current?.flyTo({ center: [s.lng, s.lat], zoom: 15, duration: 700 });
  };

  const visible = friends.filter((f) => f.spot && !f.spot.ghost && f.spot.lat != null && f.spot.lng != null);
  const status = prefs.ghost ? '隱身中' : !fgOk ? '沒有定位權限' : bgOn ? `分享中・${MODES[prefs.mode].label}` : '只在開著 App 時分享';

  return (
    <View style={{ flex: 1 }}>
      <Map style={{ flex: 1 }} mapStyle={MAP_STYLE} logo={false} compass={false}>
        <Camera ref={cam} initialViewState={{ center: [120.9, 23.7], zoom: 6.5 }} />
        {visible.map((f) => (
          <Marker key={f.uid} id={f.uid} lngLat={[f.spot!.lng!, f.spot!.lat!]} anchor="bottom" onPress={() => focus(f.spot)}>
            <Pin
              emoji={f.profile?.emoji ?? '🙂'} color={f.profile?.color ?? C.sub} name={f.profile?.name ?? '好友'}
              sub={`${batteryText(f.spot!.battery, f.spot!.charging)}・${ago(f.spot!.updatedAt, now)}`}
              stale={!!f.spot!.updatedAt && now - f.spot!.updatedAt.getTime() > 60 * 60_000}
            />
          </Marker>
        ))}
        {mine && !mine.ghost && mine.lat != null && mine.lng != null && (
          <Marker id="me" lngLat={[mine.lng, mine.lat]} anchor="bottom">
            <Pin emoji={profile.emoji} color={profile.color} name="我" sub={batteryText(mine.battery, mine.charging)} />
          </Marker>
        )}
      </Map>

      <View style={[st.topBar, { top: inset.top + 10 }]} pointerEvents="none">
        <View style={[st.chip, { backgroundColor: prefs.ghost ? C.ink : '#fff' }]}>
          <Text style={[st.chipText, { color: prefs.ghost ? '#fff' : C.ink }]} numberOfLines={1}>{status}</Text>
        </View>
      </View>

      <Pressable style={[st.fab, { bottom: inset.bottom + 96 }]} onPress={() => focus(mine)}>
        <Text style={{ fontSize: 22 }}>📍</Text>
      </Pressable>

      <View style={[st.dock, { paddingBottom: inset.bottom + 14 }]}>
        <Btn title={`好友 ${friends.length}`} kind="ghost" width={104} onPress={() => setSheet('friends')} />
        <Btn title="加好友" width={104} onPress={() => setSheet('add')} />
        <Btn title="設定" kind="ghost" width={104} onPress={() => setSheet('settings')} />
      </View>

      <Sheet visible={sheet === 'friends'} title="好友" onClose={() => setSheet(null)}>
        <FriendList friends={friends} now={now} onFocus={focus} />
      </Sheet>
      <Sheet visible={sheet === 'add'} title="加好友" onClose={() => setSheet(null)}>
        <AddFriend name={profile.name} />
      </Sheet>
      <Sheet visible={sheet === 'settings'} title="設定" onClose={() => setSheet(null)}>
        <ScrollView>
          <ProfileForm compact initial={profile} onDone={(p) => setProfile(p)} />
          <Text style={st.label}>回報頻率</Text>
          <Segment<Mode>
            value={prefs.mode}
            options={[{ key: 'saver', label: MODES.saver.label }, { key: 'normal', label: MODES.normal.label }]}
            onChange={(m) => updatePrefs({ ...prefs, mode: m })}
          />
          <Text style={st.hint}>{MODES[prefs.mode].hint}；開著 App 時約 20 秒一次</Text>
          <Text style={st.label}>分享位置</Text>
          <Segment<'on' | 'off'>
            value={prefs.ghost ? 'off' : 'on'}
            options={[{ key: 'on', label: '分享中' }, { key: 'off', label: '隱身' }]}
            onChange={(k) => updatePrefs({ ...prefs, ghost: k === 'off' })}
          />
          <Text style={st.hint}>隱身時好友只會看到「隱身中」，背景回報也會停掉</Text>
          {fgOk && !prefs.ghost && !bgOn && (
            <View style={{ marginTop: 12 }}><Btn title="開啟背景定位" width={160} onPress={() => setDisclosure(true)} /></View>
          )}
          <View style={{ marginTop: 24 }}>
            <Btn title="刪除我的資料" kind="danger" width={160} onPress={confirmDelete} />
          </View>
          <Text style={[st.hint, { marginTop: 12 }]}>版本 {VERSION}</Text>
        </ScrollView>
      </Sheet>

      {/* Google Play 規定：要背景定位前必須先顯示這段明確說明 */}
      <Sheet visible={disclosure} title="背景位置分享" onClose={() => setDisclosure(false)}>
        <Text style={st.body}>
          Orbito會在背景收集你的位置資料，就算 App 已關閉或沒有在使用，也會把位置和電量分享給你加入的好友，讓他們在地圖上看到你。
          {'\n\n'}位置只會給你的好友看，你隨時可以在設定裡切成隱身或停止分享。
          {'\n\n'}下一步請在系統設定選「一律允許」。
        </Text>
        <Row style={{ marginTop: 18 }}>
          <Btn title="先不要" kind="ghost" width={130} onPress={() => setDisclosure(false)} />
          <Btn title="同意並繼續" width={130} onPress={enableBackground} />
        </Row>
      </Sheet>
    </View>
  );
}

function Pin({ emoji, color, name, sub, stale }: { emoji: string; color: string; name: string; sub: string; stale?: boolean }) {
  return (
    <View style={st.pin}>
      <Avatar emoji={emoji} color={color} dim={stale} />
      <View style={st.pinLabel}>
        <Text style={st.pinName} numberOfLines={1}>{name}</Text>
        <Text style={st.pinSub} numberOfLines={1}>{sub}</Text>
      </View>
    </View>
  );
}

function FriendList({ friends, now, onFocus }: { friends: Friend[]; now: number; onFocus: (s: Spot | null) => void }) {
  if (!friends.length) return <Text style={st.body}>還沒有好友。按「加好友」產生邀請碼傳給朋友。</Text>;
  const confirmRemove = (f: Friend) =>
    Alert.alert('移除好友', `確定移除 ${f.profile?.name ?? '這位好友'}？移除後彼此都看不到對方的位置。`, [
      { text: '取消', style: 'cancel' },
      { text: '移除', style: 'destructive', onPress: () => removeFriend(f.uid).catch((e) => Alert.alert('移除失敗', String(e))) },
    ]);
  const sorted = [...friends].sort((a, b) => (b.spot?.updatedAt?.getTime() ?? 0) - (a.spot?.updatedAt?.getTime() ?? 0));
  return (
    <ScrollView>
      {sorted.map((f) => {
        const sp = f.spot;
        const line = !sp ? '還沒有位置' : sp.ghost ? '隱身中' : `${batteryText(sp.battery, sp.charging)}・${ago(sp.updatedAt, now)}`;
        return (
          <Pressable key={f.uid} onPress={() => onFocus(sp)} onLongPress={() => confirmRemove(f)} style={st.friendRow}>
            <Avatar emoji={f.profile?.emoji ?? '🙂'} color={f.profile?.color ?? C.sub} size={40} />
            <View style={{ flex: 1 }}>
              <Text style={st.friendName} numberOfLines={1}>{f.profile?.name ?? '好友'}</Text>
              <Text style={st.friendSub} numberOfLines={1}>{line}</Text>
            </View>
          </Pressable>
        );
      })}
      <Text style={st.hint}>長按可以移除好友</Text>
    </ScrollView>
  );
}

function AddFriend({ name }: { name: string }) {
  const [invite, setInvite] = useState<{ code: string; expiresAt: Date } | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const make = async () => {
    setBusy(true); setMsg('');
    try { setInvite(await createInvite()); } catch (e) { setMsg(String((e as Error).message)); }
    finally { setBusy(false); }
  };
  const join = async () => {
    setBusy(true); setMsg('');
    try { await redeemInvite(code); setCode(''); setMsg('加好友成功'); }
    catch (e) { setMsg(String((e as Error).message)); }
    finally { setBusy(false); }
  };

  return (
    <View>
      <Text style={st.label}>我的邀請碼</Text>
      <View style={st.codeBox}>
        <Text style={st.code}>{invite?.code ?? '------'}</Text>
      </View>
      <Text style={st.hint}>
        {invite ? `${INVITE_HOURS} 小時內有效，可以給 ${INVITE_MAX_USES} 個人用` : '產生後傳給朋友，對方輸入就會互加'}
      </Text>
      <Row style={{ marginTop: 10 }}>
        <Btn title="產生邀請碼" width={120} onPress={make} disabled={busy} />
        <Btn title="分享" kind="ghost" width={80} disabled={!invite}
          onPress={() => invite && Share.share({ message: `${name} 邀你加入Orbito，邀請碼：${invite.code}` })} />
        <Btn title="複製" kind="ghost" width={80} disabled={!invite}
          onPress={() => invite && Clipboard.setStringAsync(invite.code).then(() => setMsg('已複製'))} />
      </Row>

      <Text style={[st.label, { marginTop: 22 }]}>輸入朋友的邀請碼</Text>
      <Row>
        <TextInput
          value={code} onChangeText={(t) => setCode(t.toUpperCase())} placeholder="ABC234" maxLength={6}
          autoCapitalize="characters" autoCorrect={false} style={[st.input, { width: 170, letterSpacing: 4 }]}
        />
        <Btn title="加入" width={100} onPress={join} disabled={busy || code.length !== 6} />
      </Row>
      <Text style={[st.hint, { height: 20 }]}>{msg}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: C.bg },
  msg: { fontSize: 16, color: C.ink, textAlign: 'center', lineHeight: 24 },
  form: { flex: 1, backgroundColor: C.bg, paddingHorizontal: 24 },
  h1: { fontSize: 24, fontWeight: '800', color: C.ink, marginBottom: 20 },
  input: { height: 44, borderRadius: 12, backgroundColor: C.soft, paddingHorizontal: 14, fontSize: 16, color: C.ink },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, width: 296 },
  cell: { width: 44, height: 44, borderRadius: 12, borderWidth: 2, borderColor: 'transparent', backgroundColor: C.soft, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 30, height: 30, borderRadius: 15, borderWidth: 3, borderColor: '#fff', margin: 4 },
  dotOn: { borderColor: C.ink },
  topBar: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  chip: { width: 200, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', elevation: 3 },
  chipText: { fontSize: 14, fontWeight: '700' },
  fab: { position: 'absolute', right: 16, width: 52, height: 52, borderRadius: 26, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', elevation: 4 },
  dock: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', justifyContent: 'center', gap: 10, paddingTop: 14, backgroundColor: 'rgba(255,255,255,0.96)', borderTopLeftRadius: 22, borderTopRightRadius: 22, elevation: 8 },
  pin: { alignItems: 'center', width: 120 },
  pinLabel: { marginTop: 3, backgroundColor: '#fff', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3, alignItems: 'center', maxWidth: 120, elevation: 2 },
  pinName: { fontSize: 12, fontWeight: '800', color: C.ink },
  pinSub: { fontSize: 10, color: C.sub },
  label: { fontSize: 13, fontWeight: '700', color: C.sub, marginTop: 16, marginBottom: 8 },
  hint: { fontSize: 12, color: C.sub, marginTop: 6 },
  body: { fontSize: 15, color: C.ink, lineHeight: 23 },
  friendRow: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 60, borderBottomWidth: 1, borderBottomColor: C.line },
  friendName: { fontSize: 16, fontWeight: '700', color: C.ink },
  friendSub: { fontSize: 13, color: C.sub, marginTop: 2 },
  codeBox: { width: 220, height: 64, borderRadius: 14, backgroundColor: C.soft, alignItems: 'center', justifyContent: 'center' },
  code: { fontSize: 30, fontWeight: '800', letterSpacing: 6, color: C.ink },
});
