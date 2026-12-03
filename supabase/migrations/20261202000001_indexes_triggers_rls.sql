-- ============================================================================
-- Migration 02: Indexes, Triggers, RLS, Helper Functions & Seed
-- ============================================================================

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

-- RLS Enable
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

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS user_role LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.current_user_school_id()
RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT school_id FROM public.profiles WHERE id = auth.uid();
$$;

-- Global settings
DROP POLICY IF EXISTS "global_settings_read_all" ON public.global_settings;
CREATE POLICY "global_settings_read_all" ON public.global_settings FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "global_settings_dev_update" ON public.global_settings;
CREATE POLICY "global_settings_dev_update" ON public.global_settings FOR UPDATE TO authenticated USING (public.current_user_role() = 'developer') WITH CHECK (public.current_user_role() = 'developer');

-- Schools
DROP POLICY IF EXISTS "schools_read_all" ON public.schools;
CREATE POLICY "schools_read_all" ON public.schools FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "schools_dev_all" ON public.schools;
CREATE POLICY "schools_dev_all" ON public.schools FOR ALL TO authenticated USING (public.current_user_role() = 'developer') WITH CHECK (public.current_user_role() = 'developer');

-- Profiles
DROP POLICY IF EXISTS "profiles_read_scoped" ON public.profiles;
CREATE POLICY "profiles_read_scoped" ON public.profiles FOR SELECT TO authenticated USING (
  public.current_user_role() = 'developer'
  OR id = auth.uid()
  OR school_id = public.current_user_school_id()
);
DROP POLICY IF EXISTS "profiles_dev_all" ON public.profiles;
CREATE POLICY "profiles_dev_all" ON public.profiles FOR ALL TO authenticated USING (public.current_user_role() = 'developer') WITH CHECK (public.current_user_role() = 'developer');

-- Storage buckets
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('school-assets', 'school-assets', TRUE, 3145728, ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']),
  ('question-images', 'question-images', FALSE, 2097152, ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Realtime publications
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
  ALTER PUBLICATION supabase_realtime ADD TABLE public.exam_sessions;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.violations;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.global_settings;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
