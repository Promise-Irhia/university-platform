import React, { createContext, useContext, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { api, ApiError, clearTokens, loadTokens, saveTokens } from './api';
import { APP_ROLE } from './config';

export type Role = 'STUDENT' | 'LECTURER' | 'ADMIN';
export interface Me {
  id: string; email: string; role: Role; status: string;
  student?: { universityId: string; matricNumber: string | null; firstName: string; lastName: string; currentLevel: number | null; programme: { name: string; code: string } | null } | null;
  lecturer?: { universityId: string; staffNumber: string | null; firstName: string; lastName: string; department: { name: string } | null } | null;
}
interface Ctx {
  user: Me | null; loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}
const AuthContext = createContext<Ctx>(null as any);
export const useAuth = () => useContext(AuthContext);

export function displayName(u: Me) {
  const p = u.student ?? u.lecturer;
  return p ? `${p.firstName} ${p.lastName}` : u.email;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try { if (await loadTokens()) setUser(await api<Me>('/me')); }
      catch { await clearTokens(); }
      finally { setLoading(false); }
    })();
  }, []);

  const login = async (email: string, password: string) => {
    const d = await api<any>('/auth/login', { body: { email: email.trim().toLowerCase(), password, deviceLabel: Platform.OS }, auth: false });
    await saveTokens(d.accessToken, d.refreshToken);
    if (APP_ROLE && d.role !== APP_ROLE) {
      await api('/auth/logout', { method: 'POST' }).catch(() => {});
      await clearTokens();
      throw new ApiError(403, `This app is for ${APP_ROLE.toLowerCase()} accounts only.`);
    }
    setUser(await api<Me>('/me'));
  };

  const logout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    await clearTokens();
    setUser(null);
  };

  return <AuthContext.Provider value={{ user, loading, login, logout }}>{children}</AuthContext.Provider>;
}
