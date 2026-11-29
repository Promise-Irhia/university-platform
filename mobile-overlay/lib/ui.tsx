import React from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TextInputProps, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export const colors = { primary: '#1e3a8a', bg: '#f3f4f8', card: '#ffffff', text: '#111827', muted: '#6b7280', danger: '#b91c1c', ok: '#15803d', warn: '#b45309', border: '#e5e7eb' };

export function Screen({ children, onRefresh, refreshing }: { children: React.ReactNode; onRefresh?: () => void; refreshing?: boolean }) {
  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled"
        refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} /> : undefined}>
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}
export const Title = ({ children }: { children: React.ReactNode }) => <Text style={s.title}>{children}</Text>;
export const Heading = ({ children }: { children: React.ReactNode }) => <Text style={s.heading}>{children}</Text>;
export const Muted = ({ children, style }: { children: React.ReactNode; style?: any }) => <Text style={[s.muted, style]}>{children}</Text>;
export const ErrorText = ({ children }: { children?: React.ReactNode }) => (children ? <Text style={s.error}>{children}</Text> : null);
export const Card = ({ children, style }: { children: React.ReactNode; style?: any }) => <View style={[s.card, style]}>{children}</View>;
export const Row = ({ label, value }: { label: string; value?: React.ReactNode }) => (
  <View style={s.row}><Text style={s.rowLabel}>{label}</Text><Text style={s.rowValue}>{value ?? '-'}</Text></View>
);
export function Badge({ text, tone = 'muted' }: { text: string; tone?: 'muted' | 'ok' | 'warn' | 'danger' }) {
  const c = { muted: colors.muted, ok: colors.ok, warn: colors.warn, danger: colors.danger }[tone];
  return <Text style={[s.badge, { color: c, borderColor: c }]}>{text}</Text>;
}
export function Btn({ title, onPress, loading, kind = 'primary', disabled }: { title: string; onPress: () => void; loading?: boolean; kind?: 'primary' | 'danger' | 'ghost'; disabled?: boolean }) {
  const bg = kind === 'primary' ? colors.primary : kind === 'danger' ? colors.danger : 'transparent';
  const fg = kind === 'ghost' ? colors.primary : '#fff';
  return (
    <Pressable onPress={onPress} disabled={loading || disabled} style={[s.btn, { backgroundColor: bg, opacity: loading || disabled ? 0.5 : 1, borderWidth: kind === 'ghost' ? 1 : 0, borderColor: colors.primary }]}>
      {loading ? <ActivityIndicator color={fg} /> : <Text style={[s.btnText, { color: fg }]}>{title}</Text>}
    </Pressable>
  );
}
export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput placeholderTextColor="#9ca3af" autoCapitalize="none" style={s.input} {...props} />
    </View>
  );
}
export const Spinner = () => <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 40 }}><ActivityIndicator size="large" color={colors.primary} /></View>;

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 40 },
  title: { fontSize: 24, fontWeight: '700', color: colors.text, marginBottom: 4 },
  heading: { fontSize: 16, fontWeight: '700', color: colors.text, marginTop: 16, marginBottom: 8 },
  muted: { color: colors.muted, fontSize: 13 },
  error: { color: colors.danger, marginVertical: 8 },
  card: { backgroundColor: colors.card, borderRadius: 12, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: colors.border },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  rowLabel: { color: colors.muted, fontSize: 14 },
  rowValue: { color: colors.text, fontSize: 14, fontWeight: '600', flexShrink: 1, textAlign: 'right', marginLeft: 12 },
  badge: { fontSize: 11, fontWeight: '700', borderWidth: 1, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1, marginRight: 6, overflow: 'hidden' },
  btn: { borderRadius: 10, paddingVertical: 13, alignItems: 'center', marginVertical: 6 },
  btnText: { fontWeight: '700', fontSize: 15 },
  label: { fontSize: 13, color: colors.muted, marginBottom: 4 },
  input: { backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, fontSize: 15, color: colors.text },
});
