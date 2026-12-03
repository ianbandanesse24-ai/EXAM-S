# [EXAM'S] — Aplikasi Ujian Online Anti-Nyontek

Aplikasi ujian online lintas perangkat (**PC Browser** & **Android PWA / Capacitor APK**) dengan antarmuka Bahasa Indonesia, 4 peran pengguna, Row Level Security (RLS), Realtime Monitoring, dan penilaian otomatis di server.

## 1. Struktur Fitur & Peran Pengguna

- **Developer (`/developer/*`)**: Dashboard statistik & grafik penggunaan 7 hari, kelola sekolah (CRUD + masa aktif + status), buat & reset akun Admin Sekolah, log aktivitas sistem, serta pengaturan global (versi aplikasi, mode pemeliharaan, batas siswa).
- **Admin Sekolah (`/admin/*`)**: Terisolasi per sekolah (`school_id`), kelola Guru & Siswa (CRUD + import CSV/Excel + reset sandi), kelola Kelas, Mata Pelajaran, dan Guru Pengampu, pantau laporan nilai & pelanggaran, serta atur kebijakan anti-nyontek sekolah.
- **Guru (`/guru/*`)**: Bank Soal per mapel (Pilihan Ganda, PG Kompleks, Benar/Salah, Isian Singkat, Esai + gambar di Storage `question-images`), Import Soal via template (`.docx`/`.xlsx`/`.pdf` teks) atau ekstraksi AI (PDF/DOCX), pratinjau wajib sebelum simpan, pembuat Ujian (jadwal, durasi, token, acak soal/opsi, KKM, batas pelanggaran), Monitoring Realtime (buka kunci, tambah waktu, paksa selesai, reset), koreksi Esai manual, dan ekspor rekap Excel/PDF.
- **Siswa (`/siswa/*`)**: Login NIS + Kode Sekolah, jadwal ujian hari ini & mendatang, masuk ujian dengan token + validasi waktu server, pengerjaan soal layar penuh dengan auto-save & sinkronisasi offline, serta riwayat nilai.

## 2. Langkah Setup Supabase

1. Buat proyek baru di [Supabase](https://supabase.com).
2. Buka **SQL Editor**, salin seluruh isi file `supabase/schema.sql`, lalu klik **Run**.
   - File ini membuat seluruh tabel, relasi, index, trigger pelanggaran otomatis, fungsi RPC aman (`get_student_exam_questions`, `start_exam_with_token`, `get_server_time`, `claim_single_device_session`), kebijakan RLS di semua tabel, bucket Storage private `question-images` beserta policy baca/unggah, serta data seed awal.
3. Deploy seluruh Edge Functions menggunakan Supabase CLI:
   ```bash
   supabase login
   supabase link --project-ref <PROJECT_REF>
   supabase secrets set SUPABASE_SERVICE_ROLE_KEY=<SERVICE_ROLE_KEY_ANDA>
   supabase secrets set GEMINI_API_KEY=<GEMINI_API_KEY_ANDA>
   supabase functions deploy manage-accounts
   supabase functions deploy grade-exam
   supabase functions deploy parse-questions
   ```

## 3. Konfigurasi Environment Variable

Salin `.env.example` menjadi `.env`:

```env
VITE_SUPABASE_URL="https://<project-id>.supabase.co"
VITE_SUPABASE_ANON_KEY="<supabase-anon-key>"
```

> **Penting:** Jangan pernah menaruh `SUPABASE_SERVICE_ROLE_KEY` maupun `GEMINI_API_KEY` di `.env` frontend (`VITE_*`). Kunci tersebut hanya disimpan di Supabase Edge Function Secrets (atau environment server untuk rute `/api/parse-questions`).

## 4. Akun Seed Awal (`supabase/schema.sql`)

| Peran | Kredensial Masuk | Kata Sandi |
| --- | --- | --- |
| Developer | `ian.bandanesse24@gmail.com` · NIP `1996122220242117` | `Yuli@n12` |
| Admin Sekolah | `admin@sman1.sch.id` | `AdminPass123!` |
| Guru | `guru.mtk@sman1.sch.id` | `GuruPass123!` |
| Siswa | Kode Sekolah `SMAN1` · NIS `2026001` | `SiswaPass123!` |

*(Segera ubah seluruh kata sandi contoh setelah deploy ke produksi.)*

## 5. Cara Menjalankan & Deploy

```bash
# Install dependensi
npm install

# Jalankan mode pengembangan
npm run dev

# Build produksi (PWA + Service Worker siap)
npm run build
```

Hasil build berada di folder `dist/` dan dapat langsung di-deploy ke **Vercel**, **Netlify**, **Cloudflare Pages**, atau dibungkus menjadi APK Android mengikuti `CAPACITOR_GUIDE.md`.
