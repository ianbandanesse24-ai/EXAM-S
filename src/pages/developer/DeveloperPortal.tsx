import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Building2,
  Copy,
  Database,
  Download,
  GitBranch,
  ImagePlus,
  KeyRound,
  LayoutDashboard,
  Paintbrush,
  Plus,
  RefreshCw,
  Search,
  Server,
  Settings,
  ShieldAlert,
  Trash2,
  Upload,
  UserCog,
  Pencil,
  Power,
  GraduationCap,
  Users,
} from 'lucide-react';
import { AppShell, type NavItem } from '../../components/AppShell';
import { SchoolLoginStudioModal } from '../../components/SchoolLoginStudioModal';
import { SystemStatusPage } from '../admin/SystemStatusPage';
import { EmptyState, Modal, StatCard, StatusLabel, TableSkeleton } from '../../components/UI';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { dataService } from '../../lib/dataService';
import { SUPABASE_LATEST_MIGRATION_SQL } from '../../lib/supabaseMigrationSql';
import type {
  ActivityLog,
  Exam,
  ExamSession,
  GlobalSettings,
  Profile,
  School,
  SchoolDatabaseStats,
  SchoolStatus,
} from '../../types/database';

const NAV_ITEMS: NavItem[] = [
  { id: 'dash', label: 'Dashboard', path: '/developer/dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
  { id: 'schools', label: 'Sekolah', path: '/developer/sekolah', icon: <Building2 className="w-4 h-4" /> },
  { id: 'admins', label: 'Admin Sekolah', path: '/developer/admin', icon: <UserCog className="w-4 h-4" /> },
  { id: 'logs', label: 'Log Aktivitas', path: '/developer/log', icon: <Activity className="w-4 h-4" /> },
  { id: 'settings', label: 'Pengaturan', path: '/developer/pengaturan', icon: <Settings className="w-4 h-4" /> },
  { id: 'status', label: 'Status Sistem', path: '/status', icon: <Server className="w-4 h-4" /> },
];

export const DeveloperPortal: React.FC<{
  currentPath: string;
  onNavigate: (path: string) => void;
}> = ({ currentPath, onNavigate }) => {
  const { profile } = useAuth();
  const { showToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [schools, setSchools] = useState<School[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);
  const [sessions, setSessions] = useState<ExamSession[]>([]);
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [settings, setSettings] = useState<GlobalSettings | null>(null);

  // Modal Sekolah
  const [schoolModalOpen, setSchoolModalOpen] = useState(false);
  const [editingSchool, setEditingSchool] = useState<School | null>(null);
  const [schoolForm, setSchoolForm] = useState({
    name: '',
    code: '',
    address: '',
    logo_url: '',
    subscription_expires_at: new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10),
    status: 'active' as SchoolStatus,
    max_students: 1500,
  });

  // Modal Admin Sekolah
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [adminForm, setAdminForm] = useState({
    school_id: '',
    full_name: '',
    email: '',
    identifier: '',
    password: '',
  });

  // Modal Reset Password
  const [resetTarget, setResetTarget] = useState<Profile | null>(null);
  const [newPass, setNewPass] = useState('');

  // Pencarian
  const [searchQuery, setSearchQuery] = useState('');

  // Kontrol Database & Login Khusus Per Sekolah
  const [controlSchoolId, setControlSchoolId] = useState<string | null>(null);
  const [dbStats, setDbStats] = useState<SchoolDatabaseStats | null>(null);
  const [loadingStats, setLoadingStats] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);
  const [uploadingAsset, setUploadingAsset] = useState<'login' | 'logo' | null>(null);
  const [savingControl, setSavingControl] = useState(false);
  const [confirmResetScope, setConfirmResetScope] = useState<'sessions_only' | 'logs_only' | null>(null);
  const [controlForm, setControlForm] = useState({
    logo_url: '',
    login_image_url: '',
    login_title: '',
    login_subtitle: '',
    db_isolation_mode: 'tenant_partition',
    db_notes: '',
    max_students: 1500,
    default_violation_limit: 3,
    require_fullscreen: true,
    enable_watermark: true,
  });

  // Sinkronisasi Otomatis Supabase & GitHub
  const [githubServerConfigured, setGithubServerConfigured] = useState<boolean | null>(null);
  const [supabaseCaps, setSupabaseCaps] = useState<{
    dbUrlConfigured: boolean;
    accessTokenConfigured: boolean;
    projectRefDetected: boolean;
  } | null>(null);
  const [schemaHealth, setSchemaHealth] = useState<{
    schoolColumnsReady: boolean;
    syncColumnsReady: boolean;
    storageReady: boolean;
    allReady: boolean;
  } | null>(null);
  const [syncingGithub, setSyncingGithub] = useState(false);
  const githubTimerRef = useRef<number | null>(null);
  const realtimeTimerRef = useRef<number | null>(null);
  const suppressNextGitHubSyncRef = useRef(false);
  const autoSchemaAttemptedRef = useRef(false);

  const loadAll = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const [dash, cfg] = await Promise.all([
          dataService.getDeveloperDashboardData(),
          dataService.getGlobalSettings(),
        ]);
        setSchools(dash.schools);
        setProfiles(dash.profiles);
        setExams(dash.exams);
        setSessions(dash.sessions);
        setLogs(dash.logs);
        setSettings(cfg);
      } catch (err) {
        if (!silent) showToast((err as Error).message, 'error');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [showToast]
  );

  const refreshSyncStatus = useCallback(async () => {
    const [gh, caps, health] = await Promise.all([
      dataService.getGitHubServerConfigStatus(),
      dataService.getSupabaseSyncCapabilities(),
      dataService.checkSupabaseSchemaHealth(),
    ]);
    setGithubServerConfigured(gh.serverConfigured);
    setSupabaseCaps(caps);
    setSchemaHealth(health);
    return { caps, health };
  }, []);

  useEffect(() => {
    loadAll();
    refreshSyncStatus().then(async ({ caps, health }) => {
      if (
        !autoSchemaAttemptedRef.current &&
        !health.allReady &&
        (caps.dbUrlConfigured || (caps.accessTokenConfigured && caps.projectRefDetected))
      ) {
        autoSchemaAttemptedRef.current = true;
        try {
          const res = await dataService.syncSupabaseAll(profile);
          if (res.schemaSynced) {
            await Promise.all([loadAll(true), refreshSyncStatus()]);
            showToast('Skema & kolom terbaru otomatis disinkronkan ke Supabase.', 'success');
          }
        } catch {
          // Biarkan status tampil di Pengaturan
        }
      }
    });
  }, [loadAll, refreshSyncStatus, profile, showToast]);

  const scheduleGitHubSync = useCallback(
    (reason: string, overrideSettings?: GlobalSettings | null) => {
      const cfg = overrideSettings ?? settings;
      if (!cfg?.auto_sync_github || !cfg.github_repo?.trim()) return;

      if (githubTimerRef.current) {
        window.clearTimeout(githubTimerRef.current);
      }
      githubTimerRef.current = window.setTimeout(async () => {
        setSyncingGithub(true);
        suppressNextGitHubSyncRef.current = true;
        try {
          const res = await dataService.syncSnapshotToGitHub({
            repo: cfg.github_repo,
            branch: cfg.github_branch || 'main',
            path: cfg.github_sync_path || 'backups/exams-snapshot.json',
            reason,
            actor: profile,
          });
          setSettings((prev) =>
            prev
              ? {
                  ...prev,
                  last_github_sync_at: res.syncedAt,
                  last_github_sync_status: `Tersinkron (${reason})`,
                }
              : prev
          );
        } catch (err) {
          showToast(`Auto-sync GitHub gagal: ${(err as Error).message}`, 'warning');
        } finally {
          setSyncingGithub(false);
          window.setTimeout(() => {
            suppressNextGitHubSyncRef.current = false;
          }, 3500);
        }
      }, 1800);
    },
    [settings, profile, showToast]
  );

  // Langganan Supabase Realtime untuk sinkron otomatis setiap kali ada perubahan di database
  useEffect(() => {
    if (settings && !settings.auto_sync_supabase) return;

    const pendingTables = new Set<string>();
    const unsub = dataService.subscribeDeveloperRealtime((tableName) => {
      if (tableName) pendingTables.add(tableName);
      if (realtimeTimerRef.current) {
        window.clearTimeout(realtimeTimerRef.current);
      }
      realtimeTimerRef.current = window.setTimeout(async () => {
        const changed = Array.from(pendingTables);
        pendingTables.clear();
        await loadAll(true);
        const hasDomainChange = changed.some(
          (t) => t !== 'global_settings' && t !== 'activity_logs'
        );
        if (
          hasDomainChange &&
          !suppressNextGitHubSyncRef.current &&
          settings?.auto_sync_github &&
          settings.github_repo?.trim()
        ) {
          scheduleGitHubSync('Perubahan data Supabase (Realtime)');
        }
      }, 900);
    });

    return () => {
      unsub();
      if (realtimeTimerRef.current) window.clearTimeout(realtimeTimerRef.current);
    };
  }, [settings?.auto_sync_supabase, settings?.auto_sync_github, settings?.github_repo, loadAll, scheduleGitHubSync]);

  useEffect(() => {
    return () => {
      if (githubTimerRef.current) window.clearTimeout(githubTimerRef.current);
      if (realtimeTimerRef.current) window.clearTimeout(realtimeTimerRef.current);
    };
  }, []);

  const teacherCount = useMemo(() => profiles.filter((p) => p.role === 'teacher').length, [profiles]);
  const studentCount = useMemo(() => profiles.filter((p) => p.role === 'student').length, [profiles]);
  const activeExamCount = useMemo(() => exams.filter((e) => e.status === 'published').length, [exams]);
  const schoolAdmins = useMemo(() => profiles.filter((p) => p.role === 'school_admin'), [profiles]);

  // Grafik penggunaan 7 hari terakhir dari data sesi & aktivitas
  const usageSeries = useMemo(() => {
    const days: Array<{ label: string; sesi: number; pelanggaran: number }> = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000);
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('id-ID', { weekday: 'short' });
      const sesi = sessions.filter((s) => (s.started_at || s.created_at).slice(0, 10) === key).length;
      const pelanggaran = sessions
        .filter((s) => (s.started_at || s.created_at).slice(0, 10) === key)
        .reduce((acc, s) => acc + s.violation_count, 0);
      days.push({ label, sesi, pelanggaran });
    }
    return days;
  }, [sessions]);

  const openNewSchool = () => {
    setEditingSchool(null);
    setSchoolForm({
      name: '',
      code: '',
      address: '',
      logo_url: '',
      subscription_expires_at: new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10),
      status: 'active',
      max_students: settings?.default_max_students_per_school || 1500,
    });
    setSchoolModalOpen(true);
  };

  const openEditSchool = (s: School) => {
    setEditingSchool(s);
    setSchoolForm({
      name: s.name,
      code: s.code,
      address: s.address || '',
      logo_url: s.logo_url || '',
      subscription_expires_at: s.subscription_expires_at.slice(0, 10),
      status: s.status,
      max_students: s.max_students,
    });
    setSchoolModalOpen(true);
  };

  const handleSaveSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    try {
      await dataService.upsertSchool(
        {
          ...(editingSchool ? { id: editingSchool.id } : {}),
          name: schoolForm.name,
          code: schoolForm.code,
          address: schoolForm.address,
          logo_url: schoolForm.logo_url,
          subscription_expires_at: new Date(schoolForm.subscription_expires_at).toISOString(),
          status: schoolForm.status,
          max_students: Number(schoolForm.max_students),
        },
        profile
      );
      showToast(editingSchool ? 'Data sekolah diperbarui.' : 'Sekolah baru ditambahkan.', 'success');
      setSchoolModalOpen(false);
      await loadAll(true);
      scheduleGitHubSync(editingSchool ? `Ubah sekolah ${schoolForm.code}` : `Tambah sekolah ${schoolForm.code}`);
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const handleToggleSchoolStatus = async (s: School) => {
    if (!profile) return;
    const next: SchoolStatus = s.status === 'active' ? 'inactive' : 'active';
    try {
      await dataService.upsertSchool({ id: s.id, name: s.name, code: s.code, status: next }, profile);
      showToast(`Sekolah ${s.name} ${next === 'active' ? 'diaktifkan' : 'dinonaktifkan'}.`, 'success');
      await loadAll(true);
      scheduleGitHubSync(`Status sekolah ${s.code}: ${next}`);
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const handleDeleteSchool = async (s: School) => {
    if (!profile) return;
    try {
      await dataService.deleteSchool(s.id, profile);
      if (controlSchoolId === s.id) setControlSchoolId(null);
      showToast(`Sekolah ${s.name} berhasil dihapus.`, 'success');
      await loadAll(true);
      scheduleGitHubSync(`Hapus sekolah ${s.code}`);
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const controlledSchool = useMemo(
    () => schools.find((s) => s.id === controlSchoolId) || null,
    [schools, controlSchoolId]
  );

  const openSchoolControl = useCallback(
    async (s: School) => {
      setControlSchoolId(s.id);
      setConfirmResetScope(null);
      setControlForm({
        logo_url: s.logo_url || '',
        login_image_url: s.login_image_url || '',
        login_title: s.login_title || '',
        login_subtitle: s.login_subtitle || '',
        db_isolation_mode: s.db_isolation_mode || 'tenant_partition',
        db_notes: s.db_notes || '',
        max_students: s.max_students,
        default_violation_limit: s.default_violation_limit,
        require_fullscreen: s.require_fullscreen,
        enable_watermark: s.enable_watermark,
      });
      setLoadingStats(true);
      try {
        const stats = await dataService.getSchoolDatabaseStats(s.id);
        setDbStats(stats);
      } catch (err) {
        showToast((err as Error).message, 'error');
      } finally {
        setLoadingStats(false);
      }
    },
    [showToast]
  );

  const handleSaveSchoolControl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !controlledSchool) return;
    setSavingControl(true);
    try {
      await dataService.upsertSchool(
        {
          id: controlledSchool.id,
          name: controlledSchool.name,
          code: controlledSchool.code,
          logo_url: controlForm.logo_url,
          login_image_url: controlForm.login_image_url,
          login_title: controlForm.login_title,
          login_subtitle: controlForm.login_subtitle,
          db_isolation_mode: controlForm.db_isolation_mode,
          db_notes: controlForm.db_notes,
          max_students: Number(controlForm.max_students),
          default_violation_limit: Number(controlForm.default_violation_limit),
          require_fullscreen: controlForm.require_fullscreen,
          enable_watermark: controlForm.enable_watermark,
        },
        profile
      );
      showToast(`Konfigurasi database & login ${controlledSchool.name} disimpan.`, 'success');
      await loadAll(true);
      scheduleGitHubSync(`Update konfigurasi & login ${controlledSchool.code}`);
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setSavingControl(false);
    }
  };

  const handleUploadSchoolImage = async (file: File, kind: 'login' | 'logo') => {
    if (!controlledSchool || !profile) return;
    setUploadingAsset(kind);
    try {
      const url = await dataService.uploadSchoolAsset(file, controlledSchool.id, kind, file.name);
      const nextPatch = kind === 'login' ? { login_image_url: url } : { logo_url: url };
      setControlForm((f) => ({ ...f, ...nextPatch }));
      await dataService.upsertSchool(
        {
          id: controlledSchool.id,
          name: controlledSchool.name,
          code: controlledSchool.code,
          ...nextPatch,
        },
        profile
      );
      showToast(
        kind === 'login' ? 'Gambar login sekolah berhasil diunggah.' : 'Logo sekolah berhasil diunggah.',
        'success'
      );
      await loadAll(true);
      scheduleGitHubSync(`Unggah aset ${kind} ${controlledSchool.code}`);
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setUploadingAsset(null);
    }
  };

  const handleSaveStudioBanner = async (blob: Blob, title: string, subtitle: string) => {
    if (!controlledSchool || !profile) return;
    const url = await dataService.uploadSchoolAsset(
      blob,
      controlledSchool.id,
      'login',
      `login-${controlledSchool.code.toLowerCase()}.png`
    );
    setControlForm((f) => ({
      ...f,
      login_image_url: url,
      login_title: title || f.login_title,
      login_subtitle: subtitle || f.login_subtitle,
    }));
    await dataService.upsertSchool(
      {
        id: controlledSchool.id,
        name: controlledSchool.name,
        code: controlledSchool.code,
        login_image_url: url,
        login_title: title || controlForm.login_title,
        login_subtitle: subtitle || controlForm.login_subtitle,
      },
      profile
    );
    showToast(`Gambar login khusus ${controlledSchool.name} berhasil dibuat & diterapkan.`, 'success');
    await loadAll(true);
    scheduleGitHubSync(`Buat gambar login ${controlledSchool.code}`);
  };

  const handleExportSchoolDb = async () => {
    if (!controlledSchool) return;
    try {
      const snapshot = await dataService.exportSchoolDatabase(controlledSchool.id);
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `db-${controlledSchool.code.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast(`Backup database ${controlledSchool.code} berhasil diunduh.`, 'success');
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const handleResetSchoolDb = async (scope: 'sessions_only' | 'logs_only') => {
    if (!controlledSchool || !profile) return;
    try {
      await dataService.resetSchoolDatabaseData(controlledSchool.id, scope, profile);
      setConfirmResetScope(null);
      showToast(
        scope === 'sessions_only'
          ? `Seluruh sesi ujian & pelanggaran ${controlledSchool.code} telah direset.`
          : `Log aktivitas ${controlledSchool.code} telah dibersihkan.`,
        'success'
      );
      const [stats] = await Promise.all([dataService.getSchoolDatabaseStats(controlledSchool.id), loadAll(true)]);
      setDbStats(stats);
      scheduleGitHubSync(`Reset ${scope} sekolah ${controlledSchool.code}`);
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const copySchoolLoginLink = async (code: string) => {
    const link = `${window.location.origin}/login?sekolah=${encodeURIComponent(code)}`;
    try {
      await navigator.clipboard.writeText(link);
      showToast(`Tautan login khusus ${code} disalin ke clipboard.`, 'success');
    } catch {
      showToast(`Tautan login: ${link}`, 'info');
    }
  };

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    try {
      await dataService.createAccount(
        {
          role: 'school_admin',
          school_id: adminForm.school_id,
          full_name: adminForm.full_name,
          email: adminForm.email,
          identifier: adminForm.identifier,
          password: adminForm.password,
        },
        profile
      );
      showToast('Akun Admin Sekolah berhasil dibuat.', 'success');
      setAdminModalOpen(false);
      setAdminForm({ school_id: '', full_name: '', email: '', identifier: '', password: '' });
      await loadAll(true);
      scheduleGitHubSync('Tambah akun Admin Sekolah');
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const handleResetPass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !resetTarget || newPass.length < 6) {
      showToast('Kata sandi minimal 6 karakter.', 'warning');
      return;
    }
    try {
      await dataService.resetUserPassword(resetTarget.id, newPass, profile);
      showToast(`Kata sandi ${resetTarget.full_name} berhasil direset.`, 'success');
      setResetTarget(null);
      setNewPass('');
      scheduleGitHubSync(`Reset sandi ${resetTarget.full_name}`);
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    try {
      const updated = await dataService.updateGlobalSettings({
        app_version: settings.app_version,
        maintenance_mode: settings.maintenance_mode,
        default_max_students_per_school: Number(settings.default_max_students_per_school),
        auto_sync_supabase: settings.auto_sync_supabase,
        auto_sync_github: settings.auto_sync_github,
        github_repo: settings.github_repo.trim(),
        github_branch: settings.github_branch.trim() || 'main',
        github_sync_path: settings.github_sync_path.trim() || 'backups/exams-snapshot.json',
      });
      setSettings(updated);
      if (updated.auto_sync_supabase) {
        const sbSync = await dataService.syncSupabaseAll(profile);
        await refreshSyncStatus();
        setSettings((prev) => (prev ? { ...prev, last_supabase_sync_at: sbSync.syncedAt } : prev));
      }
      showToast('Pengaturan global & sinkronisasi otomatis disimpan.', 'success');
      if (updated.auto_sync_github && updated.github_repo?.trim()) {
        scheduleGitHubSync('Pembaruan pengaturan Developer', updated);
      }
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const handleManualSyncNow = async () => {
    if (!settings) return;
    setSyncingGithub(true);
    suppressNextGitHubSyncRef.current = true;
    try {
      const sbSync = await dataService.syncSupabaseAll(profile);
      await Promise.all([loadAll(true), refreshSyncStatus()]);

      if (settings.github_repo?.trim()) {
        const res = await dataService.syncSnapshotToGitHub({
          repo: settings.github_repo,
          branch: settings.github_branch || 'main',
          path: settings.github_sync_path || 'backups/exams-snapshot.json',
          reason: 'Sinkronisasi lengkap Developer',
          actor: profile,
        });
        setSettings((prev) =>
          prev
            ? {
                ...prev,
                last_supabase_sync_at: sbSync.syncedAt,
                last_github_sync_at: res.syncedAt,
                last_github_sync_status: 'Tersinkron manual',
              }
            : prev
        );
        showToast(
          sbSync.needsSqlSetup
            ? 'GitHub tersinkron, namun kolom skema baru Supabase perlu SQL migrasi.'
            : 'Sinkronisasi skema & data ke Supabase dan GitHub berhasil.',
          sbSync.needsSqlSetup ? 'warning' : 'success'
        );
      } else {
        setSettings((prev) =>
          prev ? { ...prev, last_supabase_sync_at: sbSync.syncedAt } : prev
        );
        showToast(sbSync.message, sbSync.needsSqlSetup ? 'warning' : 'success');
      }
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setSyncingGithub(false);
      window.setTimeout(() => {
        suppressNextGitHubSyncRef.current = false;
      }, 3500);
    }
  };

  const handleCopyMigrationSql = async () => {
    try {
      await navigator.clipboard.writeText(SUPABASE_LATEST_MIGRATION_SQL);
      showToast('SQL migrasi terbaru disalin. Tempel dan jalankan di SQL Editor Supabase.', 'success');
    } catch {
      showToast('Gagal menyalin SQL. Salin langsung dari file supabase/schema.sql.', 'warning');
    }
  };

  const pageTitle =
    currentPath.startsWith('/status')
      ? 'Status Sistem'
      : NAV_ITEMS.find((n) => currentPath.startsWith(n.path))?.label || 'Dashboard Developer';

  const maxBar = Math.max(...usageSeries.map((d) => d.sesi), 4);

  return (
    <AppShell
      navItems={NAV_ITEMS}
      currentPath={currentPath}
      onNavigate={onNavigate}
      pageTitle={pageTitle}
    >
      {loading ? (
        <TableSkeleton rows={5} />
      ) : currentPath.startsWith('/status') ? (
        <SystemStatusPage onNavigate={onNavigate} />
      ) : currentPath.startsWith('/developer/sekolah') && controlledSchool ? (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setControlSchoolId(null)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Daftar Sekolah</span>
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
                    {controlledSchool.name}
                  </h2>
                  <span className="font-mono text-xs px-2 py-0.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                    {controlledSchool.code}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate mt-0.5">
                  Partisi Database: {controlledSchool.id}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <button
                type="button"
                onClick={() => copySchoolLoginLink(controlledSchool.code)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Copy className="w-3.5 h-3.5 text-blue-600" />
                <span>Salin Link Login Sekolah</span>
              </button>
              <button
                type="button"
                onClick={() => openSchoolControl(controlledSchool)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingStats ? 'animate-spin' : ''}`} />
                <span>Muat Ulang Statistik</span>
              </button>
            </div>
          </div>

          <form onSubmit={handleSaveSchoolControl} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Kolom Kiri: Gambar Login & Tampilan Khusus Sekolah */}
            <div className="lg:col-span-6 space-y-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <ImagePlus className="w-4 h-4 text-blue-600" />
                    <span>Gambar &amp; Tampilan Login Sekolah</span>
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Ditampilkan otomatis saat siswa/guru memasukkan kode{' '}
                    <span className="font-mono font-semibold">{controlledSchool.code}</span> atau membuka tautan khusus sekolah.
                  </p>
                </div>
              </div>

              {/* Preview Banner Login */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-100 dark:bg-slate-950">
                {controlForm.login_image_url ? (
                  <div className="relative">
                    <img
                      src={controlForm.login_image_url}
                      alt={`Gambar login ${controlledSchool.name}`}
                      className="w-full aspect-[5/3] object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setControlForm((f) => ({ ...f, login_image_url: '' }))}
                      className="absolute top-2.5 right-2.5 rounded-lg bg-slate-900/75 hover:bg-rose-600 text-white px-2.5 py-1 text-xs font-medium transition-colors"
                    >
                      Hapus Gambar
                    </button>
                  </div>
                ) : (
                  <div className="aspect-[5/3] flex flex-col items-center justify-center p-6 text-center text-slate-500 dark:text-slate-400">
                    <ImagePlus className="w-8 h-8 mb-2 opacity-60" />
                    <p className="text-xs font-medium">Belum ada gambar login khusus untuk sekolah ini.</p>
                    <p className="text-[11px] mt-1">
                      Unggah foto sekolah/banner atau buat gambar otomatis di bawah.
                    </p>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <label className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-blue-600" />
                  <span>{uploadingAsset === 'login' ? 'Mengunggah...' : 'Unggah Gambar Login'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    className="hidden"
                    disabled={uploadingAsset !== null}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleUploadSchoolImage(file, 'login');
                      e.target.value = '';
                    }}
                  />
                </label>

                <button
                  type="button"
                  onClick={() => setStudioOpen(true)}
                  className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-2 text-xs font-medium"
                >
                  <Paintbrush className="w-3.5 h-3.5" />
                  <span>Buat Gambar Login Sendiri</span>
                </button>
              </div>

              {/* Logo Sekolah */}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Logo Sekolah (opsional)
                </label>
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 flex items-center justify-center overflow-hidden shrink-0">
                    {controlForm.logo_url ? (
                      <img src={controlForm.logo_url} alt="Logo" className="w-full h-full object-contain p-1" />
                    ) : (
                      <Building2 className="w-5 h-5 text-slate-400" />
                    )}
                  </div>
                  <div className="flex-1 flex flex-wrap gap-2">
                    <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{uploadingAsset === 'logo' ? 'Mengunggah...' : 'Unggah Logo'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/svg+xml"
                        className="hidden"
                        disabled={uploadingAsset !== null}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleUploadSchoolImage(file, 'logo');
                          e.target.value = '';
                        }}
                      />
                    </label>
                    {controlForm.logo_url && (
                      <button
                        type="button"
                        onClick={() => setControlForm((f) => ({ ...f, logo_url: '' }))}
                        className="rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                      >
                        Hapus Logo
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Judul Halaman Login Sekolah
                </label>
                <input
                  type="text"
                  value={controlForm.login_title}
                  onChange={(e) => setControlForm((f) => ({ ...f, login_title: e.target.value }))}
                  placeholder={`Contoh: Portal Ujian ${controlledSchool.name}`}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Keterangan / Pesan Pengumuman Login
                </label>
                <textarea
                  rows={2}
                  value={controlForm.login_subtitle}
                  onChange={(e) => setControlForm((f) => ({ ...f, login_subtitle: e.target.value }))}
                  placeholder="Contoh: Gunakan NIS dan token dari pengawas ruang ujian."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
                />
              </div>
            </div>

            {/* Kolom Kanan: Kontrol Partisi Database & Pemeliharaan Sekolah */}
            <div className="lg:col-span-6 space-y-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Database className="w-4 h-4 text-blue-600" />
                  <span>Kontrol Database Khusus Sekolah</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Seluruh data sekolah ini terisolasi pada partisi ID sekolah masing-masing dengan Row Level Security.
                </p>
              </div>

              {/* Statistik Isi Database Sekolah */}
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                {[
                  { label: 'Admin', val: dbStats?.admins ?? 0 },
                  { label: 'Guru', val: dbStats?.teachers ?? 0 },
                  { label: 'Siswa', val: dbStats?.students ?? 0 },
                  { label: 'Kelas', val: dbStats?.classes ?? 0 },
                  { label: 'Mapel', val: dbStats?.subjects ?? 0 },
                  { label: 'Bank Soal', val: dbStats?.question_banks ?? 0 },
                  { label: 'Butir Soal', val: dbStats?.questions ?? 0 },
                  { label: 'Ujian', val: dbStats?.exams ?? 0 },
                  { label: 'Sesi Ujian', val: dbStats?.exam_sessions ?? 0 },
                  { label: 'Jawaban', val: dbStats?.answers ?? 0 },
                  { label: 'Pelanggaran', val: dbStats?.violations ?? 0 },
                  { label: 'Log Aktivitas', val: dbStats?.activity_logs ?? 0 },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2.5"
                  >
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{item.label}</p>
                    <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                      {loadingStats ? '…' : item.val}
                    </p>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Mode Isolasi Database
                  </label>
                  <select
                    value={controlForm.db_isolation_mode}
                    onChange={(e) => setControlForm((f) => ({ ...f, db_isolation_mode: e.target.value }))}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    <option value="tenant_partition">Partisi Terisolasi RLS (Standar)</option>
                    <option value="strict_isolated">Partisi Ketat Khusus Sekolah</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Kuota Maksimal Siswa
                  </label>
                  <input
                    type="number"
                    min={10}
                    value={controlForm.max_students}
                    onChange={(e) => setControlForm((f) => ({ ...f, max_students: Number(e.target.value) }))}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Batas Pelanggaran Default
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={controlForm.default_violation_limit}
                    onChange={(e) =>
                      setControlForm((f) => ({ ...f, default_violation_limit: Number(e.target.value) }))
                    }
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm font-mono"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 pt-4">
                  <input
                    type="checkbox"
                    checked={controlForm.require_fullscreen}
                    onChange={(e) => setControlForm((f) => ({ ...f, require_fullscreen: e.target.checked }))}
                    className="w-4 h-4 rounded border-slate-300 text-blue-600"
                  />
                  <span>Wajib Layar Penuh</span>
                </label>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 pt-4">
                  <input
                    type="checkbox"
                    checked={controlForm.enable_watermark}
                    onChange={(e) => setControlForm((f) => ({ ...f, enable_watermark: e.target.checked }))}
                    className="w-4 h-4 rounded border-slate-300 text-blue-600"
                  />
                  <span>Watermark Anti-Foto</span>
                </label>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Catatan Database Developer untuk Sekolah Ini
                </label>
                <textarea
                  rows={2}
                  value={controlForm.db_notes}
                  onChange={(e) => setControlForm((f) => ({ ...f, db_notes: e.target.value }))}
                  placeholder="Catatan konfigurasi database, retensi, atau penanggung jawab sekolah..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
                />
              </div>

              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Operasi Database Sekolah Ini
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleExportSchoolDb}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Download className="w-3.5 h-3.5 text-blue-600" />
                    <span>Ekspor Backup (.JSON)</span>
                  </button>

                  {confirmResetScope === 'sessions_only' ? (
                    <div className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 dark:bg-rose-950/40 px-3 py-1.5 text-xs">
                      <span className="text-rose-700 dark:text-rose-300 font-medium">Yakin hapus semua sesi?</span>
                      <button
                        type="button"
                        onClick={() => handleResetSchoolDb('sessions_only')}
                        className="font-semibold text-rose-700 dark:text-rose-200 underline"
                      >
                        Ya, Reset
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmResetScope(null)}
                        className="text-slate-500 hover:text-slate-700 ml-1"
                      >
                        Batal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmResetScope('sessions_only')}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 px-3 py-2 text-xs font-medium hover:bg-rose-50 dark:hover:bg-rose-950/30"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Reset Sesi &amp; Pelanggaran</span>
                    </button>
                  )}

                  {confirmResetScope === 'logs_only' ? (
                    <div className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 px-3 py-1.5 text-xs">
                      <span className="text-amber-800 dark:text-amber-300 font-medium">Bersihkan log sekolah?</span>
                      <button
                        type="button"
                        onClick={() => handleResetSchoolDb('logs_only')}
                        className="font-semibold text-amber-800 dark:text-amber-200 underline"
                      >
                        Ya
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmResetScope(null)}
                        className="text-slate-500 hover:text-slate-700 ml-1"
                      >
                        Batal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmResetScope('logs_only')}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-amber-700 dark:text-amber-400 px-3 py-2 text-xs font-medium hover:bg-amber-50 dark:hover:bg-amber-950/30"
                    >
                      <Activity className="w-3.5 h-3.5" />
                      <span>Bersihkan Log Sekolah</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="pt-3 flex justify-end">
                <button
                  type="submit"
                  disabled={savingControl}
                  className="rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white px-5 py-2.5 text-sm font-medium min-h-[44px]"
                >
                  {savingControl ? 'Menyimpan...' : 'Simpan Pengaturan Sekolah'}
                </button>
              </div>
            </div>
          </form>
        </div>
      ) : currentPath.startsWith('/developer/sekolah') ? (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama atau kode sekolah..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-10 pr-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <button
              type="button"
              onClick={openNewSchool}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 text-sm font-medium whitespace-nowrap shrink-0 min-h-[44px]"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Sekolah</span>
            </button>
          </div>

          {schools.length === 0 ? (
            <EmptyState
              icon={<Building2 className="w-6 h-6" />}
              title="Belum ada sekolah terdaftar"
              description="Tambahkan sekolah pertama agar Admin Sekolah, Guru, dan Siswa dapat menggunakan platform."
              action={
                <button
                  type="button"
                  onClick={openNewSchool}
                  className="rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 text-sm font-medium"
                >
                  Tambah Sekolah Pertama
                </button>
              }
            />
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-3.5 px-4">Sekolah</th>
                    <th className="py-3.5 px-4">Kode</th>
                    <th className="py-3.5 px-4">Login Khusus</th>
                    <th className="py-3.5 px-4">Masa Aktif</th>
                    <th className="py-3.5 px-4 text-right">Maks. Siswa</th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {schools
                    .filter(
                      (s) =>
                        s.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
                        s.code.toLowerCase().includes(searchQuery.toLowerCase())
                    )
                    .map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            {s.logo_url ? (
                              <img
                                src={s.logo_url}
                                alt={s.name}
                                className="w-8 h-8 rounded-lg object-contain border border-slate-200 dark:border-slate-700 bg-white shrink-0"
                              />
                            ) : null}
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 dark:text-slate-100">{s.name}</p>
                              <p className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-xs">
                                {s.address || '-'}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-mono text-xs">{s.code}</td>
                        <td className="py-3.5 px-4 text-xs">
                          <span
                            className={`font-medium ${
                              s.login_image_url
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-400 dark:text-slate-500'
                            }`}
                          >
                            {s.login_image_url ? 'Gambar Kustom Aktif' : 'Standar'}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-xs tabular-nums">
                          {new Date(s.subscription_expires_at).toLocaleDateString('id-ID')}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums">{s.max_students}</td>
                        <td className="py-3.5 px-4">
                          <StatusLabel
                            tone={s.status === 'active' ? 'success' : 'neutral'}
                            label={s.status === 'active' ? 'Aktif' : 'Nonaktif'}
                          />
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openSchoolControl(s)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 px-2.5 py-1.5 text-xs font-medium hover:bg-blue-100 dark:hover:bg-blue-900/60 whitespace-nowrap"
                            >
                              <Database className="w-3.5 h-3.5" />
                              <span>DB &amp; Login</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditSchool(s)}
                              title="Edit Sekolah"
                              className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleSchoolStatus(s)}
                              title={s.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}
                              className="p-2 rounded-lg text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                            >
                              <Power className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSchool(s)}
                              title="Hapus Sekolah"
                              className="p-2 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : currentPath.startsWith('/developer/admin') ? (
        <div className="space-y-6">
          <div className="flex items-center justify-between gap-4">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Kelola akun Admin Sekolah yang bertugas mengelola guru, siswa, dan kelas di masing-masing sekolah.
            </p>
            <button
              type="button"
              onClick={() => {
                setAdminForm({
                  school_id: schools[0]?.id || '',
                  full_name: '',
                  email: '',
                  identifier: '',
                  password: '',
                });
                setAdminModalOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 text-sm font-medium whitespace-nowrap shrink-0 min-h-[44px]"
            >
              <Plus className="w-4 h-4" />
              <span>Buat Admin Sekolah</span>
            </button>
          </div>

          {schoolAdmins.length === 0 ? (
            <EmptyState
              icon={<UserCog className="w-6 h-6" />}
              title="Belum ada Admin Sekolah"
              description="Buat akun Admin Sekolah agar tiap sekolah dapat mengelola datanya secara mandiri."
            />
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-3.5 px-4">Nama Lengkap</th>
                    <th className="py-3.5 px-4">Email</th>
                    <th className="py-3.5 px-4">Sekolah</th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {schoolAdmins.map((adm) => {
                    const sch = schools.find((s) => s.id === adm.school_id);
                    return (
                      <tr key={adm.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <td className="py-3.5 px-4 font-medium">{adm.full_name}</td>
                        <td className="py-3.5 px-4 text-xs font-mono">{adm.email}</td>
                        <td className="py-3.5 px-4 text-xs">
                          {sch ? `${sch.name} · ${sch.code}` : '-'}
                        </td>
                        <td className="py-3.5 px-4">
                          <StatusLabel
                            tone={adm.is_active ? 'success' : 'neutral'}
                            label={adm.is_active ? 'Aktif' : 'Nonaktif'}
                          />
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setResetTarget(adm);
                                setNewPass('');
                              }}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                              <span>Reset Sandi</span>
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await dataService.toggleUserActive(adm.id, !adm.is_active);
                                  showToast('Status akun diperbarui.', 'success');
                                  await loadAll(true);
                                  scheduleGitHubSync(
                                    `Status admin ${adm.full_name}: ${!adm.is_active ? 'Aktif' : 'Nonaktif'}`
                                  );
                                } catch (err) {
                                  showToast((err as Error).message, 'error');
                                }
                              }}
                              className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              {adm.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : currentPath.startsWith('/developer/log') ? (
        <div className="space-y-4">
          {logs.length === 0 ? (
            <EmptyState
              icon={<Activity className="w-6 h-6" />}
              title="Belum ada log aktivitas"
              description="Aktivitas login, perubahan sekolah, dan reset kata sandi akan tercatat otomatis di sini."
            />
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4">Waktu</th>
                    <th className="py-3 px-4">Aktor</th>
                    <th className="py-3 px-4">Aksi</th>
                    <th className="py-3 px-4">Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {logs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-3 px-4 text-xs font-mono tabular-nums whitespace-nowrap">
                        {new Date(log.created_at).toLocaleString('id-ID')}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{log.actor_name}</p>
                        <p className="text-xs text-slate-500">{log.actor_role}</p>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs">{log.action}</td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">
                        {JSON.stringify(log.details)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : currentPath.startsWith('/developer/pengaturan') ? (
        <div className="max-w-2xl space-y-6">
          <form
            onSubmit={handleSaveSettings}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-6"
          >
            <div className="space-y-4">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Pengaturan Umum Platform
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Versi Aplikasi
                  </label>
                  <input
                    type="text"
                    value={settings?.app_version || ''}
                    onChange={(e) => setSettings((s) => (s ? { ...s, app_version: e.target.value } : s))}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Batas Siswa Default per Sekolah
                  </label>
                  <input
                    type="number"
                    min={10}
                    value={settings?.default_max_students_per_school || 1500}
                    onChange={(e) =>
                      setSettings((s) =>
                        s ? { ...s, default_max_students_per_school: Number(e.target.value) } : s
                      )
                    }
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm font-mono"
                  />
                </div>
              </div>

              <div className="flex items-start justify-between gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-amber-600" />
                    Mode Pemeliharaan (Maintenance)
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Jika aktif, hanya akun Developer yang dapat masuk ke sistem.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(settings?.maintenance_mode)}
                  onChange={(e) =>
                    setSettings((s) => (s ? { ...s, maintenance_mode: e.target.checked } : s))
                  }
                  className="w-5 h-5 rounded border-slate-300 text-blue-600 focus:ring-blue-600 mt-1"
                />
              </div>
            </div>

            {/* Bagian Sinkronisasi Otomatis Supabase & GitHub */}
            <div className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-5">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <RefreshCw className="w-4 h-4 text-blue-600" />
                  <span>Sinkronisasi Otomatis (Supabase &amp; GitHub)</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Setiap kali ada perubahan data sekolah, admin, atau pengaturan, sistem otomatis menyinkronkan ke Supabase dan melakukan commit snapshot ke repositori GitHub.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <Database className="w-4 h-4 text-blue-600" />
                      <span>Sinkronisasi Otomatis ke Supabase (Skema &amp; Data Realtime)</span>
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Menyinkronkan seluruh perubahan data tabel secara Realtime termasuk pembaruan kolom database sekolah, pengaturan sinkronisasi, dan storage aset sekolah.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(settings?.auto_sync_supabase ?? true)}
                    onChange={(e) =>
                      setSettings((s) => (s ? { ...s, auto_sync_supabase: e.target.checked } : s))
                    }
                    className="w-5 h-5 rounded border-slate-300 text-blue-600 focus:ring-blue-600 mt-1 shrink-0"
                  />
                </div>

                {schemaHealth && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2 flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-400">Kolom Sekolah &amp; Login</span>
                      <span className={schemaHealth.schoolColumnsReady ? 'font-semibold text-emerald-600 dark:text-emerald-400' : 'font-semibold text-amber-600 dark:text-amber-400'}>
                        {schemaHealth.schoolColumnsReady ? 'Siap' : 'Tertunda'}
                      </span>
                    </div>
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2 flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-400">Kolom Auto-Sync</span>
                      <span className={schemaHealth.syncColumnsReady ? 'font-semibold text-emerald-600 dark:text-emerald-400' : 'font-semibold text-amber-600 dark:text-amber-400'}>
                        {schemaHealth.syncColumnsReady ? 'Siap' : 'Tertunda'}
                      </span>
                    </div>
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2 flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-400">Bucket Storage</span>
                      <span className={schemaHealth.storageReady ? 'font-semibold text-emerald-600 dark:text-emerald-400' : 'font-semibold text-amber-600 dark:text-amber-400'}>
                        {schemaHealth.storageReady ? 'Siap' : 'Tertunda'}
                      </span>
                    </div>
                  </div>
                )}

                {schemaHealth && !schemaHealth.allReady && (
                  <div className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 space-y-2">
                    <p className="text-xs text-amber-800 dark:text-amber-300">
                      {supabaseCaps && (supabaseCaps.dbUrlConfigured || (supabaseCaps.accessTokenConfigured && supabaseCaps.projectRefDetected))
                        ? 'Sebagian kolom terbaru belum aktif di cache Supabase. Klik "Sinkronkan Sekarang" di bawah untuk menerapkan otomatis.'
                        : 'Perubahan sekolah tetap tersimpan aman di aplikasi. Agar kolom baru & RPC terpasang otomatis di Supabase, tambahkan SUPABASE_DB_URL atau SUPABASE_ACCESS_TOKEN di panel Secrets AI Studio, atau jalankan SQL migrasi terbaru sekali di SQL Editor Supabase.'}
                    </p>
                    <button
                      type="button"
                      onClick={handleCopyMigrationSql}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-amber-900 dark:text-amber-200 hover:bg-amber-100/60"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Salin SQL Migrasi Terbaru</span>
                    </button>
                  </div>
                )}

                {settings?.last_supabase_sync_at && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Terakhir disinkronkan ke Supabase:{' '}
                    <span className="font-mono font-medium text-slate-700 dark:text-slate-200">
                      {new Date(settings.last_supabase_sync_at).toLocaleString('id-ID')}
                    </span>
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <GitBranch className="w-4 h-4 text-blue-600" />
                      <span>Sinkronisasi Otomatis ke GitHub</span>
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Commit file snapshot konfigurasi &amp; data sekolah ke GitHub setiap ada perubahan.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(settings?.auto_sync_github)}
                    onChange={(e) =>
                      setSettings((s) => (s ? { ...s, auto_sync_github: e.target.checked } : s))
                    }
                    className="w-5 h-5 rounded border-slate-300 text-blue-600 focus:ring-blue-600 mt-1 shrink-0"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Repositori GitHub (<span className="font-mono">owner/repo</span>)
                    </label>
                    <input
                      type="text"
                      value={settings?.github_repo || ''}
                      onChange={(e) =>
                        setSettings((s) => (s ? { ...s, github_repo: e.target.value } : s))
                      }
                      placeholder="Contoh: username/exams-database-backup"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Branch Tujuan
                    </label>
                    <input
                      type="text"
                      value={settings?.github_branch || 'main'}
                      onChange={(e) =>
                        setSettings((s) => (s ? { ...s, github_branch: e.target.value } : s))
                      }
                      placeholder="main"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Path File Snapshot
                    </label>
                    <input
                      type="text"
                      value={settings?.github_sync_path || 'backups/exams-snapshot.json'}
                      onChange={(e) =>
                        setSettings((s) => (s ? { ...s, github_sync_path: e.target.value } : s))
                      }
                      placeholder="backups/exams-snapshot.json"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm font-mono"
                    />
                  </div>
                </div>

                {githubServerConfigured === false && (
                  <p className="text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 rounded-xl px-3 py-2">
                    Secret <code className="font-mono font-semibold">GITHUB_TOKEN</code> belum terpasang di server. Tambahkan <code className="font-mono">GITHUB_TOKEN</code> pada panel Secrets AI Studio atau Supabase Edge Function Secrets agar commit ke GitHub dapat berjalan.
                  </p>
                )}

                {settings?.last_github_sync_at && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Terakhir disinkronkan ke GitHub:{' '}
                    <span className="font-mono font-medium text-slate-700 dark:text-slate-200">
                      {new Date(settings.last_github_sync_at).toLocaleString('id-ID')}
                    </span>{' '}
                    ({settings.last_github_sync_status || 'Berhasil'})
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <button
                type="button"
                disabled={syncingGithub}
                onClick={handleManualSyncNow}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 min-h-[44px]"
              >
                <RefreshCw className={`w-4 h-4 ${syncingGithub ? 'animate-spin' : ''}`} />
                <span>{syncingGithub ? 'Menyinkronkan...' : 'Sinkronkan Sekarang'}</span>
              </button>

              <button
                type="submit"
                className="rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 text-sm font-medium min-h-[44px]"
              >
                Simpan Pengaturan Global
              </button>
            </div>
          </form>
        </div>
      ) : (
        /* DASHBOARD DEVELOPER */
        <div className="space-y-8">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              label="Total Sekolah"
              value={schools.length}
              hint={`${schools.filter((s) => s.status === 'active').length} aktif terdaftar`}
              icon={<Building2 className="w-4 h-4" />}
            />
            <StatCard
              label="Total Guru"
              value={teacherCount}
              hint="Terdaftar lintas sekolah"
              icon={<Users className="w-4 h-4" />}
            />
            <StatCard
              label="Total Siswa"
              value={studentCount}
              hint="Peserta ujian aktif"
              icon={<GraduationCap className="w-4 h-4" />}
            />
            <StatCard
              label="Ujian Aktif"
              value={activeExamCount}
              hint={`${sessions.length} total sesi ujian`}
              icon={<Activity className="w-4 h-4" />}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    Grafik Penggunaan Sesi Ujian (7 Hari Terakhir)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Total sesi ujian dimulai per hari di seluruh sekolah
                  </p>
                </div>
                <span className="text-xs font-mono text-slate-500">v{settings?.app_version}</span>
              </div>

              <div className="h-48 flex items-end gap-3 pt-4">
                {usageSeries.map((day) => {
                  const pct = Math.max(8, Math.round((day.sesi / maxBar) * 100));
                  return (
                    <div key={day.label} className="flex-1 flex flex-col items-center gap-2">
                      <span className="text-xs font-mono text-slate-600 dark:text-slate-400 tabular-nums">
                        {day.sesi}
                      </span>
                      <div className="w-full h-32 bg-slate-100 dark:bg-slate-800 rounded-lg flex items-end overflow-hidden">
                        <div
                          className="w-full bg-blue-600 dark:bg-blue-500 rounded-t-lg transition-all duration-300"
                          style={{ height: `${pct}%` }}
                        />
                      </div>
                      <span className="text-xs text-slate-500 dark:text-slate-400">{day.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Aktivitas Terbaru</h2>
                <button
                  type="button"
                  onClick={() => onNavigate('/developer/log')}
                  className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  Lihat Semua
                </button>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {logs.slice(0, 5).map((log) => (
                  <div key={log.id} className="py-3 first:pt-0 last:pb-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{log.action}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {log.actor_name} · {new Date(log.created_at).toLocaleString('id-ID')}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Tambah / Edit Sekolah */}
      <Modal
        open={schoolModalOpen}
        onClose={() => setSchoolModalOpen(false)}
        title={editingSchool ? 'Edit Sekolah' : 'Tambah Sekolah Baru'}
      >
        <form onSubmit={handleSaveSchool} className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1">Nama Sekolah</label>
            <input
              type="text"
              required
              value={schoolForm.name}
              onChange={(e) => setSchoolForm((f) => ({ ...f, name: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Kode Sekolah</label>
              <input
                type="text"
                required
                value={schoolForm.code}
                onChange={(e) => setSchoolForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                placeholder="SMAN1"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm font-mono uppercase"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Maks. Siswa</label>
              <input
                type="number"
                required
                value={schoolForm.max_students}
                onChange={(e) => setSchoolForm((f) => ({ ...f, max_students: Number(e.target.value) }))}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Alamat</label>
            <input
              type="text"
              value={schoolForm.address}
              onChange={(e) => setSchoolForm((f) => ({ ...f, address: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Masa Aktif Hingga</label>
              <input
                type="date"
                required
                value={schoolForm.subscription_expires_at}
                onChange={(e) => setSchoolForm((f) => ({ ...f, subscription_expires_at: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Status</label>
              <select
                value={schoolForm.status}
                onChange={(e) => setSchoolForm((f) => ({ ...f, status: e.target.value as SchoolStatus }))}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
              >
                <option value="active">Aktif</option>
                <option value="inactive">Nonaktif</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSchoolModalOpen(false)}
              className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-medium"
            >
              Batal
            </button>
            <button
              type="submit"
              className="rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 text-sm font-medium"
            >
              Simpan
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Buat Admin Sekolah */}
      <Modal
        open={adminModalOpen}
        onClose={() => setAdminModalOpen(false)}
        title="Buat Akun Admin Sekolah"
      >
        <form onSubmit={handleCreateAdmin} className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1">Sekolah</label>
            <select
              required
              value={adminForm.school_id}
              onChange={(e) => setAdminForm((f) => ({ ...f, school_id: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
            >
              {schools.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.code})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Nama Lengkap</label>
            <input
              type="text"
              required
              value={adminForm.full_name}
              onChange={(e) => setAdminForm((f) => ({ ...f, full_name: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Email</label>
            <input
              type="email"
              required
              value={adminForm.email}
              onChange={(e) => setAdminForm((f) => ({ ...f, email: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Kata Sandi Awal</label>
            <input
              type="password"
              required
              minLength={6}
              value={adminForm.password}
              onChange={(e) => setAdminForm((f) => ({ ...f, password: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAdminModalOpen(false)}
              className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-medium"
            >
              Batal
            </button>
            <button type="submit" className="rounded-xl bg-blue-600 text-white px-4 py-2 text-sm font-medium">
              Buat Akun
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Reset Password */}
      <Modal
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        title="Reset Kata Sandi"
        subtitle={resetTarget?.full_name}
      >
        <form onSubmit={handleResetPass} className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1">Kata Sandi Baru</label>
            <input
              type="password"
              required
              minLength={6}
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              placeholder="Minimal 6 karakter"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setResetTarget(null)}
              className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-medium"
            >
              Batal
            </button>
            <button type="submit" className="rounded-xl bg-blue-600 text-white px-4 py-2 text-sm font-medium">
              Reset Sekarang
            </button>
          </div>
        </form>
      </Modal>

      <SchoolLoginStudioModal
        open={studioOpen}
        school={controlledSchool}
        onClose={() => setStudioOpen(false)}
        onSaveBlob={handleSaveStudioBanner}
      />
    </AppShell>
  );
};
