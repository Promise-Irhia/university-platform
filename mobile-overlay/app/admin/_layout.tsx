import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { RoleGate } from '../../lib/RoleGate';
import { colors } from '../../lib/ui';

const icon = (name: any) => ({ color, size }: any) => <Ionicons name={name} size={size} color={color} />;

export default function AdminLayout() {
  return (
    <RoleGate role="ADMIN">
      <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: colors.primary }}>
        <Tabs.Screen name="index" options={{ title: 'Dashboard', tabBarIcon: icon('stats-chart') }} />
        <Tabs.Screen name="students" options={{ title: 'Students', tabBarIcon: icon('people') }} />
        <Tabs.Screen name="override" options={{ title: 'Credit limits', tabBarIcon: icon('options') }} />
        <Tabs.Screen name="setup" options={{ title: 'Setup', tabBarIcon: icon('settings') }} />
      </Tabs>
    </RoleGate>
  );
}
