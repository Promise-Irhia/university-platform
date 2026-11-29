import { Redirect } from 'expo-router';
import { useAuth } from '../lib/auth';
import { Spinner } from '../lib/ui';

export default function Index() {
  const { user, loading } = useAuth();
  if (loading) return <Spinner />;
  if (!user) return <Redirect href={'/login' as any} />;
  const target = user.role === 'STUDENT' ? '/student' : user.role === 'LECTURER' ? '/lecturer' : '/admin';
  return <Redirect href={target as any} />;
}
