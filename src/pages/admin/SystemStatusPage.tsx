import React, { useEffect, useState, useCallback } from 'react';
import { Database, ShieldCheck, AlertTriangle, RefreshCw, CheckCircle2, FileText, Server } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';

interface MigrationRecord {
  version: string;
  filename: string;
  checksum: string;
  applied_at: string;
}

interface StatusData {
  ok: boolean;
  dbConnected: boolean;
  supabaseUrlConfigured: boolean;
  migrations: MigrationRecord[];
  lastError: string | null;
  serverTime: string;
}

export const SystemStatusPage: React.FC<{ onNavigate: (path: string) => void }> = () => {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<StatusData | null>(null);
  const [syncing, setSyncing] = useState(false);

  const fetchStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/migration-status');
      const data = (await res.json()) as StatusData;
      setStatus(data);
    } catch (err) {
      showToast(`Gagal memuat status sistem: ${(err as Error).message}`, 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    fetchStatus();
  }, [fetchStatus]);

  const handleRunMigrations = async () => {
    setSyncing(true);
    try {
      const res = await fetch('/api/run-migrations', { method: 'POST' });
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Gagal menjalankan migrasi.');
      }
      showToast('Migrasi database berhasil dijalankan.', 'success');
      await fetchStatus();
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setSyncing(false);
    }
  };

  if (loading && !status) {
    return (
      <div className="p-8 text-center text-slate-500">
        <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-blue-600" />
        <p className="text-sm">Memeriksa status sistem &amp; migrasi database...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-6xl mx-auto p-4 sm:p-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Server className="w-5 h-5 text-blue-600" />
            <span>Status Sistem &amp; Migrasi Database</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Monitoring koneksi PostgreSQL Supabase, riwayat migrasi terstruktur, dan pemeriksaan kesehatan server.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={fetchStatus}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Perbarui Status</span>
          </button>
          {profile?.role === 'developer' && (
            <button
              type="button"
              disabled={syncing}
              onClick={handleRunMigrations}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 text-xs font-medium disabled:opacity-60"
            >
              <Database className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Menjalankan...' : 'Jalankan Migrasi'}</span>
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500 font-medium">Koneksi Database (pg)</p>
          <div className="flex items-center gap-2 mt-2">
            {status?.dbConnected ? (
              <>
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                <span className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">Terhubung (Active)</span>
              </>
            ) : (
              <>
                <AlertTriangle className="w-5 h-5 text-amber-600" />
                <span className="text-sm font-semibold text-amber-700 dark:text-amber-400">Sandbox / Belum Terhubung</span>
              </>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500 font-medium">Total Migrasi Diterapkan</p>
          <div className="flex items-center gap-2 mt-2">
            <ShieldCheck className="w-5 h-5 text-blue-600" />
            <span className="text-lg font-bold font-mono text-slate-900 dark:text-slate-100">
              {status?.migrations?.length || 0} File
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500 font-medium">Status Diagnostik</p>
          <div className="flex items-center gap-2 mt-2">
            {status?.lastError ? (
              <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">Kendala Terdeteksi</span>
            ) : (
              <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">Normal / Siap Digunakan</span>
            )}
          </div>
        </div>
      </div>

      {status?.lastError && (
        <div className="rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/50 dark:bg-rose-950/20 p-5 space-y-3">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-xs font-bold uppercase tracking-wider text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Pemberitahuan Sistem &amp; Koneksi Database</span>
              </h3>
              <p className="text-xs font-mono text-rose-800 dark:text-rose-200 break-all leading-relaxed">
                {status.lastError}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(status.lastError || '');
                showToast('Detail pesan error disalin ke clipboard.', 'success');
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-slate-800 shrink-0"
            >
              <span>Salin Error</span>
            </button>
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
            Aplikasi tetap dapat digunakan dengan aman menggunakan penyimpanan lokal/sandbox. Jika ingin menyinkronkan migrasi otomatis ke Supabase, pastikan SUPABASE_DB_URL menggunakan connection pooler Supabase (port 6543) dan password yang valid.
          </p>
        </div>
      )}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <FileText className="w-4 h-4 text-blue-600" />
          <span>Daftar Migrasi Terdokumentasi (`app_private.schema_migrations`)</span>
        </h2>

        {(!status?.migrations || status.migrations.length === 0) ? (
          <p className="text-xs text-slate-500 py-4 text-center">Belum ada catatan migrasi di database.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Versi</th>
                  <th className="py-3 px-4">Nama File</th>
                  <th className="py-3 px-4 font-mono">Checksum SHA-256</th>
                  <th className="py-3 px-4 text-right">Waktu Diterapkan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {status.migrations.map((m) => (
                  <tr key={m.version} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="py-3.5 px-4 font-mono text-xs font-semibold">{m.version}</td>
                    <td className="py-3.5 px-4 font-medium">{m.filename}</td>
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-500 truncate max-w-xs">{m.checksum}</td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums">
                      {new Date(m.applied_at).toLocaleString('id-ID')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
