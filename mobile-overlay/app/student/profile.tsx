import { displayName, useAuth } from '../../lib/auth';
import { Btn, Card, Muted, Row, Screen, Title } from '../../lib/ui';

export default function Profile() {
  const { user, logout } = useAuth();
  const st = user?.student;
  return (
    <Screen>
      <Title>{user ? displayName(user) : ''}</Title>
      <Muted>Student account</Muted>
      <Card style={{ marginTop: 14 }}>
        <Row label="Email" value={user?.email} />
        <Row label="University ID" value={st?.universityId} />
        <Row label="Matric number" value={st?.matricNumber} />
        <Row label="Programme" value={st?.programme?.name} />
        <Row label="Level" value={st?.currentLevel} />
        <Row label="Account status" value={user?.status} />
      </Card>
      <Btn title="Sign out" kind="danger" onPress={logout} />
    </Screen>
  );
}
