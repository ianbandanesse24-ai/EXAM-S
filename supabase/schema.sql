-- ============================================================================
-- [EXAM'S] — Skema Database Supabase Lengkap (PostgreSQL + RLS + Trigger + Seed)
-- Jalankan seluruh file ini di Supabase SQL Editor.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. ENUM TYPES
DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('developer', 'school_admin', 'teacher', 'student');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE school_status AS ENUM ('active', 'inactive', 'suspended');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE question_type AS ENUM ('multiple_choice', 'complex_multiple_choice', 'true_false', 'short_answer', 'essay');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE exam_status AS ENUM ('draft', 'published', 'archived');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE session_status AS ENUM ('not_started', 'in_progress', 'completed', 'locked');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE violation_type AS ENUM (
    'exit_fullscreen',
    'tab_switch',
    'window_blur',
    'copy_attempt',
    'shortcut_blocked',
    'duplicate_session',
    'offline_timeout'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. TABLES
CREATE TABLE IF NOT EXISTS public.global_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  app_version TEXT NOT NULL DEFAULT '1.0.0',
  maintenance_mode BOOLEAN NOT NULL DEFAULT FALSE,
  default_max_students_per_school INTEGER NOT NULL DEFAULT 1500,
  auto_sync_supabase BOOLEAN NOT NULL DEFAULT TRUE,
  auto_sync_github BOOLEAN NOT NULL DEFAULT FALSE,
  github_repo TEXT NOT NULL DEFAULT '',
  github_branch TEXT NOT NULL DEFAULT 'main',
  github_sync_path TEXT NOT NULL DEFAULT 'backups/exams-snapshot.json',
  last_supabase_sync_at TIMESTAMPTZ DEFAULT NULL,
  last_github_sync_at TIMESTAMPTZ DEFAULT NULL,
  last_github_sync_status TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.global_settings ADD COLUMN IF NOT EXISTS auto_sync_supabase BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.global_settings ADD COLUMN IF NOT EXISTS auto_sync_github BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.global_settings ADD COLUMN IF NOT EXISTS github_repo TEXT NOT NULL DEFAULT '';
ALTER TABLE public.global_settings ADD COLUMN IF NOT EXISTS github_branch TEXT NOT NULL DEFAULT 'main';
ALTER TABLE public.global_settings ADD COLUMN IF NOT EXISTS github_sync_path TEXT NOT NULL DEFAULT 'backups/exams-snapshot.json';
ALTER TABLE public.global_settings ADD COLUMN IF NOT EXISTS last_supabase_sync_at TIMESTAMPTZ DEFAULT NULL;
ALTER TABLE public.global_settings ADD COLUMN IF NOT EXISTS last_github_sync_at TIMESTAMPTZ DEFAULT NULL;
ALTER TABLE public.global_settings ADD COLUMN IF NOT EXISTS last_github_sync_status TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS public.schools (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  address TEXT DEFAULT '',
  logo_url TEXT DEFAULT '',
  login_image_url TEXT DEFAULT '',
  login_title TEXT DEFAULT '',
  login_subtitle TEXT DEFAULT '',
  db_isolation_mode TEXT NOT NULL DEFAULT 'tenant_partition',
  db_notes TEXT DEFAULT '',
  subscription_expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '1 year'),
  status school_status NOT NULL DEFAULT 'active',
  max_students INTEGER NOT NULL DEFAULT 1500,
  default_violation_limit INTEGER NOT NULL DEFAULT 3,
  require_fullscreen BOOLEAN NOT NULL DEFAULT TRUE,
  enable_watermark BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Migrasi aman kolom baru jika tabel schools sudah ada sebelumnya
ALTER TABLE public.schools ADD COLUMN IF NOT EXISTS login_image_url TEXT DEFAULT '';
ALTER TABLE public.schools ADD COLUMN IF NOT EXISTS login_title TEXT DEFAULT '';
ALTER TABLE public.schools ADD COLUMN IF NOT EXISTS login_subtitle TEXT DEFAULT '';
ALTER TABLE public.schools ADD COLUMN IF NOT EXISTS db_isolation_mode TEXT NOT NULL DEFAULT 'tenant_partition';
ALTER TABLE public.schools ADD COLUMN IF NOT EXISTS db_notes TEXT DEFAULT '';

CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role user_role NOT NULL DEFAULT 'student',
  school_id UUID REFERENCES public.schools(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  identifier TEXT DEFAULT '', -- NIS untuk siswa, NIP untuk guru/admin
  active_session_token TEXT DEFAULT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.classes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  grade_level TEXT DEFAULT 'XII',
  academic_year TEXT DEFAULT '2026/2027',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, name)
);

CREATE TABLE IF NOT EXISTS public.subjects (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, code)
);

CREATE TABLE IF NOT EXISTS public.teacher_assignments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  teacher_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  subject_id UUID NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (teacher_id, class_id, subject_id)
);

CREATE TABLE IF NOT EXISTS public.class_students (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (class_id, student_id)
);

CREATE TABLE IF NOT EXISTS public.question_banks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  teacher_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  subject_id UUID NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.questions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  bank_id UUID NOT NULL REFERENCES public.question_banks(id) ON DELETE CASCADE,
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  teacher_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type question_type NOT NULL DEFAULT 'multiple_choice',
  question_text TEXT NOT NULL,
  image_url TEXT DEFAULT NULL,
  options JSONB NOT NULL DEFAULT '[]'::jsonb, -- [{ "id": "a", "text": "..." }]
  correct_answer JSONB NOT NULL DEFAULT 'null'::jsonb, -- "a" | ["a","c"] | true | "teks" | null (untuk esai)
  weight NUMERIC(6,2) NOT NULL DEFAULT 10,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.exams (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  teacher_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  subject_id UUID NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  start_time TIMESTAMPTZ NOT NULL,
  end_time TIMESTAMPTZ NOT NULL,
  duration_minutes INTEGER NOT NULL DEFAULT 60,
  token TEXT NOT NULL,
  shuffle_questions BOOLEAN NOT NULL DEFAULT TRUE,
  shuffle_options BOOLEAN NOT NULL DEFAULT TRUE,
  passing_score NUMERIC(5,2) NOT NULL DEFAULT 75,
  max_violations INTEGER NOT NULL DEFAULT 3,
  show_score_to_student BOOLEAN NOT NULL DEFAULT TRUE,
  status exam_status NOT NULL DEFAULT 'draft',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.exam_classes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  exam_id UUID NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  UNIQUE (exam_id, class_id)
);

CREATE TABLE IF NOT EXISTS public.exam_questions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  exam_id UUID NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  order_index INTEGER NOT NULL DEFAULT 0,
  weight_override NUMERIC(6,2) DEFAULT NULL,
  UNIQUE (exam_id, question_id)
);

CREATE TABLE IF NOT EXISTS public.exam_sessions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  exam_id UUID NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  status session_status NOT NULL DEFAULT 'not_started',
  started_at TIMESTAMPTZ DEFAULT NULL,
  finished_at TIMESTAMPTZ DEFAULT NULL,
  last_heartbeat_at TIMESTAMPTZ DEFAULT NULL,
  remaining_seconds INTEGER NOT NULL DEFAULT 0,
  question_order JSONB NOT NULL DEFAULT '[]'::jsonb,
  option_orders JSONB NOT NULL DEFAULT '{}'::jsonb,
  objective_score NUMERIC(6,2) NOT NULL DEFAULT 0,
  essay_score NUMERIC(6,2) NOT NULL DEFAULT 0,
  total_score NUMERIC(6,2) NOT NULL DEFAULT 0,
  violation_count INTEGER NOT NULL DEFAULT 0,
  is_locked BOOLEAN NOT NULL DEFAULT FALSE,
  extra_minutes INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (exam_id, student_id)
);

CREATE TABLE IF NOT EXISTS public.answers (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  session_id UUID NOT NULL REFERENCES public.exam_sessions(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  answer_payload JSONB DEFAULT NULL,
  is_flagged BOOLEAN NOT NULL DEFAULT FALSE,
  is_correct BOOLEAN DEFAULT NULL,
  earned_score NUMERIC(6,2) NOT NULL DEFAULT 0,
  teacher_feedback TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (session_id, question_id)
);

CREATE TABLE IF NOT EXISTS public.violations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  session_id UUID NOT NULL REFERENCES public.exam_sessions(id) ON DELETE CASCADE,
  exam_id UUID NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  type violation_type NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  detail TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.activity_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  school_id UUID REFERENCES public.schools(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_name TEXT DEFAULT 'Sistem',
  actor_role TEXT DEFAULT 'system',
  action TEXT NOT NULL,
  target_type TEXT DEFAULT '',
  target_id TEXT DEFAULT '',
  details JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. INDEXES
CREATE INDEX IF NOT EXISTS idx_profiles_school_role ON public.profiles(school_id, role);
CREATE INDEX IF NOT EXISTS idx_profiles_identifier ON public.profiles(identifier);
CREATE INDEX IF NOT EXISTS idx_classes_school ON public.classes(school_id);
CREATE INDEX IF NOT EXISTS idx_subjects_school ON public.subjects(school_id);
CREATE INDEX IF NOT EXISTS idx_teacher_assignments_teacher ON public.teacher_assignments(teacher_id);
CREATE INDEX IF NOT EXISTS idx_class_students_student ON public.class_students(student_id);
CREATE INDEX IF NOT EXISTS idx_question_banks_teacher ON public.question_banks(teacher_id, subject_id);
CREATE INDEX IF NOT EXISTS idx_questions_bank ON public.questions(bank_id);
CREATE INDEX IF NOT EXISTS idx_exams_school_status ON public.exams(school_id, status);
CREATE INDEX IF NOT EXISTS idx_exams_token ON public.exams(token);
CREATE INDEX IF NOT EXISTS idx_exam_sessions_exam ON public.exam_sessions(exam_id, status);
CREATE INDEX IF NOT EXISTS idx_exam_sessions_student ON public.exam_sessions(student_id);
CREATE INDEX IF NOT EXISTS idx_answers_session ON public.answers(session_id);
CREATE INDEX IF NOT EXISTS idx_violations_session ON public.violations(session_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_logs_created ON public.activity_logs(created_at DESC);

-- 4. TRIGGERS
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'global_settings', 'schools', 'profiles', 'question_banks',
    'questions', 'exams', 'exam_sessions', 'answers'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', tbl, tbl);
    EXECUTE format('CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();', tbl, tbl);
  END LOOP;
END $$;

-- Otomatis hitung pelanggaran & kunci ujian jika melebihi batas guru
CREATE OR REPLACE FUNCTION public.handle_violation_insert()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_max INTEGER;
  v_new_count INTEGER;
BEGIN
  SELECT e.max_violations INTO v_max
  FROM public.exams e
  WHERE e.id = NEW.exam_id;

  UPDATE public.exam_sessions
  SET violation_count = violation_count + 1
  WHERE id = NEW.session_id
  RETURNING violation_count INTO v_new_count;

  IF v_max IS NOT NULL AND v_new_count > v_max THEN
    UPDATE public.exam_sessions
    SET is_locked = TRUE, status = 'locked'
    WHERE id = NEW.session_id AND status <> 'completed';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_violation_after_insert ON public.violations;
CREATE TRIGGER trg_violation_after_insert
AFTER INSERT ON public.violations
FOR EACH ROW EXECUTE FUNCTION public.handle_violation_insert();

-- 5. SECURITY HELPER FUNCTIONS (Tanpa rekursi RLS)
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS user_role LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.current_user_school_id()
RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT school_id FROM public.profiles WHERE id = auth.uid();
$$;

-- Waktu server untuk sinkronisasi ujian anti-nyontek
CREATE OR REPLACE FUNCTION public.get_server_time()
RETURNS TIMESTAMPTZ LANGUAGE sql STABLE AS $$
  SELECT NOW();
$$;

-- Klaim sesi tunggal per akun (menendang perangkat lama)
CREATE OR REPLACE FUNCTION public.claim_single_device_session(p_session_token TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_prev TEXT;
  v_profile public.profiles;
BEGIN
  SELECT * INTO v_profile FROM public.profiles WHERE id = auth.uid();
  IF v_profile.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'profile_not_found');
  END IF;
  v_prev := v_profile.active_session_token;

  UPDATE public.profiles
  SET active_session_token = p_session_token
  WHERE id = auth.uid();

  IF v_prev IS NOT NULL AND v_prev <> '' AND v_prev <> p_session_token THEN
    INSERT INTO public.activity_logs (school_id, actor_id, actor_name, actor_role, action, target_type, target_id, details)
    VALUES (
      v_profile.school_id,
      v_profile.id,
      v_profile.full_name,
      v_profile.role::text,
      'PERANGKAT_GANDA_TERDETEKSI',
      'profile',
      v_profile.id::text,
      jsonb_build_object('message', 'Sesi perangkat sebelumnya dikeluarkan otomatis')
    );
    RETURN jsonb_build_object('ok', true, 'kicked_previous', true);
  END IF;

  RETURN jsonb_build_object('ok', true, 'kicked_previous', false);
END;
$$;

-- RPC Aman untuk Siswa mengambil soal TANPA kolom correct_answer
CREATE OR REPLACE FUNCTION public.get_student_exam_questions(p_session_id UUID)
RETURNS TABLE (
  id UUID,
  type question_type,
  question_text TEXT,
  image_url TEXT,
  options JSONB,
  weight NUMERIC
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_session public.exam_sessions;
BEGIN
  SELECT * INTO v_session FROM public.exam_sessions
  WHERE id = p_session_id AND student_id = auth.uid();

  IF v_session.id IS NULL THEN
    RAISE EXCEPTION 'Sesi ujian tidak ditemukan atau bukan milik Anda.';
  END IF;

  RETURN QUERY
  SELECT q.id, q.type, q.question_text, q.image_url, q.options,
         COALESCE(eq.weight_override, q.weight) AS weight
  FROM public.exam_questions eq
  JOIN public.questions q ON q.id = eq.question_id
  WHERE eq.exam_id = v_session.exam_id
  ORDER BY eq.order_index ASC;
END;
$$;

-- RPC Aman untuk memulai / melanjutkan sesi ujian berdasarkan token dan waktu server
CREATE OR REPLACE FUNCTION public.start_exam_with_token(p_exam_id UUID, p_token TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_exam public.exams;
  v_student public.profiles;
  v_session public.exam_sessions;
  v_allowed BOOLEAN;
  v_q_ids UUID[];
  v_opt_orders JSONB := '{}'::jsonb;
  v_q RECORD;
  v_opts JSONB;
BEGIN
  SELECT * INTO v_student FROM public.profiles WHERE id = auth.uid() AND role = 'student' AND is_active = TRUE;
  IF v_student.id IS NULL THEN
    RAISE EXCEPTION 'Akun siswa tidak aktif atau tidak valid.';
  END IF;

  SELECT * INTO v_exam FROM public.exams WHERE id = p_exam_id AND status = 'published';
  IF v_exam.id IS NULL THEN
    RAISE EXCEPTION 'Ujian tidak ditemukan atau belum dipublikasikan.';
  END IF;

  IF UPPER(TRIM(v_exam.token)) <> UPPER(TRIM(p_token)) THEN
    RAISE EXCEPTION 'Token ujian tidak valid.';
  END IF;

  IF NOW() < v_exam.start_time THEN
    RAISE EXCEPTION 'Ujian belum dimulai menurut waktu server.';
  END IF;

  IF NOW() > v_exam.end_time THEN
    RAISE EXCEPTION 'Jadwal ujian telah berakhir menurut waktu server.';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.exam_classes ec
    JOIN public.class_students cs ON cs.class_id = ec.class_id
    WHERE ec.exam_id = v_exam.id AND cs.student_id = v_student.id
  ) INTO v_allowed;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Kelas Anda tidak terdaftar sebagai peserta ujian ini.';
  END IF;

  SELECT * INTO v_session FROM public.exam_sessions
  WHERE exam_id = v_exam.id AND student_id = v_student.id;

  IF v_session.id IS NOT NULL THEN
    IF v_session.status = 'completed' THEN
      RAISE EXCEPTION 'Anda sudah menyelesaikan ujian ini.';
    END IF;
    RETURN jsonb_build_object('session', to_jsonb(v_session), 'server_time', NOW());
  END IF;

  -- Bangun urutan soal (acak jika diaktifkan)
  IF v_exam.shuffle_questions THEN
    SELECT ARRAY_AGG(eq.question_id ORDER BY RANDOM()) INTO v_q_ids
    FROM public.exam_questions eq WHERE eq.exam_id = v_exam.id;
  ELSE
    SELECT ARRAY_AGG(eq.question_id ORDER BY eq.order_index ASC) INTO v_q_ids
    FROM public.exam_questions eq WHERE eq.exam_id = v_exam.id;
  END IF;

  -- Bangun urutan opsi acak per soal
  IF v_exam.shuffle_options THEN
    FOR v_q IN
      SELECT q.id, q.options, q.type
      FROM public.exam_questions eq
      JOIN public.questions q ON q.id = eq.question_id
      WHERE eq.exam_id = v_exam.id
    LOOP
      IF v_q.type IN ('multiple_choice', 'complex_multiple_choice') AND jsonb_array_length(v_q.options) > 0 THEN
        SELECT jsonb_agg(elem->>'id' ORDER BY RANDOM()) INTO v_opts
        FROM jsonb_array_elements(v_q.options) AS elem;
        v_opt_orders := jsonb_set(v_opt_orders, ARRAY[v_q.id::text], v_opts);
      END IF;
    END LOOP;
  END IF;

  INSERT INTO public.exam_sessions (
    exam_id, student_id, school_id, status, started_at, last_heartbeat_at,
    remaining_seconds, question_order, option_orders
  ) VALUES (
    v_exam.id, v_student.id, v_exam.school_id, 'in_progress', NOW(), NOW(),
    v_exam.duration_minutes * 60, to_jsonb(COALESCE(v_q_ids, ARRAY[]::UUID[])), v_opt_orders
  )
  RETURNING * INTO v_session;

  RETURN jsonb_build_object('session', to_jsonb(v_session), 'server_time', NOW());
END;
$$;

-- RPC Fallback Aman untuk Manajemen Akun (dipakai jika Edge Function manage-accounts belum di-deploy)
CREATE OR REPLACE FUNCTION public.manage_account_rpc(
  p_action TEXT,
  p_payload JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
  v_caller public.profiles;
  v_target public.profiles;
  v_school public.schools;
  v_items JSONB;
  v_item JSONB;
  v_results JSONB := '[]'::jsonb;
  v_role TEXT;
  v_school_id UUID;
  v_full_name TEXT;
  v_identifier TEXT;
  v_email TEXT;
  v_password TEXT;
  v_class_id UUID;
  v_resolved_email TEXT;
  v_new_id UUID;
  v_student_count INTEGER;
  v_target_id UUID;
  v_is_active BOOLEAN;
  v_ok_count INTEGER := 0;
BEGIN
  SELECT * INTO v_caller
  FROM public.profiles
  WHERE id = auth.uid() AND is_active = TRUE;

  IF v_caller.id IS NULL OR v_caller.role NOT IN ('developer', 'school_admin') THEN
    RAISE EXCEPTION 'Anda tidak memiliki hak akses manajemen akun.';
  END IF;

  IF p_action IN ('create_user', 'bulk_import_users') THEN
    v_items := CASE
      WHEN p_action = 'create_user' THEN jsonb_build_array(p_payload)
      ELSE COALESCE(p_payload->'items', p_payload)
    END;

    IF jsonb_typeof(v_items) <> 'array' THEN
      RAISE EXCEPTION 'Format daftar akun tidak valid.';
    END IF;

    FOR v_item IN SELECT * FROM jsonb_array_elements(v_items)
    LOOP
      BEGIN
        v_role := TRIM(COALESCE(v_item->>'role', ''));
        v_school_id := (v_item->>'school_id')::uuid;
        v_full_name := TRIM(COALESCE(v_item->>'full_name', ''));
        v_identifier := TRIM(COALESCE(v_item->>'identifier', ''));
        v_email := LOWER(TRIM(COALESCE(v_item->>'email', '')));
        v_password := COALESCE(v_item->>'password', '');
        v_class_id := CASE
          WHEN COALESCE(TRIM(v_item->>'class_id'), '') <> '' THEN (v_item->>'class_id')::uuid
          ELSE NULL
        END;

        IF v_full_name = '' OR LENGTH(v_password) < 6 THEN
          RAISE EXCEPTION 'Nama lengkap wajib diisi dan kata sandi minimal 6 karakter.';
        END IF;

        IF v_caller.role = 'school_admin' THEN
          IF v_school_id IS DISTINCT FROM v_caller.school_id THEN
            RAISE EXCEPTION 'Dilarang membuat akun untuk sekolah lain.';
          END IF;
          IF v_role NOT IN ('teacher', 'student') THEN
            RAISE EXCEPTION 'Admin sekolah hanya dapat membuat akun guru atau siswa.';
          END IF;
        ELSIF v_role NOT IN ('school_admin', 'teacher', 'student') THEN
          RAISE EXCEPTION 'Peran akun tidak valid.';
        END IF;

        SELECT * INTO v_school FROM public.schools WHERE id = v_school_id;
        IF v_school.id IS NULL THEN
          RAISE EXCEPTION 'Sekolah tidak ditemukan.';
        END IF;

        IF v_role = 'student' THEN
          IF v_identifier = '' THEN
            RAISE EXCEPTION 'NIS siswa wajib diisi.';
          END IF;
          SELECT COUNT(*) INTO v_student_count
          FROM public.profiles
          WHERE school_id = v_school.id AND role = 'student';
          IF v_student_count >= v_school.max_students THEN
            RAISE EXCEPTION 'Batas maksimum siswa (%) telah tercapai.', v_school.max_students;
          END IF;
          v_resolved_email := LOWER(v_identifier) || '@' || LOWER(v_school.code) || '.app';
        ELSE
          v_resolved_email := v_email;
          IF v_resolved_email = '' THEN
            RAISE EXCEPTION 'Email akun wajib diisi.';
          END IF;
        END IF;

        IF EXISTS (SELECT 1 FROM auth.users WHERE LOWER(email) = v_resolved_email) THEN
          RAISE EXCEPTION 'Akun dengan email/NIS % sudah terdaftar.', v_resolved_email;
        END IF;

        v_new_id := gen_random_uuid();

        INSERT INTO auth.users (
          id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
          confirmation_token, recovery_token, email_change_token_new, email_change,
          created_at, updated_at, raw_app_meta_data, raw_user_meta_data
        )
        VALUES (
          v_new_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          v_resolved_email, crypt(v_password, gen_salt('bf')), NOW(),
          '', '', '', '',
          NOW(), NOW(), '{"provider":"email","providers":["email"]}'::jsonb,
          jsonb_build_object('role', v_role, 'full_name', v_full_name)
        );

        INSERT INTO auth.identities (
          id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
        )
        VALUES (
          gen_random_uuid(),
          v_new_id,
          jsonb_build_object('sub', v_new_id::text, 'email', v_resolved_email, 'email_verified', true),
          'email',
          v_new_id::text,
          NOW(), NOW(), NOW()
        );

        INSERT INTO public.profiles (id, role, school_id, full_name, email, identifier, is_active)
        VALUES (v_new_id, v_role::user_role, v_school_id, v_full_name, v_resolved_email, v_identifier, TRUE);

        IF v_role = 'student' AND v_class_id IS NOT NULL THEN
          INSERT INTO public.class_students (school_id, class_id, student_id)
          VALUES (v_school_id, v_class_id, v_new_id)
          ON CONFLICT DO NOTHING;
        END IF;

        v_ok_count := v_ok_count + 1;
        v_results := v_results || jsonb_build_array(
          jsonb_build_object('identifier', v_identifier, 'email', v_resolved_email, 'ok', true)
        );
      EXCEPTION WHEN OTHERS THEN
        v_results := v_results || jsonb_build_array(
          jsonb_build_object(
            'identifier', COALESCE(v_item->>'identifier', ''),
            'email', COALESCE(v_item->>'email', ''),
            'ok', false,
            'error', SQLERRM
          )
        );
      END;
    END LOOP;

    INSERT INTO public.activity_logs (school_id, actor_id, actor_name, actor_role, action, target_type, details)
    VALUES (
      v_caller.school_id,
      v_caller.id,
      v_caller.full_name,
      v_caller.role::text,
      CASE WHEN p_action = 'create_user' THEN 'BUAT_AKUN' ELSE 'IMPORT_AKUN_MASSAL' END,
      'profile',
      jsonb_build_object('count', v_ok_count)
    );

    RETURN jsonb_build_object('ok', true, 'results', v_results);
  END IF;

  IF p_action = 'reset_password' THEN
    v_target_id := (p_payload->>'user_id')::uuid;
    v_password := COALESCE(p_payload->>'new_password', '');
    IF LENGTH(v_password) < 6 THEN
      RAISE EXCEPTION 'Kata sandi baru minimal 6 karakter.';
    END IF;

    SELECT * INTO v_target FROM public.profiles WHERE id = v_target_id;
    IF v_target.id IS NULL THEN
      RAISE EXCEPTION 'Akun tidak ditemukan.';
    END IF;

    IF v_caller.role = 'school_admin' AND (v_target.school_id IS DISTINCT FROM v_caller.school_id OR v_target.role NOT IN ('teacher', 'student')) THEN
      RAISE EXCEPTION 'Tidak diizinkan mereset password akun ini.';
    END IF;

    UPDATE auth.users
    SET encrypted_password = crypt(v_password, gen_salt('bf')),
        updated_at = NOW()
    WHERE id = v_target_id;

    INSERT INTO public.activity_logs (school_id, actor_id, actor_name, actor_role, action, target_type, target_id, details)
    VALUES (
      v_target.school_id,
      v_caller.id,
      v_caller.full_name,
      v_caller.role::text,
      'RESET_PASSWORD',
      'profile',
      v_target_id::text,
      jsonb_build_object('target_name', v_target.full_name)
    );

    RETURN jsonb_build_object('ok', true);
  END IF;

  IF p_action = 'toggle_active' THEN
    v_target_id := (p_payload->>'user_id')::uuid;
    v_is_active := COALESCE((p_payload->>'is_active')::boolean, TRUE);

    SELECT * INTO v_target FROM public.profiles WHERE id = v_target_id;
    IF v_target.id IS NULL THEN
      RAISE EXCEPTION 'Akun tidak ditemukan.';
    END IF;

    IF v_caller.role = 'school_admin' AND (v_target.school_id IS DISTINCT FROM v_caller.school_id OR v_target.role NOT IN ('teacher', 'student')) THEN
      RAISE EXCEPTION 'Akses ditolak untuk mengubah status akun ini.';
    END IF;

    UPDATE public.profiles
    SET is_active = v_is_active,
        updated_at = NOW()
    WHERE id = v_target_id;

    RETURN jsonb_build_object('ok', true);
  END IF;

  RAISE EXCEPTION 'Aksi manajemen akun tidak dikenali.';
END;
$$;

GRANT EXECUTE ON FUNCTION public.manage_account_rpc(TEXT, JSONB) TO authenticated;

-- RPC Fallback Aman untuk Penilaian Ujian Server-Side (dipakai jika Edge Function grade-exam belum di-deploy)
CREATE OR REPLACE FUNCTION public.grade_exam_session(
  p_session_id UUID,
  p_force_submit BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller public.profiles;
  v_session public.exam_sessions;
  v_exam public.exams;
  v_is_owner_student BOOLEAN;
  v_is_exam_teacher BOOLEAN;
  v_is_admin_or_dev BOOLEAN;
  v_rec RECORD;
  v_ans public.answers;
  v_weight NUMERIC(8,2);
  v_total_weight NUMERIC(10,2) := 0;
  v_earned_objective NUMERIC(10,2) := 0;
  v_essay_score NUMERIC(10,2) := 0;
  v_is_correct BOOLEAN;
  v_earned NUMERIC(8,2);
  v_sub_text TEXT;
  v_key_text TEXT;
  v_matches INTEGER;
  v_wrong INTEGER;
  v_key_len INTEGER;
  v_total NUMERIC(6,2);
BEGIN
  SELECT * INTO v_caller FROM public.profiles WHERE id = auth.uid();
  IF v_caller.id IS NULL THEN
    RAISE EXCEPTION 'Sesi pengguna tidak valid.';
  END IF;

  SELECT * INTO v_session FROM public.exam_sessions WHERE id = p_session_id;
  IF v_session.id IS NULL THEN
    RAISE EXCEPTION 'Sesi ujian tidak ditemukan.';
  END IF;

  SELECT * INTO v_exam FROM public.exams WHERE id = v_session.exam_id;

  v_is_owner_student := (v_session.student_id = auth.uid());
  v_is_exam_teacher := (v_caller.role = 'teacher' AND v_exam.teacher_id = auth.uid());
  v_is_admin_or_dev := (
    v_caller.role = 'developer'
    OR (v_caller.role = 'school_admin' AND v_caller.school_id = v_session.school_id)
  );

  IF NOT v_is_owner_student AND NOT v_is_exam_teacher AND NOT v_is_admin_or_dev THEN
    RAISE EXCEPTION 'Anda tidak berhak menilai sesi ujian ini.';
  END IF;

  IF v_session.is_locked AND v_is_owner_student AND NOT p_force_submit THEN
    RAISE EXCEPTION 'Ujian sedang terkunci karena pelanggaran. Hubungi guru pengawas.';
  END IF;

  FOR v_rec IN
    SELECT eq.weight_override, q.*
    FROM public.exam_questions eq
    JOIN public.questions q ON q.id = eq.question_id
    WHERE eq.exam_id = v_session.exam_id
  LOOP
    v_weight := COALESCE(v_rec.weight_override, v_rec.weight, 0);
    v_total_weight := v_total_weight + v_weight;

    SELECT * INTO v_ans
    FROM public.answers
    WHERE session_id = p_session_id AND question_id = v_rec.id;

    IF v_ans.id IS NULL THEN
      CONTINUE;
    END IF;

    IF v_rec.type = 'essay' THEN
      v_essay_score := v_essay_score + COALESCE(v_ans.earned_score, 0);
      CONTINUE;
    END IF;

    v_is_correct := FALSE;
    v_earned := 0;

    IF v_rec.type IN ('multiple_choice', 'true_false') THEN
      v_sub_text := COALESCE(v_ans.answer_payload #>> '{}', '');
      v_key_text := COALESCE(v_rec.correct_answer #>> '{}', '');
      v_is_correct := (v_sub_text <> '' AND v_sub_text = v_key_text);
      v_earned := CASE WHEN v_is_correct THEN v_weight ELSE 0 END;
    ELSIF v_rec.type = 'short_answer' THEN
      v_sub_text := LOWER(TRIM(COALESCE(v_ans.answer_payload #>> '{}', '')));
      v_key_text := LOWER(TRIM(COALESCE(v_rec.correct_answer #>> '{}', '')));
      v_is_correct := (v_sub_text <> '' AND v_sub_text = v_key_text);
      v_earned := CASE WHEN v_is_correct THEN v_weight ELSE 0 END;
    ELSIF v_rec.type = 'complex_multiple_choice' THEN
      IF jsonb_typeof(v_rec.correct_answer) = 'array' THEN
        v_key_len := jsonb_array_length(v_rec.correct_answer);
        IF v_key_len > 0 AND jsonb_typeof(v_ans.answer_payload) = 'array' THEN
          SELECT COUNT(*) INTO v_matches
          FROM jsonb_array_elements_text(v_ans.answer_payload) s
          WHERE s IN (SELECT jsonb_array_elements_text(v_rec.correct_answer));

          SELECT COUNT(*) INTO v_wrong
          FROM jsonb_array_elements_text(v_ans.answer_payload) s
          WHERE s NOT IN (SELECT jsonb_array_elements_text(v_rec.correct_answer));

          IF v_wrong = 0 AND v_matches = v_key_len THEN
            v_is_correct := TRUE;
            v_earned := v_weight;
          ELSIF v_matches > v_wrong THEN
            v_is_correct := FALSE;
            v_earned := ROUND((((v_matches - v_wrong)::numeric / v_key_len::numeric) * v_weight), 2);
          END IF;
        END IF;
      END IF;
    END IF;

    v_earned_objective := v_earned_objective + v_earned;

    UPDATE public.answers
    SET is_correct = v_is_correct,
        earned_score = v_earned,
        updated_at = NOW()
    WHERE id = v_ans.id;
  END LOOP;

  v_total := CASE
    WHEN v_total_weight > 0 THEN ROUND((((v_earned_objective + v_essay_score) / v_total_weight) * 100), 2)
    ELSE 0
  END;

  UPDATE public.exam_sessions
  SET status = 'completed',
      finished_at = NOW(),
      objective_score = ROUND(v_earned_objective, 2),
      essay_score = ROUND(v_essay_score, 2),
      total_score = v_total,
      is_locked = FALSE,
      updated_at = NOW()
  WHERE id = p_session_id;

  RETURN jsonb_build_object(
    'ok', true,
    'show_score', COALESCE(v_exam.show_score_to_student, TRUE),
    'total_score', CASE WHEN COALESCE(v_exam.show_score_to_student, TRUE) OR NOT v_is_owner_student THEN v_total ELSE NULL END
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.grade_exam_session(UUID, BOOLEAN) TO authenticated;

-- RPC Publik untuk Mengambil Tampilan Login Khusus Sekolah (berdasarkan kode sekolah)
CREATE OR REPLACE FUNCTION public.get_school_login_branding(p_code TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'id', s.id,
    'name', s.name,
    'code', s.code,
    'logo_url', COALESCE(s.logo_url, ''),
    'login_image_url', COALESCE(s.login_image_url, ''),
    'login_title', COALESCE(s.login_title, ''),
    'login_subtitle', COALESCE(s.login_subtitle, ''),
    'status', s.status
  )
  FROM public.schools s
  WHERE UPPER(s.code) = UPPER(TRIM(p_code))
  LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.get_school_login_branding(TEXT) TO anon, authenticated;

-- RPC Khusus Developer: Statistik Database Terisolasi Per Sekolah
CREATE OR REPLACE FUNCTION public.developer_get_school_database_stats(p_school_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_last_activity TIMESTAMPTZ;
BEGIN
  IF public.current_user_role() <> 'developer' THEN
    RAISE EXCEPTION 'Hanya Developer yang dapat mengakses statistik database sekolah.';
  END IF;

  SELECT MAX(created_at) INTO v_last_activity
  FROM public.activity_logs
  WHERE school_id = p_school_id;

  RETURN jsonb_build_object(
    'school_id', p_school_id,
    'admins', (SELECT COUNT(*) FROM public.profiles WHERE school_id = p_school_id AND role = 'school_admin'),
    'teachers', (SELECT COUNT(*) FROM public.profiles WHERE school_id = p_school_id AND role = 'teacher'),
    'students', (SELECT COUNT(*) FROM public.profiles WHERE school_id = p_school_id AND role = 'student'),
    'classes', (SELECT COUNT(*) FROM public.classes WHERE school_id = p_school_id),
    'subjects', (SELECT COUNT(*) FROM public.subjects WHERE school_id = p_school_id),
    'question_banks', (SELECT COUNT(*) FROM public.question_banks WHERE school_id = p_school_id),
    'questions', (SELECT COUNT(*) FROM public.questions WHERE school_id = p_school_id),
    'exams', (SELECT COUNT(*) FROM public.exams WHERE school_id = p_school_id),
    'exam_sessions', (SELECT COUNT(*) FROM public.exam_sessions WHERE school_id = p_school_id),
    'answers', (
      SELECT COUNT(*)
      FROM public.answers a
      JOIN public.exam_sessions es ON es.id = a.session_id
      WHERE es.school_id = p_school_id
    ),
    'violations', (SELECT COUNT(*) FROM public.violations WHERE school_id = p_school_id),
    'activity_logs', (SELECT COUNT(*) FROM public.activity_logs WHERE school_id = p_school_id),
    'last_activity_at', v_last_activity
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.developer_get_school_database_stats(UUID) TO authenticated;

-- RPC Khusus Developer: Ekspor Snapshot Database Khusus Sekolah
CREATE OR REPLACE FUNCTION public.developer_export_school_database(p_school_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_school JSONB;
BEGIN
  IF public.current_user_role() <> 'developer' THEN
    RAISE EXCEPTION 'Hanya Developer yang dapat mengekspor database sekolah.';
  END IF;

  SELECT to_jsonb(s) INTO v_school FROM public.schools s WHERE s.id = p_school_id;
  IF v_school IS NULL THEN
    RAISE EXCEPTION 'Sekolah tidak ditemukan.';
  END IF;

  RETURN jsonb_build_object(
    'exported_at', NOW(),
    'school', v_school,
    'profiles', COALESCE((SELECT jsonb_agg(to_jsonb(p)) FROM public.profiles p WHERE p.school_id = p_school_id), '[]'::jsonb),
    'classes', COALESCE((SELECT jsonb_agg(to_jsonb(c)) FROM public.classes c WHERE c.school_id = p_school_id), '[]'::jsonb),
    'subjects', COALESCE((SELECT jsonb_agg(to_jsonb(sb)) FROM public.subjects sb WHERE sb.school_id = p_school_id), '[]'::jsonb),
    'teacher_assignments', COALESCE((SELECT jsonb_agg(to_jsonb(ta)) FROM public.teacher_assignments ta WHERE ta.school_id = p_school_id), '[]'::jsonb),
    'class_students', COALESCE((SELECT jsonb_agg(to_jsonb(cs)) FROM public.class_students cs WHERE cs.school_id = p_school_id), '[]'::jsonb),
    'question_banks', COALESCE((SELECT jsonb_agg(to_jsonb(qb)) FROM public.question_banks qb WHERE qb.school_id = p_school_id), '[]'::jsonb),
    'questions', COALESCE((SELECT jsonb_agg(to_jsonb(q)) FROM public.questions q WHERE q.school_id = p_school_id), '[]'::jsonb),
    'exams', COALESCE((SELECT jsonb_agg(to_jsonb(e)) FROM public.exams e WHERE e.school_id = p_school_id), '[]'::jsonb),
    'exam_sessions', COALESCE((SELECT jsonb_agg(to_jsonb(es)) FROM public.exam_sessions es WHERE es.school_id = p_school_id), '[]'::jsonb),
    'violations', COALESCE((SELECT jsonb_agg(to_jsonb(v)) FROM public.violations v WHERE v.school_id = p_school_id), '[]'::jsonb),
    'activity_logs', COALESCE((SELECT jsonb_agg(to_jsonb(al)) FROM public.activity_logs al WHERE al.school_id = p_school_id), '[]'::jsonb)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.developer_export_school_database(UUID) TO authenticated;

-- RPC Khusus Developer: Reset Data Sesi / Log Khusus Sekolah Tertentu
CREATE OR REPLACE FUNCTION public.developer_reset_school_exam_data(p_school_id UUID, p_scope TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller public.profiles;
BEGIN
  SELECT * INTO v_caller FROM public.profiles WHERE id = auth.uid() AND is_active = TRUE;
  IF v_caller.id IS NULL OR v_caller.role <> 'developer' THEN
    RAISE EXCEPTION 'Hanya Developer yang dapat mereset database sekolah.';
  END IF;

  IF p_scope = 'sessions_only' THEN
    DELETE FROM public.violations WHERE school_id = p_school_id;
    DELETE FROM public.exam_sessions WHERE school_id = p_school_id;
  ELSIF p_scope = 'logs_only' THEN
    DELETE FROM public.activity_logs WHERE school_id = p_school_id;
  ELSE
    RAISE EXCEPTION 'Cakupan reset database tidak valid.';
  END IF;

  INSERT INTO public.activity_logs (school_id, actor_id, actor_name, actor_role, action, target_type, target_id, details)
  VALUES (
    p_school_id,
    v_caller.id,
    v_caller.full_name,
    'developer',
    CASE WHEN p_scope = 'sessions_only' THEN 'RESET_SESI_DATABASE_SEKOLAH' ELSE 'BERSIHKAN_LOG_SEKOLAH' END,
    'school',
    p_school_id::text,
    jsonb_build_object('scope', p_scope)
  );

  RETURN jsonb_build_object('ok', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.developer_reset_school_exam_data(UUID, TEXT) TO authenticated;

-- 6. ROW LEVEL SECURITY (AKTIF DI SEMUA TABEL)
ALTER TABLE public.global_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schools ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.question_banks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.violations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;

-- Global Settings
DROP POLICY IF EXISTS "global_settings_read_all" ON public.global_settings;
CREATE POLICY "global_settings_read_all" ON public.global_settings FOR SELECT TO authenticated USING (TRUE);
DROP POLICY IF EXISTS "global_settings_dev_write" ON public.global_settings;
CREATE POLICY "global_settings_dev_write" ON public.global_settings FOR ALL TO authenticated
  USING (public.current_user_role() = 'developer')
  WITH CHECK (public.current_user_role() = 'developer');

-- Schools
DROP POLICY IF EXISTS "schools_dev_all" ON public.schools;
CREATE POLICY "schools_dev_all" ON public.schools FOR ALL TO authenticated
  USING (public.current_user_role() = 'developer')
  WITH CHECK (public.current_user_role() = 'developer');
DROP POLICY IF EXISTS "schools_own_read" ON public.schools;
CREATE POLICY "schools_own_read" ON public.schools FOR SELECT TO authenticated
  USING (id = public.current_user_school_id());
DROP POLICY IF EXISTS "schools_admin_update_policy" ON public.schools;
CREATE POLICY "schools_admin_update_policy" ON public.schools FOR UPDATE TO authenticated
  USING (public.current_user_role() = 'school_admin' AND id = public.current_user_school_id())
  WITH CHECK (public.current_user_role() = 'school_admin' AND id = public.current_user_school_id());

-- Profiles
DROP POLICY IF EXISTS "profiles_dev_all" ON public.profiles;
CREATE POLICY "profiles_dev_all" ON public.profiles FOR ALL TO authenticated
  USING (public.current_user_role() = 'developer')
  WITH CHECK (public.current_user_role() = 'developer');
DROP POLICY IF EXISTS "profiles_self_read" ON public.profiles;
CREATE POLICY "profiles_self_read" ON public.profiles FOR SELECT TO authenticated
  USING (id = auth.uid());
DROP POLICY IF EXISTS "profiles_school_admin_all" ON public.profiles;
CREATE POLICY "profiles_school_admin_all" ON public.profiles FOR ALL TO authenticated
  USING (public.current_user_role() = 'school_admin' AND school_id = public.current_user_school_id() AND role IN ('teacher', 'student', 'school_admin'))
  WITH CHECK (public.current_user_role() = 'school_admin' AND school_id = public.current_user_school_id() AND role IN ('teacher', 'student'));
DROP POLICY IF EXISTS "profiles_teacher_read_school" ON public.profiles;
CREATE POLICY "profiles_teacher_read_school" ON public.profiles FOR SELECT TO authenticated
  USING (public.current_user_role() = 'teacher' AND school_id = public.current_user_school_id());

-- Classes & Subjects & Assignments & Class Students
DROP POLICY IF EXISTS "classes_dev_all" ON public.classes;
CREATE POLICY "classes_dev_all" ON public.classes FOR ALL TO authenticated
  USING (public.current_user_role() = 'developer') WITH CHECK (public.current_user_role() = 'developer');
DROP POLICY IF EXISTS "classes_school_admin" ON public.classes;
CREATE POLICY "classes_school_admin" ON public.classes FOR ALL TO authenticated
  USING (public.current_user_role() = 'school_admin' AND school_id = public.current_user_school_id())
  WITH CHECK (public.current_user_role() = 'school_admin' AND school_id = public.current_user_school_id());
DROP POLICY IF EXISTS "classes_school_read" ON public.classes;
CREATE POLICY "classes_school_read" ON public.classes FOR SELECT TO authenticated
  USING (school_id = public.current_user_school_id());

DROP POLICY IF EXISTS "subjects_dev_all" ON public.subjects;
CREATE POLICY "subjects_dev_all" ON public.subjects FOR ALL TO authenticated
  USING (public.current_user_role() = 'developer') WITH CHECK (public.current_user_role() = 'developer');
DROP POLICY IF EXISTS "subjects_school_admin" ON public.subjects;
CREATE POLICY "subjects_school_admin" ON public.subjects FOR ALL TO authenticated
  USING (public.current_user_role() = 'school_admin' AND school_id = public.current_user_school_id())
  WITH CHECK (public.current_user_role() = 'school_admin' AND school_id = public.current_user_school_id());
DROP POLICY IF EXISTS "subjects_school_read" ON public.subjects;
CREATE POLICY "subjects_school_read" ON public.subjects FOR SELECT TO authenticated
  USING (school_id = public.current_user_school_id());

DROP POLICY IF EXISTS "assignments_dev_all" ON public.teacher_assignments;
CREATE POLICY "assignments_dev_all" ON public.teacher_assignments FOR ALL TO authenticated
  USING (public.current_user_role() = 'developer') WITH CHECK (public.current_user_role() = 'developer');
DROP POLICY IF EXISTS "assignments_school_admin" ON public.teacher_assignments;
CREATE POLICY "assignments_school_admin" ON public.teacher_assignments FOR ALL TO authenticated
  USING (public.current_user_role() = 'school_admin' AND school_id = public.current_user_school_id())
  WITH CHECK (public.current_user_role() = 'school_admin' AND school_id = public.current_user_school_id());
DROP POLICY IF EXISTS "assignments_teacher_read" ON public.teacher_assignments;
CREATE POLICY "assignments_teacher_read" ON public.teacher_assignments FOR SELECT TO authenticated
  USING (teacher_id = auth.uid());

DROP POLICY IF EXISTS "class_students_dev_all" ON public.class_students;
CREATE POLICY "class_students_dev_all" ON public.class_students FOR ALL TO authenticated
  USING (public.current_user_role() = 'developer') WITH CHECK (public.current_user_role() = 'developer');
DROP POLICY IF EXISTS "class_students_school_admin" ON public.class_students;
CREATE POLICY "class_students_school_admin" ON public.class_students FOR ALL TO authenticated
  USING (public.current_user_role() = 'school_admin' AND school_id = public.current_user_school_id())
  WITH CHECK (public.current_user_role() = 'school_admin' AND school_id = public.current_user_school_id());
DROP POLICY IF EXISTS "class_students_teacher_read" ON public.class_students;
CREATE POLICY "class_students_teacher_read" ON public.class_students FOR SELECT TO authenticated
  USING (public.current_user_role() = 'teacher' AND school_id = public.current_user_school_id());
DROP POLICY IF EXISTS "class_students_student_self" ON public.class_students;
CREATE POLICY "class_students_student_self" ON public.class_students FOR SELECT TO authenticated
  USING (student_id = auth.uid());

-- Question Banks & Questions (Siswa TIDAK PERNAH bisa SELECT tabel questions langsung)
DROP POLICY IF EXISTS "banks_dev_all" ON public.question_banks;
CREATE POLICY "banks_dev_all" ON public.question_banks FOR ALL TO authenticated
  USING (public.current_user_role() = 'developer') WITH CHECK (public.current_user_role() = 'developer');
DROP POLICY IF EXISTS "banks_admin_read" ON public.question_banks;
CREATE POLICY "banks_admin_read" ON public.question_banks FOR SELECT TO authenticated
  USING (public.current_user_role() = 'school_admin' AND school_id = public.current_user_school_id());
DROP POLICY IF EXISTS "banks_teacher_own" ON public.question_banks;
CREATE POLICY "banks_teacher_own" ON public.question_banks FOR ALL TO authenticated
  USING (public.current_user_role() = 'teacher' AND teacher_id = auth.uid())
  WITH CHECK (public.current_user_role() = 'teacher' AND teacher_id = auth.uid() AND school_id = public.current_user_school_id());

DROP POLICY IF EXISTS "questions_dev_all" ON public.questions;
CREATE POLICY "questions_dev_all" ON public.questions FOR ALL TO authenticated
  USING (public.current_user_role() = 'developer') WITH CHECK (public.current_user_role() = 'developer');
DROP POLICY IF EXISTS "questions_admin_read" ON public.questions;
CREATE POLICY "questions_admin_read" ON public.questions FOR SELECT TO authenticated
  USING (public.current_user_role() = 'school_admin' AND school_id = public.current_user_school_id());
DROP POLICY IF EXISTS "questions_teacher_own" ON public.questions;
CREATE POLICY "questions_teacher_own" ON public.questions FOR ALL TO authenticated
  USING (public.current_user_role() = 'teacher' AND teacher_id = auth.uid())
  WITH CHECK (public.current_user_role() = 'teacher' AND teacher_id = auth.uid() AND school_id = public.current_user_school_id());

-- Exams, Exam Classes, Exam Questions
DROP POLICY IF EXISTS "exams_dev_all" ON public.exams;
CREATE POLICY "exams_dev_all" ON public.exams FOR ALL TO authenticated
  USING (public.current_user_role() = 'developer') WITH CHECK (public.current_user_role() = 'developer');
DROP POLICY IF EXISTS "exams_admin_read" ON public.exams;
CREATE POLICY "exams_admin_read" ON public.exams FOR SELECT TO authenticated
  USING (public.current_user_role() = 'school_admin' AND school_id = public.current_user_school_id());
DROP POLICY IF EXISTS "exams_teacher_own" ON public.exams;
CREATE POLICY "exams_teacher_own" ON public.exams FOR ALL TO authenticated
  USING (public.current_user_role() = 'teacher' AND teacher_id = auth.uid())
  WITH CHECK (public.current_user_role() = 'teacher' AND teacher_id = auth.uid() AND school_id = public.current_user_school_id());
DROP POLICY IF EXISTS "exams_student_assigned" ON public.exams;
CREATE POLICY "exams_student_assigned" ON public.exams FOR SELECT TO authenticated
  USING (
    public.current_user_role() = 'student'
    AND status = 'published'
    AND EXISTS (
      SELECT 1 FROM public.exam_classes ec
      JOIN public.class_students cs ON cs.class_id = ec.class_id
      WHERE ec.exam_id = exams.id AND cs.student_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "exam_classes_dev_all" ON public.exam_classes;
CREATE POLICY "exam_classes_dev_all" ON public.exam_classes FOR ALL TO authenticated
  USING (public.current_user_role() = 'developer') WITH CHECK (public.current_user_role() = 'developer');
DROP POLICY IF EXISTS "exam_classes_teacher_own" ON public.exam_classes;
CREATE POLICY "exam_classes_teacher_own" ON public.exam_classes FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.exams e WHERE e.id = exam_classes.exam_id AND e.teacher_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.exams e WHERE e.id = exam_classes.exam_id AND e.teacher_id = auth.uid()));
DROP POLICY IF EXISTS "exam_classes_school_read" ON public.exam_classes;
CREATE POLICY "exam_classes_school_read" ON public.exam_classes FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.exams e WHERE e.id = exam_classes.exam_id AND e.school_id = public.current_user_school_id()));

DROP POLICY IF EXISTS "exam_questions_dev_all" ON public.exam_questions;
CREATE POLICY "exam_questions_dev_all" ON public.exam_questions FOR ALL TO authenticated
  USING (public.current_user_role() = 'developer') WITH CHECK (public.current_user_role() = 'developer');
DROP POLICY IF EXISTS "exam_questions_teacher_own" ON public.exam_questions;
CREATE POLICY "exam_questions_teacher_own" ON public.exam_questions FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.exams e WHERE e.id = exam_questions.exam_id AND e.teacher_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.exams e WHERE e.id = exam_questions.exam_id AND e.teacher_id = auth.uid()));
DROP POLICY IF EXISTS "exam_questions_admin_read" ON public.exam_questions;
CREATE POLICY "exam_questions_admin_read" ON public.exam_questions FOR SELECT TO authenticated
  USING (public.current_user_role() = 'school_admin' AND EXISTS (SELECT 1 FROM public.exams e WHERE e.id = exam_questions.exam_id AND e.school_id = public.current_user_school_id()));

-- Exam Sessions
DROP POLICY IF EXISTS "sessions_dev_all" ON public.exam_sessions;
CREATE POLICY "sessions_dev_all" ON public.exam_sessions FOR ALL TO authenticated
  USING (public.current_user_role() = 'developer') WITH CHECK (public.current_user_role() = 'developer');
DROP POLICY IF EXISTS "sessions_admin_read" ON public.exam_sessions;
CREATE POLICY "sessions_admin_read" ON public.exam_sessions FOR SELECT TO authenticated
  USING (public.current_user_role() = 'school_admin' AND school_id = public.current_user_school_id());
DROP POLICY IF EXISTS "sessions_teacher_own_exam" ON public.exam_sessions;
CREATE POLICY "sessions_teacher_own_exam" ON public.exam_sessions FOR ALL TO authenticated
  USING (public.current_user_role() = 'teacher' AND EXISTS (SELECT 1 FROM public.exams e WHERE e.id = exam_sessions.exam_id AND e.teacher_id = auth.uid()))
  WITH CHECK (public.current_user_role() = 'teacher' AND EXISTS (SELECT 1 FROM public.exams e WHERE e.id = exam_sessions.exam_id AND e.teacher_id = auth.uid()));
DROP POLICY IF EXISTS "sessions_student_own" ON public.exam_sessions;
CREATE POLICY "sessions_student_own" ON public.exam_sessions FOR SELECT TO authenticated
  USING (student_id = auth.uid());
DROP POLICY IF EXISTS "sessions_student_heartbeat" ON public.exam_sessions;
CREATE POLICY "sessions_student_heartbeat" ON public.exam_sessions FOR UPDATE TO authenticated
  USING (student_id = auth.uid() AND status = 'in_progress' AND is_locked = FALSE)
  WITH CHECK (student_id = auth.uid());

-- Answers
DROP POLICY IF EXISTS "answers_dev_all" ON public.answers;
CREATE POLICY "answers_dev_all" ON public.answers FOR ALL TO authenticated
  USING (public.current_user_role() = 'developer') WITH CHECK (public.current_user_role() = 'developer');
DROP POLICY IF EXISTS "answers_admin_read" ON public.answers;
CREATE POLICY "answers_admin_read" ON public.answers FOR SELECT TO authenticated
  USING (public.current_user_role() = 'school_admin' AND EXISTS (SELECT 1 FROM public.exam_sessions s WHERE s.id = answers.session_id AND s.school_id = public.current_user_school_id()));
DROP POLICY IF EXISTS "answers_teacher_own" ON public.answers;
CREATE POLICY "answers_teacher_own" ON public.answers FOR ALL TO authenticated
  USING (public.current_user_role() = 'teacher' AND EXISTS (
    SELECT 1 FROM public.exam_sessions s JOIN public.exams e ON e.id = s.exam_id
    WHERE s.id = answers.session_id AND e.teacher_id = auth.uid()
  ))
  WITH CHECK (public.current_user_role() = 'teacher' AND EXISTS (
    SELECT 1 FROM public.exam_sessions s JOIN public.exams e ON e.id = s.exam_id
    WHERE s.id = answers.session_id AND e.teacher_id = auth.uid()
  ));
DROP POLICY IF EXISTS "answers_student_own" ON public.answers;
CREATE POLICY "answers_student_own" ON public.answers FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.exam_sessions s WHERE s.id = answers.session_id AND s.student_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.exam_sessions s WHERE s.id = answers.session_id AND s.student_id = auth.uid() AND s.status = 'in_progress' AND s.is_locked = FALSE));

-- Violations
DROP POLICY IF EXISTS "violations_dev_all" ON public.violations;
CREATE POLICY "violations_dev_all" ON public.violations FOR ALL TO authenticated
  USING (public.current_user_role() = 'developer') WITH CHECK (public.current_user_role() = 'developer');
DROP POLICY IF EXISTS "violations_admin_read" ON public.violations;
CREATE POLICY "violations_admin_read" ON public.violations FOR SELECT TO authenticated
  USING (public.current_user_role() = 'school_admin' AND school_id = public.current_user_school_id());
DROP POLICY IF EXISTS "violations_teacher_read" ON public.violations;
CREATE POLICY "violations_teacher_read" ON public.violations FOR SELECT TO authenticated
  USING (public.current_user_role() = 'teacher' AND EXISTS (SELECT 1 FROM public.exams e WHERE e.id = violations.exam_id AND e.teacher_id = auth.uid()));
DROP POLICY IF EXISTS "violations_student_insert_own" ON public.violations;
CREATE POLICY "violations_student_insert_own" ON public.violations FOR INSERT TO authenticated
  WITH CHECK (student_id = auth.uid() AND EXISTS (SELECT 1 FROM public.exam_sessions s WHERE s.id = violations.session_id AND s.student_id = auth.uid()));
DROP POLICY IF EXISTS "violations_student_read_own" ON public.violations;
CREATE POLICY "violations_student_read_own" ON public.violations FOR SELECT TO authenticated
  USING (student_id = auth.uid());

-- Activity Logs
DROP POLICY IF EXISTS "logs_dev_all" ON public.activity_logs;
CREATE POLICY "logs_dev_all" ON public.activity_logs FOR ALL TO authenticated
  USING (public.current_user_role() = 'developer') WITH CHECK (public.current_user_role() = 'developer');
DROP POLICY IF EXISTS "logs_admin_read" ON public.activity_logs;
CREATE POLICY "logs_admin_read" ON public.activity_logs FOR SELECT TO authenticated
  USING (public.current_user_role() = 'school_admin' AND school_id = public.current_user_school_id());
DROP POLICY IF EXISTS "logs_insert_authenticated" ON public.activity_logs;
CREATE POLICY "logs_insert_authenticated" ON public.activity_logs FOR INSERT TO authenticated
  WITH CHECK (actor_id = auth.uid());

-- Aktifkan Realtime untuk tabel monitoring & sinkronisasi otomatis Developer
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.exam_sessions;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.violations;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.schools;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.exams;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.activity_logs;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.global_settings;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.classes;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.subjects;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.teacher_assignments;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.class_students;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.question_banks;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.questions;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 7. DATA SEED AWAL & FUNGSI RESOLVE NIP
CREATE OR REPLACE FUNCTION public.resolve_staff_email(p_identifier TEXT)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT email
  FROM public.profiles
  WHERE LOWER(identifier) = LOWER(TRIM(p_identifier))
    AND role IN ('developer', 'school_admin', 'teacher')
    AND is_active = TRUE
  LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.resolve_staff_email(TEXT) TO anon, authenticated;

-- Password akun contoh (ubah segera setelah deploy):
-- Developer     : ian.bandanesse24@gmail.com / NIP 1996122220242117 / Yuli@n12
-- Admin Sekolah : admin@sman1.sch.id   / AdminPass123!
-- Guru          : guru.mtk@sman1.sch.id / GuruPass123!
-- Siswa         : NIS 2026001 (email internal: 2026001@sman1.app) / SiswaPass123!

INSERT INTO public.global_settings (id, app_version, maintenance_mode, default_max_students_per_school)
VALUES (1, '1.0.0', FALSE, 1500)
ON CONFLICT (id) DO NOTHING;

DO $$
DECLARE
  v_school_id UUID := '11111111-1111-1111-1111-111111111111';
  v_dev_id UUID := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  v_existing_dev_id UUID;
  v_admin_id UUID := 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  v_teacher_id UUID := 'cccccccc-cccc-cccc-cccc-cccccccccccc';
  v_student_id UUID := 'dddddddd-dddd-dddd-dddd-dddddddddddd';
  v_class_id UUID := '22222222-2222-2222-2222-222222222222';
  v_subject_id UUID := '33333333-3333-3333-3333-333333333333';
  v_bank_id UUID := '44444444-4444-4444-4444-444444444444';
  v_exam_id UUID := '55555555-5555-5555-5555-555555555555';
  v_q1 UUID := '66666666-6666-6666-6666-666666666601';
  v_q2 UUID := '66666666-6666-6666-6666-666666666602';
  v_q3 UUID := '66666666-6666-6666-6666-666666666603';
  v_q4 UUID := '66666666-6666-6666-6666-666666666604';
  v_q5 UUID := '66666666-6666-6666-6666-666666666605';
BEGIN
  -- Sekolah contoh
  INSERT INTO public.schools (id, name, code, address, status, max_students, default_violation_limit)
  VALUES (v_school_id, 'SMA Negeri 1 Nusantara', 'SMAN1', 'Jl. Pendidikan No. 10, Jakarta Pusat', 'active', 1500, 3)
  ON CONFLICT (id) DO NOTHING;

  -- Akun Developer: cek apakah email sudah ada dengan UUID lain di auth.users
  SELECT id INTO v_existing_dev_id
  FROM auth.users
  WHERE LOWER(email) = 'ian.bandanesse24@gmail.com'
  LIMIT 1;

  IF v_existing_dev_id IS NOT NULL THEN
    v_dev_id := v_existing_dev_id;
    UPDATE auth.users
    SET encrypted_password = crypt('Yuli@n12', gen_salt('bf')),
        email_confirmed_at = COALESCE(email_confirmed_at, NOW()),
        confirmation_token = COALESCE(confirmation_token, ''),
        recovery_token = COALESCE(recovery_token, ''),
        email_change_token_new = COALESCE(email_change_token_new, ''),
        email_change = COALESCE(email_change, ''),
        raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb) || '{"provider":"email","providers":["email"]}'::jsonb,
        raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb) || '{"role":"developer"}'::jsonb,
        updated_at = NOW()
    WHERE id = v_dev_id;
  ELSE
    INSERT INTO auth.users (
      id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      created_at, updated_at, raw_app_meta_data, raw_user_meta_data
    )
    VALUES (
      v_dev_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
      'ian.bandanesse24@gmail.com', crypt('Yuli@n12', gen_salt('bf')), NOW(),
      '', '', '', '',
      NOW(), NOW(), '{"provider":"email","providers":["email"]}', '{"role":"developer"}'
    )
    ON CONFLICT (id) DO UPDATE
    SET email = 'ian.bandanesse24@gmail.com',
        encrypted_password = crypt('Yuli@n12', gen_salt('bf')),
        email_confirmed_at = COALESCE(auth.users.email_confirmed_at, NOW()),
        confirmation_token = COALESCE(auth.users.confirmation_token, ''),
        recovery_token = COALESCE(auth.users.recovery_token, ''),
        email_change_token_new = COALESCE(auth.users.email_change_token_new, ''),
        email_change = COALESCE(auth.users.email_change, ''),
        updated_at = NOW();
  END IF;

  -- Akun Auth Users contoh lainnya (Admin Sekolah, Guru, Siswa)
  INSERT INTO auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    confirmation_token, recovery_token, email_change_token_new, email_change,
    created_at, updated_at, raw_app_meta_data, raw_user_meta_data
  )
  VALUES
    (v_admin_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@sman1.sch.id', crypt('AdminPass123!', gen_salt('bf')), NOW(), '', '', '', '', NOW(), NOW(), '{"provider":"email","providers":["email"]}', '{"role":"school_admin"}'),
    (v_teacher_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'guru.mtk@sman1.sch.id', crypt('GuruPass123!', gen_salt('bf')), NOW(), '', '', '', '', NOW(), NOW(), '{"provider":"email","providers":["email"]}', '{"role":"teacher"}'),
    (v_student_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '2026001@sman1.app', crypt('SiswaPass123!', gen_salt('bf')), NOW(), '', '', '', '', NOW(), NOW(), '{"provider":"email","providers":["email"]}', '{"role":"student"}')
  ON CONFLICT (id) DO NOTHING;

  -- Pastikan identitas email Developer valid untuk Supabase Auth
  IF NOT EXISTS (SELECT 1 FROM auth.identities WHERE user_id = v_dev_id AND provider = 'email') THEN
    INSERT INTO auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
    VALUES (
      gen_random_uuid(),
      v_dev_id,
      jsonb_build_object('sub', v_dev_id::text, 'email', 'ian.bandanesse24@gmail.com', 'email_verified', true),
      'email',
      v_dev_id::text,
      NOW(), NOW(), NOW()
    );
  ELSE
    UPDATE auth.identities
    SET identity_data = jsonb_build_object('sub', v_dev_id::text, 'email', 'ian.bandanesse24@gmail.com', 'email_verified', true),
        updated_at = NOW()
    WHERE user_id = v_dev_id AND provider = 'email';
  END IF;

  INSERT INTO auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
  VALUES
    (v_admin_id, v_admin_id, jsonb_build_object('sub', v_admin_id::text, 'email', 'admin@sman1.sch.id', 'email_verified', true), 'email', v_admin_id::text, NOW(), NOW(), NOW()),
    (v_teacher_id, v_teacher_id, jsonb_build_object('sub', v_teacher_id::text, 'email', 'guru.mtk@sman1.sch.id', 'email_verified', true), 'email', v_teacher_id::text, NOW(), NOW(), NOW()),
    (v_student_id, v_student_id, jsonb_build_object('sub', v_student_id::text, 'email', '2026001@sman1.app', 'email_verified', true), 'email', v_student_id::text, NOW(), NOW(), NOW())
  ON CONFLICT (id) DO NOTHING;

  -- Profiles
  INSERT INTO public.profiles (id, role, school_id, full_name, email, identifier, is_active)
  VALUES (v_dev_id, 'developer', NULL, 'Ian Bandanesse (Developer)', 'ian.bandanesse24@gmail.com', '1996122220242117', TRUE)
  ON CONFLICT (id) DO UPDATE
  SET role = 'developer',
      school_id = NULL,
      full_name = 'Ian Bandanesse (Developer)',
      email = 'ian.bandanesse24@gmail.com',
      identifier = '1996122220242117',
      is_active = TRUE,
      updated_at = NOW();

  INSERT INTO public.profiles (id, role, school_id, full_name, email, identifier, is_active)
  VALUES
    (v_admin_id, 'school_admin', v_school_id, 'Siti Rahmawati, S.Pd', 'admin@sman1.sch.id', 'ADM-001', TRUE),
    (v_teacher_id, 'teacher', v_school_id, 'Budi Santoso, M.Pd', 'guru.mtk@sman1.sch.id', '198504122010011005', TRUE),
    (v_student_id, 'student', v_school_id, 'Nadia Putri Kusuma', '2026001@sman1.app', '2026001', TRUE)
  ON CONFLICT (id) DO NOTHING;

  -- Kelas & Mapel & Penugasan
  INSERT INTO public.classes (id, school_id, name, grade_level, academic_year)
  VALUES (v_class_id, v_school_id, 'XII IPA 1', 'XII', '2026/2027')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.subjects (id, school_id, code, name)
  VALUES (v_subject_id, v_school_id, 'MTK-W', 'Matematika Wajib')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.teacher_assignments (school_id, teacher_id, class_id, subject_id)
  VALUES (v_school_id, v_teacher_id, v_class_id, v_subject_id)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.class_students (school_id, class_id, student_id)
  VALUES (v_school_id, v_class_id, v_student_id)
  ON CONFLICT DO NOTHING;

  -- Bank Soal & 5 Contoh Soal
  INSERT INTO public.question_banks (id, school_id, teacher_id, subject_id, title, description)
  VALUES (v_bank_id, v_school_id, v_teacher_id, v_subject_id, 'Bank Soal Kalkulus & Aljabar XII', 'Kumpulan soal evaluasi semester ganjil')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.questions (id, bank_id, school_id, teacher_id, type, question_text, options, correct_answer, weight)
  VALUES
    (v_q1, v_bank_id, v_school_id, v_teacher_id, 'multiple_choice',
     'Jika f(x) = 3x² - 4x + 5, maka nilai turunan pertama f''(2) adalah ...',
     '[{"id":"a","text":"6"},{"id":"b","text":"8"},{"id":"c","text":"10"},{"id":"d","text":"12"}]'::jsonb,
     '"b"'::jsonb, 20),
    (v_q2, v_bank_id, v_school_id, v_teacher_id, 'complex_multiple_choice',
     'Pilihlah pernyataan yang BENAR mengenai fungsi kuadrat y = x² - 6x + 8 (jawaban lebih dari satu):',
     '[{"id":"a","text":"Memotong sumbu-x di (2,0) dan (4,0)"},{"id":"b","text":"Sumbu simetri berada pada garis x = 3"},{"id":"c","text":"Nilai minimum fungsi adalah 1"},{"id":"d","text":"Kurva terbuka ke bawah"}]'::jsonb,
     '["a","b"]'::jsonb, 20),
    (v_q3, v_bank_id, v_school_id, v_teacher_id, 'true_false',
     'Nilai limit lim (x→0) (sin 3x) / x sama dengan 3.',
     '[{"id":"true","text":"Benar"},{"id":"false","text":"Salah"}]'::jsonb,
     '"true"'::jsonb, 15),
    (v_q4, v_bank_id, v_school_id, v_teacher_id, 'short_answer',
     'Hitunglah nilai dari ²log(32) + ³log(27) = ... (tulis angka saja)',
     '[]'::jsonb,
     '"8"'::jsonb, 20),
    (v_q5, v_bank_id, v_school_id, v_teacher_id, 'essay',
     'Jelaskan langkah-langkah menentukan nilai maksimum lokal suatu fungsi menggunakan uji turunan pertama dan turunan kedua.',
     '[]'::jsonb,
     'null'::jsonb, 25)
  ON CONFLICT (id) DO NOTHING;

  -- Ujian Aktif Contoh
  INSERT INTO public.exams (id, school_id, teacher_id, subject_id, title, description, start_time, end_time, duration_minutes, token, shuffle_questions, shuffle_options, passing_score, max_violations, show_score_to_student, status)
  VALUES (
    v_exam_id, v_school_id, v_teacher_id, v_subject_id,
    'Ujian Tengah Semester — Matematika Wajib XII',
    'Kerjakan dengan jujur. Dilarang membuka tab lain atau keluar dari layar penuh.',
    NOW() - INTERVAL '1 hour', NOW() + INTERVAL '14 days',
    60, 'MTK202', TRUE, TRUE, 75, 3, TRUE, 'published'
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.exam_classes (exam_id, class_id) VALUES (v_exam_id, v_class_id) ON CONFLICT DO NOTHING;

  INSERT INTO public.exam_questions (exam_id, question_id, order_index)
  VALUES
    (v_exam_id, v_q1, 1),
    (v_exam_id, v_q2, 2),
    (v_exam_id, v_q3, 3),
    (v_exam_id, v_q4, 4),
    (v_exam_id, v_q5, 5)
  ON CONFLICT DO NOTHING;
END $$;

-- ============================================================================
-- 8. SUPABASE STORAGE BUCKET "question-images" & RLS POLICIES
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'question-images',
  'question-images',
  FALSE,
  2097152, -- Maksimal 2 MB per gambar
  ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO UPDATE
SET name = EXCLUDED.name,
    public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Hanya guru pemilik (folder pertama = auth.uid()) yang boleh mengunggah gambar ke bucket question-images
DROP POLICY IF EXISTS "question_images_teacher_insert" ON storage.objects;
CREATE POLICY "question_images_teacher_insert"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'question-images'
  AND public.current_user_role() = 'teacher'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

-- Hanya guru pemilik (atau developer) yang boleh memperbarui/menghapus gambar miliknya
DROP POLICY IF EXISTS "question_images_teacher_update" ON storage.objects;
CREATE POLICY "question_images_teacher_update"
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'question-images'
  AND (
    public.current_user_role() = 'developer'
    OR (public.current_user_role() = 'teacher' AND (storage.foldername(name))[1] = auth.uid()::text)
  )
);

DROP POLICY IF EXISTS "question_images_teacher_delete" ON storage.objects;
CREATE POLICY "question_images_teacher_delete"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'question-images'
  AND (
    public.current_user_role() = 'developer'
    OR (public.current_user_role() = 'teacher' AND (storage.foldername(name))[1] = auth.uid()::text)
  )
);

-- Kebijakan Baca:
-- 1. Developer & Admin Sekolah (dalam sekolah yang sama)
-- 2. Guru pemilik gambar
-- 3. Siswa HANYA dapat membaca gambar yang terpasang pada soal dari ujian yang sedang ia ikuti (sesi aktif/terkunci)
DROP POLICY IF EXISTS "question_images_scoped_read" ON storage.objects;
CREATE POLICY "question_images_scoped_read"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'question-images'
  AND (
    public.current_user_role() = 'developer'
    OR (
      public.current_user_role() = 'teacher'
      AND (storage.foldername(name))[1] = auth.uid()::text
    )
    OR (
      public.current_user_role() = 'school_admin'
      AND EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id::text = (storage.foldername(name))[1]
          AND p.school_id = public.current_user_school_id()
      )
    )
    OR (
      public.current_user_role() = 'student'
      AND EXISTS (
        SELECT 1
        FROM public.questions q
        JOIN public.exam_questions eq ON eq.question_id = q.id
        JOIN public.exam_sessions es ON es.exam_id = eq.exam_id
        WHERE es.student_id = auth.uid()
          AND es.status IN ('in_progress', 'locked')
          AND q.image_url = ('storage://question-images/' || storage.objects.name)
      )
    )
  )
);

-- ============================================================================
-- 9. SUPABASE STORAGE BUCKET "school-assets" (Logo & Gambar Login Khusus Sekolah)
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'school-assets',
  'school-assets',
  TRUE,
  3145728, -- Maksimal 3 MB per aset gambar sekolah
  ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']
)
ON CONFLICT (id) DO UPDATE
SET name = EXCLUDED.name,
    public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- RPC untuk memastikan bucket storage tersedia (dipanggil otomatis oleh aplikasi jika Bucket not found)
CREATE OR REPLACE FUNCTION public.ensure_school_assets_bucket()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, storage
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autentikasi diperlukan.';
  END IF;

  INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  VALUES
    ('school-assets', 'school-assets', TRUE, 3145728, ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']),
    ('question-images', 'question-images', FALSE, 2097152, ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
  ON CONFLICT (id) DO UPDATE
  SET public = EXCLUDED.public,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

  RETURN TRUE;
END;
$$;

GRANT EXECUTE ON FUNCTION public.ensure_school_assets_bucket() TO authenticated;

DROP POLICY IF EXISTS "school_assets_public_read" ON storage.objects;
CREATE POLICY "school_assets_public_read"
ON storage.objects FOR SELECT TO anon, authenticated
USING (bucket_id = 'school-assets');

DROP POLICY IF EXISTS "school_assets_dev_insert" ON storage.objects;
CREATE POLICY "school_assets_dev_insert"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'school-assets'
  AND public.current_user_role() = 'developer'
);

DROP POLICY IF EXISTS "school_assets_dev_update" ON storage.objects;
CREATE POLICY "school_assets_dev_update"
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'school-assets'
  AND public.current_user_role() = 'developer'
);

DROP POLICY IF EXISTS "school_assets_dev_delete" ON storage.objects;
CREATE POLICY "school_assets_dev_delete"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'school-assets'
  AND public.current_user_role() = 'developer'
);

-- RPC Khusus Developer: Sinkronisasi Otomatis Skema & Kolom Terbaru Supabase
CREATE OR REPLACE FUNCTION public.developer_sync_schema()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, storage
AS $$
BEGIN
  IF public.current_user_role() <> 'developer' THEN
    RAISE EXCEPTION 'Hanya Developer yang dapat menyinkronkan skema database.';
  END IF;

  ALTER TABLE public.schools ADD COLUMN IF NOT EXISTS login_image_url TEXT DEFAULT '';
  ALTER TABLE public.schools ADD COLUMN IF NOT EXISTS login_title TEXT DEFAULT '';
  ALTER TABLE public.schools ADD COLUMN IF NOT EXISTS login_subtitle TEXT DEFAULT '';
  ALTER TABLE public.schools ADD COLUMN IF NOT EXISTS db_isolation_mode TEXT NOT NULL DEFAULT 'tenant_partition';
  ALTER TABLE public.schools ADD COLUMN IF NOT EXISTS db_notes TEXT DEFAULT '';

  ALTER TABLE public.global_settings ADD COLUMN IF NOT EXISTS auto_sync_supabase BOOLEAN NOT NULL DEFAULT TRUE;
  ALTER TABLE public.global_settings ADD COLUMN IF NOT EXISTS auto_sync_github BOOLEAN NOT NULL DEFAULT FALSE;
  ALTER TABLE public.global_settings ADD COLUMN IF NOT EXISTS github_repo TEXT NOT NULL DEFAULT '';
  ALTER TABLE public.global_settings ADD COLUMN IF NOT EXISTS github_branch TEXT NOT NULL DEFAULT 'main';
  ALTER TABLE public.global_settings ADD COLUMN IF NOT EXISTS github_sync_path TEXT NOT NULL DEFAULT 'backups/exams-snapshot.json';
  ALTER TABLE public.global_settings ADD COLUMN IF NOT EXISTS last_supabase_sync_at TIMESTAMPTZ DEFAULT NULL;
  ALTER TABLE public.global_settings ADD COLUMN IF NOT EXISTS last_github_sync_at TIMESTAMPTZ DEFAULT NULL;
  ALTER TABLE public.global_settings ADD COLUMN IF NOT EXISTS last_github_sync_status TEXT NOT NULL DEFAULT '';

  INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  VALUES
    ('school-assets', 'school-assets', TRUE, 3145728, ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']),
    ('question-images', 'question-images', FALSE, 2097152, ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
  ON CONFLICT (id) DO UPDATE
  SET public = EXCLUDED.public,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

  UPDATE public.global_settings
  SET last_supabase_sync_at = NOW(),
      updated_at = NOW()
  WHERE id = 1;

  PERFORM pg_notify('pgrst', 'reload schema');

  RETURN jsonb_build_object('ok', true, 'synced_at', NOW());
END;
$$;

GRANT EXECUTE ON FUNCTION public.developer_sync_schema() TO authenticated;

-- Segarkan cache skema PostgREST agar kolom & RPC baru langsung aktif
NOTIFY pgrst, 'reload schema';

