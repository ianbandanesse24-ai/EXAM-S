export type UserRole = 'developer' | 'school_admin' | 'teacher' | 'student';
export type SchoolStatus = 'active' | 'inactive' | 'suspended';
export type QuestionType =
  | 'multiple_choice'
  | 'complex_multiple_choice'
  | 'true_false'
  | 'short_answer'
  | 'essay';
export type ExamStatus = 'draft' | 'published' | 'archived';
export type SessionStatus = 'not_started' | 'in_progress' | 'completed' | 'locked';
export type ViolationType =
  | 'exit_fullscreen'
  | 'tab_switch'
  | 'window_blur'
  | 'copy_attempt'
  | 'shortcut_blocked'
  | 'duplicate_session'
  | 'offline_timeout';

export interface GlobalSettings {
  id: number;
  app_version: string;
  maintenance_mode: boolean;
  default_max_students_per_school: number;
  auto_sync_supabase: boolean;
  auto_sync_github: boolean;
  github_repo: string;
  github_branch: string;
  github_sync_path: string;
  last_supabase_sync_at: string | null;
  last_github_sync_at: string | null;
  last_github_sync_status: string;
  updated_at: string;
}

export interface School {
  id: string;
  name: string;
  code: string;
  address: string;
  logo_url: string;
  login_image_url: string;
  login_title: string;
  login_subtitle: string;
  db_isolation_mode: string;
  db_notes: string;
  subscription_expires_at: string;
  status: SchoolStatus;
  max_students: number;
  default_violation_limit: number;
  require_fullscreen: boolean;
  enable_watermark: boolean;
  created_at: string;
  updated_at: string;
}

export interface SchoolLoginBranding {
  id: string;
  name: string;
  code: string;
  logo_url: string;
  login_image_url: string;
  login_title: string;
  login_subtitle: string;
  status: SchoolStatus;
}

export interface SchoolDatabaseStats {
  school_id: string;
  admins: number;
  teachers: number;
  students: number;
  classes: number;
  subjects: number;
  question_banks: number;
  questions: number;
  exams: number;
  exam_sessions: number;
  answers: number;
  violations: number;
  activity_logs: number;
  last_activity_at: string | null;
}

export interface Profile {
  id: string;
  role: UserRole;
  school_id: string | null;
  full_name: string;
  email: string;
  identifier: string;
  active_session_token: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface SchoolClass {
  id: string;
  school_id: string;
  name: string;
  grade_level: string;
  academic_year: string;
  created_at: string;
}

export interface Subject {
  id: string;
  school_id: string;
  code: string;
  name: string;
  created_at: string;
}

export interface TeacherAssignment {
  id: string;
  school_id: string;
  teacher_id: string;
  class_id: string;
  subject_id: string;
  created_at: string;
}

export interface ClassStudent {
  id: string;
  school_id: string;
  class_id: string;
  student_id: string;
  created_at: string;
}

export interface QuestionBank {
  id: string;
  school_id: string;
  teacher_id: string;
  subject_id: string;
  title: string;
  description: string;
  created_at: string;
  updated_at: string;
}

export interface QuestionOption {
  id: string;
  text: string;
}

export interface Question {
  id: string;
  bank_id: string;
  school_id: string;
  teacher_id: string;
  type: QuestionType;
  question_text: string;
  image_url: string | null;
  options: QuestionOption[];
  correct_answer: unknown; // Hanya tersedia untuk guru/admin/dev, disembunyikan untuk siswa
  weight: number;
  created_at: string;
  updated_at: string;
}

export interface StudentQuestion {
  id: string;
  type: QuestionType;
  question_text: string;
  image_url: string | null;
  options: QuestionOption[];
  weight: number;
}

export interface Exam {
  id: string;
  school_id: string;
  teacher_id: string;
  subject_id: string;
  title: string;
  description: string;
  start_time: string;
  end_time: string;
  duration_minutes: number;
  token: string;
  shuffle_questions: boolean;
  shuffle_options: boolean;
  passing_score: number;
  max_violations: number;
  show_score_to_student: boolean;
  status: ExamStatus;
  created_at: string;
  updated_at: string;
}

export interface ExamClass {
  id: string;
  exam_id: string;
  class_id: string;
}

export interface ExamQuestion {
  id: string;
  exam_id: string;
  question_id: string;
  order_index: number;
  weight_override: number | null;
}

export interface ExamSession {
  id: string;
  exam_id: string;
  student_id: string;
  school_id: string;
  status: SessionStatus;
  started_at: string | null;
  finished_at: string | null;
  last_heartbeat_at: string | null;
  remaining_seconds: number;
  question_order: string[];
  option_orders: Record<string, string[]>;
  objective_score: number;
  essay_score: number;
  total_score: number;
  violation_count: number;
  is_locked: boolean;
  extra_minutes: number;
  created_at: string;
  updated_at: string;
}

export interface Answer {
  id: string;
  session_id: string;
  question_id: string;
  answer_payload: unknown;
  is_flagged: boolean;
  is_correct: boolean | null;
  earned_score: number;
  teacher_feedback: string;
  updated_at: string;
}

export interface Violation {
  id: string;
  session_id: string;
  exam_id: string;
  student_id: string;
  school_id: string;
  type: ViolationType;
  occurred_at: string;
  detail: string;
}

export interface ActivityLog {
  id: string;
  school_id: string | null;
  actor_id: string | null;
  actor_name: string;
  actor_role: string;
  action: string;
  target_type: string;
  target_id: string;
  details: Record<string, unknown>;
  created_at: string;
}
