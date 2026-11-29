import { displayName, useAuth } from '../../lib/auth';
import { Btn, Card, Muted, Row, Screen, Title } from '../../lib/ui';

export default function LecturerHome() {
  const { user, logout } = useAuth();
  const l = user?.lecturer;
  return (
    <Screen>
      <Title>Hello, {user ? displayName(user) : ''}</Title>
      <Muted>Lecturer</Muted>
      <Card style={{ marginTop: 14 }}>
        <Row label="Email" value={user?.email} />
        <Row label="Lecturer ID" value={l?.universityId} />
        <Row label="Staff number" value={l?.staffNumber} />
        <Row label="Department" value={l?.department?.name} />
        <Row label="Account status" value={user?.status} />
      </Card>
      <Btn title="Sign out" kind="danger" onPress={logout} />
    </Screen>
  );
}
