import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { api } from '../../lib/api';
import { useLoad } from '../../lib/hooks';
import { Badge, Btn, Card, ErrorText, Heading, Muted, Row, Screen, Title, colors } from '../../lib/ui';

export default function Courses() {
  const { data, setData, error, loading, reload } = useLoad(() => api<any>('/student/registration/options'));
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!data?.ready) return;
    const reg = new Set<string>(data.registered.map((r: any) => r.offeringId));
    // First visit: pre-select compulsory courses as a convenience. Nothing is saved until you press Submit.
    setSelected(reg.size ? reg : new Set<string>(data.courses.filter((c: any) => c.category === 'COMPULSORY' && !c.missingPrerequisites.length).map((c: any) => c.offeringId)));
  }, [data]);

  if (!data) return <Screen onRefresh={reload} refreshing={loading}><Title>Registration</Title><ErrorText>{error}</ErrorText></Screen>;
  if (!data.ready) return <Screen onRefresh={reload} refreshing={loading}><Title>Registration</Title><Card><Muted>{data.message}</Muted></Card></Screen>;

  const courses: any[] = data.courses;
  const total = courses.filter((c) => selected.has(c.offeringId)).reduce((n, c) => n + c.credits, 0);
  const max = data.effectiveMaxCredits;
  const min = data.policy?.minCredits ?? 0;
  const over = max !== null && total > max;
  const toggle = (c: any) => {
    if (c.missingPrerequisites.length || !data.window.open) return;
    const next = new Set(selected);
    next.has(c.offeringId) ? next.delete(c.offeringId) : next.add(c.offeringId);
    setSelected(next); setMsg(''); setErr('');
  };
  const submit = async () => {
    setBusy(true); setErr(''); setMsg('');
    try {
      setData(await api('/student/registration/submit', { body: { offeringIds: Array.from(selected) } }));
      setMsg('Registration saved.');
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <Screen onRefresh={reload} refreshing={loading}>
      <Title>Course registration</Title>
      <Muted>{data.semester.name}, {data.semester.session}</Muted>
      <Card style={{ marginTop: 12 }}>
        <Row label="Registration" value={<Badge text={data.window.open ? 'OPEN' : 'CLOSED'} tone={data.window.open ? 'ok' : 'danger'} />} />
        <Row label="Selected credits" value={<Text style={{ color: over ? colors.danger : colors.text, fontWeight: '700' }}>{total}{max !== null ? ` / ${max}` : ''}</Text>} />
        {data.policy && <Row label="Minimum" value={min} />}
        {data.override && <Muted>An approved credit exception applies.</Muted>}
        {!data.policy && <ErrorText>No credit policy is configured yet.</ErrorText>}
      </Card>

      <Heading>Available courses</Heading>
      {courses.length === 0 && <Muted>No courses are available for your programme and level this semester.</Muted>}
      {courses.map((c) => {
        const on = selected.has(c.offeringId);
        const locked = c.missingPrerequisites.length > 0;
        return (
          <Pressable key={c.offeringId} onPress={() => toggle(c)}>
            <Card style={{ borderColor: on ? colors.primary : colors.border, borderWidth: on ? 2 : 1, opacity: locked ? 0.6 : 1 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontWeight: '700', color: colors.text }}>{c.code}</Text>
                <Text style={{ color: colors.muted }}>{c.credits} credits {on ? '(selected)' : ''}</Text>
              </View>
              <Text style={{ color: colors.text, marginVertical: 4 }}>{c.title}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                <Badge text={c.category} />
                {c.isCarryover && <Badge text="CARRYOVER" tone="warn" />}
                {locked && <Badge text={`NEEDS ${c.missingPrerequisites.join(', ')}`} tone="danger" />}
              </View>
            </Card>
          </Pressable>
        );
      })}
      <ErrorText>{err}</ErrorText>
      {!!msg && <Text style={{ color: colors.ok, marginVertical: 6 }}>{msg}</Text>}
      <Btn title="Submit registration" onPress={submit} loading={busy} disabled={!data.window.open || selected.size === 0} />
      <Muted>The server checks every rule again when you submit.</Muted>
    </Screen>
  );
}
