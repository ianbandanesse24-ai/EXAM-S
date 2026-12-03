import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Award,
  BookOpen,
  CheckSquare,
  Clock,
  FileSpreadsheet,
  FolderPlus,
  Image as ImageIcon,
  LayoutDashboard,
  LockOpen,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import { AppShell, type NavItem } from '../../components/AppShell';
import { QuestionImage } from '../../components/QuestionImage';
import { QuestionImportModal } from '../../components/QuestionImportModal';
import { ConfirmModal, EmptyState, Modal, StatCard, StatusLabel, TableSkeleton } from '../../components/UI';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { exportToExcelXls } from '../../lib/csvExcel';
import { dataService } from '../../lib/dataService';
import type {
  Answer,
  ClassStudent,
  Exam,
  ExamClass,
  ExamQuestion,
  ExamSession,
  Profile,
  Question,
  QuestionBank,
  QuestionOption,
  QuestionType,
  SchoolClass,
  Subject,
  TeacherAssignment,
  Violation,
} from '../../types/database';

const NAV_ITEMS: NavItem[] = [
  { id: 'dash', label: 'Dashboard', path: '/guru/dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
  { id: 'banks', label: 'Bank Soal', path: '/guru/bank-soal', icon: <BookOpen className="w-4 h-4" /> },
  { id: 'exams', label: 'Ujian', path: '/guru/ujian', icon: <CheckSquare className="w-4 h-4" /> },
  { id: 'monitor', label: 'Monitoring', path: '/guru/monitoring', icon: <Activity className="w-4 h-4" /> },
  { id: 'grading', label: 'Penilaian & Rekap', path: '/guru/rekap', icon: <Award className="w-4 h-4" /> },
];

const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  multiple_choice: 'Pilihan Ganda',
  complex_multiple_choice: 'Pilihan Ganda Kompleks',
  true_false: 'Benar / Salah',
  short_answer: 'Isian Singkat',
  essay: 'Esai / Uraian',
};

function generateToken(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

export const TeacherPortal: React.FC<{
  currentPath: string;
  onNavigate: (path: string) => void;
}> = ({ currentPath, onNavigate }) => {
  const { profile, school } = useAuth();
  const { showToast } = useToast();
  const teacherId = profile?.id || '';
  const schoolId = profile?.school_id || '';

  const [loading, setLoading] = useState(true);
  const [banks, setBanks] = useState<QuestionBank[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [assignments, setAssignments] = useState<TeacherAssignment[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);
  const [examClasses, setExamClasses] = useState<ExamClass[]>([]);
  const [examQuestions, setExamQuestions] = useState<ExamQuestion[]>([]);
  const [sessions, setSessions] = useState<ExamSession[]>([]);
  const [violations, setViolations] = useState<Violation[]>([]);
  const [students, setStudents] = useState<Profile[]>([]);
  const [classStudents, setClassStudents] = useState<ClassStudent[]>([]);

  // Pilihan bank soal aktif
  const [selectedBankId, setSelectedBankId] = useState<string>('');
  const [bankModalOpen, setBankModalOpen] = useState(false);
  const [bankForm, setBankForm] = useState({ subject_id: '', title: '', description: '' });

  // Dialog Konfirmasi Hapus Destruktif (Soal / Ujian)
  const [deleteConfirm, setDeleteConfirm] = useState<{
    open: boolean;
    title: string;
    message: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  // Modal Tambah / Edit & Import Soal
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [uploadingQImage, setUploadingQImage] = useState(false);
  const [questionModalOpen, setQuestionModalOpen] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState<Question | null>(null);
  const [qForm, setQForm] = useState<{
    type: QuestionType;
    question_text: string;
    image_url: string;
    options: QuestionOption[];
    correct_single: string;
    correct_multi: string[];
    correct_text: string;
    weight: number;
  }>({
    type: 'multiple_choice',
    question_text: '',
    image_url: '',
    options: [
      { id: 'a', text: '' },
      { id: 'b', text: '' },
      { id: 'c', text: '' },
      { id: 'd', text: '' },
    ],
    correct_single: 'a',
    correct_multi: [],
    correct_text: '',
    weight: 10,
  });

  // Modal Ujian
  const [examModalOpen, setExamModalOpen] = useState(false);
  const [editingExam, setEditingExam] = useState<Exam | null>(null);
  const [examForm, setExamForm] = useState({
    title: '',
    description: '',
    subject_id: '',
    start_time: new Date().toISOString().slice(0, 16),
    end_time: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 16),
    duration_minutes: 60,
    token: generateToken(),
    shuffle_questions: true,
    shuffle_options: true,
    passing_score: 75,
    max_violations: school?.default_violation_limit || 3,
    show_score_to_student: true,
    status: 'published' as 'draft' | 'published',
    classIds: [] as string[],
    questionIds: [] as string[],
  });

  // Monitoring & Penilaian
  const [selectedExamId, setSelectedExamId] = useState<string>('');
  const [gradingSessionModal, setGradingSessionModal] = useState<{
    open: boolean;
    session: ExamSession | null;
    questions: Question[];
    answers: Answer[];
  }>({ open: false, session: null, questions: [], answers: [] });
  const [essayDrafts, setEssayDrafts] = useState<Record<string, { score: number; feedback: string }>>({});

  const loadData = useCallback(async () => {
    if (!teacherId || !schoolId) return;
    setLoading(true);
    try {
      const d = await dataService.getTeacherWorkspaceData(teacherId, schoolId);
      setBanks(d.banks);
      setQuestions(d.questions);
      setSubjects(d.subjects);
      setClasses(d.classes);
      setAssignments(d.assignments);
      setExams(d.exams);
      setExamClasses(d.examClasses);
      setExamQuestions(d.examQuestions);
      setSessions(d.sessions);
      setViolations(d.violations);
      setStudents(d.students);
      setClassStudents(d.classStudents);

      if (d.banks.length > 0 && !selectedBankId) setSelectedBankId(d.banks[0].id);
      if (d.exams.length > 0 && !selectedExamId) setSelectedExamId(d.exams[0].id);
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [teacherId, schoolId, selectedBankId, selectedExamId, showToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Realtime monitoring listener ketika guru membuka halaman monitoring
  useEffect(() => {
    if (!selectedExamId) return;
    const unsubscribe = dataService.subscribeExamMonitoring(selectedExamId, () => {
      loadData();
    });
    return unsubscribe;
  }, [selectedExamId, loadData]);

  const teacherSubjects = useMemo(() => {
    if (assignments.length === 0) return subjects;
    const assignedIds = new Set(assignments.map((a) => a.subject_id));
    return subjects.filter((s) => assignedIds.has(s.id));
  }, [assignments, subjects]);

  const bankQuestions = useMemo(
    () => questions.filter((q) => q.bank_id === selectedBankId),
    [questions, selectedBankId]
  );

  // Peserta untuk ujian yang dipilih di monitoring/rekap
  const selectedExam = useMemo(() => exams.find((e) => e.id === selectedExamId) || null, [exams, selectedExamId]);

  const selectedExamRoster = useMemo(() => {
    if (!selectedExam) return [];
    const targetClassIds = new Set(examClasses.filter((ec) => ec.exam_id === selectedExam.id).map((ec) => ec.class_id));
    const targetStudentIds = new Set(
      classStudents.filter((cs) => targetClassIds.has(cs.class_id)).map((cs) => cs.student_id)
    );
    const examSessions = sessions.filter((s) => s.exam_id === selectedExam.id);

    // Pastikan siswa yang sudah punya sesi juga tetap muncul
    examSessions.forEach((s) => targetStudentIds.add(s.student_id));

    return Array.from(targetStudentIds).map((sid) => {
      const student = students.find((st) => st.id === sid);
      const session = examSessions.find((s) => s.student_id === sid) || null;
      const clsId = classStudents.find((cs) => cs.student_id === sid && targetClassIds.has(cs.class_id))?.class_id;
      const cls = classes.find((c) => c.id === clsId);
      return { student, session, className: cls?.name || '-' };
    });
  }, [selectedExam, examClasses, classStudents, sessions, students, classes]);

  const handleCreateBank = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await dataService.upsertQuestionBank({
        school_id: schoolId,
        teacher_id: teacherId,
        subject_id: bankForm.subject_id,
        title: bankForm.title,
        description: bankForm.description,
      });
      showToast('Bank soal berhasil dibuat.', 'success');
      setBankModalOpen(false);
      setBankForm({ subject_id: '', title: '', description: '' });
      setSelectedBankId(created.id);
      await loadData();
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const openNewQuestion = () => {
    setEditingQuestion(null);
    setQForm({
      type: 'multiple_choice',
      question_text: '',
      image_url: '',
      options: [
        { id: 'a', text: '' },
        { id: 'b', text: '' },
        { id: 'c', text: '' },
        { id: 'd', text: '' },
      ],
      correct_single: 'a',
      correct_multi: [],
      correct_text: '',
      weight: 10,
    });
    setQuestionModalOpen(true);
  };

  const openEditQuestion = (q: Question) => {
    setEditingQuestion(q);
    setQForm({
      type: q.type,
      question_text: q.question_text,
      image_url: q.image_url || '',
      options:
        q.options.length > 0
          ? q.options
          : [
              { id: 'a', text: '' },
              { id: 'b', text: '' },
              { id: 'c', text: '' },
              { id: 'd', text: '' },
            ],
      correct_single: typeof q.correct_answer === 'string' ? q.correct_answer : 'a',
      correct_multi: Array.isArray(q.correct_answer) ? q.correct_answer.map(String) : [],
      correct_text: typeof q.correct_answer === 'string' ? q.correct_answer : '',
      weight: Number(q.weight),
    });
    setQuestionModalOpen(true);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingQImage(true);
    try {
      const storedUrl = await dataService.uploadQuestionImage(file, teacherId);
      setQForm((f) => ({ ...f, image_url: storedUrl }));
      showToast('Gambar soal berhasil diunggah.', 'success');
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setUploadingQImage(false);
    }
  };

  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBankId) return;

    let options: QuestionOption[] = [];
    let correct_answer: unknown = null;

    if (qForm.type === 'multiple_choice') {
      options = qForm.options.filter((o) => o.text.trim() !== '');
      correct_answer = qForm.correct_single;
    } else if (qForm.type === 'complex_multiple_choice') {
      options = qForm.options.filter((o) => o.text.trim() !== '');
      correct_answer = qForm.correct_multi;
    } else if (qForm.type === 'true_false') {
      options = [
        { id: 'true', text: 'Benar' },
        { id: 'false', text: 'Salah' },
      ];
      correct_answer = qForm.correct_single === 'false' ? 'false' : 'true';
    } else if (qForm.type === 'short_answer') {
      correct_answer = qForm.correct_text.trim();
    }

    try {
      await dataService.upsertQuestion({
        ...(editingQuestion ? { id: editingQuestion.id } : {}),
        bank_id: selectedBankId,
        school_id: schoolId,
        teacher_id: teacherId,
        type: qForm.type,
        question_text: qForm.question_text,
        image_url: qForm.image_url || null,
        options,
        correct_answer,
        weight: Number(qForm.weight),
      });
      showToast(editingQuestion ? 'Soal diperbarui.' : 'Soal baru disimpan.', 'success');
      setQuestionModalOpen(false);
      await loadData();
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const openNewExam = () => {
    setEditingExam(null);
    setExamForm({
      title: '',
      description: '',
      subject_id: teacherSubjects[0]?.id || subjects[0]?.id || '',
      start_time: new Date().toISOString().slice(0, 16),
      end_time: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 16),
      duration_minutes: 60,
      token: generateToken(),
      shuffle_questions: true,
      shuffle_options: true,
      passing_score: 75,
      max_violations: school?.default_violation_limit || 3,
      show_score_to_student: true,
      status: 'published',
      classIds: classes[0] ? [classes[0].id] : [],
      questionIds: questions.slice(0, 5).map((q) => q.id),
    });
    setExamModalOpen(true);
  };

  const openEditExam = (ex: Exam) => {
    setEditingExam(ex);
    setExamForm({
      title: ex.title,
      description: ex.description,
      subject_id: ex.subject_id,
      start_time: new Date(ex.start_time).toISOString().slice(0, 16),
      end_time: new Date(ex.end_time).toISOString().slice(0, 16),
      duration_minutes: ex.duration_minutes,
      token: ex.token,
      shuffle_questions: ex.shuffle_questions,
      shuffle_options: ex.shuffle_options,
      passing_score: ex.passing_score,
      max_violations: ex.max_violations,
      show_score_to_student: ex.show_score_to_student,
      status: ex.status === 'archived' ? 'draft' : ex.status,
      classIds: examClasses.filter((ec) => ec.exam_id === ex.id).map((ec) => ec.class_id),
      questionIds: examQuestions.filter((eq) => eq.exam_id === ex.id).map((eq) => eq.question_id),
    });
    setExamModalOpen(true);
  };

  const handleSaveExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (examForm.classIds.length === 0 || examForm.questionIds.length === 0) {
      showToast('Pilih minimal 1 kelas peserta dan 1 soal ujian.', 'warning');
      return;
    }
    try {
      const saved = await dataService.saveExamWithRelations(
        {
          ...(editingExam ? { id: editingExam.id } : {}),
          school_id: schoolId,
          teacher_id: teacherId,
          subject_id: examForm.subject_id,
          title: examForm.title,
          description: examForm.description,
          start_time: new Date(examForm.start_time).toISOString(),
          end_time: new Date(examForm.end_time).toISOString(),
          duration_minutes: Number(examForm.duration_minutes),
          token: examForm.token.toUpperCase(),
          shuffle_questions: examForm.shuffle_questions,
          shuffle_options: examForm.shuffle_options,
          passing_score: Number(examForm.passing_score),
          max_violations: Number(examForm.max_violations),
          show_score_to_student: examForm.show_score_to_student,
          status: examForm.status,
        },
        examForm.classIds,
        examForm.questionIds
      );
      showToast('Jadwal dan konfigurasi ujian disimpan.', 'success');
      setSelectedExamId(saved.id);
      setExamModalOpen(false);
      await loadData();
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const handleSessionAction = async (
    sessionId: string,
    action: 'unlock' | 'add_time' | 'force_submit' | 'reset'
  ) => {
    try {
      await dataService.teacherSessionAction(sessionId, action, 10);
      const msgMap = {
        unlock: 'Kunci ujian siswa dibuka.',
        add_time: 'Tambahan waktu 10 menit diberikan.',
        force_submit: 'Ujian siswa diselesaikan paksa dan dinilai.',
        reset: 'Sesi ujian siswa direset.',
      };
      showToast(msgMap[action], 'success');
      await loadData();
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const openSessionGrading = async (sessionId: string) => {
    try {
      const detail = await dataService.getSessionGradingDetails(sessionId);
      const drafts: Record<string, { score: number; feedback: string }> = {};
      detail.questions
        .filter((q) => q.type === 'essay')
        .forEach((q) => {
          const ans = detail.answers.find((a) => a.question_id === q.id);
          drafts[q.id] = {
            score: Number(ans?.earned_score || 0),
            feedback: ans?.teacher_feedback || '',
          };
        });
      setEssayDrafts(drafts);
      setGradingSessionModal({
        open: true,
        session: detail.session,
        questions: detail.questions,
        answers: detail.answers,
      });
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const handleSaveEssayGrade = async (questionId: string) => {
    if (!gradingSessionModal.session) return;
    const draft = essayDrafts[questionId];
    if (!draft) return;
    try {
      await dataService.gradeEssayAnswer(
        gradingSessionModal.session.id,
        questionId,
        Number(draft.score),
        draft.feedback
      );
      showToast('Nilai esai disimpan & skor akhir diperbarui.', 'success');
      await loadData();
      await openSessionGrading(gradingSessionModal.session.id);
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const handleExportRecap = () => {
    if (!selectedExam) return;
    const headers = ['Nama Siswa', 'NIS', 'Kelas', 'Status', 'Pelanggaran', 'Skor Objektif', 'Skor Esai', 'Nilai Akhir', 'Keterangan KKM'];
    const rows = selectedExamRoster.map(({ student, session, className }) => {
      const score = session?.total_score ?? 0;
      const statusLabel = session ? session.status : 'belum_mulai';
      const kkmStatus =
        session?.status === 'completed'
          ? score >= selectedExam.passing_score
            ? 'Tuntas'
            : 'Remedial'
          : '-';
      return [
        student?.full_name || '-',
        student?.identifier || '-',
        className,
        statusLabel,
        session?.violation_count ?? 0,
        session?.objective_score ?? 0,
        session?.essay_score ?? 0,
        score,
        kkmStatus,
      ];
    });
    exportToExcelXls(`rekap-${selectedExam.token}`, 'Rekap Nilai', headers, rows);
    showToast('Rekap nilai berhasil diekspor ke Excel.', 'success');
  };

  const pageTitle = NAV_ITEMS.find((n) => currentPath.startsWith(n.path))?.label || 'Dashboard Guru';

  return (
    <AppShell navItems={NAV_ITEMS} currentPath={currentPath} onNavigate={onNavigate} pageTitle={pageTitle}>
      {loading ? (
        <TableSkeleton rows={5} />
      ) : currentPath.startsWith('/guru/bank-soal') ? (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selectedBankId}
                onChange={(e) => setSelectedBankId(e.target.value)}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm font-medium min-w-[240px]"
              >
                {banks.length === 0 && <option value="">Belum ada bank soal</option>}
                {banks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title} ({subjects.find((s) => s.id === b.subject_id)?.name || '-'})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  setBankForm({ subject_id: teacherSubjects[0]?.id || subjects[0]?.id || '', title: '', description: '' });
                  setBankModalOpen(true);
                }}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <FolderPlus className="w-4 h-4" /> Bank Soal Baru
              </button>
            </div>
            {selectedBankId && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setImportModalOpen(true)}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-4 py-2.5 text-sm font-medium min-h-[44px]"
                >
                  <Upload className="w-4 h-4 text-blue-600 dark:text-blue-400" /> Import Soal
                </button>
                <button
                  type="button"
                  onClick={openNewQuestion}
                  className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 text-sm font-medium min-h-[44px]"
                >
                  <Plus className="w-4 h-4" /> Tambah Soal
                </button>
              </div>
            )}
          </div>

          {!selectedBankId || bankQuestions.length === 0 ? (
            <EmptyState
              icon={<BookOpen className="w-6 h-6" />}
              title={selectedBankId ? 'Bank soal ini masih kosong' : 'Belum ada bank soal'}
              description="Buat bank soal terlebih dahulu lalu tambahkan soal PG, PG Kompleks, Benar/Salah, Isian Singkat, atau Esai."
            />
          ) : (
            <div className="space-y-4">
              {bankQuestions.map((q, idx) => (
                <div key={q.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-2 flex-1">
                      <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
                        Soal #{idx + 1} · {QUESTION_TYPE_LABELS[q.type]} · Bobot {q.weight}
                      </p>
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 whitespace-pre-line">
                        {q.question_text}
                      </p>
                      {q.image_url && (
                        <QuestionImage
                          src={q.image_url}
                          alt={`Ilustrasi soal ${idx + 1}`}
                          className="max-h-48 rounded-lg border border-slate-200 dark:border-slate-700 object-contain"
                        />
                      )}
                      {q.options.length > 0 && (
                        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-2 text-xs text-slate-600 dark:text-slate-300">
                          {q.options.map((o) => {
                            const isKey = Array.isArray(q.correct_answer)
                              ? q.correct_answer.includes(o.id)
                              : String(q.correct_answer) === o.id;
                            return (
                              <li key={o.id} className={isKey ? 'font-semibold text-emerald-700 dark:text-emerald-400' : ''}>
                                <span className="font-mono uppercase mr-1.5">{o.id}.</span>
                                {o.text} {isKey ? '(Kunci)' : ''}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                      {q.type === 'short_answer' && (
                        <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                          Kunci Isian: {String(q.correct_answer)}
                        </p>
                      )}
                      {q.type === 'essay' && Boolean(q.correct_answer) && (
                        <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                          Kunci / Rubrik Esai: {String(q.correct_answer)}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditQuestion(q)}
                        className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await dataService.deleteQuestion(q.id);
                          showToast('Soal dihapus.', 'info');
                          await loadData();
                        }}
                        className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : currentPath.startsWith('/guru/ujian') ? (
        <div className="space-y-6">
          <div className="flex items-center justify-between gap-4">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Atur jadwal ujian, kelas peserta, token masuk, pengacakan soal/opsi, KKM, dan batas pelanggaran.
            </p>
            <button
              type="button"
              onClick={openNewExam}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 text-sm font-medium whitespace-nowrap shrink-0 min-h-[44px]"
            >
              <Plus className="w-4 h-4" /> Buat Ujian
            </button>
          </div>

          {exams.length === 0 ? (
            <EmptyState
              icon={<CheckSquare className="w-6 h-6" />}
              title="Belum ada ujian dibuat"
              description="Buat jadwal ujian baru dari kumpulan soal di Bank Soal Anda."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {exams.map((ex) => {
                const subj = subjects.find((s) => s.id === ex.subject_id);
                const qCount = examQuestions.filter((eq) => eq.exam_id === ex.id).length;
                const cNames = examClasses
                  .filter((ec) => ec.exam_id === ex.id)
                  .map((ec) => classes.find((c) => c.id === ec.class_id)?.name)
                  .filter(Boolean)
                  .join(', ');
                return (
                  <div key={ex.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-blue-600 dark:text-blue-400">
                          {subj?.name || '-'} · {qCount} soal
                        </span>
                        <StatusLabel
                          tone={ex.status === 'published' ? 'success' : 'neutral'}
                          label={ex.status === 'published' ? 'Terpublikasi' : 'Draf'}
                        />
                      </div>
                      <h3 className="mt-1.5 font-semibold text-base text-slate-900 dark:text-slate-100">{ex.title}</h3>
                      <p className="mt-1 text-xs text-slate-500">
                        Kelas: {cNames || '-'} · Durasi {ex.duration_minutes} menit · KKM {ex.passing_score}
                      </p>
                      <p className="mt-2 text-xs font-mono text-slate-700 dark:text-slate-300">
                        Token Ujian: <strong className="text-blue-600 dark:text-blue-400">{ex.token}</strong> · Maks. Pelanggaran: {ex.max_violations}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedExamId(ex.id);
                          onNavigate('/guru/monitoring');
                        }}
                        className="rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 px-3 py-1.5 text-xs font-semibold"
                      >
                        Monitor Realtime
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditExam(ex)}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await dataService.deleteExam(ex.id);
                          showToast('Ujian dihapus.', 'info');
                          await loadData();
                        }}
                        className="rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 px-3 py-1.5 text-xs font-medium"
                      >
                        Hapus
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : currentPath.startsWith('/guru/monitoring') ? (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <select
              value={selectedExamId}
              onChange={(e) => setSelectedExamId(e.target.value)}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm font-medium min-w-[260px]"
            >
              {exams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.title} (Token: {ex.token})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={loadData}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <RefreshCw className="w-4 h-4" /> Muat Ulang
            </button>
          </div>

          {!selectedExam ? (
            <EmptyState
              icon={<Activity className="w-6 h-6" />}
              title="Belum ada ujian untuk dimonitor"
              description="Buat ujian terlebih dahulu pada menu Ujian."
            />
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <StatCard label="Total Peserta" value={selectedExamRoster.length} />
                <StatCard
                  label="Sedang Mengerjakan"
                  value={selectedExamRoster.filter((r) => r.session?.status === 'in_progress').length}
                />
                <StatCard
                  label="Terkunci (Pelanggaran)"
                  value={selectedExamRoster.filter((r) => r.session?.is_locked || r.session?.status === 'locked').length}
                />
                <StatCard
                  label="Selesai"
                  value={selectedExamRoster.filter((r) => r.session?.status === 'completed').length}
                />
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500">
                      <th className="py-3 px-4">Siswa</th>
                      <th className="py-3 px-4">Kelas</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Sisa Waktu</th>
                      <th className="py-3 px-4 text-right">Pelanggaran</th>
                      <th className="py-3 px-4 text-right">Kontrol Pengawas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                    {selectedExamRoster.map(({ student, session, className }) => {
                      const status = session ? (session.is_locked ? 'locked' : session.status) : 'not_started';
                      const statusText =
                        status === 'locked'
                          ? 'Terkunci'
                          : status === 'in_progress'
                          ? 'Mengerjakan'
                          : status === 'completed'
                          ? 'Selesai'
                          : 'Belum Mulai';
                      const tone =
                        status === 'locked'
                          ? 'danger'
                          : status === 'in_progress'
                          ? 'info'
                          : status === 'completed'
                          ? 'success'
                          : 'neutral';
                      const mins = session ? Math.ceil(session.remaining_seconds / 60) : selectedExam.duration_minutes;

                      return (
                        <tr key={student?.id || Math.random()}>
                          <td className="py-3 px-4">
                            <p className="font-medium">{student?.full_name || 'Siswa'}</p>
                            <p className="text-xs font-mono text-slate-500">NIS: {student?.identifier}</p>
                          </td>
                          <td className="py-3 px-4 text-xs">{className}</td>
                          <td className="py-3 px-4">
                            <StatusLabel tone={tone} label={statusText} />
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">{mins} mnt</td>
                          <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">
                            {session?.violation_count ?? 0} / {selectedExam.max_violations}
                          </td>
                          <td className="py-3 px-4">
                            {session ? (
                              <div className="flex items-center justify-end gap-1.5 flex-wrap">
                                {session.is_locked && (
                                  <button
                                    type="button"
                                    onClick={() => handleSessionAction(session.id, 'unlock')}
                                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 text-white px-2.5 py-1.5 text-xs font-medium"
                                  >
                                    <LockOpen className="w-3.5 h-3.5" /> Buka Kunci
                                  </button>
                                )}
                                {session.status !== 'completed' && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleSessionAction(session.id, 'add_time')}
                                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium"
                                    >
                                      <Clock className="w-3.5 h-3.5" /> +10m
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleSessionAction(session.id, 'force_submit')}
                                      className="rounded-lg border border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-400 px-2.5 py-1.5 text-xs font-medium"
                                    >
                                      Paksa Selesai
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleSessionAction(session.id, 'reset')}
                                  title="Reset Ujian Siswa"
                                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 px-2.5 py-1.5 text-xs font-medium"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" /> Reset
                                </button>
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400 block text-right">Menunggu token</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Log Pelanggaran Ujian Ini */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                <h3 className="text-sm font-semibold mb-3 flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-rose-600" />
                  Catatan Pelanggaran Terbaru ({violations.filter((v) => v.exam_id === selectedExam.id).length})
                </h3>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {violations
                    .filter((v) => v.exam_id === selectedExam.id)
                    .slice(0, 15)
                    .map((v) => {
                      const st = students.find((s) => s.id === v.student_id);
                      return (
                        <div key={v.id} className="py-2.5 flex items-center justify-between gap-4">
                          <div>
                            <span className="font-semibold text-slate-900 dark:text-slate-100">{st?.full_name}</span>
                            <span className="mx-2 text-slate-400">·</span>
                            <span className="font-mono text-rose-600 dark:text-rose-400">{v.type}</span>
                            <span className="mx-2 text-slate-400">·</span>
                            <span className="text-slate-600 dark:text-slate-400">{v.detail}</span>
                          </div>
                          <span className="font-mono text-slate-400 whitespace-nowrap">
                            {new Date(v.occurred_at).toLocaleTimeString('id-ID')}
                          </span>
                        </div>
                      );
                    })}
                </div>
              </div>
            </>
          )}
        </div>
      ) : currentPath.startsWith('/guru/rekap') || currentPath.startsWith('/guru/penilaian') ? (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 no-print">
            <select
              value={selectedExamId}
              onChange={(e) => setSelectedExamId(e.target.value)}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm font-medium min-w-[260px]"
            >
              {exams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.title}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportRecap}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <FileSpreadsheet className="w-4 h-4" /> Ekspor Excel
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 text-white px-3.5 py-2 text-xs font-medium"
              >
                <Printer className="w-4 h-4" /> Cetak PDF
              </button>
            </div>
          </div>

          {!selectedExam ? (
            <EmptyState
              icon={<Award className="w-6 h-6" />}
              title="Belum ada data ujian"
              description="Rekap nilai dan koreksi esai akan tampil setelah siswa menyelesaikan ujian."
            />
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">Siswa</th>
                    <th className="py-3 px-4">Kelas</th>
                    <th className="py-3 px-4 text-right">Objektif</th>
                    <th className="py-3 px-4 text-right">Esai</th>
                    <th className="py-3 px-4 text-right">Nilai Akhir</th>
                    <th className="py-3 px-4">KKM ({selectedExam.passing_score})</th>
                    <th className="py-3 px-4 text-right no-print">Koreksi Esai</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {selectedExamRoster.map(({ student, session, className }) => {
                    const completed = session?.status === 'completed';
                    const passed = completed && (session?.total_score ?? 0) >= selectedExam.passing_score;
                    return (
                      <tr key={student?.id || Math.random()}>
                        <td className="py-3 px-4">
                          <p className="font-medium">{student?.full_name}</p>
                          <p className="text-xs font-mono text-slate-500">{student?.identifier}</p>
                        </td>
                        <td className="py-3 px-4 text-xs">{className}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">{session?.objective_score ?? '-'}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">{session?.essay_score ?? '-'}</td>
                        <td className="py-3 px-4 text-right font-mono font-bold tabular-nums">{session?.total_score ?? '-'}</td>
                        <td className="py-3 px-4">
                          {completed ? (
                            <StatusLabel tone={passed ? 'success' : 'warning'} label={passed ? 'Tuntas' : 'Remedial'} />
                          ) : (
                            <StatusLabel tone="neutral" label="Belum Selesai" />
                          )}
                        </td>
                        <td className="py-3 px-4 text-right no-print">
                          {session && (
                            <button
                              type="button"
                              onClick={() => openSessionGrading(session.id)}
                              className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              Periksa Jawaban
                            </button>
                          )}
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
        /* DASHBOARD GURU */
        <div className="space-y-8">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              label="Bank Soal"
              value={banks.length}
              hint={`${questions.length} butir soal`}
              icon={<BookOpen className="w-4 h-4" />}
            />
            <StatCard
              label="Ujian Dibuat"
              value={exams.length}
              hint={`${exams.filter((e) => e.status === 'published').length} terpublikasi`}
              icon={<CheckSquare className="w-4 h-4" />}
            />
            <StatCard
              label="Sedang Mengerjakan"
              value={sessions.filter((s) => s.status === 'in_progress').length}
              hint="Peserta aktif realtime"
              icon={<Activity className="w-4 h-4" />}
            />
            <StatCard
              label="Sesi Terkunci"
              value={sessions.filter((s) => s.is_locked).length}
              hint="Menunggu persetujuan guru"
              icon={<ShieldAlert className="w-4 h-4" />}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-semibold">Ujian Anda</h2>
                <button
                  type="button"
                  onClick={() => onNavigate('/guru/ujian')}
                  className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  Kelola Ujian
                </button>
              </div>
              {exams.length === 0 ? (
                <p className="text-sm text-slate-500">Belum ada ujian.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {exams.slice(0, 4).map((ex) => (
                    <div key={ex.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{ex.title}</p>
                        <p className="text-xs font-mono text-slate-500">Token: {ex.token} · {ex.duration_minutes} mnt</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedExamId(ex.id);
                          onNavigate('/guru/monitoring');
                        }}
                        className="rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 px-3 py-1.5 text-xs font-semibold shrink-0"
                      >
                        Monitor
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
              <h2 className="text-base font-semibold mb-4">Aksi Cepat Guru</h2>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('/guru/bank-soal')}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 text-left hover:border-blue-500 transition-colors"
                >
                  <BookOpen className="w-5 h-5 text-blue-600 mb-2" />
                  <p className="text-sm font-semibold">Bank Soal</p>
                  <p className="text-xs text-slate-500 mt-0.5">5 tipe soal &amp; gambar</p>
                </button>
                <button
                  type="button"
                  onClick={openNewExam}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 text-left hover:border-blue-500 transition-colors"
                >
                  <Plus className="w-5 h-5 text-blue-600 mb-2" />
                  <p className="text-sm font-semibold">Buat Ujian Baru</p>
                  <p className="text-xs text-slate-500 mt-0.5">Atur jadwal &amp; token</p>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Bank Soal Baru */}
      <Modal open={bankModalOpen} onClose={() => setBankModalOpen(false)} title="Buat Bank Soal Baru">
        <form onSubmit={handleCreateBank} className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1">Mata Pelajaran</label>
            <select
              required
              value={bankForm.subject_id}
              onChange={(e) => setBankForm((f) => ({ ...f, subject_id: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
            >
              {teacherSubjects.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Judul Bank Soal</label>
            <input
              type="text"
              required
              value={bankForm.title}
              onChange={(e) => setBankForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="Contoh: Bank Soal Semester Genap"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Deskripsi</label>
            <input
              type="text"
              value={bankForm.description}
              onChange={(e) => setBankForm((f) => ({ ...f, description: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setBankModalOpen(false)} className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm">Batal</button>
            <button type="submit" className="rounded-xl bg-blue-600 text-white px-4 py-2 text-sm font-medium">Simpan</button>
          </div>
        </form>
      </Modal>

      {/* Modal Tambah / Edit Soal */}
      <Modal
        open={questionModalOpen}
        onClose={() => setQuestionModalOpen(false)}
        title={editingQuestion ? 'Edit Butir Soal' : 'Tambah Butir Soal'}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSaveQuestion} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Tipe Soal</label>
              <select
                value={qForm.type}
                onChange={(e) => setQForm((f) => ({ ...f, type: e.target.value as QuestionType }))}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
              >
                <option value="multiple_choice">Pilihan Ganda</option>
                <option value="complex_multiple_choice">Pilihan Ganda Kompleks</option>
                <option value="true_false">Benar / Salah</option>
                <option value="short_answer">Isian Singkat</option>
                <option value="essay">Esai / Uraian</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Bobot Skor</label>
              <input
                type="number"
                min={1}
                required
                value={qForm.weight}
                onChange={(e) => setQForm((f) => ({ ...f, weight: Number(e.target.value) }))}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Teks Pertanyaan</label>
            <textarea
              required
              rows={3}
              value={qForm.question_text}
              onChange={(e) => setQForm((f) => ({ ...f, question_text: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Gambar Soal (Opsional)</label>
            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800">
                <ImageIcon className="w-4 h-4" /> {uploadingQImage ? 'Mengunggah...' : 'Unggah Gambar'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  disabled={uploadingQImage}
                  onChange={handleImageUpload}
                  className="hidden"
                />
              </label>
              {qForm.image_url && (
                <button
                  type="button"
                  onClick={() => setQForm((f) => ({ ...f, image_url: '' }))}
                  className="text-xs text-rose-600 hover:underline"
                >
                  Hapus Gambar
                </button>
              )}
            </div>
            {qForm.image_url && (
              <QuestionImage
                src={qForm.image_url}
                alt="Pratinjau gambar soal"
                className="mt-2 max-h-36 rounded-lg border border-slate-200 dark:border-slate-700 object-contain"
              />
            )}
          </div>

          {(qForm.type === 'multiple_choice' || qForm.type === 'complex_multiple_choice') && (
            <div className="space-y-2">
              <label className="block text-xs font-medium">
                Opsi Jawaban ({qForm.type === 'multiple_choice' ? 'pilih 1 kunci' : 'centang semua kunci benar'})
              </label>
              {qForm.options.map((opt, i) => (
                <div key={opt.id} className="flex items-center gap-2">
                  {qForm.type === 'multiple_choice' ? (
                    <input
                      type="radio"
                      name="correct_single"
                      checked={qForm.correct_single === opt.id}
                      onChange={() => setQForm((f) => ({ ...f, correct_single: opt.id }))}
                    />
                  ) : (
                    <input
                      type="checkbox"
                      checked={qForm.correct_multi.includes(opt.id)}
                      onChange={(e) => {
                        setQForm((f) => ({
                          ...f,
                          correct_multi: e.target.checked
                            ? [...f.correct_multi, opt.id]
                            : f.correct_multi.filter((x) => x !== opt.id),
                        }));
                      }}
                    />
                  )}
                  <span className="font-mono text-xs uppercase w-5">{opt.id}.</span>
                  <input
                    type="text"
                    required
                    value={opt.text}
                    onChange={(e) => {
                      const next = [...qForm.options];
                      next[i] = { ...opt, text: e.target.value };
                      setQForm((f) => ({ ...f, options: next }));
                    }}
                    placeholder={`Opsi ${opt.id.toUpperCase()}`}
                    className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-sm"
                  />
                </div>
              ))}
            </div>
          )}

          {qForm.type === 'true_false' && (
            <div>
              <label className="block text-xs font-medium mb-1">Kunci Jawaban</label>
              <select
                value={qForm.correct_single}
                onChange={(e) => setQForm((f) => ({ ...f, correct_single: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
              >
                <option value="true">Benar</option>
                <option value="false">Salah</option>
              </select>
            </div>
          )}

          {qForm.type === 'short_answer' && (
            <div>
              <label className="block text-xs font-medium mb-1">Kunci Jawaban Singkat (tidak peka huruf besar/kecil)</label>
              <input
                type="text"
                required
                value={qForm.correct_text}
                onChange={(e) => setQForm((f) => ({ ...f, correct_text: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setQuestionModalOpen(false)} className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm">Batal</button>
            <button type="submit" className="rounded-xl bg-blue-600 text-white px-4 py-2 text-sm font-medium">Simpan Soal</button>
          </div>
        </form>
      </Modal>

      {/* Modal Buat / Edit Ujian */}
      <Modal
        open={examModalOpen}
        onClose={() => setExamModalOpen(false)}
        title={editingExam ? 'Edit Konfigurasi Ujian' : 'Buat Ujian Baru'}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSaveExam} className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1">Judul Ujian</label>
            <input
              type="text"
              required
              value={examForm.title}
              onChange={(e) => setExamForm((f) => ({ ...f, title: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Mata Pelajaran</label>
              <select
                required
                value={examForm.subject_id}
                onChange={(e) => setExamForm((f) => ({ ...f, subject_id: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
              >
                {teacherSubjects.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Token Ujian</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={examForm.token}
                  onChange={(e) => setExamForm((f) => ({ ...f, token: e.target.value.toUpperCase() }))}
                  className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm font-mono uppercase"
                />
                <button
                  type="button"
                  onClick={() => setExamForm((f) => ({ ...f, token: generateToken() }))}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 px-3 text-xs font-medium"
                >
                  Acak
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Waktu Mulai</label>
              <input
                type="datetime-local"
                required
                value={examForm.start_time}
                onChange={(e) => setExamForm((f) => ({ ...f, start_time: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Waktu Selesai</label>
              <input
                type="datetime-local"
                required
                value={examForm.end_time}
                onChange={(e) => setExamForm((f) => ({ ...f, end_time: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Durasi (Menit)</label>
              <input
                type="number"
                min={5}
                required
                value={examForm.duration_minutes}
                onChange={(e) => setExamForm((f) => ({ ...f, duration_minutes: Number(e.target.value) }))}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Nilai KKM</label>
              <input
                type="number"
                min={0}
                max={100}
                required
                value={examForm.passing_score}
                onChange={(e) => setExamForm((f) => ({ ...f, passing_score: Number(e.target.value) }))}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Batas Pelanggaran</label>
              <input
                type="number"
                min={1}
                max={20}
                required
                value={examForm.max_violations}
                onChange={(e) => setExamForm((f) => ({ ...f, max_violations: Number(e.target.value) }))}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1.5">Kelas Peserta</label>
            <div className="flex flex-wrap gap-2">
              {classes.map((c) => {
                const checked = examForm.classIds.includes(c.id);
                return (
                  <label key={c.id} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setExamForm((f) => ({
                          ...f,
                          classIds: e.target.checked ? [...f.classIds, c.id] : f.classIds.filter((id) => id !== c.id),
                        }))
                      }
                    />
                    <span>{c.name}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1.5">
              Pilih Soal dari Bank Soal ({examForm.questionIds.length} dipilih)
            </label>
            <div className="max-h-40 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-2">
              {questions.map((q) => (
                <label key={q.id} className="flex items-start gap-2.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={examForm.questionIds.includes(q.id)}
                    onChange={(e) =>
                      setExamForm((f) => ({
                        ...f,
                        questionIds: e.target.checked
                          ? [...f.questionIds, q.id]
                          : f.questionIds.filter((id) => id !== q.id),
                      }))
                    }
                    className="mt-0.5"
                  />
                  <span className="line-clamp-1">
                    [{QUESTION_TYPE_LABELS[q.type]}] {q.question_text}
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-1">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={examForm.shuffle_questions}
                onChange={(e) => setExamForm((f) => ({ ...f, shuffle_questions: e.target.checked }))}
              />
              <span>Acak urutan soal</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={examForm.shuffle_options}
                onChange={(e) => setExamForm((f) => ({ ...f, shuffle_options: e.target.checked }))}
              />
              <span>Acak urutan opsi</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={examForm.show_score_to_student}
                onChange={(e) => setExamForm((f) => ({ ...f, show_score_to_student: e.target.checked }))}
              />
              <span>Tampilkan nilai siswa</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setExamModalOpen(false)} className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm">Batal</button>
            <button type="submit" className="rounded-xl bg-blue-600 text-white px-4 py-2 text-sm font-medium">Simpan &amp; Publikasikan</button>
          </div>
        </form>
      </Modal>

      {/* Modal Penilaian Esai */}
      <Modal
        open={gradingSessionModal.open}
        onClose={() => setGradingSessionModal({ open: false, session: null, questions: [], answers: [] })}
        title="Koreksi Jawaban & Penilaian Esai"
        subtitle={`Nilai Saat Ini: ${gradingSessionModal.session?.total_score ?? 0}`}
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          {gradingSessionModal.questions.map((q, idx) => {
            const ans = gradingSessionModal.answers.find((a) => a.question_id === q.id);
            return (
              <div key={q.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>Soal #{idx + 1} · {QUESTION_TYPE_LABELS[q.type]}</span>
                  <span className="font-mono">Bobot Maks: {q.weight}</span>
                </div>
                <p className="text-sm font-medium">{q.question_text}</p>
                <div className="rounded-lg bg-slate-50 dark:bg-slate-950 p-3 text-xs">
                  <p className="text-slate-500 mb-1">Jawaban Siswa:</p>
                  <p className="font-medium text-slate-900 dark:text-slate-100 whitespace-pre-wrap">
                    {ans?.answer_payload !== undefined && ans?.answer_payload !== null
                      ? Array.isArray(ans.answer_payload)
                        ? ans.answer_payload.join(', ')
                        : String(ans.answer_payload)
                      : '(Tidak dijawab)'}
                  </p>
                </div>

                {q.type === 'essay' ? (
                  <div className="flex flex-wrap items-end gap-3 pt-2">
                    <div>
                      <label className="block text-[11px] font-medium mb-1">Skor Esai (0–{q.weight})</label>
                      <input
                        type="number"
                        min={0}
                        max={q.weight}
                        value={essayDrafts[q.id]?.score ?? 0}
                        onChange={(e) =>
                          setEssayDrafts((d) => ({
                            ...d,
                            [q.id]: { ...d[q.id], score: Number(e.target.value) },
                          }))
                        }
                        className="w-28 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-sm font-mono"
                      />
                    </div>
                    <div className="flex-1 min-w-[180px]">
                      <label className="block text-[11px] font-medium mb-1">Catatan Guru</label>
                      <input
                        type="text"
                        value={essayDrafts[q.id]?.feedback ?? ''}
                        onChange={(e) =>
                          setEssayDrafts((d) => ({
                            ...d,
                            [q.id]: { ...d[q.id], feedback: e.target.value },
                          }))
                        }
                        placeholder="Umpan balik opsional..."
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-sm"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSaveEssayGrade(q.id)}
                      className="rounded-lg bg-blue-600 text-white px-3.5 py-2 text-xs font-medium"
                    >
                      Simpan Nilai Esai
                    </button>
                  </div>
                ) : (
                  <p className="text-xs font-mono text-slate-600 dark:text-slate-400">
                    Skor Otomatis: {ans?.earned_score ?? 0} / {q.weight}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </Modal>

      <QuestionImportModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        bankId={selectedBankId}
        schoolId={schoolId}
        teacherId={teacherId}
        onImported={loadData}
      />
    </AppShell>
  );
};
