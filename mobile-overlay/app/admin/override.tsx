import React, { useState } from 'react';
import { Text } from 'react-native';
import { api } from '../../lib/api';
import { Btn, Card, ErrorText, Field, Heading, Muted, Row, Screen, Title, colors } from '../../lib/ui';

export default function Override() {
  const [q, setQ] = useState('');
  const [res, setRes] = useState<any | null>(null);
  const [max, setMax] = useState('');
  const [reason, setReason] = useState('');
  const [days, setDays] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');

  const lookup = async () => {
    setBusy(true); setErr(''); setOk(''); setRes(null);
    try { setRes(await api(`/admin/registration/lookup?q=${encodeURIComponent(q.trim())}`)); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const save = async () => {
    setBusy(true); setErr(''); setOk('');
    try {
      const body: any = { studentId: res.student.id, semesterId: res.registration.semester.id, maxCredits: Number(max), reason: reason.trim() };
      if (days.trim()) body.validDays = Number(days);
      await api('/admin/credit-overrides', { body });
      setOk('Exception saved. It applies to this semester only.');
      setReason(''); setMax(''); setDays('');
      setRes(await api(`/admin/registration/lookup?q=${encodeURIComponent(q.trim())}`));
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  const reg = res?.registration;
  return (
    <Screen>
      <Title>Credit load exception</Title>
      <Muted style={{ marginBottom: 12 }}>Find a student, then approve a higher credit limit for the current semester.</Muted>
      <Field label="Matric number or university ID" value={q} onChangeText={setQ} autoCapitalize="characters" onSubmitEditing={lookup} />
      <Btn title="Look up student" onPress={lookup} loading={busy && !res} disabled={!q.trim()} />
      <ErrorText>{err}</ErrorText>
      {res && (
        <>
          <Heading>Student</Heading>
          <Card>
            <Row label="Name" value={res.student.name} />
            <Row label="University ID" value={res.student.universityId} />
            <Row label="Matric number" value={res.student.matricNumber} />
            <Row label="Programme" value={res.student.programme} />
            <Row label="Level" value={res.student.level} />
          </Card>
          <Heading>Current registration</Heading>
          <Card>
            {reg.ready ? (
              <>
                <Row label="Semester" value={`${reg.semester.name}, ${reg.semester.session}`} />
                <Row label="Registered credits" value={reg.registeredCredits} />
                <Row label="Normal limit" value={reg.policy ? `${reg.policy.minCredits} to ${reg.policy.maxCredits}` : 'No policy'} />
                <Row label="Approved exception" value={reg.override ? `up to ${reg.override.maxCredits}` : 'None'} />
                {reg.registered.map((c: any) => <Text key={c.offeringId} style={{ color: colors.text, marginTop: 4 }}>{c.code}  {c.title}  ({c.credits})</Text>)}
              </>
            ) : <Muted>{reg.message}</Muted>}
          </Card>
          {reg.ready && (
            <>
              <Heading>Approve exception</Heading>
              <Card>
                <Field label="New maximum credits" value={max} onChangeText={setMax} keyboardType="number-pad" />
                <Field label="Reason (required, recorded in the audit log)" value={reason} onChangeText={setReason} />
                <Field label="Valid for how many days? (optional)" value={days} onChangeText={setDays} keyboardType="number-pad" />
                {!!ok && <Text style={{ color: colors.ok, marginBottom: 6 }}>{ok}</Text>}
                <Btn title="Save exception" onPress={save} loading={busy} disabled={!max || !reason.trim()} />
              </Card>
            </>
          )}
        </>
      )}
    </Screen>
  );
}
