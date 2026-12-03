import React, { useCallback, useEffect, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { ToastProvider } from './contexts/ToastContext';
import { AdminPortal } from './pages/admin/AdminPortal';
import { DeveloperPortal } from './pages/developer/DeveloperPortal';
import { TeacherPortal } from './pages/guru/TeacherPortal';
import { LoginPage } from './pages/LoginPage';
import { StudentPortal } from './pages/siswa/StudentPortal';
import type { UserRole } from './types/database';

const ROLE_HOME: Record<UserRole, string> = {
  developer: '/developer/dashboard',
  school_admin: '/admin/dashboard',
  teacher: '/guru/dashboard',
  student: '/siswa/dashboard',
};

const ROLE_PREFIX: Record<UserRole, string> = {
  developer: '/developer',
  school_admin: '/admin',
  teacher: '/guru',
  student: '/siswa',
};

function RouterApp() {
  const { profile, loading } = useAuth();
  const [path, setPath] = useState<string>(() => window.location.pathname || '/login');

  const navigate = useCallback((nextPath: string) => {
    const currentFull = `${window.location.pathname}${window.location.search}`;
    if (currentFull !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setPath(nextPath.split('?')[0] || '/login');
  }, []);

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname || '/login');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Guard Route berdasarkan Role (mencegah akses URL manual ke role lain)
  useEffect(() => {
    if (loading) return;
    if (!profile) {
      if (path !== '/login') navigate(`/login${window.location.search}`);
      return;
    }

    const allowedPrefix = ROLE_PREFIX[profile.role];
    const isStatusAllowed = path === '/status' && (profile.role === 'developer' || profile.role === 'school_admin');
    if (path === '/' || path === '/login' || (!isStatusAllowed && !path.startsWith(allowedPrefix))) {
      navigate(ROLE_HOME[profile.role]);
    }
  }, [loading, profile, path, navigate]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs text-slate-500 font-medium">Memuat [EXAM&apos;S]...</p>
        </div>
      </div>
    );
  }

  if (!profile) {
    return <LoginPage onSuccess={(rolePath) => navigate(rolePath)} />;
  }

  if (profile.role === 'developer') {
    return <DeveloperPortal currentPath={path} onNavigate={navigate} />;
  }
  if (profile.role === 'school_admin') {
    return <AdminPortal currentPath={path} onNavigate={navigate} />;
  }
  if (profile.role === 'teacher') {
    return <TeacherPortal currentPath={path} onNavigate={navigate} />;
  }
  return <StudentPortal currentPath={path} onNavigate={navigate} />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <RouterApp />
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
