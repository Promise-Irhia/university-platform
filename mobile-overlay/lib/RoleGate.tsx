import { Redirect } from 'expo-router';
import React from 'react';
import { Role, useAuth } from './auth';
import { Spinner } from './ui';

export function RoleGate({ role, children }: { role: Role; children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <Spinner />;
  if (!user) return <Redirect href={'/login' as any} />;
  if (user.role !== role) return <Redirect href={'/' as any} />;
  return <>{children}</>;
}
