import { Text, View } from 'react-native';
import { api } from '../../lib/api';
import { useLoad } from '../../lib/hooks';
import { Badge, Card, ErrorText, Heading, Muted, Row, Screen, Title, colors } from '../../lib/ui';

export default function Setup() {
  const { data, error, loading, reload } = useLoad(async () => {
    const [semesters, courses, offerings, policies] = await Promise.all([
      api<any[]>('/admin/semesters'), api<any[]>('/admin/courses'), api<any[]>('/admin/offerings'), api<any[]>('/admin/credit-policies'),
    ]);
    return { semesters, courses, offerings, policies };
  });
  return (
    <Screen onRefresh={reload} refreshing={loading}>
      <Title>Academic setup</Title>
      <Muted>Read-only view. Create and edit through the API for now (see the README).</Muted>
      <ErrorText>{error}</ErrorText>
      {data && (
        <>
          <Heading>Semesters</Heading>
          {data.semesters.map((s) => (
            <Card key={s.id}>
              <Row label={`${s.session.name}`} value={s.name} />
              {s.isCurrent && <View style={{ flexDirection: 'row' }}><Badge text="CURRENT" tone="ok" /></View>}
            </Card>
          ))}
          <Heading>Credit policies</Heading>
          {data.policies.length === 0 && <Muted>None configured. Students cannot register until one exists.</Muted>}
          {data.policies.map((p) => <Card key={p.id}><Row label={p.isActive ? 'Active' : 'Inactive'} value={`${p.minCredits} to ${p.maxCredits} credits`} /></Card>)}
          <Heading>Courses ({data.courses.length})</Heading>
          {data.courses.map((c) => (
            <Card key={c.id}>
              <Text style={{ fontWeight: '700', color: colors.text }}>{c.code}  <Text style={{ fontWeight: '400' }}>{c.title}</Text></Text>
              <Muted>{c.credits} credits{c.prerequisites.length ? `  |  needs ${c.prerequisites.map((p: any) => p.prerequisite.code).join(', ')}` : ''}</Muted>
            </Card>
          ))}
          <Heading>Offerings ({data.offerings.length})</Heading>
          {data.offerings.map((o) => (
            <Card key={o.id}>
              <Text style={{ fontWeight: '700', color: colors.text }}>{o.course.code}  <Text style={{ fontWeight: '400' }}>{o.semester.name}</Text></Text>
              <Muted>{o.targets.length ? o.targets.map((t: any) => `${t.programme.code} L${t.level} ${t.category}`).join(', ') : 'No targets (carryover only)'}</Muted>
            </Card>
          ))}
        </>
      )}
    </Screen>
  );
}
