import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { api } from '../../lib/api';
import { Badge, Btn, Card, ErrorText, Field, Muted, Screen, Title, colors } from '../../lib/ui';

export default function Students() {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<any[]>([]);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  const [sel, setSel] = useState<any | null>(null);
  const [reason, setReason] = useState('');

  const search = useCallback(async () => {
    setLoading(true); setErr('');
    try { setRows(await api<any[]>(`/admin/students?search=${encodeURIComponent(q)}`)); }
    catch (e: any) { setErr(e.message); } finally { setLoading(false); }
  }, [q]);
  useEffect(() => { search(); }, []); // eslint-disable-line

  const toggle = async () => {
    const next = sel.user.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    try {
      await api(`/admin/users/${sel.userId}/status`, { method: 'PATCH', body: { status: next, reason } });
      setSel(null); setReason(''); search();
    } catch (e: any) { setErr(e.message); }
  };

  return (
    <Screen onRefresh={search} refreshing={loading}>
      <Title>Students</Title>
      <Field label="Search name, university ID or matric number" value={q} onChangeText={setQ} onSubmitEditing={search} returnKeyType="search" />
      <Btn title="Search" onPress={search} loading={loading} />
      <ErrorText>{err}</ErrorText>
      {rows.map((s) => (
        <Pressable key={s.id} onPress={() => { setSel(s); setReason(''); }}>
          <Card style={{ borderColor: sel?.id === s.id ? colors.primary : colors.border }}>
            <Text style={{ fontWeight: '700', color: colors.text }}>{s.lastName} {s.firstName}</Text>
            <Muted>{s.universityId}{s.matricNumber ? `  |  ${s.matricNumber}` : ''}</Muted>
            <Muted>{s.user.email}</Muted>
            <View style={{ flexDirection: 'row', marginTop: 6 }}>
              <Badge text={s.user.status} tone={s.user.status === 'ACTIVE' ? 'ok' : 'danger'} />
            </View>
            {sel?.id === s.id && (
              <View style={{ marginTop: 10 }}>
                <Field label={s.user.status === 'ACTIVE' ? 'Reason for suspending' : 'Reason for reactivating'} value={reason} onChangeText={setReason} />
                <Btn title={s.user.status === 'ACTIVE' ? 'Suspend account' : 'Reactivate account'} kind={s.user.status === 'ACTIVE' ? 'danger' : 'primary'} onPress={toggle} disabled={!reason.trim()} />
              </View>
            )}
          </Card>
        </Pressable>
      ))}
      {!loading && rows.length === 0 && <Muted>No students found.</Muted>}
    </Screen>
  );
}
