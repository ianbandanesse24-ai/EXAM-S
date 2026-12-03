import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  Calendar,
  Clock,
  KeyRound,
  LayoutDashboard,
  Play,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { AppShell, type NavItem } from '../../components/AppShell';
import { EmptyState, Modal, StatCard, StatusLabel, TableSkeleton } from '../../components/UI';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { dataService } from '../../lib/dataService';
import type { Answer, Exam, ExamSession, StudentQuestion, Subject } from '../../types/database';
import { ExamRunner } from './ExamRunner';

const NAV_ITEMS: NavItem[] = [
  { id: 'dash', label: 'Dashboard', path: '/siswa/dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
  { id: 'enter', label: 'Masuk Ujian', path: '/siswa/masuk-ujian', icon: <KeyRound className="w-4 h-4" /> },
  { id: 'history', label: 'Riwayat Nilai', path: '/siswa/riwayat', icon: <Award className="w-4 h-4" /> },
];

export const StudentPortal: React.FC<{
  currentPath: string;
  onNavigate: (path: string) => void;
}> = ({ currentPath, onNavigate }) => {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const studentId = profile?.id || '';
  const schoolId = profile?.school_id || '';

  const [loading, setLoading] = useState(true);
  const [exams, setExams] = useState<Exam[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [sessions, setSessions] = useState<ExamSession[]>([]);
  const [serverNowMs, setServerNowMs] = useState<number>(Date.now());

  // Token Modal
  const [tokenModalExam, setTokenModalExam] = useState<Exam | null>(null);
  const [tokenInput, setTokenInput] = useState('');
  const [starting, setStarting] = useState(false);

  // Active Exam Runner state
  const [activeExamState, setActiveExamState] = useState<{
    session: ExamSession;
    exam: Exam;
    questions: StudentQuestion[];
    answers: Answer[];
  } | null>(null);

  // Result Modal after submit
  const [finishedResult, setFinishedResult] = useState<{
    open: boolean;
    showScore: boolean;
    totalScore: number | null;
  }>({ open: false, showScore: false, totalScore: null });

  // Android Pinning Guide Modal
  const [pinGuideOpen, setPinGuideOpen] = useState(false);

  const loadData = useCallback(async () => {
    if (!studentId || !schoolId) return;
    setLoading(true);
    try {
      const d = await dataService.getStudentDashboardData(studentId, schoolId);
      setExams(d.exams);
      setSubjects(d.subjects);
      setSessions(d.sessions);
      setServerNowMs(new Date(d.serverTime).getTime());
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [studentId, schoolId, showToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const { todayExams, upcomingExams } = useMemo(() => {
    const today: Exam[] = [];
    const upcoming: Exam[] = [];
    exams.forEach((ex) => {
      const start = new Date(ex.start_time).getTime();
      const end = new Date(ex.end_time).getTime();
      if (serverNowMs >= start && serverNowMs <= end) {
        today.push(ex);
      } else if (serverNowMs < start) {
        upcoming.push(ex);
      }
    });
    return { todayExams: today, upcomingExams: upcoming };
  }, [exams, serverNowMs]);

  const completedSessions = useMemo(
    () => sessions.filter((s) => s.status === 'completed'),
    [sessions]
  );

  const handleStartExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenModalExam) return;
    setStarting(true);
    try {
      const res = await dataService.startExamWithToken(tokenModalExam.id, tokenInput, studentId);
      setTokenModalExam(null);
      setTokenInput('');
      setActiveExamState({
        session: res.session,
        exam: res.exam,
        questions: res.questions,
        answers: res.answers,
      });
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setStarting(false);
    }
  };

  // Jika sedang mengerjakan ujian, tampilkan ExamRunner layar penuh tanpa sidebar/bottom nav
  if (activeExamState) {
    return (
      <ExamRunner
        initialSession={activeExamState.session}
        exam={activeExamState.exam}
        questions={activeExamState.questions}
        initialAnswers={activeExamState.answers}
        onFinished={(result) => {
          setActiveExamState(null);
          setFinishedResult({ open: true, ...result });
          loadData();
        }}
        onExit={() => {
          setActiveExamState(null);
          loadData();
        }}
      />
    );
  }

  const pageTitle = NAV_ITEMS.find((n) => currentPath.startsWith(n.path))?.label || 'Dashboard Siswa';

  return (
    <AppShell navItems={NAV_ITEMS} currentPath={currentPath} onNavigate={onNavigate} pageTitle={pageTitle}>
      {loading ? (
        <TableSkeleton rows={4} />
      ) : currentPath.startsWith('/siswa/masuk-ujian') ? (
        <div className="max-w-lg mx-auto space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 flex items-center justify-center">
                <KeyRound className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold">Masuk Ruang Ujian dengan Token</h2>
                <p className="text-xs text-slate-500">Pilih ujian aktif lalu masukkan 6 digit token dari guru.</p>
              </div>
            </div>

            {todayExams.length === 0 ? (
              <p className="text-sm text-slate-500 py-4">Tidak ada ujian yang sedang berlangsung saat ini.</p>
            ) : (
              <div className="space-y-3">
                {todayExams.map((ex) => {
                  const sess = sessions.find((s) => s.exam_id === ex.id);
                  const subj = subjects.find((s) => s.id === ex.subject_id);
                  const isDone = sess?.status === 'completed';
                  return (
                    <div
                      key={ex.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs text-blue-600 dark:text-blue-400 font-medium">{subj?.name}</p>
                        <p className="font-semibold text-sm truncate">{ex.title}</p>
                        <p className="text-xs text-slate-500 mt-0.5">{ex.duration_minutes} menit</p>
                      </div>
                      {isDone ? (
                        <StatusLabel tone="success" label="Selesai" />
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setTokenModalExam(ex);
                            setTokenInput('');
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 text-xs font-semibold shrink-0 min-h-[40px]"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>{sess ? 'Lanjutkan' : 'Kerjakan'}</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              onClick={() => setPinGuideOpen(true)}
              className="w-full flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Smartphone className="w-4 h-4" /> Panduan Anti-Nyontek &amp; Screen Pinning Android
            </button>
          </div>
        </div>
      ) : currentPath.startsWith('/siswa/riwayat') ? (
        <div className="space-y-4">
          {completedSessions.length === 0 ? (
            <EmptyState
              icon={<Award className="w-6 h-6" />}
              title="Belum ada riwayat nilai"
              description="Nilai ujian yang Anda selesaikan akan tampil di sini jika diizinkan oleh guru pengampu."
            />
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">Ujian</th>
                    <th className="py-3 px-4">Tanggal Selesai</th>
                    <th className="py-3 px-4 text-right">Pelanggaran</th>
                    <th className="py-3 px-4 text-right">Nilai</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {completedSessions.map((sess) => {
                    const ex = exams.find((e) => e.id === sess.exam_id);
                    return (
                      <tr key={sess.id}>
                        <td className="py-3 px-4 font-medium">{ex?.title || 'Ujian'}</td>
                        <td className="py-3 px-4 text-xs font-mono">
                          {sess.finished_at ? new Date(sess.finished_at).toLocaleString('id-ID') : '-'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs">{sess.violation_count}</td>
                        <td className="py-3 px-4 text-right font-mono font-bold">
                          {ex?.show_score_to_student ? sess.total_score : 'Menunggu Rilis Guru'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        /* DASHBOARD SISWA */
        <div className="space-y-8">
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
            <StatCard
              label="Ujian Hari Ini"
              value={todayExams.length}
              hint="Siap dikerjakan dengan token ujian"
              icon={<Play className="w-4 h-4" />}
            />
            <StatCard
              label="Ujian Mendatang"
              value={upcomingExams.length}
              hint="Terjadwal di kalender berikutnya"
              icon={<Calendar className="w-4 h-4" />}
            />
            <StatCard
              label="Ujian Selesai"
              value={completedSessions.length}
              hint="Tersimpan di riwayat nilai"
              icon={<Award className="w-4 h-4" />}
            />
          </div>

          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Ujian Berlangsung Hari Ini</h2>
              <button
                type="button"
                onClick={() => setPinGuideOpen(true)}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
              >
                <ShieldCheck className="w-3.5 h-3.5" /> Aturan Ujian
              </button>
            </div>

            {todayExams.length === 0 ? (
              <EmptyState
                icon={<Clock className="w-6 h-6" />}
                title="Tidak ada ujian aktif hari ini"
                description="Periksa jadwal ujian mendatang di bawah ini atau hubungi guru mata pelajaran."
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {todayExams.map((ex) => {
                  const subj = subjects.find((s) => s.id === ex.subject_id);
                  const sess = sessions.find((s) => s.exam_id === ex.id);
                  const isCompleted = sess?.status === 'completed';

                  return (
                    <div
                      key={ex.id}
                      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4"
                    >
                      <div>
                        <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
                          {subj?.name || '-'} · {ex.duration_minutes} menit
                        </p>
                        <h3 className="mt-1 font-semibold text-base">{ex.title}</h3>
                        <p className="mt-1 text-xs text-slate-500">
                          Batas akhir: {new Date(ex.end_time).toLocaleString('id-ID')}
                        </p>
                      </div>
                      <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
                        {isCompleted ? (
                          <StatusLabel
                            tone="success"
                            label={ex.show_score_to_student ? `Selesai · Nilai ${sess.total_score}` : 'Selesai Dikumpulkan'}
                          />
                        ) : (
                          <>
                            <span className="text-xs text-slate-500">
                              Maks. pelanggaran: {ex.max_violations}x
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setTokenModalExam(ex);
                                setTokenInput('');
                              }}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 text-xs font-semibold min-h-[44px]"
                            >
                              <Play className="w-3.5 h-3.5" />
                              <span>{sess ? 'Lanjutkan Ujian' : 'Mulai Ujian'}</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="space-y-3">
            <h2 className="text-base font-semibold">Ujian Mendatang</h2>
            {upcomingExams.length === 0 ? (
              <p className="text-sm text-slate-500">Belum ada jadwal ujian mendatang.</p>
            ) : (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
                {upcomingExams.map((ex) => (
                  <div key={ex.id} className="p-4 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-medium">{ex.title}</p>
                      <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5" />
                        Mulai: {new Date(ex.start_time).toLocaleString('id-ID')} · {ex.duration_minutes} menit
                      </p>
                    </div>
                    <StatusLabel tone="neutral" label="Terjadwal" />
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Modal Input Token Ujian */}
      <Modal
        open={Boolean(tokenModalExam)}
        onClose={() => setTokenModalExam(null)}
        title="Masukkan Token Ujian"
        subtitle={tokenModalExam?.title}
      >
        <form onSubmit={handleStartExam} className="space-y-4">
          <div className="rounded-xl bg-blue-50 dark:bg-blue-950/50 p-3.5 text-xs text-blue-800 dark:text-blue-200 space-y-1">
            <p className="font-semibold">Persiapan Anti-Nyontek:</p>
            <p>• Halaman akan masuk ke mode layar penuh otomatis.</p>
            <p>• Pindah tab, split-screen, atau keluar fullscreen dicatat sebagai pelanggaran.</p>
            <p>• Jawaban tersimpan otomatis walau koneksi sempat terputus.</p>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1.5">Token Ujian (dari Guru)</label>
            <input
              type="text"
              required
              autoFocus
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value.toUpperCase())}
              placeholder="Contoh: MTK202"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-4 py-3 text-center text-lg font-mono tracking-widest uppercase focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setTokenModalExam(null)}
              className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-sm"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={starting}
              className="rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 text-sm font-semibold"
            >
              {starting ? 'Memvalidasi...' : 'Mulai Kerjakan'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Hasil Selesai Ujian */}
      <Modal
        open={finishedResult.open}
        onClose={() => setFinishedResult((r) => ({ ...r, open: false }))}
        title="Ujian Berhasil Dikumpulkan"
      >
        <div className="text-center space-y-4 py-2">
          {finishedResult.showScore ? (
            <>
              <p className="text-xs text-slate-500">Nilai Sementara (Soal Objektif)</p>
              <p className="text-4xl font-bold font-mono text-blue-600 dark:text-blue-400">
                {finishedResult.totalScore ?? 0}
              </p>
              <p className="text-xs text-slate-500">
                Jika terdapat soal esai, nilai akhir akan diperbarui setelah dikoreksi guru.
              </p>
            </>
          ) : (
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Jawaban Anda telah tersimpan aman di server. Guru pengampu akan merilis nilai sesuai jadwal sekolah.
            </p>
          )}
          <button
            type="button"
            onClick={() => setFinishedResult((r) => ({ ...r, open: false }))}
            className="w-full rounded-xl bg-blue-600 text-white py-2.5 text-sm font-semibold"
          >
            Kembali ke Dashboard
          </button>
        </div>
      </Modal>

      {/* Modal Panduan Screen Pinning Android */}
      <Modal
        open={pinGuideOpen}
        onClose={() => setPinGuideOpen(false)}
        title="Panduan Mode Aman & Screen Pinning Android"
      >
        <ol className="space-y-2.5 text-sm text-slate-600 dark:text-slate-300 list-decimal pl-5">
          <li>Buka <strong>Pengaturan → Keamanan → Sematkan Aplikasi (App Pinning)</strong> dan aktifkan fitur tersebut.</li>
          <li>Pasang [EXAM&apos;S] sebagai aplikasi melalui tombol <strong>Install Aplikasi</strong> (PWA) atau APK Capacitor.</li>
          <li>Buka tampilan <strong>Recent Apps</strong>, ketuk ikon [EXAM&apos;S] di bagian atas kartu aplikasi, lalu pilih <strong>Sematkan (Pin)</strong>.</li>
          <li>Pada versi APK Capacitor, sistem juga mengaktifkan <strong>FLAG_SECURE</strong> untuk memblokir screenshot dan screen recording otomatis.</li>
        </ol>
        <button
          type="button"
          onClick={() => setPinGuideOpen(false)}
          className="mt-5 w-full rounded-xl bg-blue-600 text-white py-2.5 text-sm font-semibold"
        >
          Mengerti
        </button>
      </Modal>
    </AppShell>
  );
};
