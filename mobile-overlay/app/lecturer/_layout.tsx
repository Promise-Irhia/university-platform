import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { RoleGate } from '../../lib/RoleGate';
import { colors } from '../../lib/ui';

const icon = (name: any) => ({ color, size }: any) => <Ionicons name={name} size={size} color={color} />;

export default function LecturerLayout() {
  return (
    <RoleGate role="LECTURER">
      <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: colors.primary }}>
        <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon('home') }} />
        <Tabs.Screen name="courses" options={{ title: 'My courses', tabBarIcon: icon('school') }} />
        <Tabs.Screen name="class/[id]" options={{ href: null }} />
      </Tabs>
    </RoleGate>
  );
}
