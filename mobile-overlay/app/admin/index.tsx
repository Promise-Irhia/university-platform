import { api } from '../../lib/api';
import { displayName, useAuth } from '../../lib/auth';
import { useLoad } from '../../lib/hooks';
import { Btn, Card, ErrorText, Heading, Muted, Row, Screen, Title } from '../../lib/ui';

export default function Dashboard() {
  const { user, logout } = useAuth();
  const { data, error, loading, reload } = useLoad(() => api<any>('/admin/stats'));
  const sem = data?.currentSemester;
  return (
    <Screen onRefresh={reload} refreshing={loading}>
      <Title>Administrator</Title>
      <Muted>{user ? displayName(user) : ''}</Muted>
      <ErrorText>{error}</ErrorText>
      {data && (
        <>
          <Heading>Overview</Heading>
          <Card>
            <Row label="Students" value={data.students} />
            <Row label="Lecturers" value={data.lecturers} />
            <Row label="Active courses" value={data.courses} />
          </Card>
          <Heading>Current semester</Heading>
          <Card>
            {sem ? (
              <>
                <Row label="Semester" value={`${sem.name}, ${sem.session}`} />
                <Row label="Students registered" value={data.registeredStudents} />
                <Row label="Course registrations" value={data.registrations} />
                <Row label="Registration opens" value={sem.registrationOpensAt ? new Date(sem.registrationOpensAt).toLocaleDateString() : 'Not set'} />
                <Row label="Registration closes" value={sem.registrationClosesAt ? new Date(sem.registrationClosesAt).toLocaleDateString() : 'Not set'} />
              </>
            ) : <Muted>No current semester is configured.</Muted>}
          </Card>
        </>
      )}
      <Btn title="Sign out" kind="danger" onPress={logout} />
    </Screen>
  );
}
