import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flag,
  Lock,
  Maximize2,
  Send,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { disableAndroidExamProtection, enableAndroidExamProtection, isAndroidBrowser } from '../../lib/capacitorAntiCheat';
import { dataService } from '../../lib/dataService';
import type { Answer, Exam, ExamSession, StudentQuestion, ViolationType } from '../../types/database';
import { QuestionImage } from '../../components/QuestionImage';
import { Modal } from '../../components/UI';

interface ExamRunnerProps {
  initialSession: ExamSession;
  exam: Exam;
  questions: StudentQuestion[];
  initialAnswers: Answer[];
  onFinished: (result: { showScore: boolean; totalScore: number | null }) => void;
  onExit: () => void;
}

interface PendingSyncItem {
  questionId: string;
  answerPayload: unknown;
  isFlagged: boolean;
}

export const ExamRunner: React.FC<ExamRunnerProps> = ({
  initialSession,
  exam,
  questions,
  initialAnswers,
  onFinished,
  onExit,
}) => {
  const { profile, school } = useAuth();
  const { showToast } = useToast();
  const isOnline = useOnlineStatus();

  const [session, setSession] = useState<ExamSession>(initialSession);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(initialSession.remaining_seconds);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answerMap, setAnswerMap] = useState<Record<string, { payload: unknown; flagged: boolean }>>(() => {
    const map: Record<string, { payload: unknown; flagged: boolean }> = {};
    initialAnswers.forEach((a) => {
      map[a.question_id] = { payload: a.answer_payload, flagged: a.is_flagged };
    });
    return map;
  });

  // Antrean sinkronisasi offline di localStorage
  const queueKey = `exams_offline_queue_${initialSession.id}`;
  const [pendingCount, setPendingCount] = useState<number>(0);
  const [isSyncing, setIsSyncing] = useState(false);

  // Status anti-nyontek
  const [isPausedFullscreen, setIsPausedFullscreen] = useState(false);
  const [warningModal, setWarningModal] = useState<{ open: boolean; title: string; message: string }>({
    open: false,
    title: '',
    message: '',
  });
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const lastViolationAtRef = useRef<number>(0);
  const hasEnteredFullscreenRef = useRef<boolean>(false);

  // Urutkan soal & opsi sesuai pengacakan sesi
  const orderedQuestions = useMemo(() => {
    const order = session.question_order;
    const byId = new Map(questions.map((q) => [q.id, q]));
    const sorted =
      Array.isArray(order) && order.length > 0
        ? order.map((id) => byId.get(id)).filter((q): q is StudentQuestion => Boolean(q))
        : questions;

    return sorted.map((q) => {
      const optOrder = session.option_orders?.[q.id];
      if (!Array.isArray(optOrder) || optOrder.length === 0) return q;
      const optMap = new Map(q.options.map((o) => [o.id, o]));
      const reordered = optOrder.map((oid) => optMap.get(oid)).filter((o): o is NonNullable<typeof o> => Boolean(o));
      return { ...q, options: reordered.length > 0 ? reordered : q.options };
    });
  }, [questions, session.question_order, session.option_orders]);

  const currentQuestion = orderedQuestions[currentIndex];

  // Sinkronkan antrean offline saat koneksi kembali pulih
  const flushOfflineQueue = useCallback(async () => {
    if (!navigator.onLine) return;
    try {
      const raw = localStorage.getItem(queueKey);
      if (!raw) {
        setPendingCount(0);
        return;
      }
      const items = JSON.parse(raw) as Record<string, PendingSyncItem>;
      const entries = Object.values(items);
      if (entries.length === 0) {
        setPendingCount(0);
        return;
      }

      setIsSyncing(true);
      for (const item of entries) {
        await dataService.saveStudentAnswer(session.id, item.questionId, item.answerPayload, item.isFlagged);
      }
      localStorage.removeItem(queueKey);
      setPendingCount(0);
      showToast('Semua jawaban offline berhasil disinkronkan ke server.', 'success');
    } catch {
      // Tetap simpan di antrean jika masih gagal
    } finally {
      setIsSyncing(false);
    }
  }, [queueKey, session.id, showToast]);

  useEffect(() => {
    if (isOnline) {
      flushOfflineQueue();
    }
  }, [isOnline, flushOfflineQueue]);

  // Aktifkan proteksi Android (FLAG_SECURE & WakeLock) dan minta Fullscreen saat masuk ujian
  useEffect(() => {
    enableAndroidExamProtection();
    const enterFs = async () => {
      try {
        if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
          await document.documentElement.requestFullscreen();
          hasEnteredFullscreenRef.current = true;
        }
      } catch {
        // Beberapa browser seluler membatasi requestFullscreen otomatis tanpa gestur langsung
      }
    };
    enterFs();

    return () => {
      disableAndroidExamProtection();
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => undefined);
      }
    };
  }, []);

  // Catat pelanggaran dengan cooldown 1.5 detik agar tidak ganda untuk satu aksi
  const triggerViolation = useCallback(
    async (type: ViolationType, detail: string) => {
      if (session.is_locked || session.status === 'completed' || submitting) return;
      const now = Date.now();
      if (now - lastViolationAtRef.current < 1500) return;
      lastViolationAtRef.current = now;

      try {
        const res = await dataService.recordViolation({
          sessionId: session.id,
          examId: exam.id,
          studentId: profile!.id,
          schoolId: exam.school_id,
          type,
          detail,
        });

        setSession((prev) => ({
          ...prev,
          violation_count: res.violationCount,
          is_locked: res.isLocked,
          status: res.isLocked ? 'locked' : prev.status,
        }));

        if (res.isLocked) {
          showToast('Batas pelanggaran terlampaui. Ujian dikunci otomatis.', 'error');
        } else if (res.violationCount === 1) {
          setWarningModal({
            open: true,
            title: 'Peringatan Pelanggaran Pertama',
            message: `${detail}. Tetap berada di layar penuh ujian. Jika melebihi ${exam.max_violations} pelanggaran, ujian akan terkunci otomatis.`,
          });
        } else {
          showToast(
            `Pelanggaran tercatat (${res.violationCount}/${exam.max_violations}): ${detail}`,
            'warning'
          );
        }
      } catch {
        // Abaikan jika offline saat pelanggaran
      }
    },
    [session.is_locked, session.status, session.id, submitting, exam.id, exam.school_id, exam.max_violations, profile, showToast]
  );

  // Listener Anti-Nyontek (Fullscreen exit, Visibility change, Window blur, Copy/Paste/Shortcut/ContextMenu)
  useEffect(() => {
    const onFullscreenChange = () => {
      if (!document.fullscreenElement && hasEnteredFullscreenRef.current && !session.is_locked && session.status === 'in_progress') {
        setIsPausedFullscreen(true);
        triggerViolation('exit_fullscreen', 'Siswa keluar dari mode layar penuh');
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden && !session.is_locked && session.status === 'in_progress') {
        triggerViolation('tab_switch', 'Siswa berpindah tab atau meminimalkan aplikasi');
      }
    };

    const onWindowBlur = () => {
      if (!session.is_locked && session.status === 'in_progress') {
        triggerViolation('window_blur', 'Jendela ujian kehilangan fokus (pindah aplikasi/split screen)');
      }
    };

    const onBlockedClipboard = (e: ClipboardEvent) => {
      e.preventDefault();
      triggerViolation('copy_attempt', `Percobaan ${e.type} diblokir`);
    };

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const ctrl = e.ctrlKey || e.metaKey;
      const blockedCtrl = ctrl && ['c', 'v', 'x', 'p', 'u', 's', 'a'].includes(key);
      const blockedDevTools = e.key === 'F12' || (ctrl && e.shiftKey && ['i', 'j', 'c'].includes(key));
      const blockedPrintScreen = e.key === 'PrintScreen';

      if (blockedCtrl || blockedDevTools || blockedPrintScreen) {
        e.preventDefault();
        e.stopPropagation();
        triggerViolation('shortcut_blocked', `Shortcut terlarang (${e.key}) diblokir`);
      }
    };

    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onWindowBlur);
    document.addEventListener('copy', onBlockedClipboard);
    document.addEventListener('paste', onBlockedClipboard);
    document.addEventListener('cut', onBlockedClipboard);
    document.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('keydown', onKeyDown, true);

    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onWindowBlur);
      document.removeEventListener('copy', onBlockedClipboard);
      document.removeEventListener('paste', onBlockedClipboard);
      document.removeEventListener('cut', onBlockedClipboard);
      document.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [session.is_locked, session.status, triggerViolation]);

  // Timer mundur (dijeda jika terkunci atau keluar fullscreen; tetap berjalan normal jika offline tanpa mereset waktu)
  useEffect(() => {
    if (session.is_locked || isPausedFullscreen || session.status !== 'in_progress') return;
    const timer = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [session.is_locked, isPausedFullscreen, session.status]);

  // Auto-submit ketika waktu habis
  const handleFinalSubmit = useCallback(async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await flushOfflineQueue();
      const result = await dataService.submitExamSession(session.id, false);
      onFinished(result);
    } catch (err) {
      showToast((err as Error).message, 'error');
      setSubmitting(false);
    }
  }, [submitting, flushOfflineQueue, session.id, onFinished, showToast]);

  useEffect(() => {
    if (remainingSeconds === 0 && session.status === 'in_progress' && !session.is_locked) {
      showToast('Waktu ujian telah habis. Jawaban dikirim otomatis.', 'info');
      handleFinalSubmit();
    }
  }, [remainingSeconds, session.status, session.is_locked, handleFinalSubmit, showToast]);

  // Heartbeat sinkronisasi sisa waktu & pengecekan status unlock/tambahan waktu dari guru
  useEffect(() => {
    const hb = window.setInterval(async () => {
      try {
        if (session.is_locked) {
          const refreshed = await dataService.refreshStudentSessionStatus(session.id);
          if (refreshed) {
            if (!refreshed.is_locked && refreshed.status === 'in_progress') {
              setSession(refreshed);
              setRemainingSeconds(refreshed.remaining_seconds);
              showToast('Kunci ujian telah dibuka oleh Guru Pengawas.', 'success');
            } else if (refreshed.status === 'completed') {
              onFinished({ showScore: exam.show_score_to_student, totalScore: refreshed.total_score });
            }
          }
        } else if (navigator.onLine) {
          const updated = await dataService.updateSessionHeartbeat(session.id, remainingSeconds);
          if (updated) {
            if (updated.extra_minutes > session.extra_minutes) {
              setRemainingSeconds(updated.remaining_seconds);
              setSession(updated);
              showToast('Guru memberikan tambahan waktu ujian.', 'info');
            }
            if (updated.status === 'completed') {
              onFinished({ showScore: exam.show_score_to_student, totalScore: updated.total_score });
            }
          }
        }
      } catch {
        // Abaikan error heartbeat saat offline
      }
    }, 5000);
    return () => window.clearInterval(hb);
  }, [session, remainingSeconds, exam.show_score_to_student, onFinished, showToast]);

  const handleAnswerChange = async (questionId: string, payload: unknown, flagged?: boolean) => {
    const prev = answerMap[questionId] || { payload: null, flagged: false };
    const nextFlag = flagged !== undefined ? flagged : prev.flagged;
    const nextPayload = payload !== undefined ? payload : prev.payload;

    setAnswerMap((m) => ({ ...m, [questionId]: { payload: nextPayload, flagged: nextFlag } }));

    // Simpan ke antrean lokal terlebih dahulu
    try {
      const raw = localStorage.getItem(queueKey);
      const qObj = raw ? (JSON.parse(raw) as Record<string, PendingSyncItem>) : {};
      qObj[questionId] = { questionId, answerPayload: nextPayload, isFlagged: nextFlag };
      localStorage.setItem(queueKey, JSON.stringify(qObj));
      setPendingCount(Object.keys(qObj).length);
    } catch {
      // ignore
    }

    if (navigator.onLine) {
      try {
        await dataService.saveStudentAnswer(session.id, questionId, nextPayload, nextFlag);
        const raw = localStorage.getItem(queueKey);
        if (raw) {
          const qObj = JSON.parse(raw) as Record<string, PendingSyncItem>;
          delete qObj[questionId];
          localStorage.setItem(queueKey, JSON.stringify(qObj));
          setPendingCount(Object.keys(qObj).length);
        }
      } catch {
        // Akan disinkronkan ulang saat online
      }
    }
  };

  const handleResumeFullscreen = async () => {
    try {
      if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
        hasEnteredFullscreenRef.current = true;
      }
    } catch {
      // Abaikan jika browser seluler menolak
    }
    setIsPausedFullscreen(false);
  };

  const formatTime = (sec: number) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  };

  const answeredCount = orderedQuestions.filter((q) => {
    const p = answerMap[q.id]?.payload;
    if (Array.isArray(p)) return p.length > 0;
    return p !== null && p !== undefined && String(p).trim() !== '';
  }).length;

  // Layar Terkunci akibat melebihi batas pelanggaran
  if (session.is_locked || session.status === 'locked') {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-rose-200 dark:border-rose-900 bg-white dark:bg-slate-900 p-8 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 flex items-center justify-center mx-auto">
            <Lock className="w-7 h-7" />
          </div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Ujian Terkunci Otomatis</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Jumlah pelanggaran Anda ({session.violation_count}) telah melebihi batas maksimal ({exam.max_violations}).
            Halaman ini akan terbuka otomatis setelah Guru Pengawas membuka kunci sesi Anda.
          </p>
          <p className="text-xs font-mono text-slate-500">
            {profile?.full_name} · NIS {profile?.identifier}
          </p>
          <button
            type="button"
            onClick={onExit}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 py-2.5 text-sm font-medium"
          >
            Kembali ke Dashboard
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 exam-protected relative select-none">
      {/* Watermark Samar Nama + NIS Siswa (Fitur Anti-Screenshot) */}
      {school?.enable_watermark !== false && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-10 overflow-hidden opacity-[0.045] dark:opacity-[0.06]"
        >
          <div className="grid grid-cols-3 gap-16 -rotate-12 scale-125 py-12">
            {Array.from({ length: 18 }).map((_, i) => (
              <p key={i} className="text-sm font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap text-center">
                {profile?.full_name} · {profile?.identifier}
              </p>
            ))}
          </div>
        </div>
      )}

      {/* Overlay Jeda Keluar Fullscreen */}
      {isPausedFullscreen && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-7 text-center space-y-4">
            <div className="w-12 h-12 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 flex items-center justify-center mx-auto">
              <Maximize2 className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-bold">Ujian Dijeda — Mode Layar Penuh Wajib</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Anda keluar dari mode layar penuh. Kejadian ini tercatat sebagai pelanggaran ({session.violation_count}/{exam.max_violations}).
            </p>
            <button
              type="button"
              onClick={handleResumeFullscreen}
              className="w-full rounded-xl bg-blue-600 hover:bg-blue-700 text-white py-3 text-sm font-semibold"
            >
              Kembali ke Layar Penuh &amp; Lanjutkan
            </button>
          </div>
        </div>
      )}

      {/* Sticky Exam Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-blue-600 dark:text-blue-400 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{exam.title}</span>
          </p>
          <p className="text-[11px] text-slate-500 truncate">
            {profile?.full_name} · NIS {profile?.identifier} · Pelanggaran {session.violation_count}/{exam.max_violations}
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {!isOnline ? (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 px-2.5 py-1 text-xs font-medium">
              <WifiOff className="w-3.5 h-3.5" />
              <span>Offline ({pendingCount})</span>
            </span>
          ) : isSyncing ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-blue-600">
              <Wifi className="w-3.5 h-3.5" /> Menyinkronkan...
            </span>
          ) : null}

          <div
            className={`px-3 py-1.5 rounded-xl font-mono text-sm font-bold tabular-nums border ${
              remainingSeconds <= 300
                ? 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
            }`}
          >
            {formatTime(remainingSeconds)}
          </div>

          <button
            type="button"
            onClick={() => setConfirmSubmitOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-2 text-xs sm:text-sm font-semibold min-h-[40px]"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Selesai</span>
          </button>
        </div>
      </header>

      {/* Main Exam Layout */}
      <main className="relative z-20 max-w-6xl mx-auto p-4 sm:p-6 lg:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Area Soal */}
        <div className="lg:col-span-8 space-y-5">
          {currentQuestion ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6">
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                <div>
                  <span className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                    Soal Nomor {currentIndex + 1} dari {orderedQuestions.length}
                  </span>
                  <p className="text-xs text-slate-500 mt-0.5">Bobot: {currentQuestion.weight} poin</p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleAnswerChange(
                      currentQuestion.id,
                      answerMap[currentQuestion.id]?.payload ?? null,
                      !answerMap[currentQuestion.id]?.flagged
                    )
                  }
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium border transition-colors min-h-[40px] ${
                    answerMap[currentQuestion.id]?.flagged
                      ? 'border-amber-400 bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span>{answerMap[currentQuestion.id]?.flagged ? 'Ditandai Ragu' : 'Ragu-ragu'}</span>
                </button>
              </div>

              <div className="space-y-4">
                <p className="text-base sm:text-lg leading-relaxed text-slate-900 dark:text-slate-100 whitespace-pre-line">
                  {currentQuestion.question_text}
                </p>
                {currentQuestion.image_url && (
                  <QuestionImage
                    src={currentQuestion.image_url}
                    alt={`Gambar soal ${currentIndex + 1}`}
                    className="max-h-72 rounded-xl border border-slate-200 dark:border-slate-700 object-contain"
                  />
                )}
              </div>

              {/* Input Jawaban sesuai Tipe Soal */}
              <div className="space-y-3 pt-2">
                {(currentQuestion.type === 'multiple_choice' || currentQuestion.type === 'true_false') &&
                  currentQuestion.options.map((opt, idx) => {
                    const selected = String(answerMap[currentQuestion.id]?.payload ?? '') === opt.id;
                    const labelChar =
                      currentQuestion.type === 'true_false' ? (opt.id === 'true' ? 'B' : 'S') : String.fromCharCode(65 + idx);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleAnswerChange(currentQuestion.id, opt.id)}
                        className={`w-full text-left flex items-start gap-3.5 rounded-xl border p-4 transition-colors min-h-[52px] ${
                          selected
                            ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/50 text-slate-900 dark:text-white'
                            : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                        }`}
                      >
                        <span
                          className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-mono font-bold shrink-0 ${
                            selected
                              ? 'bg-blue-600 text-white'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {labelChar}
                        </span>
                        <span className="text-sm sm:text-base leading-snug pt-0.5">{opt.text}</span>
                      </button>
                    );
                  })}

                {currentQuestion.type === 'complex_multiple_choice' &&
                  currentQuestion.options.map((opt) => {
                    const currentArr = Array.isArray(answerMap[currentQuestion.id]?.payload)
                      ? (answerMap[currentQuestion.id]?.payload as string[])
                      : [];
                    const checked = currentArr.includes(opt.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          const next = checked
                            ? currentArr.filter((x) => x !== opt.id)
                            : [...currentArr, opt.id];
                          handleAnswerChange(currentQuestion.id, next);
                        }}
                        className={`w-full text-left flex items-start gap-3.5 rounded-xl border p-4 transition-colors min-h-[52px] ${
                          checked
                            ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/50'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        <input type="checkbox" checked={checked} readOnly className="mt-1 w-4 h-4 shrink-0" />
                        <span className="text-sm sm:text-base leading-snug">{opt.text}</span>
                      </button>
                    );
                  })}

                {currentQuestion.type === 'short_answer' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1.5">Jawaban Singkat Anda</label>
                    <input
                      type="text"
                      value={String(answerMap[currentQuestion.id]?.payload ?? '')}
                      onChange={(e) => handleAnswerChange(currentQuestion.id, e.target.value)}
                      placeholder="Ketik jawaban singkat di sini..."
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                )}

                {currentQuestion.type === 'essay' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1.5">Jawaban Uraian / Esai</label>
                    <textarea
                      rows={6}
                      value={String(answerMap[currentQuestion.id]?.payload ?? '')}
                      onChange={(e) => handleAnswerChange(currentQuestion.id, e.target.value)}
                      placeholder="Tuliskan penjelasan lengkap Anda di sini..."
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                )}
              </div>

              {/* Navigasi Soal Sebelumnya / Berikutnya */}
              <div className="flex items-center justify-between pt-4 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  disabled={currentIndex === 0}
                  onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-sm font-medium disabled:opacity-40 min-h-[44px]"
                >
                  <ChevronLeft className="w-4 h-4" /> Sebelumnya
                </button>
                {currentIndex < orderedQuestions.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setCurrentIndex((i) => Math.min(orderedQuestions.length - 1, i + 1))}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 text-sm font-medium min-h-[44px]"
                  >
                    Berikutnya <ChevronRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmSubmitOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 text-sm font-medium min-h-[44px]"
                  >
                    <CheckCircle2 className="w-4 h-4" /> Kumpulkan Ujian
                  </button>
                )}
              </div>
            </div>
          ) : null}
        </div>

        {/* Panel Navigasi Nomor Soal */}
        <aside className="lg:col-span-4 space-y-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Navigasi Nomor Soal</h2>
              <span className="text-xs font-mono text-slate-500">
                {answeredCount}/{orderedQuestions.length} terisi
              </span>
            </div>

            <div className="grid grid-cols-5 gap-2">
              {orderedQuestions.map((q, idx) => {
                const state = answerMap[q.id];
                const isAnswered = Array.isArray(state?.payload)
                  ? state.payload.length > 0
                  : state?.payload !== null && state?.payload !== undefined && String(state.payload).trim() !== '';
                const isFlagged = Boolean(state?.flagged);
                const isCurrent = idx === currentIndex;

                let btnStyle = 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300';
                if (isFlagged) {
                  btnStyle = 'border-amber-400 bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300';
                } else if (isAnswered) {
                  btnStyle = 'border-blue-600 bg-blue-600 text-white';
                }

                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setCurrentIndex(idx)}
                    className={`min-h-[44px] rounded-xl border text-xs font-mono font-semibold transition-all ${btnStyle} ${
                      isCurrent ? 'ring-2 ring-offset-2 ring-blue-600 dark:ring-offset-slate-900' : ''
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-3 gap-2 text-[11px] text-slate-500">
              <span>■ Biru: Terjawab</span>
              <span>■ Kuning: Ragu</span>
              <span>□ Putih: Kosong</span>
            </div>

            {isAndroidBrowser() && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed pt-2 border-t border-slate-100 dark:border-slate-800">
                Tip Android: Gunakan fitur <strong>Sematkan Layar (Pin App)</strong> di Pengaturan Keamanan Android agar tidak keluar aplikasi secara tidak sengaja.
              </p>
            )}
          </div>
        </aside>
      </main>

      {/* Modal Peringatan Pertama */}
      <Modal
        open={warningModal.open}
        onClose={() => setWarningModal((m) => ({ ...m, open: false }))}
        title={warningModal.title}
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 text-amber-700 dark:text-amber-300">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
            <p className="text-sm">{warningModal.message}</p>
          </div>
          <button
            type="button"
            onClick={() => setWarningModal((m) => ({ ...m, open: false }))}
            className="w-full rounded-xl bg-blue-600 text-white py-2.5 text-sm font-semibold"
          >
            Saya Mengerti, Lanjutkan Ujian
          </button>
        </div>
      </Modal>

      {/* Modal Konfirmasi Selesai */}
      <Modal
        open={confirmSubmitOpen}
        onClose={() => setConfirmSubmitOpen(false)}
        title="Kumpulkan Jawaban Ujian?"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Anda telah menjawab <strong>{answeredCount}</strong> dari <strong>{orderedQuestions.length}</strong> soal.
            Setelah dikumpulkan, jawaban tidak dapat diubah kembali.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmSubmitOpen(false)}
              className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm"
            >
              Periksa Lagi
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleFinalSubmit}
              className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-sm font-semibold"
            >
              {submitting ? 'Mengirim...' : 'Ya, Kumpulkan Sekarang'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
