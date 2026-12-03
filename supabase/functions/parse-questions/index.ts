// Supabase Edge Function: parse-questions
// Memanggil Gemini API (gemini-4-hydrogen) dari server untuk mengekstrak soal dari PDF atau DOCX.
// GEMINI_API_KEY disimpan sebagai Supabase Edge Function Secret (TIDAK PERNAH di frontend).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { GoogleGenAI, Type } from 'npm:@google/genai';
import { corsHeaders } from '../_shared/cors.ts';

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_QUESTIONS = 100;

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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const geminiApiKey = Deno.env.get('GEMINI_API_KEY');
    if (!geminiApiKey) {
      return new Response(
        JSON.stringify({ error: 'Secret GEMINI_API_KEY belum dikonfigurasi di Supabase Edge Function.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const authHeader = req.headers.get('Authorization');

    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Otorisasi pengguna diperlukan.' }), {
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
      .select('role')
      .eq('id', user.id)
      .single();

    if (!profile || !['teacher', 'school_admin', 'developer'].includes(profile.role)) {
      return new Response(JSON.stringify({ error: 'Hanya Guru yang diizinkan mengimpor soal.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = await req.json();
    const fileName = String(body?.file_name || '');
    const mimeType = String(body?.mime_type || '');
    const fileBase64 = typeof body?.file_base64 === 'string' ? body.file_base64 : '';
    const extractedText = typeof body?.extracted_text === 'string' ? body.extracted_text : '';

    const lowerName = fileName.toLowerCase();
    if (!lowerName.endsWith('.pdf') && !lowerName.endsWith('.docx')) {
      return new Response(
        JSON.stringify({ error: 'Format file tidak didukung. Gunakan file PDF atau DOCX.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (fileBase64) {
      const approxBytes = Math.ceil((fileBase64.length * 3) / 4);
      if (approxBytes > MAX_BYTES) {
        return new Response(
          JSON.stringify({ error: 'Ukuran file melebihi batas maksimal 5 MB.' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
    }

    const ai = new GoogleGenAI({
      apiKey: geminiApiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });

    const parts: Array<Record<string, unknown>> = [];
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
      return new Response(
        JSON.stringify({ error: 'Isi dokumen kosong atau tidak dapat dibaca.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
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

    return new Response(JSON.stringify({ ok: true, questions: normalized }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: (err as Error).message || 'Gagal memproses dokumen dengan AI.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
