import { type ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export const C = {
  bg: '#FFFFFF',
  ink: '#1C1C28',
  sub: '#6B6B80',
  line: '#E7E7EF',
  soft: '#F3F3F8',
  brand: '#5B5BF0',
  danger: '#E5484D',
  ok: '#2BA84A',
};
export const COLORS = ['#5B5BF0', '#F0725B', '#2BA84A', '#E0A100', '#D9468F', '#1E9BD7', '#7A5AF8', '#444455'];
export const EMOJIS = ['😀', '😎', '🐱', '🐶', '🦊', '🐼', '🐸', '🐧', '🦄', '🍙', '⚡', '🌈', '🎮', '📷', '🌵', '🏐'];

/** 固定寬高的按鈕：切換狀態只換顏色，不換尺寸 */
export function Btn({ title, onPress, kind = 'primary', width = 140, disabled }: {
  title: string; onPress: () => void; kind?: 'primary' | 'ghost' | 'danger'; width?: number; disabled?: boolean;
}) {
  const bg = kind === 'primary' ? C.brand : kind === 'danger' ? C.danger : C.soft;
  const fg = kind === 'ghost' ? C.ink : '#fff';
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [s.btn, { width, backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.75 : 1 }]}
    >
      <Text style={[s.btnText, { color: fg }]} numberOfLines={1}>{title}</Text>
    </Pressable>
  );
}

/** 等寬分段選擇 */
export function Segment<T extends string>({ value, options, onChange, width = 280 }: {
  value: T; options: { key: T; label: string }[]; onChange: (k: T) => void; width?: number;
}) {
  return (
    <View style={[s.seg, { width }]}>
      {options.map((o) => (
        <Pressable key={o.key} onPress={() => onChange(o.key)} style={[s.segItem, value === o.key && s.segOn]}>
          <Text style={[s.segText, value === o.key && { color: C.ink, fontWeight: '700' }]}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function Avatar({ emoji, color, size = 44, dim }: { emoji: string; color: string; size?: number; dim?: boolean }) {
  return (
    <View style={[s.avatar, { width: size, height: size, borderRadius: size / 2, borderColor: color, opacity: dim ? 0.45 : 1 }]}>
      <Text style={{ fontSize: size * 0.5 }}>{emoji}</Text>
    </View>
  );
}

export function Sheet({ visible, title, onClose, children }: {
  visible: boolean; title: string; onClose: () => void; children: ReactNode;
}) {
  const inset = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.mask} onPress={onClose} />
      <View style={[s.sheet, { paddingBottom: 20 + inset.bottom }]}>
        <View style={s.sheetHead}>
          <Text style={s.sheetTitle}>{title}</Text>
          <Pressable onPress={onClose} hitSlop={12} style={s.close}><Text style={{ fontSize: 18, color: C.sub }}>✕</Text></Pressable>
        </View>
        {children}
      </View>
    </Modal>
  );
}

export function Row({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 10 }, style]}>{children}</View>;
}

export function ago(d: Date | null, now: number) {
  if (!d) return '還沒有位置';
  const m = Math.floor((now - d.getTime()) / 60_000);
  if (m < 1) return '剛剛';
  if (m < 60) return `${m} 分鐘前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小時前`;
  return `${Math.floor(h / 24)} 天前`;
}
export const batteryText = (b: number, charging: boolean) => (b < 0 ? '🔋 --' : `${charging ? '⚡' : '🔋'} ${b}%`);

const s = StyleSheet.create({
  btn: { height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  btnText: { fontSize: 15, fontWeight: '700' },
  seg: { flexDirection: 'row', backgroundColor: C.soft, borderRadius: 12, padding: 3, height: 40 },
  segItem: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 9 },
  segOn: { backgroundColor: '#fff', elevation: 1 },
  segText: { fontSize: 14, color: C.sub },
  avatar: { backgroundColor: '#fff', borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
  mask: { flex: 1, backgroundColor: 'rgba(0,0,0,0.25)' },
  sheet: { backgroundColor: C.bg, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 20, paddingTop: 16, maxHeight: '75%' },
  sheetHead: { flexDirection: 'row', alignItems: 'center', height: 36, marginBottom: 8 },
  sheetTitle: { flex: 1, fontSize: 18, fontWeight: '800', color: C.ink },
  close: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
});
