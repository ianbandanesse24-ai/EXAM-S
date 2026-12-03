// Supabase Edge Function: sync-github
// Melakukan commit snapshot konfigurasi & database [EXAM'S] ke repositori GitHub
// secara aman menggunakan GITHUB_TOKEN di Supabase Edge Function Secrets.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';

const REPO_RE = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/;
const BRANCH_RE = /^[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*$/;
const PATH_RE = /^[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*$/;

function toBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const githubToken = Deno.env.get('GITHUB_TOKEN');
    if (!githubToken) {
      return new Response(
        JSON.stringify({
          error: 'Secret GITHUB_TOKEN belum diatur di Supabase Edge Function Secrets.',
        }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const authHeader = req.headers.get('Authorization');

    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Otorisasi Developer diperlukan.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
      error: authErr,
    } = await userClient.auth.getUser();

    if (authErr || !user) {
      return new Response(JSON.stringify({ error: 'Sesi pengguna tidak valid.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: profile } = await userClient
      .from('profiles')
      .select('role, is_active')
      .eq('id', user.id)
      .single();

    if (!profile || !profile.is_active || profile.role !== 'developer') {
      return new Response(JSON.stringify({ error: 'Hanya Developer yang dapat melakukan sinkronisasi GitHub.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = await req.json();
    const repo = String(body?.repo || '').trim();
    const branch = String(body?.branch || 'main').trim();
    const filePath = String(body?.path || 'backups/exams-snapshot.json').trim().replace(/^\/+/, '');
    const reason = String(body?.reason || 'Perubahan data Developer').trim().slice(0, 120);
    const snapshot = body?.snapshot;

    if (!REPO_RE.test(repo)) {
      return new Response(
        JSON.stringify({ error: 'Format repositori GitHub tidak valid. Gunakan format owner/repo.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    if (!BRANCH_RE.test(branch)) {
      return new Response(JSON.stringify({ error: 'Nama branch GitHub tidak valid.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }
    if (!PATH_RE.test(filePath) || filePath.includes('..')) {
      return new Response(JSON.stringify({ error: 'Path file tujuan di GitHub tidak valid.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }
    if (!snapshot || typeof snapshot !== 'object') {
      return new Response(JSON.stringify({ error: 'Payload snapshot tidak valid.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const apiUrl = `https://api.github.com/repos/${repo}/contents/${filePath}`;
    const ghHeaders = {
      Authorization: `Bearer ${githubToken}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'exams-sync-agent',
      'Content-Type': 'application/json',
    };

    let existingSha: string | undefined;
    const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}`, { headers: ghHeaders });
    if (getRes.ok) {
      const existingData = (await getRes.json()) as { sha?: string };
      existingSha = existingData.sha;
    } else if (getRes.status !== 404) {
      const errBody = await getRes.text();
      return new Response(
        JSON.stringify({ error: `Gagal membaca repositori GitHub (${getRes.status}): ${errBody.slice(0, 200)}` }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const syncedAt = new Date().toISOString();
    const contentJson = JSON.stringify({ ...snapshot, synced_at: syncedAt }, null, 2);

    const putRes = await fetch(apiUrl, {
      method: 'PUT',
      headers: ghHeaders,
      body: JSON.stringify({
        message: `chore(sync): ${reason} (${syncedAt})`,
        content: toBase64Utf8(contentJson),
        branch,
        ...(existingSha ? { sha: existingSha } : {}),
      }),
    });

    if (!putRes.ok) {
      const errData = (await putRes.json().catch(() => ({}))) as { message?: string };
      return new Response(
        JSON.stringify({
          error: errData?.message || `Gagal commit ke GitHub (status ${putRes.status}).`,
        }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const putData = (await putRes.json()) as { commit?: { html_url?: string; sha?: string } };
    return new Response(
      JSON.stringify({
        ok: true,
        syncedAt,
        commitUrl: putData?.commit?.html_url || '',
        sha: putData?.commit?.sha || '',
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: (err as Error).message || 'Gagal melakukan sinkronisasi GitHub.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
