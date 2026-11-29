import { useRouter } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { api } from '../../lib/api';
import { useLoad } from '../../lib/hooks';
import { Badge, Card, ErrorText, Muted, Screen, Title, colors } from '../../lib/ui';

export default function MyCourses() {
  const router = useRouter();
  const { data, error, loading, reload } = useLoad(() => api<any[]>('/lecturer/courses'));
  return (
    <Screen onRefresh={reload} refreshing={loading}>
      <Title>My courses</Title>
      <Muted>Courses assigned to you by the administrator</Muted>
      <ErrorText>{error}</ErrorText>
      {data?.length === 0 && <Card><Muted>No courses have been assigned to you yet.</Muted></Card>}
      {data?.map((c) => (
        <Pressable key={c.offeringId} onPress={() => router.push(`/lecturer/class/${c.offeringId}` as any)}>
          <Card style={{ marginTop: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '700', color: colors.text }}>{c.code}</Text>
              <Text style={{ color: colors.muted }}>{c.credits} credits</Text>
            </View>
            <Text style={{ color: colors.text, marginVertical: 4 }}>{c.title}</Text>
            <Muted>{c.semester}, {c.session}</Muted>
            <View style={{ flexDirection: 'row', marginTop: 6 }}>
              <Badge text={`${c.registeredStudents} STUDENTS`} tone="ok" />
              {c.isCurrent && <Badge text="CURRENT" />}
            </View>
          </Card>
        </Pressable>
      ))}
    </Screen>
  );
}
