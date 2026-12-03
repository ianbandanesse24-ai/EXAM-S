import 'dotenv/config';
import crypto from 'crypto';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import pg from 'pg';
import { GoogleGenAI, Type } from '@google/genai';

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_QUESTIONS = 100;

let lastMigrationError: string | null = null;
let appliedMigrationsCache: Array<{ version: string; filename: string; checksum: string; applied_at: string }> = [];

const SYSTEM_INSTRUCTION = `Anda adalah asisten ekstraksi soal ujian sekolah berbahasa Indonesia.
Ekstrak seluruh butir soal dari dokumen yang diberikan (maksimal 100 soal) menjadi array JSON valid.
Aturan wajib:
1. "type" harus salah satu dari: "multiple_choice", "complex_multiple_choice", "true_false", "short_answer", "essay".
2. "question" berisi teks pertanyaan lengkap (bersihkan nomor urut di depan seperti "1. ").
3. "options" berupa array string berisi teks pilihan jawaban (tanpa huruf awalan "A. " / "B. "). Untuk "true_false", isi ["Benar", "Salah"]. Untuk "short_answer" dan "essay", isi [].
4. "answer" berisi kunci jawaban:
   - Untuk "multiple_choice": huruf opsi kapital ("A", "B", "C", "D", atau "E").
   - Untuk "complex_multiple_choice": huruf-huruf opsi dipisah koma, misal "A,C".
   - Untuk "true_false": "Benar" atau "Salah".
   - Untuk "short_answer": teks jawaban singkat.
   - Untuk "essay": ringkasan kunci/rubrik jika tertera di dokumen.
   - Jika kunci jawaban TIDAK ditemukan atau meragukan, WAJIB isi answer = null dan needs_review = true.
5. "weight" berupa angka bobot nilai (gunakan 10 jika tidak disebutkan di dokumen).
6. "needs_review" bernilai true jika kunci jawaban tidak ada (answer = null), opsi tidak lengkap, atau teks soal tampak terpotong/ambigu.`;

function extractSupabaseProjectRef(supabaseUrl?: string): string | null {
  if (!supabaseUrl) return null;
  try {
    const parsed = new URL(supabaseUrl);
    if (!parsed.hostname.endsWith('.supabase.co')) return null;
    const ref = parsed.hostname.split('.')[0] || '';
    return /^[a-z0-9]{10,40}$/.test(ref) ? ref : null;
  } catch {
    return null;
  }
}

function assertNoDestructiveQueries(sqlText: string) {
  if (process.env.ALLOW_DESTRUCTIVE === 'true') return;
  const upper = sqlText.toUpperCase();
  if (/\b(DROP|TRUNCATE)\b/.test(upper)) {
    throw new Error('Migrasi ditolak: Mengandung perintah DROP atau TRUNCATE dan ALLOW_DESTRUCTIVE tidak diaktifkan.');
  }
  const statements = upper.split(';');
  for (const stmt of statements) {
    if (stmt.includes('DELETE FROM') && !stmt.includes('WHERE')) {
      throw new Error('Migrasi ditolak: Mengandung perintah DELETE tanpa klausa WHERE dan ALLOW_DESTRUCTIVE tidak diaktifkan.');
    }
  }
}

async function updateTypeScriptTypes() {
  const accessToken = process.env.SUPABASE_ACCESS_TOKEN;
  const projectRef = process.env.SUPABASE_PROJECT_REF || extractSupabaseProjectRef(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL);
  if (!accessToken || !projectRef) return;
  try {
    const res = await fetch(`https://api.supabase.com/v1/projects/${projectRef}/types/typescript`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (res.ok) {
      const typesText = await res.text();
      const targetPath = path.resolve(process.cwd(), 'src/types/supabase.ts');
      fs.writeFileSync(targetPath, typesText, 'utf8');
      console.log("[EXAM'S] Supabase TypeScript types updated successfully.");
    }
  } catch (err) {
    console.warn("[EXAM'S] Warning: TypeScript types sync failed:", (err as Error).message);
  }
}

async function runDatabaseMigrations() {
  const dbUrl = (process.env.SUPABASE_DB_URL || process.env.DATABASE_URL || '').trim();
  if (!dbUrl) {
    console.log("[EXAM'S] SUPABASE_DB_URL not configured. Skipping automated SQL migrations.");
    return;
  }

  const client = new pg.Client({
    connectionString: dbUrl,
    ssl: dbUrl.includes('localhost') || dbUrl.includes('127.0.0.1') ? false : { rejectUnauthorized: false },
    connectionTimeoutMillis: 15000,
  });

  try {
    await client.connect();

    // Advisory lock to prevent concurrent double-migrations (lock key 748392011)
    const lockRes = await client.query('SELECT pg_try_advisory_lock(748392011) as locked;');
    if (!lockRes.rows[0]?.locked) {
      console.log("[EXAM'S] Migration advisory lock already held by another process. Skipping.");
      await client.end().catch(() => {});
      return;
    }

    try {
      await client.query(`
        CREATE SCHEMA IF NOT EXISTS app_private;
        CREATE TABLE IF NOT EXISTS app_private.schema_migrations (
          version VARCHAR(255) PRIMARY KEY,
          filename VARCHAR(255) NOT NULL,
          checksum VARCHAR(64) NOT NULL,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      const migrationsDir = path.resolve(process.cwd(), 'supabase/migrations');
      if (!fs.existsSync(migrationsDir)) {
        fs.mkdirSync(migrationsDir, { recursive: true });
      }

      const files = fs.readdirSync(migrationsDir)
        .filter((f) => f.endsWith('.sql'))
        .sort();

      const appliedRes = await client.query(
        'SELECT version, filename, checksum, applied_at FROM app_private.schema_migrations ORDER BY version ASC;'
      );
      const appliedMap = new Map<string, { checksum: string }>();
      appliedMigrationsCache = appliedRes.rows;

      for (const row of appliedRes.rows) {
        appliedMap.set(row.version, { checksum: row.checksum });
      }

      for (const file of files) {
        const versionMatch = file.match(/^(\d+)/);
        const version = versionMatch ? versionMatch[1] : file;
        const filePath = path.join(migrationsDir, file);
        const sqlContent = fs.readFileSync(filePath, 'utf8');
        const checksum = crypto.createHash('sha256').update(sqlContent, 'utf8').digest('hex');

        if (appliedMap.has(version)) {
          const existing = appliedMap.get(version)!;
          if (existing.checksum !== checksum) {
            throw new Error(`File migrasi yang sudah diterapkan telah diubah: ${file} (Checksum mismatch)!`);
          }
          continue;
        }

        assertNoDestructiveQueries(sqlContent);

        // Run in transaction
        await client.query('BEGIN;');
        try {
          await client.query(sqlContent);
          await client.query(
            'INSERT INTO app_private.schema_migrations (version, filename, checksum) VALUES ($1, $2, $3);',
            [version, file, checksum]
          );
          await client.query('COMMIT;');
          console.log(`[EXAM'S] Applied migration: ${file}`);
        } catch (err) {
          await client.query('ROLLBACK;');
          throw err;
        }
      }

      const refreshed = await client.query(
        'SELECT version, filename, checksum, applied_at FROM app_private.schema_migrations ORDER BY version ASC;'
      );
      appliedMigrationsCache = refreshed.rows;
      lastMigrationError = null;

      await client.query("NOTIFY pgrst, 'reload schema';");
      await updateTypeScriptTypes();

    } finally {
      await client.query('SELECT pg_advisory_unlock(748392011);').catch(() => {});
    }
  } catch (err) {
    const rawMsg = (err as Error).message;
    if (rawMsg.includes('ECONNREFUSED')) {
      lastMigrationError = `Koneksi database ditolak (ECONNREFUSED). Pastikan port database benar (disarankan menggunakan connection pooler port 6543) atau proyek Supabase aktif. Detail: ${rawMsg}`;
    } else if (rawMsg.includes('password authentication failed')) {
      lastMigrationError = `Autentikasi database gagal untuk user "postgres". Periksa kembali password database di SUPABASE_DB_URL. Detail: ${rawMsg}`;
    } else {
      lastMigrationError = rawMsg;
    }
    console.error("[EXAM'S] Migration warning:", lastMigrationError);
  } finally {
    await client.end().catch(() => {});
  }
}

async function verifyDeveloperRequest(
  req: Request,
  res: Response
): Promise<{ ok: boolean; isSupabaseConfigured: boolean }> {
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY;
  const isSbConfigured = Boolean(
    supabaseUrl &&
      supabaseAnonKey &&
      !supabaseUrl.includes('your-project-id') &&
      !supabaseAnonKey.includes('your-supabase-anon-key')
  );

  if (isSbConfigured) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Token sesi Developer diperlukan.' });
      return { ok: false, isSupabaseConfigured: true };
    }
    const userResp = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        apikey: supabaseAnonKey!,
        Authorization: authHeader,
      },
    });
    if (!userResp.ok) {
      res.status(401).json({ error: 'Sesi pengguna tidak valid.' });
      return { ok: false, isSupabaseConfigured: true };
    }
    const userData = (await userResp.json()) as { id?: string };
    if (!userData?.id) {
      res.status(401).json({ error: 'Identitas pengguna tidak valid.' });
      return { ok: false, isSupabaseConfigured: true };
    }
    const profResp = await fetch(
      `${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(userData.id)}&select=role,is_active`,
      {
        headers: {
          apikey: supabaseAnonKey!,
          Authorization: authHeader,
        },
      }
    );
    const profRows = (await profResp.json().catch(() => [])) as Array<{ role?: string; is_active?: boolean }>;
    const caller = profRows[0];
    if (!caller || !caller.is_active || caller.role !== 'developer') {
      res.status(403).json({ error: 'Hanya Developer yang diizinkan.' });
      return { ok: false, isSupabaseConfigured: true };
    }
    return { ok: true, isSupabaseConfigured: true };
  }

  const xReq = req.headers['x-requested-with'];
  const originHeader = req.headers.origin;
  const expectedHost = (req.headers['x-forwarded-host'] || req.headers.host || '') as string;
  if (xReq !== 'EXAMS-Developer') {
    res.status(403).json({ error: 'Permintaan tidak terotorisasi.' });
    return { ok: false, isSupabaseConfigured: false };
  }
  if (originHeader && expectedHost) {
    try {
      const originHost = new URL(originHeader).host;
      if (originHost !== expectedHost) {
        res.status(403).json({ error: 'Origin permintaan tidak cocok.' });
        return { ok: false, isSupabaseConfigured: false };
      }
    } catch {
      res.status(403).json({ error: 'Origin permintaan tidak valid.' });
      return { ok: false, isSupabaseConfigured: false };
    }
  }
  return { ok: true, isSupabaseConfigured: false };
}

async function startServer() {
  // Run database migrations on startup
  await runDatabaseMigrations();

  const app = express();
  app.use(express.json({ limit: '8mb' }));

  app.get('/api/migration-status', (_req, res) => {
    const dbUrl = process.env.SUPABASE_DB_URL || process.env.DATABASE_URL || '';
    res.json({
      ok: true,
      dbConnected: Boolean(dbUrl && !lastMigrationError),
      supabaseUrlConfigured: Boolean(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL),
      migrations: appliedMigrationsCache,
      lastError: lastMigrationError,
      serverTime: new Date().toISOString(),
    });
  });

  app.post('/api/run-migrations', async (req, res) => {
    try {
      const auth = await verifyDeveloperRequest(req, res);
      if (!auth.ok) return;

      await runDatabaseMigrations();
      if (lastMigrationError) {
        res.status(500).json({ ok: false, error: lastMigrationError });
        return;
      }
      res.json({ ok: true, migrations: appliedMigrationsCache });
    } catch (err) {
      res.status(500).json({ ok: false, error: (err as Error).message });
    }
  });

  app.post('/api/parse-questions', async (req, res) => {
    try {
      const geminiApiKey = process.env.GEMINI_API_KEY;
      if (!geminiApiKey || geminiApiKey === 'MY_GEMINI_API_KEY') {
        res.status(500).json({
          error: 'GEMINI_API_KEY belum tersedia di server. Periksa pengaturan Secrets di AI Studio.',
        });
        return;
      }

      const fileName = String(req.body?.file_name || '');
      const mimeType = String(req.body?.mime_type || '');
      const fileBase64 = typeof req.body?.file_base64 === 'string' ? req.body.file_base64 : '';
      const extractedText = typeof req.body?.extracted_text === 'string' ? req.body.extracted_text : '';

      const lowerName = fileName.toLowerCase();
      if (!lowerName.endsWith('.pdf') && !lowerName.endsWith('.docx')) {
        res.status(400).json({ error: 'Format file tidak didukung. Gunakan file PDF atau DOCX.' });
        return;
      }

      if (fileBase64) {
        const approxBytes = Math.ceil((fileBase64.length * 3) / 4);
        if (approxBytes > MAX_BYTES) {
          res.status(400).json({ error: 'Ukuran file melebihi batas maksimal 5 MB.' });
          return;
        }
      }

      const ai = new GoogleGenAI({
        apiKey: geminiApiKey,
        httpOptions: {
          headers: { 'User-Agent': 'aistudio-build' },
        },
      });

      const parts: Array<{ inlineData?: { mimeType: string; data: string }; text?: string }> = [];
      if (lowerName.endsWith('.pdf') && fileBase64) {
        parts.push({
          inlineData: {
            mimeType: mimeType || 'application/pdf',
            data: fileBase64,
          },
        });
        parts.push({
          text: `Ekstrak maksimal ${MAX_QUESTIONS} soal dari dokumen PDF ini sesuai skema JSON.`,
        });
      } else if (extractedText.trim()) {
        parts.push({
          text: `Ekstrak maksimal ${MAX_QUESTIONS} soal dari teks dokumen berikut sesuai skema JSON:\n\n${extractedText.slice(0, 120000)}`,
        });
      } else {
        res.status(400).json({ error: 'Isi dokumen kosong atau tidak dapat dibaca.' });
        return;
      }

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                type: { type: Type.STRING },
                question: { type: Type.STRING },
                options: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                answer: { type: Type.STRING, nullable: true },
                weight: { type: Type.NUMBER },
                needs_review: { type: Type.BOOLEAN },
              },
              required: ['type', 'question', 'options', 'answer', 'weight', 'needs_review'],
            },
          },
        },
      });

      const rawJson = (response.text ?? '[]').trim();
      const parsed = JSON.parse(rawJson);
      if (!Array.isArray(parsed)) {
        throw new Error('Respons AI tidak berbentuk daftar soal yang valid.');
      }

      const normalized = parsed.slice(0, MAX_QUESTIONS).map((item) => {
        const answer = item.answer === undefined || item.answer === '' ? null : item.answer;
        return {
          type: item.type || 'multiple_choice',
          question: String(item.question || '').trim(),
          options: Array.isArray(item.options) ? item.options.map(String) : [],
          answer,
          weight: Number(item.weight) > 0 ? Number(item.weight) : 10,
          needs_review: Boolean(item.needs_review) || answer === null,
        };
      });

      res.json({ ok: true, questions: normalized });
    } catch (err) {
      res.status(500).json({
        error: (err as Error).message || 'Gagal mengekstrak soal menggunakan Gemini AI.',
      });
    }
  });

  app.get('/api/supabase-sync-status', (_req, res) => {
    const dbUrl = (process.env.SUPABASE_DB_URL || process.env.DATABASE_URL || '').trim();
    const accessToken = (process.env.SUPABASE_ACCESS_TOKEN || '').trim();
    const projectRef = extractSupabaseProjectRef(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL);
    res.json({
      dbUrlConfigured: Boolean(dbUrl),
      accessTokenConfigured: Boolean(accessToken),
      projectRefDetected: Boolean(projectRef),
    });
  });

  app.post('/api/sync-supabase', async (req, res) => {
    try {
      const auth = await verifyDeveloperRequest(req, res);
      if (!auth.ok) return;

      await runDatabaseMigrations();
      if (lastMigrationError) {
        res.status(500).json({ ok: false, error: lastMigrationError });
        return;
      }

      res.json({
        ok: true,
        method: 'automated_migrations',
        syncedAt: new Date().toISOString(),
      });
    } catch (err) {
      res.status(500).json({
        error: (err as Error).message || 'Gagal menyinkronkan skema ke Supabase.',
      });
    }
  });

  app.get('/api/github-sync-status', (_req, res) => {
    const token = process.env.GITHUB_TOKEN;
    res.json({
      serverConfigured: Boolean(token && token.trim() && token !== 'MY_GITHUB_TOKEN'),
    });
  });

  app.post('/api/sync-github', async (req, res) => {
    try {
      const githubToken = process.env.GITHUB_TOKEN;
      if (!githubToken || !githubToken.trim() || githubToken === 'MY_GITHUB_TOKEN') {
        res.status(500).json({
          error:
            'Secret GITHUB_TOKEN belum tersedia di server. Tambahkan GITHUB_TOKEN pada panel Secrets AI Studio.',
        });
        return;
      }

      const auth = await verifyDeveloperRequest(req, res);
      if (!auth.ok) return;

      const repo = String(req.body?.repo || '').trim();
      const branch = String(req.body?.branch || 'main').trim();
      const filePath = String(req.body?.path || 'backups/exams-snapshot.json')
        .trim()
        .replace(/^\/+/, '');
      const reason = String(req.body?.reason || 'Perubahan data Developer')
        .trim()
        .slice(0, 120);
      const snapshot = req.body?.snapshot;

      const repoRe = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/;
      const branchRe = /^[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*$/;
      const pathRe = /^[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*$/;

      if (!repoRe.test(repo)) {
        res.status(400).json({ error: 'Format repositori GitHub tidak valid. Gunakan format owner/repo.' });
        return;
      }
      if (!branchRe.test(branch)) {
        res.status(400).json({ error: 'Nama branch GitHub tidak valid.' });
        return;
      }
      if (!pathRe.test(filePath) || filePath.includes('..')) {
        res.status(400).json({ error: 'Path file tujuan GitHub tidak valid.' });
        return;
      }
      if (!snapshot || typeof snapshot !== 'object') {
        res.status(400).json({ error: 'Payload snapshot tidak valid.' });
        return;
      }

      const apiUrl = `https://api.github.com/repos/${repo}/contents/${filePath}`;
      const ghHeaders = {
        Authorization: `Bearer ${githubToken.trim()}`,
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
        res.status(502).json({
          error: `Gagal membaca repositori GitHub (${getRes.status}): ${errBody.slice(0, 200)}`,
        });
        return;
      }

      const syncedAt = new Date().toISOString();
      const contentJson = JSON.stringify({ ...snapshot, synced_at: syncedAt }, null, 2);
      const contentBase64 = Buffer.from(contentJson, 'utf8').toString('base64');

      const putRes = await fetch(apiUrl, {
        method: 'PUT',
        headers: ghHeaders,
        body: JSON.stringify({
          message: `chore(sync): ${reason} (${syncedAt})`,
          content: contentBase64,
          branch,
          ...(existingSha ? { sha: existingSha } : {}),
        }),
      });

      if (!putRes.ok) {
        const errData = (await putRes.json().catch(() => ({}))) as { message?: string };
        res.status(502).json({
          error: errData?.message || `Gagal commit ke GitHub (status ${putRes.status}).`,
        });
        return;
      }

      const putData = (await putRes.json()) as { commit?: { html_url?: string; sha?: string } };
      res.json({
        ok: true,
        syncedAt,
        commitUrl: putData?.commit?.html_url || '',
        sha: putData?.commit?.sha || '',
      });
    } catch (err) {
      res.status(500).json({
        error: (err as Error).message || 'Gagal melakukan sinkronisasi ke GitHub.',
      });
    }
  });

  const httpServer = http.createServer(app);
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: false,
        ws: { server: httpServer },
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  const port = Number(process.env.PORT || 3000);
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`[EXAM'S] Server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
