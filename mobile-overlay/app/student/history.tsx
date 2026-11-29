import { Text, View } from 'react-native';
import { api } from '../../lib/api';
import { useLoad } from '../../lib/hooks';
import { Badge, Card, ErrorText, Muted, Screen, Title, colors } from '../../lib/ui';

export default function History() {
  const { data, error, loading, reload } = useLoad(() => api<any[]>('/student/registration/history'));
  return (
    <Screen onRefresh={reload} refreshing={loading}>
      <Title>Registration history</Title>
      <ErrorText>{error}</ErrorText>
      {data?.length === 0 && <Muted>You have not registered any courses yet.</Muted>}
      {data?.map((r) => (
        <Card key={r.id}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ fontWeight: '700', color: colors.text }}>{r.code}</Text>
            <Text style={{ color: colors.muted }}>{r.credits} credits</Text>
          </View>
          <Text style={{ color: colors.text, marginVertical: 3 }}>{r.title}</Text>
          <Muted>{r.semester}, {r.session}</Muted>
          <View style={{ flexDirection: 'row', marginTop: 6 }}>
            <Badge text={r.status} tone={r.status === 'REGISTERED' ? 'ok' : 'muted'} />
            {r.isCarryover && <Badge text="CARRYOVER" tone="warn" />}
          </View>
        </Card>
      ))}
    </Screen>
  );
}
