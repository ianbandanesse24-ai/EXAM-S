// Skrip SQL Migrasi Idempoten Lengkap untuk Pembaruan Kolom Sekolah, Pengaturan Sinkronisasi, Storage & Realtime
export const SUPABASE_LATEST_MIGRATION_SQL = `-- Migrasi Pembaruan Terbaru [EXAM'S] (Aman dijalankan berulang kali)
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

  PERFORM public.ensure_school_assets_bucket();
  UPDATE public.global_settings SET last_supabase_sync_at = NOW(), updated_at = NOW() WHERE id = 1;
  PERFORM pg_notify('pgrst', 'reload schema');
  RETURN jsonb_build_object('ok', true, 'synced_at', NOW());
END;
$$;
GRANT EXECUTE ON FUNCTION public.developer_sync_schema() TO authenticated;

DO $$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'schools', 'profiles', 'classes', 'subjects', 'teacher_assignments',
    'class_students', 'question_banks', 'questions', 'exams',
    'exam_sessions', 'violations', 'activity_logs', 'global_settings'
  ] LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I;', tbl);
    EXCEPTION WHEN duplicate_object THEN NULL; END;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
`;
