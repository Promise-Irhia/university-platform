import { Link, Redirect } from 'expo-router';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../lib/auth';
import { APP_ROLE } from '../lib/config';
import { Btn, Card, ErrorText, Field, Muted, Title, colors } from '../lib/ui';

const LABEL = { '': 'University Portal', STUDENT: 'Student App', LECTURER: 'Lecturer App', ADMIN: 'Administrator App' } as const;

export default function Login() {
  const { user, login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (user) return <Redirect href={'/' as any} />;

  const submit = async () => {
    setBusy(true); setError('');
    try { await login(email, password); } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'center', padding: 20 }}>
        <View style={{ marginBottom: 20 }}>
          <Title>{LABEL[APP_ROLE]}</Title>
          <Muted>Sign in with your university account</Muted>
        </View>
        <Card>
          <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" />
          <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" />
          <ErrorText>{error}</ErrorText>
          <Btn title="Sign in" onPress={submit} loading={busy} disabled={!email || !password} />
        </Card>
        {(!APP_ROLE || APP_ROLE === 'STUDENT') && (
          <Link href={'/register' as any} style={{ textAlign: 'center', marginTop: 14 }}>
            <Text style={{ color: colors.primary, fontWeight: '600' }}>New student? Create an account</Text>
          </Link>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
