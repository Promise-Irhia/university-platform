import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Alert } from 'react-native';
import { api } from '../lib/api';
import { Btn, Card, ErrorText, Field, Muted, Screen, Title } from '../lib/ui';

export default function Register() {
  const router = useRouter();
  const [f, setF] = useState({ firstName: '', lastName: '', email: '', password: '', matricNumber: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });

  const submit = async () => {
    setBusy(true); setError('');
    try {
      const body: any = { firstName: f.firstName.trim(), lastName: f.lastName.trim(), email: f.email.trim().toLowerCase(), password: f.password };
      if (f.matricNumber.trim()) body.matricNumber = f.matricNumber.trim();
      const d = await api<any>('/auth/register', { body, auth: false });
      Alert.alert('Account created', `Your university ID is ${d.universityId}.`, [{ text: 'Sign in', onPress: () => router.replace('/login' as any) }]);
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  return (
    <Screen>
      <Title>Create student account</Title>
      <Muted style={{ marginBottom: 14 }}>Your university ID is generated automatically.</Muted>
      <Card>
        <Field label="First name" value={f.firstName} onChangeText={set('firstName')} autoCapitalize="words" />
        <Field label="Last name" value={f.lastName} onChangeText={set('lastName')} autoCapitalize="words" />
        <Field label="Email" value={f.email} onChangeText={set('email')} keyboardType="email-address" />
        <Field label="Matriculation number (if you have one)" value={f.matricNumber} onChangeText={set('matricNumber')} />
        <Field label="Password (min 10 characters)" value={f.password} onChangeText={set('password')} secureTextEntry />
        <ErrorText>{error}</ErrorText>
        <Btn title="Create account" onPress={submit} loading={busy} disabled={!f.firstName || !f.lastName || !f.email || f.password.length < 10} />
        <Btn title="Back to sign in" kind="ghost" onPress={() => router.back()} />
      </Card>
    </Screen>
  );
}
