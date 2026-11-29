import { api } from '../../lib/api';
import { displayName, useAuth } from '../../lib/auth';
import { useLoad } from '../../lib/hooks';
import { Badge, Card, ErrorText, Heading, Muted, Row, Screen, Title } from '../../lib/ui';

export default function StudentHome() {
  const { user } = useAuth();
  const { data, error, loading, reload } = useLoad(() => api<any>('/student/registration/options'));
  const st = user?.student;
  return (
    <Screen onRefresh={reload} refreshing={loading}>
      <Title>Hello, {user ? displayName(user) : ''}</Title>
      <Muted>Student</Muted>
      <Heading>My details</Heading>
      <Card>
        <Row label="University ID" value={st?.universityId} />
        <Row label="Matric number" value={st?.matricNumber} />
        <Row label="Programme" value={st?.programme?.name} />
        <Row label="Level" value={st?.currentLevel} />
      </Card>
      <Heading>Course registration</Heading>
      <ErrorText>{error}</ErrorText>
      {data && (
        <Card>
          {data.semester && <Row label="Semester" value={`${data.semester.name}, ${data.semester.session}`} />}
          {data.window && <Row label="Registration" value={<Badge text={data.window.open ? 'OPEN' : 'CLOSED'} tone={data.window.open ? 'ok' : 'danger'} />} />}
          {data.ready ? (
            <>
              <Row label="Registered credits" value={`${data.registeredCredits}${data.effectiveMaxCredits ? ` / ${data.effectiveMaxCredits}` : ''}`} />
              <Row label="Registered courses" value={data.registered.length} />
              {data.override && <Muted>An approved credit exception applies to you.</Muted>}
            </>
          ) : <Muted>{data.message}</Muted>}
        </Card>
      )}
    </Screen>
  );
}
