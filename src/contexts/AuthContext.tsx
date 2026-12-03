import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { dataService } from '../lib/dataService';
import { isSupabaseConfigured } from '../lib/supabase';
import type { Profile, School } from '../types/database';
import { useToast } from './ToastContext';

interface AuthContextValue {
  profile: Profile | null;
  school: School | null;
  deviceToken: string;
  loading: boolean;
  login: (params: {
    mode: 'staff' | 'student';
    emailOrIdentifier: string;
    schoolCode?: string;
    password: string;
  }) => Promise<Profile>;
  logout: (silent?: boolean) => Promise<void>;
  refreshSchool: (updated: School) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const AUTH_SESSION_STORAGE = 'exams_active_user_v1';
const DEVICE_TOKEN_STORAGE = 'exams_device_token_v1';

function getOrCreateDeviceToken(): string {
  try {
    let token = sessionStorage.getItem(DEVICE_TOKEN_STORAGE);
    if (!token) {
      token = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `dev-${Date.now()}-${Math.random()}`;
      sessionStorage.setItem(DEVICE_TOKEN_STORAGE, token);
    }
    return token;
  } catch {
    return `dev-${Date.now()}`;
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [school, setSchool] = useState<School | null>(null);
  const [deviceToken] = useState<string>(() => getOrCreateDeviceToken());
  const [loading, setLoading] = useState(true);
  const { showToast } = useToast();

  const logout = useCallback(
    async (silent = false) => {
      await dataService.logout(profile?.id);
      setProfile(null);
      setSchool(null);
      try {
        sessionStorage.removeItem(AUTH_SESSION_STORAGE);
      } catch {
        // ignore
      }
      if (!silent) {
        showToast('Anda telah keluar dari sesi.', 'info');
      }
    },
    [profile?.id, showToast]
  );

  // Pulihkan sesi saat memuat halaman
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (isSupabaseConfigured) {
          const restored = await dataService.restoreSupabaseSession(deviceToken);
          if (!cancelled && restored) {
            setProfile(restored.profile);
            setSchool(restored.school);
          }
        } else {
          const raw = sessionStorage.getItem(AUTH_SESSION_STORAGE);
          if (raw) {
            const parsed = JSON.parse(raw) as { profile: Profile; school: School | null };
            const valid = await dataService.verifyActiveSession(parsed.profile.id, deviceToken);
            if (!cancelled && valid) {
              setProfile(parsed.profile);
              setSchool(parsed.school);
            } else {
              sessionStorage.removeItem(AUTH_SESSION_STORAGE);
            }
          }
        }
      } catch {
        // Abaikan error pemulihan sesi
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [deviceToken]);

  // Pantau satu sesi per akun (jika login di perangkat lain, sesi ini otomatis keluar)
  useEffect(() => {
    if (!profile) return;
    const interval = window.setInterval(async () => {
      try {
        const valid = await dataService.verifyActiveSession(profile.id, deviceToken);
        if (!valid) {
          showToast('Akun Anda baru saja masuk di perangkat lain. Sesi ini dihentikan.', 'warning');
          await logout(true);
        }
      } catch {
        // Abaikan gangguan jaringan sementara
      }
    }, 10000);
    return () => window.clearInterval(interval);
  }, [profile, deviceToken, logout, showToast]);

  const login = async (params: {
    mode: 'staff' | 'student';
    emailOrIdentifier: string;
    schoolCode?: string;
    password: string;
  }) => {
    const res = await dataService.login({ ...params, deviceToken });
    setProfile(res.profile);
    setSchool(res.school);
    if (!isSupabaseConfigured) {
      try {
        sessionStorage.setItem(AUTH_SESSION_STORAGE, JSON.stringify({ profile: res.profile, school: res.school }));
      } catch {
        // ignore
      }
    }
    if (res.kickedPrevious) {
      showToast('Sesi di perangkat sebelumnya telah dikeluarkan secara otomatis.', 'warning');
    } else {
      showToast(`Selamat datang, ${res.profile.full_name}`, 'success');
    }
    return res.profile;
  };

  const refreshSchool = (updated: School) => setSchool(updated);

  return (
    <AuthContext.Provider value={{ profile, school, deviceToken, loading, login, logout, refreshSchool }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth harus digunakan di dalam AuthProvider');
  return ctx;
}
