// Supabase Edge Function: manage-accounts
// Menangani pembuatan akun (Admin Sekolah, Guru, Siswa), import massal, reset password, dan ubah status
// Menggunakan SUPABASE_SERVICE_ROLE_KEY hanya di server Edge Function (TIDAK PERNAH di frontend).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';

interface CreateUserPayload {
  role: 'school_admin' | 'teacher' | 'student';
  school_id: string;
  full_name: string;
  email?: string;
  identifier?: string; // NIS atau NIP
  password: string;
  class_id?: string;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;

    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Header otorisasi tidak ditemukan.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Verifikasi pemanggil menggunakan JWT user
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user: caller }, error: authErr } = await userClient.auth.getUser();
    if (authErr || !caller) {
      return new Response(JSON.stringify({ error: 'Sesi pengguna tidak valid.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    const { data: callerProfile } = await adminClient
      .from('profiles')
      .select('id, role, school_id, full_name')
      .eq('id', caller.id)
      .single();

    if (!callerProfile || !['developer', 'school_admin'].includes(callerProfile.role)) {
      return new Response(JSON.stringify({ error: 'Anda tidak memiliki hak akses manajemen akun.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = await req.json();
    const { action } = body;

    if (action === 'create_user' || action === 'bulk_import_users') {
      const usersToCreate: CreateUserPayload[] =
        action === 'create_user' ? [body.payload] : body.payload;

      const results: Array<{ identifier: string; email: string; ok: boolean; error?: string }> = [];

      for (const item of usersToCreate) {
        // Validasi otorisasi role & sekolah
        if (callerProfile.role === 'school_admin') {
          if (item.school_id !== callerProfile.school_id) {
            results.push({ identifier: item.identifier || '', email: item.email || '', ok: false, error: 'Dilarang membuat akun untuk sekolah lain.' });
            continue;
          }
          if (!['teacher', 'student'].includes(item.role)) {
            results.push({ identifier: item.identifier || '', email: item.email || '', ok: false, error: 'Admin sekolah hanya dapat membuat akun guru atau siswa.' });
            continue;
          }
        }

        // Ambil kode sekolah untuk pemetaan email internal siswa
        const { data: school } = await adminClient
          .from('schools')
          .select('id, code, max_students')
          .eq('id', item.school_id)
          .single();

        if (!school) {
          results.push({ identifier: item.identifier || '', email: '', ok: false, error: 'Sekolah tidak ditemukan.' });
          continue;
        }

        const resolvedEmail =
          item.role === 'student'
            ? `${(item.identifier || '').trim().toLowerCase()}@${school.code.toLowerCase()}.app`
            : (item.email || '').trim().toLowerCase();

        if (!resolvedEmail) {
          results.push({ identifier: item.identifier || '', email: '', ok: false, error: 'Email atau NIS wajib diisi.' });
          continue;
        }

        const { data: createdAuth, error: createErr } = await adminClient.auth.admin.createUser({
          email: resolvedEmail,
          password: item.password,
          email_confirm: true,
          user_metadata: { role: item.role, full_name: item.full_name },
        });

        if (createErr || !createdAuth.user) {
          results.push({ identifier: item.identifier || '', email: resolvedEmail, ok: false, error: createErr?.message || 'Gagal membuat akun auth.' });
          continue;
        }

        const { error: profErr } = await adminClient.from('profiles').insert({
          id: createdAuth.user.id,
          role: item.role,
          school_id: item.school_id,
          full_name: item.full_name,
          email: resolvedEmail,
          identifier: item.identifier || '',
          is_active: true,
        });

        if (profErr) {
          await adminClient.auth.admin.deleteUser(createdAuth.user.id);
          results.push({ identifier: item.identifier || '', email: resolvedEmail, ok: false, error: profErr.message });
          continue;
        }

        if (item.role === 'student' && item.class_id) {
          await adminClient.from('class_students').insert({
            school_id: item.school_id,
            class_id: item.class_id,
            student_id: createdAuth.user.id,
          });
        }

        results.push({ identifier: item.identifier || '', email: resolvedEmail, ok: true });
      }

      await adminClient.from('activity_logs').insert({
        school_id: callerProfile.school_id,
        actor_id: callerProfile.id,
        actor_name: callerProfile.full_name,
        actor_role: callerProfile.role,
        action: action === 'create_user' ? 'BUAT_AKUN' : 'IMPORT_AKUN_MASSAL',
        target_type: 'profile',
        details: { count: results.filter((r) => r.ok).length },
      });

      return new Response(JSON.stringify({ ok: true, results }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (action === 'reset_password') {
      const { user_id, new_password } = body;
      const { data: target } = await adminClient.from('profiles').select('*').eq('id', user_id).single();
      if (!target) {
        return new Response(JSON.stringify({ error: 'Akun tidak ditemukan.' }), {
          status: 404,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      if (callerProfile.role === 'school_admin' && target.school_id !== callerProfile.school_id) {
        return new Response(JSON.stringify({ error: 'Tidak diizinkan mereset password sekolah lain.' }), {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const { error: updErr } = await adminClient.auth.admin.updateUserById(user_id, {
        password: new_password,
      });
      if (updErr) throw updErr;

      await adminClient.from('activity_logs').insert({
        school_id: target.school_id,
        actor_id: callerProfile.id,
        actor_name: callerProfile.full_name,
        actor_role: callerProfile.role,
        action: 'RESET_PASSWORD',
        target_type: 'profile',
        target_id: user_id,
        details: { target_name: target.full_name },
      });

      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (action === 'toggle_active') {
      const { user_id, is_active } = body;
      const { data: target } = await adminClient.from('profiles').select('*').eq('id', user_id).single();
      if (!target) {
        return new Response(JSON.stringify({ error: 'Akun tidak ditemukan.' }), { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      }
      if (callerProfile.role === 'school_admin' && target.school_id !== callerProfile.school_id) {
        return new Response(JSON.stringify({ error: 'Akses ditolak.' }), { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      }

      await adminClient.from('profiles').update({ is_active }).eq('id', user_id);
      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ error: 'Aksi tidak dikenali.' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
