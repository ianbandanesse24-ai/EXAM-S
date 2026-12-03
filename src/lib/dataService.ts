import { isSupabaseConfigured, supabase } from './supabase';
import type {
  ActivityLog,
  Answer,
  ClassStudent,
  Exam,
  ExamClass,
  ExamQuestion,
  ExamSession,
  GlobalSettings,
  Profile,
  Question,
  QuestionBank,
  School,
  SchoolClass,
  SchoolDatabaseStats,
  SchoolLoginBranding,
  StudentQuestion,
  Subject,
  TeacherAssignment,
  UserRole,
  Violation,
  ViolationType,
} from '../types/database';

const SANDBOX_STORAGE_KEY = 'exams_sandbox_db_v1';
const SANDBOX_CHANNEL_NAME = 'exams_sandbox_realtime';
const PENDING_SYNC_OVERLAY_KEY = 'exams_supabase_pending_overlay_v1';

interface PendingSchoolOverlay {
  logo_url?: string;
  login_image_url?: string;
  login_title?: string;
  login_subtitle?: string;
  db_isolation_mode?: string;
  db_notes?: string;
}

interface PendingSyncOverlay {
  schools: Record<string, PendingSchoolOverlay>;
  global_settings: Partial<GlobalSettings>;
}

function readPendingOverlay(): PendingSyncOverlay {
  try {
    const raw = localStorage.getItem(PENDING_SYNC_OVERLAY_KEY);
    if (!raw) return { schools: {}, global_settings: {} };
    const parsed = JSON.parse(raw) as Partial<PendingSyncOverlay>;
    return {
      schools: parsed.schools || {},
      global_settings: parsed.global_settings || {},
    };
  } catch {
    return { schools: {}, global_settings: {} };
  }
}

function writePendingOverlay(overlay: PendingSyncOverlay) {
  try {
    localStorage.setItem(PENDING_SYNC_OVERLAY_KEY, JSON.stringify(overlay));
  } catch {
    // Abaikan jika storage penuh
  }
}

function mergeSchoolWithOverlay(s: School): School {
  const overlay = readPendingOverlay().schools[s.id] || readPendingOverlay().schools[s.code];
  if (!overlay) return s;
  return {
    ...s,
    logo_url: s.logo_url || overlay.logo_url || '',
    login_image_url: s.login_image_url || overlay.login_image_url || '',
    login_title: s.login_title || overlay.login_title || '',
    login_subtitle: s.login_subtitle || overlay.login_subtitle || '',
    db_isolation_mode: s.db_isolation_mode || overlay.db_isolation_mode || 'tenant_partition',
    db_notes: s.db_notes || overlay.db_notes || '',
  };
}

function stripSchoolExtensionFields<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const {
    login_image_url: _li,
    login_title: _lt,
    login_subtitle: _ls,
    db_isolation_mode: _dm,
    db_notes: _dn,
    ...rest
  } = obj;
  return rest;
}

function stripSettingsSyncFields<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const {
    auto_sync_supabase: _as,
    auto_sync_github: _ag,
    github_repo: _gr,
    github_branch: _gb,
    github_sync_path: _gp,
    last_supabase_sync_at: _ls,
    last_github_sync_at: _lg,
    last_github_sync_status: _lgs,
    ...rest
  } = obj;
  return rest;
}

async function runSupabaseSchemaAutoSync(): Promise<{
  synced: boolean;
  needsCredentials: boolean;
  method?: string;
  error?: string;
}> {
  if (!isSupabaseConfigured || !supabase) {
    return { synced: true, needsCredentials: false, method: 'sandbox' };
  }

  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.access_token) {
      const resp = await fetch('/api/sync-supabase', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'EXAMS-Developer',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({}),
      });
      const json = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        needsCredentials?: boolean;
        method?: string;
        error?: string;
      };
      if (resp.ok && json.ok) {
        await new Promise((r) => setTimeout(r, 400));
        return { synced: true, needsCredentials: false, method: json.method };
      }

      // Fallback ke RPC developer_sync_schema jika sudah terpasang di Supabase
      const { error: rpcErr } = await supabase.rpc('developer_sync_schema');
      if (!rpcErr) {
        await new Promise((r) => setTimeout(r, 400));
        return { synced: true, needsCredentials: false, method: 'rpc' };
      }

      return {
        synced: false,
        needsCredentials: Boolean(json.needsCredentials),
        error: json.error || rpcErr.message,
      };
    }
  } catch (err) {
    return { synced: false, needsCredentials: false, error: (err as Error).message };
  }

  return { synced: false, needsCredentials: true };
}

interface SandboxDB {
  global_settings: GlobalSettings;
  schools: School[];
  profiles: Array<Profile & { _password: string }>;
  classes: SchoolClass[];
  subjects: Subject[];
  teacher_assignments: TeacherAssignment[];
  class_students: ClassStudent[];
  question_banks: QuestionBank[];
  questions: Question[];
  exams: Exam[];
  exam_classes: ExamClass[];
  exam_questions: ExamQuestion[];
  exam_sessions: ExamSession[];
  answers: Answer[];
  violations: Violation[];
  activity_logs: ActivityLog[];
}

function nowIso(offsetMs = 0): string {
  return new Date(Date.now() + offsetMs).toISOString();
}

function uid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function createInitialSandbox(): SandboxDB {
  const schoolId = '11111111-1111-1111-1111-111111111111';
  const devId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const adminId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  const teacherId = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
  const studentId = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
  const student2Id = 'dddddddd-dddd-dddd-dddd-dddddddddd02';
  const class1Id = '22222222-2222-2222-2222-222222222222';
  const class2Id = '22222222-2222-2222-2222-222222222202';
  const subj1Id = '33333333-3333-3333-3333-333333333333';
  const subj2Id = '33333333-3333-3333-3333-333333333302';
  const bankId = '44444444-4444-4444-4444-444444444444';
  const exam1Id = '55555555-5555-5555-5555-555555555555';
  const exam2Id = '55555555-5555-5555-5555-555555555502';
  const q1 = '66666666-6666-6666-6666-666666666601';
  const q2 = '66666666-6666-6666-6666-666666666602';
  const q3 = '66666666-6666-6666-6666-666666666603';
  const q4 = '66666666-6666-6666-6666-666666666604';
  const q5 = '66666666-6666-6666-6666-666666666605';
  const ts = nowIso();

  return {
    global_settings: {
      id: 1,
      app_version: '1.0.0',
      maintenance_mode: false,
      default_max_students_per_school: 1500,
      auto_sync_supabase: true,
      auto_sync_github: false,
      github_repo: '',
      github_branch: 'main',
      github_sync_path: 'backups/exams-snapshot.json',
      last_supabase_sync_at: ts,
      last_github_sync_at: null,
      last_github_sync_status: '',
      updated_at: ts,
    },
    schools: [
      {
        id: schoolId,
        name: 'SMA Negeri 1 Nusantara',
        code: 'SMAN1',
        address: 'Jl. Pendidikan No. 10, Jakarta Pusat',
        logo_url: '',
        login_image_url: '',
        login_title: 'Portal Ujian SMA Negeri 1 Nusantara',
        login_subtitle: 'Gunakan NIS dan kode sekolah SMAN1 untuk memulai ujian terawasi.',
        db_isolation_mode: 'tenant_partition',
        db_notes: 'Database terisolasi aktif untuk SMA Negeri 1 Nusantara.',
        subscription_expires_at: nowIso(1000 * 60 * 60 * 24 * 365),
        status: 'active',
        max_students: 1500,
        default_violation_limit: 3,
        require_fullscreen: true,
        enable_watermark: true,
        created_at: ts,
        updated_at: ts,
      },
    ],
    profiles: [
      {
        id: devId,
        role: 'developer',
        school_id: null,
        full_name: 'Ian Bandanesse (Developer)',
        email: 'ian.bandanesse24@gmail.com',
        identifier: '1996122220242117',
        active_session_token: null,
        is_active: true,
        _password: 'Yuli@n12',
        created_at: ts,
        updated_at: ts,
      },
      {
        id: adminId,
        role: 'school_admin',
        school_id: schoolId,
        full_name: 'Siti Rahmawati, S.Pd',
        email: 'admin@sman1.sch.id',
        identifier: 'ADM-001',
        active_session_token: null,
        is_active: true,
        _password: 'AdminPass123!',
        created_at: ts,
        updated_at: ts,
      },
      {
        id: teacherId,
        role: 'teacher',
        school_id: schoolId,
        full_name: 'Budi Santoso, M.Pd',
        email: 'guru.mtk@sman1.sch.id',
        identifier: '198504122010011005',
        active_session_token: null,
        is_active: true,
        _password: 'GuruPass123!',
        created_at: ts,
        updated_at: ts,
      },
      {
        id: studentId,
        role: 'student',
        school_id: schoolId,
        full_name: 'Nadia Putri Kusuma',
        email: '2026001@sman1.app',
        identifier: '2026001',
        active_session_token: null,
        is_active: true,
        _password: 'SiswaPass123!',
        created_at: ts,
        updated_at: ts,
      },
      {
        id: student2Id,
        role: 'student',
        school_id: schoolId,
        full_name: 'Dimas Aditya Wijaya',
        email: '2026002@sman1.app',
        identifier: '2026002',
        active_session_token: null,
        is_active: true,
        _password: 'SiswaPass123!',
        created_at: ts,
        updated_at: ts,
      },
    ],
    classes: [
      { id: class1Id, school_id: schoolId, name: 'XII IPA 1', grade_level: 'XII', academic_year: '2026/2027', created_at: ts },
      { id: class2Id, school_id: schoolId, name: 'XII IPA 2', grade_level: 'XII', academic_year: '2026/2027', created_at: ts },
    ],
    subjects: [
      { id: subj1Id, school_id: schoolId, code: 'MTK-W', name: 'Matematika Wajib', created_at: ts },
      { id: subj2Id, school_id: schoolId, code: 'FIS-W', name: 'Fisika Terapan', created_at: ts },
    ],
    teacher_assignments: [
      { id: '77777777-0001-0001-0001-000000000001', school_id: schoolId, teacher_id: teacherId, class_id: class1Id, subject_id: subj1Id, created_at: ts },
      { id: '77777777-0001-0001-0001-000000000002', school_id: schoolId, teacher_id: teacherId, class_id: class2Id, subject_id: subj1Id, created_at: ts },
    ],
    class_students: [
      { id: '88888888-0001-0001-0001-000000000001', school_id: schoolId, class_id: class1Id, student_id: studentId, created_at: ts },
      { id: '88888888-0001-0001-0001-000000000002', school_id: schoolId, class_id: class1Id, student_id: student2Id, created_at: ts },
    ],
    question_banks: [
      {
        id: bankId,
        school_id: schoolId,
        teacher_id: teacherId,
        subject_id: subj1Id,
        title: 'Bank Soal Kalkulus & Aljabar XII',
        description: 'Kumpulan soal evaluasi semester ganjil',
        created_at: ts,
        updated_at: ts,
      },
    ],
    questions: [
      {
        id: q1,
        bank_id: bankId,
        school_id: schoolId,
        teacher_id: teacherId,
        type: 'multiple_choice',
        question_text: "Jika f(x) = 3x² - 4x + 5, maka nilai turunan pertama f'(2) adalah ...",
        image_url: null,
        options: [
          { id: 'a', text: '6' },
          { id: 'b', text: '8' },
          { id: 'c', text: '10' },
          { id: 'd', text: '12' },
        ],
        correct_answer: 'b',
        weight: 20,
        created_at: ts,
        updated_at: ts,
      },
      {
        id: q2,
        bank_id: bankId,
        school_id: schoolId,
        teacher_id: teacherId,
        type: 'complex_multiple_choice',
        question_text: 'Pilihlah pernyataan yang BENAR mengenai fungsi kuadrat y = x² - 6x + 8 (pilih lebih dari satu):',
        image_url: null,
        options: [
          { id: 'a', text: 'Memotong sumbu-x di (2,0) dan (4,0)' },
          { id: 'b', text: 'Sumbu simetri berada pada garis x = 3' },
          { id: 'c', text: 'Nilai minimum fungsi adalah 1' },
          { id: 'd', text: 'Kurva terbuka ke bawah' },
        ],
        correct_answer: ['a', 'b'],
        weight: 20,
        created_at: ts,
        updated_at: ts,
      },
      {
        id: q3,
        bank_id: bankId,
        school_id: schoolId,
        teacher_id: teacherId,
        type: 'true_false',
        question_text: 'Nilai limit lim (x→0) (sin 3x) / x sama dengan 3.',
        image_url: null,
        options: [
          { id: 'true', text: 'Benar' },
          { id: 'false', text: 'Salah' },
        ],
        correct_answer: 'true',
        weight: 15,
        created_at: ts,
        updated_at: ts,
      },
      {
        id: q4,
        bank_id: bankId,
        school_id: schoolId,
        teacher_id: teacherId,
        type: 'short_answer',
        question_text: 'Hitunglah nilai dari ²log(32) + ³log(27) = ... (tulis angka saja)',
        image_url: null,
        options: [],
        correct_answer: '8',
        weight: 20,
        created_at: ts,
        updated_at: ts,
      },
      {
        id: q5,
        bank_id: bankId,
        school_id: schoolId,
        teacher_id: teacherId,
        type: 'essay',
        question_text: 'Jelaskan langkah-langkah menentukan nilai maksimum lokal suatu fungsi menggunakan uji turunan pertama dan turunan kedua.',
        image_url: null,
        options: [],
        correct_answer: null,
        weight: 25,
        created_at: ts,
        updated_at: ts,
      },
    ],
    exams: [
      {
        id: exam1Id,
        school_id: schoolId,
        teacher_id: teacherId,
        subject_id: subj1Id,
        title: 'Ujian Tengah Semester — Matematika Wajib XII',
        description: 'Kerjakan dengan jujur. Dilarang membuka tab lain atau keluar dari layar penuh.',
        start_time: nowIso(-1000 * 60 * 60),
        end_time: nowIso(1000 * 60 * 60 * 24 * 14),
        duration_minutes: 60,
        token: 'MTK202',
        shuffle_questions: true,
        shuffle_options: true,
        passing_score: 75,
        max_violations: 3,
        show_score_to_student: true,
        status: 'published',
        created_at: ts,
        updated_at: ts,
      },
      {
        id: exam2Id,
        school_id: schoolId,
        teacher_id: teacherId,
        subject_id: subj1Id,
        title: 'Tryout UTBK Penalaran Matematika',
        description: 'Simulasi ujian standar nasional.',
        start_time: nowIso(1000 * 60 * 60 * 24 * 2),
        end_time: nowIso(1000 * 60 * 60 * 24 * 3),
        duration_minutes: 90,
        token: 'UTBK99',
        shuffle_questions: true,
        shuffle_options: true,
        passing_score: 70,
        max_violations: 3,
        show_score_to_student: true,
        status: 'published',
        created_at: ts,
        updated_at: ts,
      },
    ],
    exam_classes: [
      { id: 'ec-1', exam_id: exam1Id, class_id: class1Id },
      { id: 'ec-2', exam_id: exam2Id, class_id: class1Id },
    ],
    exam_questions: [
      { id: 'eq-1', exam_id: exam1Id, question_id: q1, order_index: 1, weight_override: null },
      { id: 'eq-2', exam_id: exam1Id, question_id: q2, order_index: 2, weight_override: null },
      { id: 'eq-3', exam_id: exam1Id, question_id: q3, order_index: 3, weight_override: null },
      { id: 'eq-4', exam_id: exam1Id, question_id: q4, order_index: 4, weight_override: null },
      { id: 'eq-5', exam_id: exam1Id, question_id: q5, order_index: 5, weight_override: null },
      { id: 'eq-6', exam_id: exam2Id, question_id: q1, order_index: 1, weight_override: null },
      { id: 'eq-7', exam_id: exam2Id, question_id: q4, order_index: 2, weight_override: null },
    ],
    exam_sessions: [
      {
        id: 'sess-sample-2',
        exam_id: exam1Id,
        student_id: student2Id,
        school_id: schoolId,
        status: 'completed',
        started_at: nowIso(-1000 * 60 * 45),
        finished_at: nowIso(-1000 * 60 * 12),
        last_heartbeat_at: nowIso(-1000 * 60 * 12),
        remaining_seconds: 1620,
        question_order: [q1, q2, q3, q4, q5],
        option_orders: {},
        objective_score: 75,
        essay_score: 0,
        total_score: 75,
        violation_count: 1,
        is_locked: false,
        extra_minutes: 0,
        created_at: ts,
        updated_at: ts,
      },
    ],
    answers: [
      {
        id: 'ans-sample-2-1',
        session_id: 'sess-sample-2',
        question_id: q1,
        answer_payload: 'b',
        is_flagged: false,
        is_correct: true,
        earned_score: 20,
        teacher_feedback: '',
        updated_at: ts,
      },
      {
        id: 'ans-sample-2-5',
        session_id: 'sess-sample-2',
        question_id: q5,
        answer_payload: "Langkah pertama cari titik stasioner dengan f'(x) = 0, lalu uji tanda f'(x) atau nilai f''(x) < 0 untuk maksimum lokal.",
        is_flagged: false,
        is_correct: null,
        earned_score: 0,
        teacher_feedback: '',
        updated_at: ts,
      },
    ],
    violations: [
      {
        id: 'viol-sample-2',
        session_id: 'sess-sample-2',
        exam_id: exam1Id,
        student_id: student2Id,
        school_id: schoolId,
        type: 'tab_switch',
        occurred_at: nowIso(-1000 * 60 * 30),
        detail: 'Siswa berpindah tab browser selama 4 detik',
      },
    ],
    activity_logs: [
      {
        id: 'log-1',
        school_id: schoolId,
        actor_id: teacherId,
        actor_name: 'Budi Santoso, M.Pd',
        actor_role: 'teacher',
        action: 'PUBLIKASI_UJIAN',
        target_type: 'exam',
        target_id: exam1Id,
        details: { title: 'Ujian Tengah Semester — Matematika Wajib XII' },
        created_at: nowIso(-1000 * 60 * 120),
      },
      {
        id: 'log-2',
        school_id: null,
        actor_id: devId,
        actor_name: 'Raka Pratama (Developer)',
        actor_role: 'developer',
        action: 'AKTIVASI_SEKOLAH',
        target_type: 'school',
        target_id: schoolId,
        details: { school_code: 'SMAN1' },
        created_at: nowIso(-1000 * 60 * 300),
      },
    ],
  };
}

function readSandbox(): SandboxDB {
  try {
    const raw = localStorage.getItem(SANDBOX_STORAGE_KEY);
    if (!raw) {
      const initial = createInitialSandbox();
      localStorage.setItem(SANDBOX_STORAGE_KEY, JSON.stringify(initial));
      return initial;
    }
    const parsed = JSON.parse(raw) as SandboxDB;
    const devIdx = parsed.profiles.findIndex(
      (p) => p.id === 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' || p.email === 'dev@exams.id'
    );
    if (devIdx !== -1 && parsed.profiles[devIdx].email !== 'ian.bandanesse24@gmail.com') {
      parsed.profiles[devIdx] = {
        ...parsed.profiles[devIdx],
        full_name: 'Ian Bandanesse (Developer)',
        email: 'ian.bandanesse24@gmail.com',
        identifier: '1996122220242117',
        _password: 'Yuli@n12',
        updated_at: nowIso(),
      };
      localStorage.setItem(SANDBOX_STORAGE_KEY, JSON.stringify(parsed));
    }
    let schoolMigrated = false;
    parsed.schools = (parsed.schools || []).map((s) => {
      if (
        s.login_image_url === undefined ||
        s.login_title === undefined ||
        s.login_subtitle === undefined ||
        s.db_isolation_mode === undefined ||
        s.db_notes === undefined
      ) {
        schoolMigrated = true;
        return {
          ...s,
          login_image_url: s.login_image_url ?? '',
          login_title: s.login_title ?? '',
          login_subtitle: s.login_subtitle ?? '',
          db_isolation_mode: s.db_isolation_mode ?? 'tenant_partition',
          db_notes: s.db_notes ?? '',
        };
      }
      return s;
    });
    if (schoolMigrated) {
      localStorage.setItem(SANDBOX_STORAGE_KEY, JSON.stringify(parsed));
    }
    if (
      parsed.global_settings &&
      (parsed.global_settings.auto_sync_supabase === undefined ||
        parsed.global_settings.auto_sync_github === undefined ||
        parsed.global_settings.github_repo === undefined)
    ) {
      parsed.global_settings = {
        ...parsed.global_settings,
        auto_sync_supabase: parsed.global_settings.auto_sync_supabase ?? true,
        auto_sync_github: parsed.global_settings.auto_sync_github ?? false,
        github_repo: parsed.global_settings.github_repo ?? '',
        github_branch: parsed.global_settings.github_branch ?? 'main',
        github_sync_path: parsed.global_settings.github_sync_path ?? 'backups/exams-snapshot.json',
        last_supabase_sync_at: parsed.global_settings.last_supabase_sync_at ?? null,
        last_github_sync_at: parsed.global_settings.last_github_sync_at ?? null,
        last_github_sync_status: parsed.global_settings.last_github_sync_status ?? '',
      };
      localStorage.setItem(SANDBOX_STORAGE_KEY, JSON.stringify(parsed));
    }
    return parsed;
  } catch {
    return createInitialSandbox();
  }
}

function writeSandbox(db: SandboxDB) {
  localStorage.setItem(SANDBOX_STORAGE_KEY, JSON.stringify(db));
  try {
    const ch = new BroadcastChannel(SANDBOX_CHANNEL_NAME);
    ch.postMessage({ type: 'db_updated', at: Date.now() });
    ch.close();
  } catch {
    // Abaikan jika BroadcastChannel tidak tersedia
  }
}

function stripPassword(p: Profile & { _password?: string }): Profile {
  const { _password: _ignored, ...rest } = p;
  return rest;
}

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

async function extractEdgeFunctionErrorMessage(error: unknown): Promise<string> {
  const errObj = error as { name?: string; message?: string; context?: Response } | null;
  if (errObj?.context && typeof errObj.context.json === 'function') {
    try {
      const cloned = errObj.context.clone();
      const body = (await cloned.json()) as { error?: string };
      if (body?.error) return body.error;
    } catch {
      // Abaikan jika body bukan JSON
    }
  }
  return errObj?.message || 'Gagal menghubungi server Edge Function.';
}

function isEdgeFunctionTransportError(error: unknown): boolean {
  const errObj = error as { name?: string; message?: string; context?: Response } | null;
  if (!errObj) return false;
  if (errObj.name === 'FunctionsFetchError' || errObj.name === 'FunctionsRelayError') return true;
  if (
    errObj.context &&
    (errObj.context.status === 404 || errObj.context.status === 502 || errObj.context.status === 503)
  ) {
    return true;
  }
  const msg = (errObj.message || '').toLowerCase();
  return (
    msg.includes('failed to send a request to the edge function') ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror')
  );
}

function formatRpcFallbackError(rpcErr: { message?: string } | null): string {
  const msg = rpcErr?.message || '';
  if (msg.toLowerCase().includes('could not find the function') || msg.toLowerCase().includes('schema cache')) {
    return 'Edge Function belum di-deploy dan fungsi database fallback belum tersedia. Jalankan ulang file supabase/schema.sql di SQL Editor Supabase Anda.';
  }
  return msg || 'Terjadi kesalahan saat menjalankan fungsi database.';
}

function isMissingRpcOrSchemaError(msg?: string): boolean {
  const lower = (msg || '').toLowerCase();
  return (
    lower.includes('could not find the function') ||
    lower.includes('schema cache') ||
    lower.includes('does not exist')
  );
}

async function compressImageToDataUrl(file: Blob, maxWidth: number, maxHeight: number): Promise<string> {
  if (file.type === 'image/svg+xml') {
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Gagal membaca SVG.')));
      reader.onerror = () => reject(new Error('Gagal membaca SVG.'));
      reader.readAsDataURL(file);
    });
  }

  return await new Promise<string>((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        let { width, height } = img;
        const ratio = Math.min(maxWidth / Math.max(1, width), maxHeight / Math.max(1, height), 1);
        width = Math.max(1, Math.round(width * ratio));
        height = Math.max(1, Math.round(height * ratio));

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          reject(new Error('Gagal memproses gambar.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const outType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        const dataUrl = canvas.toDataURL(outType, 0.85);
        URL.revokeObjectURL(objectUrl);
        resolve(dataUrl);
      } catch {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Gagal mengompresi gambar.'));
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      const reader = new FileReader();
      reader.onload = () =>
        typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Gagal membaca gambar.'));
      reader.onerror = () => reject(new Error('Gagal membaca gambar.'));
      reader.readAsDataURL(file);
    };
    img.src = objectUrl;
  });
}

export const dataService = {
  // === AUTHENTICATION & SESSION ===
  async login(params: {
    mode: 'staff' | 'student';
    emailOrIdentifier: string;
    schoolCode?: string;
    password: string;
    deviceToken: string;
  }): Promise<{ profile: Profile; school: School | null; kickedPrevious: boolean }> {
    let identifier = params.emailOrIdentifier.trim();
    if (params.mode === 'staff' && identifier.includes('/') && identifier.includes('@')) {
      const emailPart = identifier
        .split('/')
        .map((s) => s.trim())
        .find((s) => s.includes('@'));
      if (emailPart) identifier = emailPart;
    }

    const schoolCode = (params.schoolCode || '').trim().toLowerCase();
    let resolvedEmail =
      params.mode === 'student'
        ? `${identifier.toLowerCase()}@${schoolCode}.app`
        : identifier.toLowerCase();

    if (isSupabaseConfigured && supabase) {
      if (params.mode === 'staff' && !identifier.includes('@')) {
        const { data: staffEmail, error: resolveErr } = await supabase.rpc('resolve_staff_email', {
          p_identifier: identifier,
        });
        if (resolveErr) {
          throw new Error('Gagal mencari NIP staf. Silakan masuk menggunakan alamat email Anda.');
        }
        if (typeof staffEmail === 'string' && staffEmail) {
          resolvedEmail = staffEmail.toLowerCase();
        } else {
          throw new Error('NIP tidak ditemukan. Pastikan schema.sql terbaru sudah dijalankan atau masuk dengan email.');
        }
      }
      const { data: authData, error: authErr } = await supabase.auth.signInWithPassword({
        email: resolvedEmail,
        password: params.password,
      });
      if (authErr || !authData.user) {
        if (params.mode === 'student') {
          throw new Error('NIS, kode sekolah, atau kata sandi tidak valid.');
        }
        const rawMsg = authErr?.message || '';
        if (rawMsg.toLowerCase().includes('email not confirmed')) {
          throw new Error('Email akun belum terkonfirmasi di Supabase Auth.');
        }
        if (rawMsg.toLowerCase().includes('invalid login credentials') || !rawMsg) {
          throw new Error('Email/NIP atau kata sandi tidak valid.');
        }
        throw new Error(rawMsg);
      }

      const { data: profile, error: profErr } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', authData.user.id)
        .single();

      if (profErr || !profile) {
        await supabase.auth.signOut();
        throw new Error('Profil akun tidak ditemukan.');
      }
      if (!profile.is_active) {
        await supabase.auth.signOut();
        throw new Error('Akun Anda sedang dinonaktifkan. Hubungi Admin Sekolah.');
      }

      const { data: settings } = await supabase.from('global_settings').select('*').eq('id', 1).single();
      if (settings?.maintenance_mode && profile.role !== 'developer') {
        await supabase.auth.signOut();
        throw new Error('Sistem sedang dalam mode pemeliharaan oleh Developer.');
      }

      let school: School | null = null;
      if (profile.school_id) {
        const { data: sch } = await supabase.from('schools').select('*').eq('id', profile.school_id).single();
        school = sch;
        if (school && school.status !== 'active' && profile.role !== 'developer') {
          await supabase.auth.signOut();
          throw new Error('Status sekolah sedang tidak aktif.');
        }
      }

      const { data: claimRes } = await supabase.rpc('claim_single_device_session', {
        p_session_token: params.deviceToken,
      });

      return {
        profile: { ...profile, active_session_token: params.deviceToken },
        school,
        kickedPrevious: Boolean(claimRes?.kicked_previous),
      };
    }

    // Mode Sandbox Lokal (jika VITE_SUPABASE_URL belum diisi)
    const db = readSandbox();
    const found = db.profiles.find((p) => {
      if (params.mode === 'student') {
        const sch = db.schools.find((s) => s.id === p.school_id);
        return (
          p.role === 'student' &&
          p.identifier.toLowerCase() === identifier.toLowerCase() &&
          sch?.code.toLowerCase() === schoolCode &&
          p._password === params.password
        );
      }
      return (
        p.role !== 'student' &&
        (p.email.toLowerCase() === identifier.toLowerCase() || p.identifier.toLowerCase() === identifier.toLowerCase()) &&
        p._password === params.password
      );
    });

    if (!found) {
      throw new Error(
        params.mode === 'student'
          ? 'NIS, kode sekolah, atau kata sandi tidak valid.'
          : 'Email/NIP atau kata sandi tidak valid.'
      );
    }
    if (!found.is_active) {
      throw new Error('Akun Anda sedang dinonaktifkan.');
    }
    if (db.global_settings.maintenance_mode && found.role !== 'developer') {
      throw new Error('Sistem sedang dalam mode pemeliharaan oleh Developer.');
    }

    const school = found.school_id ? db.schools.find((s) => s.id === found.school_id) || null : null;
    if (school && school.status !== 'active' && found.role !== 'developer') {
      throw new Error('Status sekolah sedang tidak aktif.');
    }

    const kickedPrevious = Boolean(found.active_session_token && found.active_session_token !== params.deviceToken);
    found.active_session_token = params.deviceToken;
    if (kickedPrevious) {
      db.activity_logs.unshift({
        id: uid(),
        school_id: found.school_id,
        actor_id: found.id,
        actor_name: found.full_name,
        actor_role: found.role,
        action: 'PERANGKAT_GANDA_TERDETEKSI',
        target_type: 'profile',
        target_id: found.id,
        details: { message: 'Sesi perangkat sebelumnya dikeluarkan otomatis' },
        created_at: nowIso(),
      });
    }
    writeSandbox(db);

    return { profile: stripPassword(found), school, kickedPrevious };
  },

  async verifyActiveSession(userId: string, deviceToken: string): Promise<boolean> {
    if (isSupabaseConfigured && supabase) {
      const { data } = await supabase
        .from('profiles')
        .select('active_session_token, is_active')
        .eq('id', userId)
        .single();
      if (!data || !data.is_active) return false;
      return !data.active_session_token || data.active_session_token === deviceToken;
    }
    const db = readSandbox();
    const p = db.profiles.find((u) => u.id === userId);
    if (!p || !p.is_active) return false;
    return !p.active_session_token || p.active_session_token === deviceToken;
  },

  async logout(userId?: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      if (userId) {
        await supabase.from('profiles').update({ active_session_token: null }).eq('id', userId);
      }
      await supabase.auth.signOut();
      return;
    }
    if (userId) {
      const db = readSandbox();
      const p = db.profiles.find((u) => u.id === userId);
      if (p) {
        p.active_session_token = null;
        writeSandbox(db);
      }
    }
  },

  async restoreSupabaseSession(deviceToken: string): Promise<{ profile: Profile; school: School | null } | null> {
    if (!isSupabaseConfigured || !supabase) return null;
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return null;

    const { data: profile } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', session.user.id)
      .single();
    if (!profile || !profile.is_active) return null;
    if (profile.active_session_token && profile.active_session_token !== deviceToken) {
      await supabase.auth.signOut();
      return null;
    }

    let school: School | null = null;
    if (profile.school_id) {
      const { data: sch } = await supabase.from('schools').select('*').eq('id', profile.school_id).single();
      school = sch;
    }
    return { profile, school };
  },

  // === GLOBAL SETTINGS & DEVELOPER ===
  async getGlobalSettings(): Promise<GlobalSettings> {
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.from('global_settings').select('*').eq('id', 1).single();
      if (error) throw error;
      const pendingCfg = readPendingOverlay().global_settings;
      return {
        ...data,
        auto_sync_supabase: data.auto_sync_supabase ?? pendingCfg.auto_sync_supabase ?? true,
        auto_sync_github: data.auto_sync_github ?? pendingCfg.auto_sync_github ?? false,
        github_repo: data.github_repo ?? pendingCfg.github_repo ?? '',
        github_branch: data.github_branch ?? pendingCfg.github_branch ?? 'main',
        github_sync_path: data.github_sync_path ?? pendingCfg.github_sync_path ?? 'backups/exams-snapshot.json',
        last_supabase_sync_at: data.last_supabase_sync_at ?? pendingCfg.last_supabase_sync_at ?? null,
        last_github_sync_at: data.last_github_sync_at ?? pendingCfg.last_github_sync_at ?? null,
        last_github_sync_status: data.last_github_sync_status ?? pendingCfg.last_github_sync_status ?? '',
      };
    }
    return readSandbox().global_settings;
  },

  async updateGlobalSettings(patch: Partial<GlobalSettings>): Promise<GlobalSettings> {
    if (isSupabaseConfigured && supabase) {
      const attemptUpdate = () =>
        supabase!.from('global_settings').update(patch).eq('id', 1).select().single();

      let { data, error } = await attemptUpdate();

      if (error && isMissingRpcOrSchemaError(error.message)) {
        const syncRes = await runSupabaseSchemaAutoSync();
        if (syncRes.synced) {
          const retry = await attemptUpdate();
          data = retry.data;
          error = retry.error;
        }
      }

      if (error && isMissingRpcOrSchemaError(error.message)) {
        // Simpan pengaturan sinkronisasi ke overlay lokal agar fitur tetap berjalan,
        // lalu simpan field inti ke global_settings Supabase
        const overlay = readPendingOverlay();
        overlay.global_settings = { ...overlay.global_settings, ...patch };
        writePendingOverlay(overlay);

        const corePatch = stripSettingsSyncFields(patch as Record<string, unknown>);
        const coreRes =
          Object.keys(corePatch).length > 0
            ? await supabase.from('global_settings').update(corePatch).eq('id', 1).select().single()
            : await supabase.from('global_settings').select('*').eq('id', 1).single();
        if (coreRes.error) throw new Error(coreRes.error.message);

        return {
          ...coreRes.data,
          auto_sync_supabase: overlay.global_settings.auto_sync_supabase ?? true,
          auto_sync_github: overlay.global_settings.auto_sync_github ?? false,
          github_repo: overlay.global_settings.github_repo ?? '',
          github_branch: overlay.global_settings.github_branch ?? 'main',
          github_sync_path: overlay.global_settings.github_sync_path ?? 'backups/exams-snapshot.json',
          last_supabase_sync_at: overlay.global_settings.last_supabase_sync_at ?? null,
          last_github_sync_at: overlay.global_settings.last_github_sync_at ?? null,
          last_github_sync_status: overlay.global_settings.last_github_sync_status ?? '',
        };
      }

      if (error) {
        throw new Error(error.message);
      }

      const overlay = readPendingOverlay();
      if (Object.keys(overlay.global_settings).length > 0) {
        overlay.global_settings = {};
        writePendingOverlay(overlay);
      }
      return data;
    }
    const db = readSandbox();
    db.global_settings = { ...db.global_settings, ...patch, updated_at: nowIso() };
    writeSandbox(db);
    return db.global_settings;
  },

  async getSupabaseSyncCapabilities(): Promise<{
    dbUrlConfigured: boolean;
    accessTokenConfigured: boolean;
    projectRefDetected: boolean;
  }> {
    try {
      const res = await fetch('/api/supabase-sync-status');
      if (!res.ok) {
        return { dbUrlConfigured: false, accessTokenConfigured: false, projectRefDetected: false };
      }
      const data = (await res.json()) as {
        dbUrlConfigured?: boolean;
        accessTokenConfigured?: boolean;
        projectRefDetected?: boolean;
      };
      return {
        dbUrlConfigured: Boolean(data.dbUrlConfigured),
        accessTokenConfigured: Boolean(data.accessTokenConfigured),
        projectRefDetected: Boolean(data.projectRefDetected),
      };
    } catch {
      return { dbUrlConfigured: false, accessTokenConfigured: false, projectRefDetected: false };
    }
  },

  async checkSupabaseSchemaHealth(): Promise<{
    schoolColumnsReady: boolean;
    syncColumnsReady: boolean;
    storageReady: boolean;
    allReady: boolean;
  }> {
    if (!isSupabaseConfigured || !supabase) {
      return { schoolColumnsReady: true, syncColumnsReady: true, storageReady: true, allReady: true };
    }

    const [schoolCheck, syncCheck, bucketCheck] = await Promise.all([
      supabase
        .from('schools')
        .select('id, login_image_url, login_title, login_subtitle, db_isolation_mode, db_notes')
        .limit(1),
      supabase
        .from('global_settings')
        .select('id, auto_sync_supabase, auto_sync_github, github_repo, last_supabase_sync_at')
        .eq('id', 1)
        .maybeSingle(),
      supabase.rpc('ensure_school_assets_bucket'),
    ]);

    const schoolColumnsReady = !schoolCheck.error;
    const syncColumnsReady = !syncCheck.error;
    const storageReady = !bucketCheck.error;
    return {
      schoolColumnsReady,
      syncColumnsReady,
      storageReady,
      allReady: schoolColumnsReady && syncColumnsReady && storageReady,
    };
  },

  async syncSupabaseAll(actor?: Profile | null): Promise<{
    syncedAt: string;
    schemaSynced: boolean;
    pushedPending: number;
    needsSqlSetup: boolean;
    message: string;
  }> {
    const ts = nowIso();
    if (!isSupabaseConfigured || !supabase) {
      const db = readSandbox();
      db.global_settings.last_supabase_sync_at = ts;
      writeSandbox(db);
      return {
        syncedAt: ts,
        schemaSynced: true,
        pushedPending: 0,
        needsSqlSetup: false,
        message: 'Sinkronisasi sandbox lokal selesai.',
      };
    }

    const schemaResult = await runSupabaseSchemaAutoSync();
    const health = await this.checkSupabaseSchemaHealth();
    let pushedPending = 0;

    // Dorong seluruh perubahan sekolah & pengaturan yang sempat tersimpan di overlay lokal ke Supabase
    const overlay = readPendingOverlay();
    if (health.schoolColumnsReady && Object.keys(overlay.schools).length > 0) {
      for (const [schoolIdOrCode, patch] of Object.entries(overlay.schools)) {
        const query = schoolIdOrCode.includes('-')
          ? supabase.from('schools').update(patch).eq('id', schoolIdOrCode)
          : supabase.from('schools').update(patch).eq('code', schoolIdOrCode);
        const { error } = await query;
        if (!error) {
          delete overlay.schools[schoolIdOrCode];
          pushedPending++;
        }
      }
      writePendingOverlay(overlay);
    }

    if (health.syncColumnsReady) {
      const nextGlobalPatch: Partial<GlobalSettings> = {
        ...overlay.global_settings,
        last_supabase_sync_at: ts,
      };
      const { error: gErr } = await supabase.from('global_settings').update(nextGlobalPatch).eq('id', 1);
      if (!gErr && Object.keys(overlay.global_settings).length > 0) {
        overlay.global_settings = {};
        writePendingOverlay(overlay);
        pushedPending++;
      }
    }

    if (actor && health.allReady) {
      await supabase.from('activity_logs').insert({
        school_id: null,
        actor_id: actor.id,
        actor_name: actor.full_name,
        actor_role: actor.role,
        action: 'SINKRON_SUPABASE',
        target_type: 'database',
        target_id: 'all',
        details: {
          schema_synced: schemaResult.synced,
          method: schemaResult.method || 'health_check',
          pushed_pending: pushedPending,
        },
      });
    }

    const needsSqlSetup = !health.allReady && !schemaResult.synced;
    const message = health.allReady
      ? `Seluruh perubahan skema & data berhasil disinkronkan ke Supabase (${pushedPending > 0 ? `${pushedPending} perubahan tertunda diterapkan` : 'terkini'}).`
      : 'Data utama tersinkron, namun kolom skema baru Supabase memerlukan SUPABASE_DB_URL / SUPABASE_ACCESS_TOKEN di Secrets atau jalankan SQL migrasi 1 kali.';

    return {
      syncedAt: ts,
      schemaSynced: schemaResult.synced || health.allReady,
      pushedPending,
      needsSqlSetup,
      message,
    };
  },

  subscribeDeveloperRealtime(onChange: (tableName?: string) => void): () => void {
    if (isSupabaseConfigured && supabase) {
      const channel = supabase
        .channel('developer-auto-sync')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'schools' }, () => onChange('schools'))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => onChange('profiles'))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'classes' }, () => onChange('classes'))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'subjects' }, () => onChange('subjects'))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'teacher_assignments' }, () =>
          onChange('teacher_assignments')
        )
        .on('postgres_changes', { event: '*', schema: 'public', table: 'class_students' }, () =>
          onChange('class_students')
        )
        .on('postgres_changes', { event: '*', schema: 'public', table: 'question_banks' }, () =>
          onChange('question_banks')
        )
        .on('postgres_changes', { event: '*', schema: 'public', table: 'questions' }, () => onChange('questions'))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'exams' }, () => onChange('exams'))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'exam_sessions' }, () =>
          onChange('exam_sessions')
        )
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'activity_logs' }, () =>
          onChange('activity_logs')
        )
        .on('postgres_changes', { event: '*', schema: 'public', table: 'global_settings' }, () =>
          onChange('global_settings')
        )
        .subscribe();
      return () => {
        supabase?.removeChannel(channel);
      };
    }

    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel(SANDBOX_CHANNEL_NAME);
      bc.onmessage = () => onChange('sandbox');
    } catch {
      // ignore
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key === SANDBOX_STORAGE_KEY) onChange('sandbox');
    };
    window.addEventListener('storage', onStorage);
    return () => {
      bc?.close();
      window.removeEventListener('storage', onStorage);
    };
  },

  async getGitHubServerConfigStatus(): Promise<{ serverConfigured: boolean }> {
    try {
      const res = await fetch('/api/github-sync-status');
      if (!res.ok) return { serverConfigured: false };
      const data = (await res.json()) as { serverConfigured?: boolean };
      return { serverConfigured: Boolean(data?.serverConfigured) };
    } catch {
      return { serverConfigured: false };
    }
  },

  async syncSnapshotToGitHub(params: {
    repo: string;
    branch: string;
    path: string;
    reason: string;
    actor?: Profile | null;
  }): Promise<{ syncedAt: string; commitUrl?: string }> {
    const repo = params.repo.trim();
    const branch = params.branch.trim() || 'main';
    const path = (params.path.trim() || 'backups/exams-snapshot.json').replace(/^\/+/, '');
    if (!repo) {
      throw new Error('Repositori GitHub (owner/repo) belum diisi.');
    }

    // Siapkan snapshot konfigurasi & ringkasan data lengkap (tanpa kredensial/data biner besar)
    const [dash, cfg] = await Promise.all([this.getDeveloperDashboardData(), this.getGlobalSettings()]);
    const sanitizedSchools = dash.schools.map((s) => ({
      ...s,
      logo_url: s.logo_url?.startsWith('data:') ? '[embedded-logo]' : s.logo_url,
      login_image_url: s.login_image_url?.startsWith('data:') ? '[embedded-login-image]' : s.login_image_url,
    }));

    const snapshot = {
      app: "[EXAM'S]",
      version: cfg.app_version,
      reason: params.reason,
      schema_features: [
        'schools_custom_login_and_isolation',
        'global_settings_auto_sync',
        'bucket_school_assets_and_question_images',
        'supabase_realtime_all_tables',
      ],
      summary: {
        schools: sanitizedSchools.length,
        school_admins: dash.profiles.filter((p) => p.role === 'school_admin').length,
        teachers: dash.profiles.filter((p) => p.role === 'teacher').length,
        students: dash.profiles.filter((p) => p.role === 'student').length,
        exams: dash.exams.length,
        exam_sessions: dash.sessions.length,
      },
      global_settings: {
        app_version: cfg.app_version,
        maintenance_mode: cfg.maintenance_mode,
        default_max_students_per_school: cfg.default_max_students_per_school,
        auto_sync_supabase: cfg.auto_sync_supabase,
        auto_sync_github: cfg.auto_sync_github,
        github_repo: repo,
        github_branch: branch,
        github_sync_path: path,
        last_supabase_sync_at: cfg.last_supabase_sync_at,
      },
      schools: sanitizedSchools,
      exams: dash.exams.map((e) => ({
        id: e.id,
        school_id: e.school_id,
        title: e.title,
        status: e.status,
        duration_minutes: e.duration_minutes,
        start_time: e.start_time,
        end_time: e.end_time,
      })),
      recent_logs: dash.logs.slice(0, 50),
    };

    const bodyPayload = {
      repo,
      branch,
      path,
      reason: params.reason,
      snapshot,
    };

    let resultData: { syncedAt?: string; commitUrl?: string; error?: string } | null = null;

    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.functions.invoke('sync-github', {
        body: bodyPayload,
      });

      if (error) {
        if (isEdgeFunctionTransportError(error)) {
          const {
            data: { session },
          } = await supabase.auth.getSession();
          const res = await fetch('/api/sync-github', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'EXAMS-Developer',
              ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
            },
            body: JSON.stringify(bodyPayload),
          });
          const fallbackJson = (await res.json().catch(() => ({}))) as {
            syncedAt?: string;
            commitUrl?: string;
            error?: string;
          };
          if (!res.ok || fallbackJson?.error) {
            throw new Error(fallbackJson?.error || 'Gagal menyinkronkan ke GitHub melalui server.');
          }
          resultData = fallbackJson;
        } else {
          throw new Error(await extractEdgeFunctionErrorMessage(error));
        }
      } else {
        if (data?.error) throw new Error(data.error);
        resultData = data as { syncedAt?: string; commitUrl?: string };
      }
    } else {
      const res = await fetch('/api/sync-github', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'EXAMS-Developer',
        },
        body: JSON.stringify(bodyPayload),
      });
      const json = (await res.json().catch(() => ({}))) as {
        syncedAt?: string;
        commitUrl?: string;
        error?: string;
      };
      if (!res.ok || json?.error) {
        throw new Error(json?.error || 'Gagal menyinkronkan ke GitHub.');
      }
      resultData = json;
    }

    const syncedAt = resultData?.syncedAt || nowIso();
    const statusText = `Tersinkron (${params.reason})`;

    try {
      await this.updateGlobalSettings({
        last_github_sync_at: syncedAt,
        last_github_sync_status: statusText,
      });
    } catch {
      // Abaikan
    }

    if (params.actor) {
      if (isSupabaseConfigured && supabase) {
        await supabase.from('activity_logs').insert({
          school_id: null,
          actor_id: params.actor.id,
          actor_name: params.actor.full_name,
          actor_role: params.actor.role,
          action: 'SINKRON_GITHUB',
          target_type: 'github',
          target_id: repo,
          details: { branch, path, reason: params.reason },
        });
      } else {
        const db = readSandbox();
        db.activity_logs.unshift({
          id: uid(),
          school_id: null,
          actor_id: params.actor.id,
          actor_name: params.actor.full_name,
          actor_role: params.actor.role,
          action: 'SINKRON_GITHUB',
          target_type: 'github',
          target_id: repo,
          details: { branch, path, reason: params.reason },
          created_at: syncedAt,
        });
        writeSandbox(db);
      }
    }

    return { syncedAt, commitUrl: resultData?.commitUrl };
  },

  async getDeveloperDashboardData(): Promise<{
    schools: School[];
    profiles: Profile[];
    exams: Exam[];
    sessions: ExamSession[];
    logs: ActivityLog[];
  }> {
    if (isSupabaseConfigured && supabase) {
      const [schoolsRes, profRes, examsRes, sessRes, logsRes] = await Promise.all([
        supabase.from('schools').select('*').order('created_at', { ascending: false }),
        supabase.from('profiles').select('*').order('created_at', { ascending: false }),
        supabase.from('exams').select('*'),
        supabase.from('exam_sessions').select('*'),
        supabase.from('activity_logs').select('*').order('created_at', { ascending: false }).limit(100),
      ]);
      return {
        schools: ((schoolsRes.data || []) as School[]).map(mergeSchoolWithOverlay),
        profiles: profRes.data || [],
        exams: examsRes.data || [],
        sessions: sessRes.data || [],
        logs: logsRes.data || [],
      };
    }
    const db = readSandbox();
    return {
      schools: db.schools,
      profiles: db.profiles.map(stripPassword),
      exams: db.exams,
      sessions: db.exam_sessions,
      logs: db.activity_logs,
    };
  },

  async upsertSchool(school: Partial<School> & { name: string; code: string }, actor: Profile): Promise<School> {
    if (isSupabaseConfigured && supabase) {
      const payload = {
        ...school,
        code: school.code.trim().toUpperCase(),
      };
      const runUpsert = () =>
        school.id
          ? supabase!.from('schools').update(payload).eq('id', school.id).select().single()
          : supabase!.from('schools').insert(payload).select().single();

      let { data, error } = await runUpsert();

      if (error && isMissingRpcOrSchemaError(error.message)) {
        const syncRes = await runSupabaseSchemaAutoSync();
        if (syncRes.synced) {
          const retry = await runUpsert();
          data = retry.data;
          error = retry.error;
        }
      }

      if (error && isMissingRpcOrSchemaError(error.message)) {
        // Fallback aman: simpan kolom inti sekolah ke Supabase + simpan atribut branding/DB kustom ke overlay lokal
        // agar langsung berfungsi dan otomatis terdorong saat migrasi skema selesai
        const corePayload = stripSchoolExtensionFields(payload as Record<string, unknown>);
        const coreRes = school.id
          ? await supabase.from('schools').update(corePayload).eq('id', school.id).select().single()
          : await supabase.from('schools').insert(corePayload).select().single();

        if (coreRes.error) {
          throw new Error(coreRes.error.message);
        }

        const savedCore = coreRes.data as School;
        const overlay = readPendingOverlay();
        overlay.schools[savedCore.id] = {
          ...(overlay.schools[savedCore.id] || {}),
          ...(payload.logo_url !== undefined ? { logo_url: payload.logo_url } : {}),
          ...(payload.login_image_url !== undefined ? { login_image_url: payload.login_image_url } : {}),
          ...(payload.login_title !== undefined ? { login_title: payload.login_title } : {}),
          ...(payload.login_subtitle !== undefined ? { login_subtitle: payload.login_subtitle } : {}),
          ...(payload.db_isolation_mode !== undefined ? { db_isolation_mode: payload.db_isolation_mode } : {}),
          ...(payload.db_notes !== undefined ? { db_notes: payload.db_notes } : {}),
        };
        writePendingOverlay(overlay);

        await supabase.from('activity_logs').insert({
          school_id: savedCore.id,
          actor_id: actor.id,
          actor_name: actor.full_name,
          actor_role: actor.role,
          action: school.id ? 'UBAH_SEKOLAH' : 'TAMBAH_SEKOLAH',
          target_type: 'school',
          target_id: savedCore.id,
          details: { name: savedCore.name, code: savedCore.code, pending_schema_sync: true },
        });
        return mergeSchoolWithOverlay(savedCore);
      }

      if (error) {
        throw new Error(error.message);
      }

      const overlay = readPendingOverlay();
      if (overlay.schools[data.id]) {
        delete overlay.schools[data.id];
        writePendingOverlay(overlay);
      }

      await supabase.from('activity_logs').insert({
        school_id: data.id,
        actor_id: actor.id,
        actor_name: actor.full_name,
        actor_role: actor.role,
        action: school.id ? 'UBAH_SEKOLAH' : 'TAMBAH_SEKOLAH',
        target_type: 'school',
        target_id: data.id,
        details: { name: data.name, code: data.code },
      });
      return data;
    }

    const db = readSandbox();
    const ts = nowIso();
    const cleanCode = school.code.trim().toUpperCase();
    if (!school.id && db.schools.some((s) => s.code === cleanCode)) {
      throw new Error(`Kode sekolah ${cleanCode} sudah terdaftar.`);
    }

    let saved: School;
    if (school.id) {
      const idx = db.schools.findIndex((s) => s.id === school.id);
      if (idx === -1) throw new Error('Sekolah tidak ditemukan.');
      saved = { ...db.schools[idx], ...school, code: cleanCode, updated_at: ts };
      db.schools[idx] = saved;
    } else {
      saved = {
        id: uid(),
        name: school.name,
        code: cleanCode,
        address: school.address || '',
        logo_url: school.logo_url || '',
        login_image_url: school.login_image_url || '',
        login_title: school.login_title || '',
        login_subtitle: school.login_subtitle || '',
        db_isolation_mode: school.db_isolation_mode || 'tenant_partition',
        db_notes: school.db_notes || '',
        subscription_expires_at: school.subscription_expires_at || nowIso(1000 * 60 * 60 * 24 * 365),
        status: school.status || 'active',
        max_students: school.max_students || db.global_settings.default_max_students_per_school,
        default_violation_limit: school.default_violation_limit || 3,
        require_fullscreen: school.require_fullscreen ?? true,
        enable_watermark: school.enable_watermark ?? true,
        created_at: ts,
        updated_at: ts,
      };
      db.schools.unshift(saved);
    }

    db.activity_logs.unshift({
      id: uid(),
      school_id: saved.id,
      actor_id: actor.id,
      actor_name: actor.full_name,
      actor_role: actor.role,
      action: school.id ? 'UBAH_SEKOLAH' : 'TAMBAH_SEKOLAH',
      target_type: 'school',
      target_id: saved.id,
      details: { name: saved.name, code: saved.code },
      created_at: ts,
    });
    writeSandbox(db);
    return saved;
  },

  async deleteSchool(schoolId: string, actor: Profile): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('schools').delete().eq('id', schoolId);
      if (error) throw error;
      await supabase.from('activity_logs').insert({
        actor_id: actor.id,
        actor_name: actor.full_name,
        actor_role: actor.role,
        action: 'HAPUS_SEKOLAH',
        target_type: 'school',
        target_id: schoolId,
      });
      return;
    }
    const db = readSandbox();
    const target = db.schools.find((s) => s.id === schoolId);
    db.schools = db.schools.filter((s) => s.id !== schoolId);
    db.profiles = db.profiles.filter((p) => p.school_id !== schoolId);
    db.classes = db.classes.filter((c) => c.school_id !== schoolId);
    db.subjects = db.subjects.filter((s) => s.school_id !== schoolId);
    db.activity_logs.unshift({
      id: uid(),
      school_id: null,
      actor_id: actor.id,
      actor_name: actor.full_name,
      actor_role: actor.role,
      action: 'HAPUS_SEKOLAH',
      target_type: 'school',
      target_id: schoolId,
      details: { name: target?.name },
      created_at: nowIso(),
    });
    writeSandbox(db);
  },

  async getSchoolLoginBranding(schoolCode: string): Promise<SchoolLoginBranding | null> {
    const clean = schoolCode.trim().toUpperCase();
    if (!clean) return null;

    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.rpc('get_school_login_branding', { p_code: clean });
      if (!error && data) {
        const b = data as SchoolLoginBranding;
        const ov = readPendingOverlay().schools[b.id] || readPendingOverlay().schools[b.code];
        return ov
          ? {
              ...b,
              logo_url: b.logo_url || ov.logo_url || '',
              login_image_url: b.login_image_url || ov.login_image_url || '',
              login_title: b.login_title || ov.login_title || '',
              login_subtitle: b.login_subtitle || ov.login_subtitle || '',
            }
          : b;
      }
      return null;
    }

    const db = readSandbox();
    const found = db.schools.find((s) => s.code.trim().toUpperCase() === clean);
    if (!found) return null;
    return {
      id: found.id,
      name: found.name,
      code: found.code,
      logo_url: found.logo_url || '',
      login_image_url: found.login_image_url || '',
      login_title: found.login_title || '',
      login_subtitle: found.login_subtitle || '',
      status: found.status,
    };
  },

  async uploadSchoolAsset(
    file: File | Blob,
    schoolId: string,
    kind: 'login' | 'logo',
    fileName = 'asset.png'
  ): Promise<string> {
    const allowedMimes = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];
    const mime = file.type || 'image/png';
    const maxBytes = 3 * 1024 * 1024;

    if (!allowedMimes.includes(mime)) {
      throw new Error('Format gambar harus PNG, JPG, WEBP, atau SVG.');
    }
    if (file.size > maxBytes) {
      throw new Error('Ukuran gambar aset sekolah maksimal 3 MB.');
    }

    const extMap: Record<string, string> = {
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'image/webp': 'webp',
      'image/svg+xml': 'svg',
    };
    const rawExt = fileName.split('.').pop()?.toLowerCase();
    const ext = rawExt && ['png', 'jpg', 'jpeg', 'webp', 'svg'].includes(rawExt) ? rawExt : extMap[mime] || 'png';

    if (isSupabaseConfigured && supabase) {
      const objectPath = `${schoolId}/${kind}-${uid()}.${ext}`;
      let uploadRes = await supabase.storage
        .from('school-assets')
        .upload(objectPath, file, {
          contentType: mime,
          upsert: true,
        });

      if (uploadRes.error && uploadRes.error.message.toLowerCase().includes('bucket not found')) {
        const { error: ensureErr } = await supabase.rpc('ensure_school_assets_bucket');
        if (!ensureErr) {
          uploadRes = await supabase.storage
            .from('school-assets')
            .upload(objectPath, file, {
              contentType: mime,
              upsert: true,
            });
        }
      }

      if (uploadRes.error) {
        if (uploadRes.error.message.toLowerCase().includes('bucket not found')) {
          return await compressImageToDataUrl(
            file,
            kind === 'login' ? 1200 : 256,
            kind === 'login' ? 720 : 256
          );
        }
        throw new Error(`Gagal mengunggah aset sekolah ke Supabase Storage: ${uploadRes.error.message}`);
      }
      const { data: pub } = supabase.storage.from('school-assets').getPublicUrl(uploadRes.data.path);
      return pub.publicUrl;
    }

    return await compressImageToDataUrl(file, kind === 'login' ? 1200 : 256, kind === 'login' ? 720 : 256);
  },

  async getSchoolDatabaseStats(schoolId: string): Promise<SchoolDatabaseStats> {
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.rpc('developer_get_school_database_stats', {
        p_school_id: schoolId,
      });
      if (!error && data) {
        return data as SchoolDatabaseStats;
      }
      if (error && !isMissingRpcOrSchemaError(error.message)) {
        throw new Error(error.message);
      }

      // Fallback langsung via RLS Developer jika RPC belum dijalankan di SQL Editor
      const [
        profRes,
        clsRes,
        subjRes,
        bankRes,
        qRes,
        examRes,
        sessRes,
        violRes,
        logsRes,
      ] = await Promise.all([
        supabase.from('profiles').select('role').eq('school_id', schoolId),
        supabase.from('classes').select('id', { count: 'exact', head: true }).eq('school_id', schoolId),
        supabase.from('subjects').select('id', { count: 'exact', head: true }).eq('school_id', schoolId),
        supabase.from('question_banks').select('id', { count: 'exact', head: true }).eq('school_id', schoolId),
        supabase.from('questions').select('id', { count: 'exact', head: true }).eq('school_id', schoolId),
        supabase.from('exams').select('id', { count: 'exact', head: true }).eq('school_id', schoolId),
        supabase.from('exam_sessions').select('id').eq('school_id', schoolId),
        supabase.from('violations').select('id', { count: 'exact', head: true }).eq('school_id', schoolId),
        supabase
          .from('activity_logs')
          .select('created_at', { count: 'exact' })
          .eq('school_id', schoolId)
          .order('created_at', { ascending: false })
          .limit(1),
      ]);

      const profs = (profRes.data || []) as Array<{ role: UserRole }>;
      const sessionIds = ((sessRes.data || []) as Array<{ id: string }>).map((s) => s.id);
      let answersCount = 0;
      if (sessionIds.length > 0) {
        const ansRes = await supabase
          .from('answers')
          .select('id', { count: 'exact', head: true })
          .in('session_id', sessionIds);
        answersCount = ansRes.count || 0;
      }

      return {
        school_id: schoolId,
        admins: profs.filter((p) => p.role === 'school_admin').length,
        teachers: profs.filter((p) => p.role === 'teacher').length,
        students: profs.filter((p) => p.role === 'student').length,
        classes: clsRes.count || 0,
        subjects: subjRes.count || 0,
        question_banks: bankRes.count || 0,
        questions: qRes.count || 0,
        exams: examRes.count || 0,
        exam_sessions: sessionIds.length,
        answers: answersCount,
        violations: violRes.count || 0,
        activity_logs: logsRes.count || 0,
        last_activity_at: logsRes.data?.[0]?.created_at || null,
      };
    }

    const db = readSandbox();
    const sessionIds = new Set(db.exam_sessions.filter((s) => s.school_id === schoolId).map((s) => s.id));
    const logs = db.activity_logs.filter((l) => l.school_id === schoolId);
    const lastActivity = logs.length > 0 ? logs[0].created_at : null;

    return {
      school_id: schoolId,
      admins: db.profiles.filter((p) => p.school_id === schoolId && p.role === 'school_admin').length,
      teachers: db.profiles.filter((p) => p.school_id === schoolId && p.role === 'teacher').length,
      students: db.profiles.filter((p) => p.school_id === schoolId && p.role === 'student').length,
      classes: db.classes.filter((c) => c.school_id === schoolId).length,
      subjects: db.subjects.filter((s) => s.school_id === schoolId).length,
      question_banks: db.question_banks.filter((b) => b.school_id === schoolId).length,
      questions: db.questions.filter((q) => q.school_id === schoolId).length,
      exams: db.exams.filter((e) => e.school_id === schoolId).length,
      exam_sessions: sessionIds.size,
      answers: db.answers.filter((a) => sessionIds.has(a.session_id)).length,
      violations: db.violations.filter((v) => v.school_id === schoolId).length,
      activity_logs: logs.length,
      last_activity_at: lastActivity,
    };
  },

  async exportSchoolDatabase(schoolId: string): Promise<Record<string, unknown>> {
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.rpc('developer_export_school_database', {
        p_school_id: schoolId,
      });
      if (!error && data) {
        return data as Record<string, unknown>;
      }
      if (error && !isMissingRpcOrSchemaError(error.message)) {
        throw new Error(error.message);
      }

      const [
        schoolRes,
        profRes,
        clsRes,
        subjRes,
        taRes,
        csRes,
        bankRes,
        qRes,
        examRes,
        sessRes,
        violRes,
        logsRes,
      ] = await Promise.all([
        supabase.from('schools').select('*').eq('id', schoolId).single(),
        supabase.from('profiles').select('*').eq('school_id', schoolId),
        supabase.from('classes').select('*').eq('school_id', schoolId),
        supabase.from('subjects').select('*').eq('school_id', schoolId),
        supabase.from('teacher_assignments').select('*').eq('school_id', schoolId),
        supabase.from('class_students').select('*').eq('school_id', schoolId),
        supabase.from('question_banks').select('*').eq('school_id', schoolId),
        supabase.from('questions').select('*').eq('school_id', schoolId),
        supabase.from('exams').select('*').eq('school_id', schoolId),
        supabase.from('exam_sessions').select('*').eq('school_id', schoolId),
        supabase.from('violations').select('*').eq('school_id', schoolId),
        supabase.from('activity_logs').select('*').eq('school_id', schoolId),
      ]);
      return {
        exported_at: nowIso(),
        school: schoolRes.data,
        profiles: profRes.data || [],
        classes: clsRes.data || [],
        subjects: subjRes.data || [],
        teacher_assignments: taRes.data || [],
        class_students: csRes.data || [],
        question_banks: bankRes.data || [],
        questions: qRes.data || [],
        exams: examRes.data || [],
        exam_sessions: sessRes.data || [],
        violations: violRes.data || [],
        activity_logs: logsRes.data || [],
      };
    }

    const db = readSandbox();
    const school = db.schools.find((s) => s.id === schoolId);
    if (!school) throw new Error('Sekolah tidak ditemukan.');
    return {
      exported_at: nowIso(),
      school,
      profiles: db.profiles.filter((p) => p.school_id === schoolId).map(stripPassword),
      classes: db.classes.filter((c) => c.school_id === schoolId),
      subjects: db.subjects.filter((s) => s.school_id === schoolId),
      teacher_assignments: db.teacher_assignments.filter((t) => t.school_id === schoolId),
      class_students: db.class_students.filter((c) => c.school_id === schoolId),
      question_banks: db.question_banks.filter((b) => b.school_id === schoolId),
      questions: db.questions.filter((q) => q.school_id === schoolId),
      exams: db.exams.filter((e) => e.school_id === schoolId),
      exam_sessions: db.exam_sessions.filter((s) => s.school_id === schoolId),
      violations: db.violations.filter((v) => v.school_id === schoolId),
      activity_logs: db.activity_logs.filter((l) => l.school_id === schoolId),
    };
  },

  async resetSchoolDatabaseData(
    schoolId: string,
    scope: 'sessions_only' | 'logs_only',
    actor: Profile
  ): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.rpc('developer_reset_school_exam_data', {
        p_school_id: schoolId,
        p_scope: scope,
      });
      if (!error) return;
      if (!isMissingRpcOrSchemaError(error.message)) {
        throw new Error(error.message);
      }

      if (scope === 'sessions_only') {
        await supabase.from('violations').delete().eq('school_id', schoolId);
        const { error: sessErr } = await supabase.from('exam_sessions').delete().eq('school_id', schoolId);
        if (sessErr) throw new Error(sessErr.message);
      } else {
        const { error: logErr } = await supabase.from('activity_logs').delete().eq('school_id', schoolId);
        if (logErr) throw new Error(logErr.message);
      }
      await supabase.from('activity_logs').insert({
        school_id: schoolId,
        actor_id: actor.id,
        actor_name: actor.full_name,
        actor_role: actor.role,
        action: scope === 'sessions_only' ? 'RESET_SESI_DATABASE_SEKOLAH' : 'BERSIHKAN_LOG_SEKOLAH',
        target_type: 'school',
        target_id: schoolId,
        details: { scope },
      });
      return;
    }

    const db = readSandbox();
    if (scope === 'sessions_only') {
      const removedSessions = new Set(db.exam_sessions.filter((s) => s.school_id === schoolId).map((s) => s.id));
      db.exam_sessions = db.exam_sessions.filter((s) => s.school_id !== schoolId);
      db.answers = db.answers.filter((a) => !removedSessions.has(a.session_id));
      db.violations = db.violations.filter((v) => v.school_id !== schoolId);
    } else {
      db.activity_logs = db.activity_logs.filter((l) => l.school_id !== schoolId);
    }

    db.activity_logs.unshift({
      id: uid(),
      school_id: schoolId,
      actor_id: actor.id,
      actor_name: actor.full_name,
      actor_role: actor.role,
      action: scope === 'sessions_only' ? 'RESET_SESI_DATABASE_SEKOLAH' : 'BERSIHKAN_LOG_SEKOLAH',
      target_type: 'school',
      target_id: schoolId,
      details: { scope },
      created_at: nowIso(),
    });
    writeSandbox(db);
  },

  // === ACCOUNT MANAGEMENT VIA EDGE FUNCTION ===
  async createAccount(
    payload: {
      role: Exclude<UserRole, 'developer'>;
      school_id: string;
      full_name: string;
      email?: string;
      identifier?: string;
      password: string;
      class_id?: string;
    },
    actor: Profile
  ): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.functions.invoke('manage-accounts', {
        body: { action: 'create_user', payload },
      });
      if (error) {
        if (isEdgeFunctionTransportError(error)) {
          const { data: rpcData, error: rpcErr } = await supabase.rpc('manage_account_rpc', {
            p_action: 'create_user',
            p_payload: payload,
          });
          if (rpcErr) throw new Error(formatRpcFallbackError(rpcErr));
          if (rpcData?.results?.[0] && !rpcData.results[0].ok) {
            throw new Error(rpcData.results[0].error || 'Gagal membuat akun.');
          }
          return;
        }
        throw new Error(await extractEdgeFunctionErrorMessage(error));
      }
      if (data?.results?.[0] && !data.results[0].ok) {
        throw new Error(data.results[0].error || 'Gagal membuat akun.');
      }
      return;
    }

    const db = readSandbox();
    const school = db.schools.find((s) => s.id === payload.school_id);
    if (!school) throw new Error('Sekolah tidak ditemukan.');

    if (payload.role === 'student') {
      const count = db.profiles.filter((p) => p.school_id === school.id && p.role === 'student').length;
      if (count >= school.max_students) {
        throw new Error(`Batas maksimum siswa (${school.max_students}) untuk sekolah ini telah tercapai.`);
      }
    }

    const resolvedEmail =
      payload.role === 'student'
        ? `${(payload.identifier || '').trim().toLowerCase()}@${school.code.toLowerCase()}.app`
        : (payload.email || '').trim().toLowerCase();

    if (!resolvedEmail) throw new Error('Email atau NIS wajib diisi.');
    if (db.profiles.some((p) => p.email.toLowerCase() === resolvedEmail)) {
      throw new Error(`Akun dengan email/NIS ${resolvedEmail} sudah ada.`);
    }

    const newId = uid();
    const ts = nowIso();
    db.profiles.unshift({
      id: newId,
      role: payload.role,
      school_id: payload.school_id,
      full_name: payload.full_name.trim(),
      email: resolvedEmail,
      identifier: (payload.identifier || '').trim(),
      active_session_token: null,
      is_active: true,
      _password: payload.password,
      created_at: ts,
      updated_at: ts,
    });

    if (payload.role === 'student' && payload.class_id) {
      db.class_students.push({
        id: uid(),
        school_id: payload.school_id,
        class_id: payload.class_id,
        student_id: newId,
        created_at: ts,
      });
    }

    db.activity_logs.unshift({
      id: uid(),
      school_id: payload.school_id,
      actor_id: actor.id,
      actor_name: actor.full_name,
      actor_role: actor.role,
      action: 'BUAT_AKUN',
      target_type: 'profile',
      target_id: newId,
      details: { role: payload.role, full_name: payload.full_name },
      created_at: ts,
    });
    writeSandbox(db);
  },

  async bulkImportAccounts(
    items: Array<{
      role: 'teacher' | 'student';
      school_id: string;
      full_name: string;
      email?: string;
      identifier?: string;
      password: string;
      class_id?: string;
    }>,
    actor: Profile
  ): Promise<{ success: number; failed: number }> {
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.functions.invoke('manage-accounts', {
        body: { action: 'bulk_import_users', payload: items },
      });
      if (error) {
        if (isEdgeFunctionTransportError(error)) {
          const { data: rpcData, error: rpcErr } = await supabase.rpc('manage_account_rpc', {
            p_action: 'bulk_import_users',
            p_payload: items,
          });
          if (rpcErr) throw new Error(formatRpcFallbackError(rpcErr));
          const rpcResults = (rpcData?.results || []) as Array<{ ok: boolean }>;
          return {
            success: rpcResults.filter((r) => r.ok).length,
            failed: rpcResults.filter((r) => !r.ok).length,
          };
        }
        throw new Error(await extractEdgeFunctionErrorMessage(error));
      }
      const results = (data?.results || []) as Array<{ ok: boolean }>;
      return {
        success: results.filter((r) => r.ok).length,
        failed: results.filter((r) => !r.ok).length,
      };
    }

    let success = 0;
    let failed = 0;
    for (const item of items) {
      try {
        await this.createAccount(item, actor);
        success++;
      } catch {
        failed++;
      }
    }
    return { success, failed };
  },

  async resetUserPassword(userId: string, newPassword: string, actor: Profile): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.functions.invoke('manage-accounts', {
        body: { action: 'reset_password', user_id: userId, new_password: newPassword },
      });
      if (error) {
        if (isEdgeFunctionTransportError(error)) {
          const { error: rpcErr } = await supabase.rpc('manage_account_rpc', {
            p_action: 'reset_password',
            p_payload: { user_id: userId, new_password: newPassword },
          });
          if (rpcErr) throw new Error(formatRpcFallbackError(rpcErr));
          return;
        }
        throw new Error(await extractEdgeFunctionErrorMessage(error));
      }
      return;
    }

    const db = readSandbox();
    const target = db.profiles.find((p) => p.id === userId);
    if (!target) throw new Error('Akun tidak ditemukan.');
    target._password = newPassword;
    target.updated_at = nowIso();
    db.activity_logs.unshift({
      id: uid(),
      school_id: target.school_id,
      actor_id: actor.id,
      actor_name: actor.full_name,
      actor_role: actor.role,
      action: 'RESET_PASSWORD',
      target_type: 'profile',
      target_id: userId,
      details: { target_name: target.full_name },
      created_at: nowIso(),
    });
    writeSandbox(db);
  },

  async toggleUserActive(userId: string, isActive: boolean): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.functions.invoke('manage-accounts', {
        body: { action: 'toggle_active', user_id: userId, is_active: isActive },
      });
      if (error) {
        if (isEdgeFunctionTransportError(error)) {
          const { error: rpcErr } = await supabase.rpc('manage_account_rpc', {
            p_action: 'toggle_active',
            p_payload: { user_id: userId, is_active: isActive },
          });
          if (rpcErr) throw new Error(formatRpcFallbackError(rpcErr));
          return;
        }
        throw new Error(await extractEdgeFunctionErrorMessage(error));
      }
      return;
    }
    const db = readSandbox();
    const target = db.profiles.find((p) => p.id === userId);
    if (!target) throw new Error('Akun tidak ditemukan.');
    target.is_active = isActive;
    writeSandbox(db);
  },

  async updateProfileBasic(userId: string, patch: { full_name?: string; identifier?: string; email?: string }): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('profiles').update(patch).eq('id', userId);
      if (error) throw error;
      return;
    }
    const db = readSandbox();
    const target = db.profiles.find((p) => p.id === userId);
    if (!target) throw new Error('Akun tidak ditemukan.');
    Object.assign(target, patch, { updated_at: nowIso() });
    writeSandbox(db);
  },

  // === SCHOOL ADMIN ===
  async getSchoolWorkspaceData(schoolId: string): Promise<{
    school: School;
    teachers: Profile[];
    students: Profile[];
    classes: SchoolClass[];
    subjects: Subject[];
    assignments: TeacherAssignment[];
    classStudents: ClassStudent[];
    exams: Exam[];
    sessions: ExamSession[];
    violations: Violation[];
  }> {
    if (isSupabaseConfigured && supabase) {
      const [sch, profs, cls, subj, assign, cs, ex, sess, viol] = await Promise.all([
        supabase.from('schools').select('*').eq('id', schoolId).single(),
        supabase.from('profiles').select('*').eq('school_id', schoolId).order('full_name'),
        supabase.from('classes').select('*').eq('school_id', schoolId).order('name'),
        supabase.from('subjects').select('*').eq('school_id', schoolId).order('name'),
        supabase.from('teacher_assignments').select('*').eq('school_id', schoolId),
        supabase.from('class_students').select('*').eq('school_id', schoolId),
        supabase.from('exams').select('*').eq('school_id', schoolId).order('created_at', { ascending: false }),
        supabase.from('exam_sessions').select('*').eq('school_id', schoolId),
        supabase.from('violations').select('*').eq('school_id', schoolId).order('occurred_at', { ascending: false }),
      ]);
      if (sch.error) throw sch.error;
      const allProfiles = (profs.data || []) as Profile[];
      return {
        school: sch.data,
        teachers: allProfiles.filter((p) => p.role === 'teacher'),
        students: allProfiles.filter((p) => p.role === 'student'),
        classes: cls.data || [],
        subjects: subj.data || [],
        assignments: assign.data || [],
        classStudents: cs.data || [],
        exams: ex.data || [],
        sessions: sess.data || [],
        violations: viol.data || [],
      };
    }

    const db = readSandbox();
    const school = db.schools.find((s) => s.id === schoolId);
    if (!school) throw new Error('Sekolah tidak ditemukan.');
    const schoolProfiles = db.profiles.filter((p) => p.school_id === schoolId).map(stripPassword);
    return {
      school,
      teachers: schoolProfiles.filter((p) => p.role === 'teacher'),
      students: schoolProfiles.filter((p) => p.role === 'student'),
      classes: db.classes.filter((c) => c.school_id === schoolId),
      subjects: db.subjects.filter((s) => s.school_id === schoolId),
      assignments: db.teacher_assignments.filter((a) => a.school_id === schoolId),
      classStudents: db.class_students.filter((c) => c.school_id === schoolId),
      exams: db.exams.filter((e) => e.school_id === schoolId),
      sessions: db.exam_sessions.filter((s) => s.school_id === schoolId),
      violations: db.violations.filter((v) => v.school_id === schoolId),
    };
  },

  async upsertClass(payload: { id?: string; school_id: string; name: string; grade_level: string; academic_year: string }): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const { error } = payload.id
        ? await supabase.from('classes').update(payload).eq('id', payload.id)
        : await supabase.from('classes').insert(payload);
      if (error) throw error;
      return;
    }
    const db = readSandbox();
    if (payload.id) {
      const idx = db.classes.findIndex((c) => c.id === payload.id);
      if (idx !== -1) db.classes[idx] = { ...db.classes[idx], ...payload };
    } else {
      db.classes.push({ ...payload, id: uid(), created_at: nowIso() });
    }
    writeSandbox(db);
  },

  async deleteClass(id: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('classes').delete().eq('id', id);
      if (error) throw error;
      return;
    }
    const db = readSandbox();
    db.classes = db.classes.filter((c) => c.id !== id);
    db.class_students = db.class_students.filter((cs) => cs.class_id !== id);
    db.teacher_assignments = db.teacher_assignments.filter((ta) => ta.class_id !== id);
    writeSandbox(db);
  },

  async upsertSubject(payload: { id?: string; school_id: string; code: string; name: string }): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const clean = { ...payload, code: payload.code.trim().toUpperCase() };
      const { error } = payload.id
        ? await supabase.from('subjects').update(clean).eq('id', payload.id)
        : await supabase.from('subjects').insert(clean);
      if (error) throw error;
      return;
    }
    const db = readSandbox();
    const clean = { ...payload, code: payload.code.trim().toUpperCase() };
    if (payload.id) {
      const idx = db.subjects.findIndex((s) => s.id === payload.id);
      if (idx !== -1) db.subjects[idx] = { ...db.subjects[idx], ...clean };
    } else {
      db.subjects.push({ ...clean, id: uid(), created_at: nowIso() });
    }
    writeSandbox(db);
  },

  async deleteSubject(id: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('subjects').delete().eq('id', id);
      if (error) throw error;
      return;
    }
    const db = readSandbox();
    db.subjects = db.subjects.filter((s) => s.id !== id);
    writeSandbox(db);
  },

  async addTeacherAssignment(payload: { school_id: string; teacher_id: string; class_id: string; subject_id: string }): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('teacher_assignments').insert(payload);
      if (error) throw error;
      return;
    }
    const db = readSandbox();
    const exists = db.teacher_assignments.some(
      (a) => a.teacher_id === payload.teacher_id && a.class_id === payload.class_id && a.subject_id === payload.subject_id
    );
    if (exists) throw new Error('Penugasan guru untuk kelas dan mapel ini sudah ada.');
    db.teacher_assignments.push({ ...payload, id: uid(), created_at: nowIso() });
    writeSandbox(db);
  },

  async deleteTeacherAssignment(id: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('teacher_assignments').delete().eq('id', id);
      if (error) throw error;
      return;
    }
    const db = readSandbox();
    db.teacher_assignments = db.teacher_assignments.filter((a) => a.id !== id);
    writeSandbox(db);
  },

  async setStudentClass(schoolId: string, studentId: string, classId: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      await supabase.from('class_students').delete().eq('student_id', studentId);
      if (classId) {
        const { error } = await supabase.from('class_students').insert({
          school_id: schoolId,
          student_id: studentId,
          class_id: classId,
        });
        if (error) throw error;
      }
      return;
    }
    const db = readSandbox();
    db.class_students = db.class_students.filter((cs) => cs.student_id !== studentId);
    if (classId) {
      db.class_students.push({ id: uid(), school_id: schoolId, student_id: studentId, class_id: classId, created_at: nowIso() });
    }
    writeSandbox(db);
  },

  async updateSchoolPolicy(schoolId: string, patch: Pick<School, 'default_violation_limit' | 'require_fullscreen' | 'enable_watermark'>): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('schools').update(patch).eq('id', schoolId);
      if (error) throw error;
      return;
    }
    const db = readSandbox();
    const s = db.schools.find((item) => item.id === schoolId);
    if (s) {
      Object.assign(s, patch, { updated_at: nowIso() });
      writeSandbox(db);
    }
  },

  // === TEACHER ===
  async getTeacherWorkspaceData(teacherId: string, schoolId: string): Promise<{
    banks: QuestionBank[];
    questions: Question[];
    subjects: Subject[];
    classes: SchoolClass[];
    assignments: TeacherAssignment[];
    exams: Exam[];
    examClasses: ExamClass[];
    examQuestions: ExamQuestion[];
    sessions: ExamSession[];
    violations: Violation[];
    students: Profile[];
    classStudents: ClassStudent[];
  }> {
    if (isSupabaseConfigured && supabase) {
      const [banksRes, qRes, subjRes, clsRes, assignRes, exRes, profRes, csRes] = await Promise.all([
        supabase.from('question_banks').select('*').eq('teacher_id', teacherId).order('created_at', { ascending: false }),
        supabase.from('questions').select('*').eq('teacher_id', teacherId).order('created_at', { ascending: true }),
        supabase.from('subjects').select('*').eq('school_id', schoolId),
        supabase.from('classes').select('*').eq('school_id', schoolId),
        supabase.from('teacher_assignments').select('*').eq('teacher_id', teacherId),
        supabase.from('exams').select('*').eq('teacher_id', teacherId).order('created_at', { ascending: false }),
        supabase.from('profiles').select('*').eq('school_id', schoolId).eq('role', 'student'),
        supabase.from('class_students').select('*').eq('school_id', schoolId),
      ]);
      const exams = (exRes.data || []) as Exam[];
      const examIds = exams.map((e) => e.id);
      let examClasses: ExamClass[] = [];
      let examQuestions: ExamQuestion[] = [];
      let sessions: ExamSession[] = [];
      let violations: Violation[] = [];
      if (examIds.length > 0) {
        const [ecRes, eqRes, sessRes, violRes] = await Promise.all([
          supabase.from('exam_classes').select('*').in('exam_id', examIds),
          supabase.from('exam_questions').select('*').in('exam_id', examIds).order('order_index'),
          supabase.from('exam_sessions').select('*').in('exam_id', examIds),
          supabase.from('violations').select('*').in('exam_id', examIds).order('occurred_at', { ascending: false }),
        ]);
        examClasses = ecRes.data || [];
        examQuestions = eqRes.data || [];
        sessions = sessRes.data || [];
        violations = violRes.data || [];
      }
      return {
        banks: banksRes.data || [],
        questions: qRes.data || [],
        subjects: subjRes.data || [],
        classes: clsRes.data || [],
        assignments: assignRes.data || [],
        exams,
        examClasses,
        examQuestions,
        sessions,
        violations,
        students: profRes.data || [],
        classStudents: csRes.data || [],
      };
    }

    const db = readSandbox();
    const exams = db.exams.filter((e) => e.teacher_id === teacherId);
    const examIds = new Set(exams.map((e) => e.id));
    return {
      banks: db.question_banks.filter((b) => b.teacher_id === teacherId),
      questions: db.questions.filter((q) => q.teacher_id === teacherId),
      subjects: db.subjects.filter((s) => s.school_id === schoolId),
      classes: db.classes.filter((c) => c.school_id === schoolId),
      assignments: db.teacher_assignments.filter((a) => a.teacher_id === teacherId),
      exams,
      examClasses: db.exam_classes.filter((ec) => examIds.has(ec.exam_id)),
      examQuestions: db.exam_questions.filter((eq) => examIds.has(eq.exam_id)),
      sessions: db.exam_sessions.filter((s) => examIds.has(s.exam_id)),
      violations: db.violations.filter((v) => examIds.has(v.exam_id)),
      students: db.profiles.filter((p) => p.school_id === schoolId && p.role === 'student').map(stripPassword),
      classStudents: db.class_students.filter((cs) => cs.school_id === schoolId),
    };
  },

  async upsertQuestionBank(payload: { id?: string; school_id: string; teacher_id: string; subject_id: string; title: string; description: string }): Promise<QuestionBank> {
    if (isSupabaseConfigured && supabase) {
      const { data, error } = payload.id
        ? await supabase.from('question_banks').update(payload).eq('id', payload.id).select().single()
        : await supabase.from('question_banks').insert(payload).select().single();
      if (error) throw error;
      return data;
    }
    const db = readSandbox();
    const ts = nowIso();
    if (payload.id) {
      const idx = db.question_banks.findIndex((b) => b.id === payload.id);
      db.question_banks[idx] = { ...db.question_banks[idx], ...payload, updated_at: ts };
      writeSandbox(db);
      return db.question_banks[idx];
    }
    const created: QuestionBank = { ...payload, id: uid(), created_at: ts, updated_at: ts };
    db.question_banks.unshift(created);
    writeSandbox(db);
    return created;
  },

  async deleteQuestionBank(bankId: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('question_banks').delete().eq('id', bankId);
      if (error) throw error;
      return;
    }
    const db = readSandbox();
    db.question_banks = db.question_banks.filter((b) => b.id !== bankId);
    db.questions = db.questions.filter((q) => q.bank_id !== bankId);
    writeSandbox(db);
  },

  async upsertQuestion(payload: Omit<Question, 'id' | 'created_at' | 'updated_at'> & { id?: string }): Promise<Question> {
    if (isSupabaseConfigured && supabase) {
      const { data, error } = payload.id
        ? await supabase.from('questions').update(payload).eq('id', payload.id).select().single()
        : await supabase.from('questions').insert(payload).select().single();
      if (error) throw error;
      return data;
    }
    const db = readSandbox();
    const ts = nowIso();
    if (payload.id) {
      const idx = db.questions.findIndex((q) => q.id === payload.id);
      db.questions[idx] = { ...db.questions[idx], ...payload, updated_at: ts };
      writeSandbox(db);
      return db.questions[idx];
    }
    const created: Question = { ...payload, id: uid(), created_at: ts, updated_at: ts };
    db.questions.push(created);
    writeSandbox(db);
    return created;
  },

  async bulkInsertQuestions(
    items: Array<Omit<Question, 'id' | 'created_at' | 'updated_at'>>
  ): Promise<Question[]> {
    if (items.length === 0) return [];
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.from('questions').insert(items).select();
      if (error) throw error;
      return (data || []) as Question[];
    }
    const db = readSandbox();
    const ts = nowIso();
    const createdList: Question[] = items.map((item) => ({
      ...item,
      id: uid(),
      created_at: ts,
      updated_at: ts,
    }));
    db.questions.push(...createdList);
    writeSandbox(db);
    return createdList;
  },

  async uploadQuestionImage(file: File, teacherId: string): Promise<string> {
    const allowedMimes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
    const maxBytes = 2 * 1024 * 1024; // 2 MB sesuai batas bucket question-images

    if (!allowedMimes.includes(file.type)) {
      throw new Error('Format gambar harus PNG, JPG, WEBP, atau GIF.');
    }
    if (file.size > maxBytes) {
      throw new Error('Ukuran gambar maksimal 2 MB.');
    }

    const extFromName = file.name.split('.').pop()?.toLowerCase();
    const extMap: Record<string, string> = {
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'image/webp': 'webp',
      'image/gif': 'gif',
    };
    const ext = extFromName && ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(extFromName)
      ? extFromName
      : extMap[file.type] || 'png';

    if (isSupabaseConfigured && supabase) {
      const objectPath = `${teacherId}/${uid()}.${ext}`;
      let uploadRes = await supabase.storage
        .from('question-images')
        .upload(objectPath, file, {
          contentType: file.type,
          upsert: false,
        });

      if (uploadRes.error && uploadRes.error.message.toLowerCase().includes('bucket not found')) {
        const { error: ensureErr } = await supabase.rpc('ensure_school_assets_bucket');
        if (!ensureErr) {
          uploadRes = await supabase.storage
            .from('question-images')
            .upload(objectPath, file, {
              contentType: file.type,
              upsert: false,
            });
        }
      }

      if (uploadRes.error) {
        if (uploadRes.error.message.toLowerCase().includes('bucket not found')) {
          return await compressImageToDataUrl(file, 1280, 960);
        }
        throw new Error(`Gagal mengunggah gambar ke penyimpanan: ${uploadRes.error.message}`);
      }
      return `storage://question-images/${uploadRes.data.path}`;
    }

    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          resolve(reader.result);
        } else {
          reject(new Error('Gagal membaca file gambar.'));
        }
      };
      reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
      reader.readAsDataURL(file);
    });
  },

  async resolveQuestionImageUrl(imageUrl: string | null): Promise<string | null> {
    if (!imageUrl) return null;
    const prefix = 'storage://question-images/';
    if (imageUrl.startsWith(prefix)) {
      if (isSupabaseConfigured && supabase) {
        const objectPath = imageUrl.slice(prefix.length);
        const { data, error } = await supabase.storage
          .from('question-images')
          .createSignedUrl(objectPath, 3600);
        if (error || !data?.signedUrl) {
          throw new Error('Gagal memuat gambar soal.');
        }
        return data.signedUrl;
      }
      return null;
    }
    return imageUrl;
  },

  async deleteQuestion(questionId: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('questions').delete().eq('id', questionId);
      if (error) throw error;
      return;
    }
    const db = readSandbox();
    db.questions = db.questions.filter((q) => q.id !== questionId);
    db.exam_questions = db.exam_questions.filter((eq) => eq.question_id !== questionId);
    writeSandbox(db);
  },

  async saveExamWithRelations(
    examPayload: Omit<Exam, 'id' | 'created_at' | 'updated_at'> & { id?: string },
    classIds: string[],
    questionIds: string[]
  ): Promise<Exam> {
    if (isSupabaseConfigured && supabase) {
      const { data: exam, error } = examPayload.id
        ? await supabase.from('exams').update(examPayload).eq('id', examPayload.id).select().single()
        : await supabase.from('exams').insert(examPayload).select().single();
      if (error) throw error;

      await supabase.from('exam_classes').delete().eq('exam_id', exam.id);
      if (classIds.length > 0) {
        await supabase.from('exam_classes').insert(classIds.map((cid) => ({ exam_id: exam.id, class_id: cid })));
      }

      await supabase.from('exam_questions').delete().eq('exam_id', exam.id);
      if (questionIds.length > 0) {
        await supabase.from('exam_questions').insert(
          questionIds.map((qid, idx) => ({ exam_id: exam.id, question_id: qid, order_index: idx + 1 }))
        );
      }
      return exam;
    }

    const db = readSandbox();
    const ts = nowIso();
    let exam: Exam;
    if (examPayload.id) {
      const idx = db.exams.findIndex((e) => e.id === examPayload.id);
      exam = { ...db.exams[idx], ...examPayload, updated_at: ts };
      db.exams[idx] = exam;
    } else {
      exam = { ...examPayload, id: uid(), created_at: ts, updated_at: ts };
      db.exams.unshift(exam);
    }

    db.exam_classes = db.exam_classes.filter((ec) => ec.exam_id !== exam.id);
    classIds.forEach((cid) => db.exam_classes.push({ id: uid(), exam_id: exam.id, class_id: cid }));

    db.exam_questions = db.exam_questions.filter((eq) => eq.exam_id !== exam.id);
    questionIds.forEach((qid, idx) =>
      db.exam_questions.push({ id: uid(), exam_id: exam.id, question_id: qid, order_index: idx + 1, weight_override: null })
    );

    writeSandbox(db);
    return exam;
  },

  async deleteExam(examId: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('exams').delete().eq('id', examId);
      if (error) throw error;
      return;
    }
    const db = readSandbox();
    db.exams = db.exams.filter((e) => e.id !== examId);
    db.exam_classes = db.exam_classes.filter((ec) => ec.exam_id !== examId);
    db.exam_questions = db.exam_questions.filter((eq) => eq.exam_id !== examId);
    db.exam_sessions = db.exam_sessions.filter((s) => s.exam_id !== examId);
    writeSandbox(db);
  },

  subscribeExamMonitoring(examId: string, onChange: () => void): () => void {
    if (isSupabaseConfigured && supabase) {
      const channel = supabase
        .channel(`monitor-exam-${examId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'exam_sessions', filter: `exam_id=eq.${examId}` }, onChange)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'violations', filter: `exam_id=eq.${examId}` }, onChange)
        .subscribe();
      return () => {
        supabase?.removeChannel(channel);
      };
    }

    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel(SANDBOX_CHANNEL_NAME);
      bc.onmessage = () => onChange();
    } catch {
      // ignore
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key === SANDBOX_STORAGE_KEY) onChange();
    };
    window.addEventListener('storage', onStorage);
    return () => {
      bc?.close();
      window.removeEventListener('storage', onStorage);
    };
  },

  async teacherSessionAction(
    sessionId: string,
    action: 'unlock' | 'add_time' | 'force_submit' | 'reset',
    extraMinutes = 10
  ): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      if (action === 'unlock') {
        const { error } = await supabase
          .from('exam_sessions')
          .update({ is_locked: false, status: 'in_progress' })
          .eq('id', sessionId);
        if (error) throw error;
        return;
      }
      if (action === 'add_time') {
        const { data: sess } = await supabase.from('exam_sessions').select('*').eq('id', sessionId).single();
        if (!sess) throw new Error('Sesi tidak ditemukan.');
        const { error } = await supabase
          .from('exam_sessions')
          .update({
            remaining_seconds: sess.remaining_seconds + extraMinutes * 60,
            extra_minutes: sess.extra_minutes + extraMinutes,
          })
          .eq('id', sessionId);
        if (error) throw error;
        return;
      }
      if (action === 'force_submit') {
        const { error } = await supabase.functions.invoke('grade-exam', {
          body: { session_id: sessionId, force_submit: true },
        });
        if (error) {
          if (isEdgeFunctionTransportError(error)) {
            const { error: rpcErr } = await supabase.rpc('grade_exam_session', {
              p_session_id: sessionId,
              p_force_submit: true,
            });
            if (rpcErr) throw new Error(formatRpcFallbackError(rpcErr));
            return;
          }
          throw new Error(await extractEdgeFunctionErrorMessage(error));
        }
        return;
      }
      if (action === 'reset') {
        const { error } = await supabase.from('exam_sessions').delete().eq('id', sessionId);
        if (error) throw error;
        return;
      }
    }

    const db = readSandbox();
    const sess = db.exam_sessions.find((s) => s.id === sessionId);
    if (!sess) throw new Error('Sesi tidak ditemukan.');

    if (action === 'unlock') {
      sess.is_locked = false;
      if (sess.status === 'locked') sess.status = 'in_progress';
      writeSandbox(db);
      return;
    }
    if (action === 'add_time') {
      sess.remaining_seconds += extraMinutes * 60;
      sess.extra_minutes += extraMinutes;
      writeSandbox(db);
      return;
    }
    if (action === 'force_submit') {
      await this.submitExamSession(sessionId, true);
      return;
    }
    if (action === 'reset') {
      db.exam_sessions = db.exam_sessions.filter((s) => s.id !== sessionId);
      db.answers = db.answers.filter((a) => a.session_id !== sessionId);
      db.violations = db.violations.filter((v) => v.session_id !== sessionId);
      writeSandbox(db);
    }
  },

  async getSessionGradingDetails(sessionId: string): Promise<{
    session: ExamSession;
    exam: Exam;
    questions: Question[];
    answers: Answer[];
  }> {
    if (isSupabaseConfigured && supabase) {
      const { data: session, error } = await supabase
        .from('exam_sessions')
        .select('*')
        .eq('id', sessionId)
        .single();
      if (error) throw error;
      const [exRes, eqRes, ansRes] = await Promise.all([
        supabase.from('exams').select('*').eq('id', session.exam_id).single(),
        supabase.from('exam_questions').select('*, questions(*)').eq('exam_id', session.exam_id).order('order_index'),
        supabase.from('answers').select('*').eq('session_id', sessionId),
      ]);
      const questions = ((eqRes.data || []) as Array<{ questions: Question; weight_override: number | null }>).map((item) => ({
        ...item.questions,
        weight: item.weight_override ?? item.questions.weight,
      }));
      return {
        session,
        exam: exRes.data,
        questions,
        answers: ansRes.data || [],
      };
    }

    const db = readSandbox();
    const session = db.exam_sessions.find((s) => s.id === sessionId);
    if (!session) throw new Error('Sesi tidak ditemukan.');
    const exam = db.exams.find((e) => e.id === session.exam_id)!;
    const eqs = db.exam_questions
      .filter((eq) => eq.exam_id === exam.id)
      .sort((a, b) => a.order_index - b.order_index);
    const questions = eqs
      .map((eq) => db.questions.find((q) => q.id === eq.question_id))
      .filter((q): q is Question => Boolean(q));
    const answers = db.answers.filter((a) => a.session_id === sessionId);
    return { session, exam, questions, answers };
  },

  async gradeEssayAnswer(
    sessionId: string,
    questionId: string,
    earnedScore: number,
    feedback: string
  ): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      // Pastikan baris jawaban ada (jika siswa tidak menjawab esai, upsert dengan skor 0)
      const { data: existing } = await supabase
        .from('answers')
        .select('id')
        .eq('session_id', sessionId)
        .eq('question_id', questionId)
        .maybeSingle();

      if (existing) {
        await supabase
          .from('answers')
          .update({ earned_score: earnedScore, teacher_feedback: feedback })
          .eq('id', existing.id);
      } else {
        await supabase.from('answers').insert({
          session_id: sessionId,
          question_id: questionId,
          answer_payload: '',
          earned_score: earnedScore,
          teacher_feedback: feedback,
        });
      }

      // Hitung ulang total nilai esai dan total_score
      const { session, questions, answers } = await this.getSessionGradingDetails(sessionId);
      const totalWeight = questions.reduce((acc, q) => acc + Number(q.weight || 0), 0);
      const essayIds = new Set(questions.filter((q) => q.type === 'essay').map((q) => q.id));
      const essayScore = answers
        .filter((a) => essayIds.has(a.question_id))
        .reduce((acc, a) => acc + Number(a.earned_score || 0), 0);
      const totalScore = totalWeight > 0 ? Number((((Number(session.objective_score) + essayScore) / totalWeight) * 100).toFixed(2)) : 0;

      await supabase
        .from('exam_sessions')
        .update({ essay_score: essayScore, total_score: totalScore })
        .eq('id', sessionId);
      return;
    }

    const db = readSandbox();
    let ans = db.answers.find((a) => a.session_id === sessionId && a.question_id === questionId);
    if (!ans) {
      ans = {
        id: uid(),
        session_id: sessionId,
        question_id: questionId,
        answer_payload: '',
        is_flagged: false,
        is_correct: null,
        earned_score: earnedScore,
        teacher_feedback: feedback,
        updated_at: nowIso(),
      };
      db.answers.push(ans);
    } else {
      ans.earned_score = earnedScore;
      ans.teacher_feedback = feedback;
      ans.updated_at = nowIso();
    }

    const sess = db.exam_sessions.find((s) => s.id === sessionId)!;
    const eqs = db.exam_questions.filter((eq) => eq.exam_id === sess.exam_id);
    const qs = eqs.map((eq) => db.questions.find((q) => q.id === eq.question_id)!).filter(Boolean);
    const totalWeight = qs.reduce((sum, q) => sum + Number(q.weight || 0), 0);
    const essayIds = new Set(qs.filter((q) => q.type === 'essay').map((q) => q.id));
    const essayScore = db.answers
      .filter((a) => a.session_id === sessionId && essayIds.has(a.question_id))
      .reduce((sum, a) => sum + Number(a.earned_score || 0), 0);
    sess.essay_score = Number(essayScore.toFixed(2));
    sess.total_score = totalWeight > 0 ? Number((((sess.objective_score + essayScore) / totalWeight) * 100).toFixed(2)) : 0;
    writeSandbox(db);
  },

  // === STUDENT ===
  async getStudentDashboardData(studentId: string, schoolId: string): Promise<{
    exams: Exam[];
    subjects: Subject[];
    sessions: ExamSession[];
    serverTime: string;
  }> {
    if (isSupabaseConfigured && supabase) {
      const [exRes, subjRes, sessRes, timeRes] = await Promise.all([
        supabase.from('exams').select('*').eq('status', 'published').order('start_time', { ascending: true }),
        supabase.from('subjects').select('*').eq('school_id', schoolId),
        supabase.from('exam_sessions').select('*').eq('student_id', studentId),
        supabase.rpc('get_server_time'),
      ]);
      return {
        exams: exRes.data || [],
        subjects: subjRes.data || [],
        sessions: sessRes.data || [],
        serverTime: (timeRes.data as string) || nowIso(),
      };
    }

    const db = readSandbox();
    const studentClassIds = new Set(
      db.class_students.filter((cs) => cs.student_id === studentId).map((cs) => cs.class_id)
    );
    const assignedExamIds = new Set(
      db.exam_classes.filter((ec) => studentClassIds.has(ec.class_id)).map((ec) => ec.exam_id)
    );

    return {
      exams: db.exams.filter((e) => e.status === 'published' && assignedExamIds.has(e.id)),
      subjects: db.subjects.filter((s) => s.school_id === schoolId),
      sessions: db.exam_sessions.filter((s) => s.student_id === studentId),
      serverTime: nowIso(),
    };
  },

  async getServerTime(): Promise<string> {
    if (isSupabaseConfigured && supabase) {
      const { data } = await supabase.rpc('get_server_time');
      return (data as string) || nowIso();
    }
    return nowIso();
  },

  async startExamWithToken(examId: string, token: string, studentId: string): Promise<{
    session: ExamSession;
    exam: Exam;
    questions: StudentQuestion[];
    answers: Answer[];
    serverTime: string;
  }> {
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.rpc('start_exam_with_token', {
        p_exam_id: examId,
        p_token: token,
      });
      if (error) throw new Error(error.message);

      const session = data.session as ExamSession;
      const [examRes, qRes, ansRes] = await Promise.all([
        supabase.from('exams').select('*').eq('id', examId).single(),
        supabase.rpc('get_student_exam_questions', { p_session_id: session.id }),
        supabase.from('answers').select('*').eq('session_id', session.id),
      ]);
      if (examRes.error) throw examRes.error;
      if (qRes.error) throw qRes.error;

      return {
        session,
        exam: examRes.data,
        questions: (qRes.data || []) as StudentQuestion[],
        answers: ansRes.data || [],
        serverTime: data.server_time as string,
      };
    }

    const db = readSandbox();
    const exam = db.exams.find((e) => e.id === examId && e.status === 'published');
    if (!exam) throw new Error('Ujian tidak ditemukan atau belum dipublikasikan.');
    if (exam.token.trim().toUpperCase() !== token.trim().toUpperCase()) {
      throw new Error('Token ujian tidak valid. Periksa kembali token dari guru.');
    }

    const now = Date.now();
    if (now < new Date(exam.start_time).getTime()) {
      throw new Error('Ujian belum dimulai menurut waktu server.');
    }
    if (now > new Date(exam.end_time).getTime()) {
      throw new Error('Jadwal ujian telah berakhir.');
    }

    let session = db.exam_sessions.find((s) => s.exam_id === examId && s.student_id === studentId);
    const rawEqs = db.exam_questions
      .filter((eq) => eq.exam_id === examId)
      .sort((a, b) => a.order_index - b.order_index);
    const rawQuestions = rawEqs
      .map((eq) => db.questions.find((q) => q.id === eq.question_id))
      .filter((q): q is Question => Boolean(q));

    if (!session) {
      const qOrder = exam.shuffle_questions
        ? shuffleArray(rawQuestions.map((q) => q.id))
        : rawQuestions.map((q) => q.id);
      const optOrders: Record<string, string[]> = {};
      if (exam.shuffle_options) {
        rawQuestions.forEach((q) => {
          if ((q.type === 'multiple_choice' || q.type === 'complex_multiple_choice') && q.options.length > 0) {
            optOrders[q.id] = shuffleArray(q.options.map((o) => o.id));
          }
        });
      }

      session = {
        id: uid(),
        exam_id: exam.id,
        student_id: studentId,
        school_id: exam.school_id,
        status: 'in_progress',
        started_at: nowIso(),
        finished_at: null,
        last_heartbeat_at: nowIso(),
        remaining_seconds: exam.duration_minutes * 60,
        question_order: qOrder,
        option_orders: optOrders,
        objective_score: 0,
        essay_score: 0,
        total_score: 0,
        violation_count: 0,
        is_locked: false,
        extra_minutes: 0,
        created_at: nowIso(),
        updated_at: nowIso(),
      };
      db.exam_sessions.push(session);
      writeSandbox(db);
    } else if (session.status === 'completed') {
      throw new Error('Anda sudah menyelesaikan ujian ini.');
    }

    // Kembalikan soal TANPA correct_answer
    const sanitizedQuestions: StudentQuestion[] = rawQuestions.map(({ correct_answer: _secret, ...rest }) => ({
      id: rest.id,
      type: rest.type,
      question_text: rest.question_text,
      image_url: rest.image_url,
      options: rest.options,
      weight: rest.weight,
    }));

    return {
      session,
      exam,
      questions: sanitizedQuestions,
      answers: db.answers.filter((a) => a.session_id === session!.id),
      serverTime: nowIso(),
    };
  },

  async saveStudentAnswer(
    sessionId: string,
    questionId: string,
    answerPayload: unknown,
    isFlagged: boolean
  ): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('answers').upsert(
        {
          session_id: sessionId,
          question_id: questionId,
          answer_payload: answerPayload,
          is_flagged: isFlagged,
        },
        { onConflict: 'session_id,question_id' }
      );
      if (error) throw error;
      return;
    }

    const db = readSandbox();
    const sess = db.exam_sessions.find((s) => s.id === sessionId);
    if (!sess || sess.is_locked || sess.status !== 'in_progress') return;
    const existing = db.answers.find((a) => a.session_id === sessionId && a.question_id === questionId);
    if (existing) {
      existing.answer_payload = answerPayload;
      existing.is_flagged = isFlagged;
      existing.updated_at = nowIso();
    } else {
      db.answers.push({
        id: uid(),
        session_id: sessionId,
        question_id: questionId,
        answer_payload: answerPayload,
        is_flagged: isFlagged,
        is_correct: null,
        earned_score: 0,
        teacher_feedback: '',
        updated_at: nowIso(),
      });
    }
    writeSandbox(db);
  },

  async updateSessionHeartbeat(sessionId: string, remainingSeconds: number): Promise<ExamSession | null> {
    if (isSupabaseConfigured && supabase) {
      const { data } = await supabase
        .from('exam_sessions')
        .update({
          remaining_seconds: Math.max(0, remainingSeconds),
          last_heartbeat_at: new Date().toISOString(),
        })
        .eq('id', sessionId)
        .select()
        .single();
      return data || null;
    }

    const db = readSandbox();
    const sess = db.exam_sessions.find((s) => s.id === sessionId);
    if (!sess) return null;
    if (sess.status === 'in_progress' && !sess.is_locked) {
      sess.remaining_seconds = Math.max(0, remainingSeconds);
      sess.last_heartbeat_at = nowIso();
      writeSandbox(db);
    }
    return sess;
  },

  async recordViolation(params: {
    sessionId: string;
    examId: string;
    studentId: string;
    schoolId: string;
    type: ViolationType;
    detail: string;
  }): Promise<{ violationCount: number; isLocked: boolean }> {
    if (isSupabaseConfigured && supabase) {
      await supabase.from('violations').insert({
        session_id: params.sessionId,
        exam_id: params.examId,
        student_id: params.studentId,
        school_id: params.schoolId,
        type: params.type,
        detail: params.detail,
      });
      const { data: sess } = await supabase
        .from('exam_sessions')
        .select('violation_count, is_locked')
        .eq('id', params.sessionId)
        .single();
      return {
        violationCount: sess?.violation_count ?? 1,
        isLocked: Boolean(sess?.is_locked),
      };
    }

    const db = readSandbox();
    const sess = db.exam_sessions.find((s) => s.id === params.sessionId);
    const exam = db.exams.find((e) => e.id === params.examId);
    if (!sess) return { violationCount: 0, isLocked: false };

    db.violations.unshift({
      id: uid(),
      session_id: params.sessionId,
      exam_id: params.examId,
      student_id: params.studentId,
      school_id: params.schoolId,
      type: params.type,
      occurred_at: nowIso(),
      detail: params.detail,
    });

    sess.violation_count += 1;
    if (exam && sess.violation_count > exam.max_violations && sess.status !== 'completed') {
      sess.is_locked = true;
      sess.status = 'locked';
    }
    writeSandbox(db);

    return {
      violationCount: sess.violation_count,
      isLocked: sess.is_locked,
    };
  },

  async refreshStudentSessionStatus(sessionId: string): Promise<ExamSession | null> {
    if (isSupabaseConfigured && supabase) {
      const { data } = await supabase.from('exam_sessions').select('*').eq('id', sessionId).single();
      return data || null;
    }
    const db = readSandbox();
    return db.exam_sessions.find((s) => s.id === sessionId) || null;
  },

  async submitExamSession(sessionId: string, forceSubmit = false): Promise<{
    showScore: boolean;
    totalScore: number | null;
  }> {
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.functions.invoke('grade-exam', {
        body: { session_id: sessionId, force_submit: forceSubmit },
      });
      if (error) {
        if (isEdgeFunctionTransportError(error)) {
          const { data: rpcData, error: rpcErr } = await supabase.rpc('grade_exam_session', {
            p_session_id: sessionId,
            p_force_submit: forceSubmit,
          });
          if (rpcErr) throw new Error(formatRpcFallbackError(rpcErr));
          return {
            showScore: Boolean(rpcData?.show_score),
            totalScore: rpcData?.total_score ?? null,
          };
        }
        throw new Error(await extractEdgeFunctionErrorMessage(error));
      }
      return {
        showScore: Boolean(data?.show_score),
        totalScore: data?.total_score ?? null,
      };
    }

    // Penilaian server-side ekuivalen pada sandbox lokal
    const db = readSandbox();
    const sess = db.exam_sessions.find((s) => s.id === sessionId);
    if (!sess) throw new Error('Sesi ujian tidak ditemukan.');
    const exam = db.exams.find((e) => e.id === sess.exam_id)!;
    const eqs = db.exam_questions.filter((eq) => eq.exam_id === exam.id);

    let totalWeight = 0;
    let earnedObjective = 0;
    let essayScore = 0;

    for (const eq of eqs) {
      const q = db.questions.find((item) => item.id === eq.question_id);
      if (!q) continue;
      const weight = Number(eq.weight_override ?? q.weight ?? 0);
      totalWeight += weight;

      const ans = db.answers.find((a) => a.session_id === sessionId && a.question_id === q.id);
      if (!ans) continue;

      if (q.type === 'essay') {
        essayScore += Number(ans.earned_score || 0);
        continue;
      }

      let isCorrect = false;
      let earned = 0;
      const sub = ans.answer_payload;
      const key = q.correct_answer;

      if (q.type === 'multiple_choice' || q.type === 'true_false') {
        isCorrect = String(sub ?? '') === String(key ?? '');
        earned = isCorrect ? weight : 0;
      } else if (q.type === 'short_answer') {
        const s1 = String(sub ?? '').trim().toLowerCase();
        const s2 = String(key ?? '').trim().toLowerCase();
        isCorrect = s1.length > 0 && s1 === s2;
        earned = isCorrect ? weight : 0;
      } else if (q.type === 'complex_multiple_choice') {
        const subArr = Array.isArray(sub) ? sub.map(String) : [];
        const keyArr = Array.isArray(key) ? key.map(String) : [];
        const matches = subArr.filter((x) => keyArr.includes(x)).length;
        const wrong = subArr.filter((x) => !keyArr.includes(x)).length;
        if (keyArr.length > 0 && wrong === 0 && matches === keyArr.length) {
          isCorrect = true;
          earned = weight;
        } else if (keyArr.length > 0 && matches > wrong) {
          earned = Number((((matches - wrong) / keyArr.length) * weight).toFixed(2));
        }
      }

      ans.is_correct = isCorrect;
      ans.earned_score = earned;
      earnedObjective += earned;
    }

    const total = totalWeight > 0 ? Number((((earnedObjective + essayScore) / totalWeight) * 100).toFixed(2)) : 0;
    sess.status = 'completed';
    sess.finished_at = nowIso();
    sess.objective_score = Number(earnedObjective.toFixed(2));
    sess.essay_score = Number(essayScore.toFixed(2));
    sess.total_score = total;
    sess.is_locked = false;
    writeSandbox(db);

    return {
      showScore: exam.show_score_to_student,
      totalScore: exam.show_score_to_student ? total : null,
    };
  },
};
