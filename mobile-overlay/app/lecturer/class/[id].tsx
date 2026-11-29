import { useLocalSearchParams, useRouter } from 'expo-router';
import { Text, View } from 'react-native';
import { api } from '../../../lib/api';
import { useLoad } from '../../../lib/hooks';
import { Badge, Btn, Card, ErrorText, Muted, Screen, Title, colors } from '../../../lib/ui';

export default function ClassList() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { data, error, loading, reload } = useLoad(() => api<any>(`/lecturer/courses/${id}/students`), [id]);
  return (
    <Screen onRefresh={reload} refreshing={loading}>
      <Btn title="Back" kind="ghost" onPress={() => router.back()} />
      <Title>{data?.course ? `${data.course.code} class list` : 'Class list'}</Title>
      {data?.course && <Muted>{data.course.title}, {data.students.length} registered</Muted>}
      <ErrorText>{error}</ErrorText>
      {data && !data.course && <Card><Muted>You are not assigned to this course.</Muted></Card>}
      {data?.students.map((s: any) => (
        <Card key={s.studentId} style={{ marginTop: 8 }}>
          <Text style={{ fontWeight: '700', color: colors.text }}>{s.name}</Text>
          <Muted>{s.universityId}{s.matricNumber ? `  |  ${s.matricNumber}` : ''}</Muted>
          <View style={{ flexDirection: 'row', marginTop: 6 }}>
            {s.programme && <Badge text={`${s.programme} ${s.level ?? ''}`} />}
            {s.isCarryover && <Badge text="CARRYOVER" tone="warn" />}
          </View>
        </Card>
      ))}
    </Screen>
  );
}
