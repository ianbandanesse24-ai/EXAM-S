import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { GoogleGenAI, Type } from '@google/genai';

const MAX_BYTES = 5 * 1024 * 1024;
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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '8mb' }));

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
