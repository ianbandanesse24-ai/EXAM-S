import React, { useEffect, useState } from 'react';
import { Building2, Eye, EyeOff, Lock, Moon, ShieldCheck, Sun, UserCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { dataService } from '../lib/dataService';
import { isSupabaseConfigured } from '../lib/supabase';
import { PWAInstallButton } from '../components/PWAInstallButton';
import type { SchoolLoginBranding } from '../types/database';

export const LoginPage: React.FC<{ onSuccess: (rolePath: string) => void }> = ({ onSuccess }) => {
  const { login } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { showToast } = useToast();

  const initialQueryCode = (() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('sekolah') || params.get('school') || '').trim().toUpperCase();
  })();

  const [mode, setMode] = useState<'student' | 'staff'>('student');
  const [emailOrIdentifier, setEmailOrIdentifier] = useState('');
  const [schoolCode, setSchoolCode] = useState(initialQueryCode || 'SMAN1');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [branding, setBranding] = useState<SchoolLoginBranding | null>(null);

  useEffect(() => {
    const cleanCode = schoolCode.trim().toUpperCase();
    if (cleanCode.length < 2) {
      setBranding(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      dataService
        .getSchoolLoginBranding(cleanCode)
        .then((res) => {
          if (!cancelled) setBranding(res);
        })
        .catch(() => {
          if (!cancelled) setBranding(null);
        });
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [schoolCode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailOrIdentifier.trim() || !password) {
      showToast('Lengkapi kredensial masuk terlebih dahulu.', 'warning');
      return;
    }
    setSubmitting(true);
    try {
      const effectiveMode: 'student' | 'staff' = emailOrIdentifier.includes('@') ? 'staff' : mode;
      const prof = await login({
        mode: effectiveMode,
        emailOrIdentifier,
        schoolCode: effectiveMode === 'student' ? schoolCode : undefined,
        password,
      });
      const roleRouteMap: Record<string, string> = {
        developer: '/developer/dashboard',
        school_admin: '/admin/dashboard',
        teacher: '/guru/dashboard',
        student: '/siswa/dashboard',
      };
      onSuccess(roleRouteMap[prof.role] || '/');
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const fillSeedAccount = (
    targetMode: 'student' | 'staff',
    id: string,
    pass: string,
    code = 'SMAN1'
  ) => {
    setMode(targetMode);
    setEmailOrIdentifier(id);
    setSchoolCode(code);
    setPassword(pass);
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="px-6 py-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="flex items-center gap-2.5 min-w-0">
          {branding?.logo_url ? (
            <img
              src={branding.logo_url}
              alt={branding.name}
              className="w-8 h-8 rounded-lg object-contain border border-slate-200 dark:border-slate-700 bg-white shrink-0"
            />
          ) : (
            <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
          )}
          <div className="min-w-0">
            <span className="font-display font-bold text-lg tracking-tight">[EXAM&apos;S]</span>
            {branding && (
              <span className="hidden sm:inline text-xs text-slate-500 dark:text-slate-400 ml-2 truncate">
                · {branding.name} ({branding.code})
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <PWAInstallButton />
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Ubah tema"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center space-y-5">
            {branding?.login_image_url && (
              <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
                <img
                  src={branding.login_image_url}
                  alt={`Tampilan login ${branding.name}`}
                  className="w-full aspect-[5/3] object-cover block"
                />
              </div>
            )}

            <div>
              <p className="text-xs font-medium text-blue-600 dark:text-blue-400 flex items-center gap-1.5">
                {branding ? (
                  <>
                    <Building2 className="w-3.5 h-3.5" />
                    <span>
                      Portal Sekolah · {branding.name} ({branding.code})
                    </span>
                  </>
                ) : (
                  <span>Platform Ujian Terproteksi · PC &amp; Android</span>
                )}
              </p>
              <h1 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight [text-wrap:balance]">
                {branding?.login_title?.trim()
                  ? branding.login_title
                  : 'Ujian online jujur, tenang, dan terawasi otomatis.'}
              </h1>
              <p className="mt-2.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {branding?.login_subtitle?.trim()
                  ? branding.login_subtitle
                  : "Sistem [EXAM'S] mengenali peran akun Anda secara otomatis setelah masuk—mulai dari Developer, Admin Sekolah, Guru Pengampu, hingga Siswa Peserta."}
              </p>
            </div>

            {!isSupabaseConfigured && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Mode Pratinjau Lokal · Akun Demo
                  </p>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">Klik untuk isi cepat</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => fillSeedAccount('student', '2026001', 'SiswaPass123!', 'SMAN1')}
                    className="text-left rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 hover:border-blue-500 transition-colors"
                  >
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">Siswa (NIS)</p>
                    <p className="text-[11px] text-slate-500 font-mono">2026001 · SMAN1</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => fillSeedAccount('staff', 'guru.mtk@sman1.sch.id', 'GuruPass123!')}
                    className="text-left rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 hover:border-blue-500 transition-colors"
                  >
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">Guru</p>
                    <p className="text-[11px] text-slate-500 truncate">guru.mtk@sman1.sch.id</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => fillSeedAccount('staff', 'admin@sman1.sch.id', 'AdminPass123!')}
                    className="text-left rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 hover:border-blue-500 transition-colors"
                  >
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">Admin Sekolah</p>
                    <p className="text-[11px] text-slate-500 truncate">admin@sman1.sch.id</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => fillSeedAccount('staff', 'ian.bandanesse24@gmail.com', 'Yuli@n12')}
                    className="text-left rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 hover:border-blue-500 transition-colors"
                  >
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">Developer</p>
                    <p className="text-[11px] text-slate-500 truncate">ian.bandanesse24@gmail.com</p>
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Variabel <code className="font-mono">VITE_SUPABASE_URL</code> dan{' '}
                  <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> belum diatur di{' '}
                  <code className="font-mono">.env</code>. Aplikasi berjalan dengan sandbox lokal.
                </p>
              </div>
            )}
          </div>

          <div className="lg:col-span-6">
            <div className="h-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 flex flex-col justify-center">
              <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 mb-6">
                <button
                  type="button"
                  onClick={() => setMode('student')}
                  className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    mode === 'student'
                      ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Masuk Siswa (NIS)
                </button>
                <button
                  type="button"
                  onClick={() => setMode('staff')}
                  className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    mode === 'staff'
                      ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Guru / Admin / Developer
                </button>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                {mode === 'student' && (
                  <div>
                    <label htmlFor="schoolCode" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Kode Sekolah
                    </label>
                    <input
                      id="schoolCode"
                      type="text"
                      value={schoolCode}
                      onChange={(e) => setSchoolCode(e.target.value.toUpperCase())}
                      placeholder="Contoh: SMAN1"
                      required
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                )}

                <div>
                  <label htmlFor="identifier" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    {mode === 'student' ? 'Nomor Induk Siswa (NIS)' : 'Email atau NIP'}
                  </label>
                  <div className="relative">
                    <UserCheck className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="identifier"
                      type="text"
                      value={emailOrIdentifier}
                      onChange={(e) => setEmailOrIdentifier(e.target.value)}
                      placeholder={mode === 'student' ? 'Contoh: 2026001' : 'nama@sekolah.sch.id'}
                      required
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 pl-10 pr-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="password" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Kata Sandi
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="password"
                      type={showPass ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Masukkan kata sandi"
                      required
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 pl-10 pr-10 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      aria-label="Tampilkan atau sembunyikan kata sandi"
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white py-3 text-sm font-semibold transition-colors min-h-[44px]"
                >
                  {submitting ? 'Memverifikasi akun...' : 'Masuk ke [EXAM\'S]'}
                </button>

                <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center pt-1">
                  Hanya satu sesi aktif per akun. Login baru akan mengeluarkan perangkat lama.
                </p>
              </form>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
