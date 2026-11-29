import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { RoleGate } from '../../lib/RoleGate';
import { colors } from '../../lib/ui';

const icon = (name: any) => ({ color, size }: any) => <Ionicons name={name} size={size} color={color} />;

export default function StudentLayout() {
  return (
    <RoleGate role="STUDENT">
      <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: colors.primary }}>
        <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon('home') }} />
        <Tabs.Screen name="courses" options={{ title: 'Registration', tabBarIcon: icon('book') }} />
        <Tabs.Screen name="history" options={{ title: 'History', tabBarIcon: icon('time') }} />
        <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: icon('person') }} />
      </Tabs>
    </RoleGate>
  );
}
