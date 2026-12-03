import { Document, Packer, Paragraph, TextRun } from 'docx';
import * as mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist';
import * as XLSX from 'xlsx';
import { isSupabaseConfigured, supabase } from './supabase';
import type { QuestionOption, QuestionType } from '../types/database';

// Konfigurasi worker pdf.js untuk Vite dev & production build
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

export interface ImportedQuestionDraft {
  localId: string;
  type: QuestionType;
  question: string;
  options: QuestionOption[];
  answer: string | string[] | null;
  weight: number;
  needs_review: boolean;
  image_url: string | null;
}

const OPTION_IDS = ['a', 'b', 'c', 'd', 'e'];
const MAX_AI_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_AI_QUESTIONS = 100;

function makeId(): string {
  return Math.random().toString(36).slice(2, 11);
}

export function normalizeQuestionType(raw: string): QuestionType {
  const s = (raw || '').trim().toLowerCase();
  if (s.includes('kompleks') || s === 'complex_multiple_choice') return 'complex_multiple_choice';
  if (s.includes('benar') || s.includes('salah') || s === 'true_false') return 'true_false';
  if (s.includes('isian') || s.includes('singkat') || s === 'short_answer') return 'short_answer';
  if (s.includes('esai') || s.includes('uraian') || s === 'essay') return 'essay';
  return 'multiple_choice';
}

function normalizeAnswerForType(
  type: QuestionType,
  rawAnswer: unknown,
  options: QuestionOption[]
): string | string[] | null {
  if (rawAnswer === null || rawAnswer === undefined) return null;
  const str = String(rawAnswer).trim();
  if (!str) return null;

  if (type === 'multiple_choice') {
    const first = str.toLowerCase().replace(/[^a-e]/g, '')[0];
    if (first && OPTION_IDS.includes(first)) return first;
    const byText = options.find((o) => o.text.trim().toLowerCase() === str.toLowerCase());
    return byText ? byText.id : null;
  }

  if (type === 'complex_multiple_choice') {
    const parts = Array.isArray(rawAnswer)
      ? rawAnswer.map((x) => String(x).trim().toLowerCase())
      : str
          .split(/[,;/\s]+/)
          .map((x) => x.trim().toLowerCase())
          .filter(Boolean);
    const valid = parts.map((p) => p.replace(/[^a-e]/g, '')).filter((p) => OPTION_IDS.includes(p));
    return valid.length > 0 ? Array.from(new Set(valid)) : null;
  }

  if (type === 'true_false') {
    const lower = str.toLowerCase();
    if (lower === 'true' || lower === 'benar' || lower === 'b') return 'true';
    if (lower === 'false' || lower === 'salah' || lower === 's') return 'false';
    return null;
  }

  return str;
}

export function hasValidAnswerKey(q: ImportedQuestionDraft): boolean {
  if (q.type === 'complex_multiple_choice') {
    return Array.isArray(q.answer) && q.answer.length > 0;
  }
  if (q.answer === null || q.answer === undefined) return false;
  return String(q.answer).trim().length > 0;
}

// ============================================================================
// 1. GENERATOR TEMPLATE BAKU (.DOCX & .XLSX)
// ============================================================================

export async function downloadQuestionDocxTemplate(): Promise<void> {
  const sampleLines = [
    "[EXAM'S] — Template Baku Import Soal (.DOCX)",
    'Aturan format: Nomor urut, teks soal, Tipe:, opsi A-E (khusus PG), Kunci:, Bobot:',
    'Pilihan Tipe: pilihan ganda | pilihan ganda kompleks | benar/salah | isian singkat | esai',
    '',
    '1. Jika f(x) = 3x² - 4x + 5, berapakah nilai turunan pertama f\'(2)?',
    'Tipe: pilihan ganda',
    'A. 6',
    'B. 8',
    'C. 10',
    'D. 12',
    'E. 14',
    'Kunci: B',
    'Bobot: 10',
    '',
    '2. Nilai limit lim (x→0) (sin 3x) / x sama dengan 3.',
    'Tipe: benar/salah',
    'Kunci: Benar',
    'Bobot: 10',
    '',
    '3. Berapakah hasil dari ²log(32) + ³log(27)? (tulis angka saja)',
    'Tipe: isian singkat',
    'Kunci: 8',
    'Bobot: 15',
    '',
    '4. Jelaskan langkah-langkah menentukan nilai maksimum lokal suatu fungsi menggunakan uji turunan kedua.',
    'Tipe: esai',
    'Kunci: Cari titik stasioner f\'(x)=0 lalu uji f\'\'(x)<0 untuk maksimum lokal.',
    'Bobot: 25',
  ];

  const doc = new Document({
    sections: [
      {
        children: sampleLines.map(
          (line) =>
            new Paragraph({
              children: [new TextRun({ text: line, size: 22 })],
            })
        ),
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  triggerBlobDownload(blob, 'template-import-soal-exams.docx');
}

export function downloadQuestionXlsxTemplate(): void {
  const rows = [
    {
      No: 1,
      Tipe: 'pilihan ganda',
      Soal: "Jika f(x) = 3x² - 4x + 5, berapakah nilai turunan pertama f'(2)?",
      A: '6',
      B: '8',
      C: '10',
      D: '12',
      E: '14',
      Kunci: 'B',
      Bobot: 10,
    },
    {
      No: 2,
      Tipe: 'benar/salah',
      Soal: 'Nilai limit lim (x→0) (sin 3x) / x sama dengan 3.',
      A: '',
      B: '',
      C: '',
      D: '',
      E: '',
      Kunci: 'Benar',
      Bobot: 10,
    },
    {
      No: 3,
      Tipe: 'isian singkat',
      Soal: 'Berapakah hasil dari ²log(32) + ³log(27)?',
      A: '',
      B: '',
      C: '',
      D: '',
      E: '',
      Kunci: '8',
      Bobot: 15,
    },
    {
      No: 4,
      Tipe: 'esai',
      Soal: 'Jelaskan langkah menentukan nilai maksimum lokal menggunakan uji turunan kedua.',
      A: '',
      B: '',
      C: '',
      D: '',
      E: '',
      Kunci: "Cari f'(x)=0 lalu pastikan f''(x)<0.",
      Bobot: 25,
    },
  ];

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Template Soal');
  XLSX.writeFile(workbook, 'template-import-soal-exams.xlsx');
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ============================================================================
// 2. PARSER TEMPLATE (.DOCX via mammoth.js, .XLSX via SheetJS, .PDF via pdf.js)
// ============================================================================

function parseFormattedTextQuestions(rawText: string): ImportedQuestionDraft[] {
  const lines = rawText
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const blocks: string[][] = [];
  let currentBlock: string[] = [];

  for (const line of lines) {
    if (/^\d{1,3}[.)]\s+\S/.test(line)) {
      if (currentBlock.length > 0) blocks.push(currentBlock);
      currentBlock = [line];
    } else if (currentBlock.length > 0) {
      currentBlock.push(line);
    }
  }
  if (currentBlock.length > 0) blocks.push(currentBlock);

  const results: ImportedQuestionDraft[] = [];

  for (const block of blocks) {
    let type: QuestionType = 'multiple_choice';
    let rawAnswer: string | null = null;
    let weight = 10;
    const options: QuestionOption[] = [];
    const questionLines: string[] = [];

    // Baris pertama selalu nomor + awal pertanyaan
    questionLines.push(block[0].replace(/^\d{1,3}[.)]\s+/, '').trim());

    for (let i = 1; i < block.length; i++) {
      const line = block[i];
      const tipeMatch = line.match(/^(?:Tipe|Jenis)\s*:\s*(.+)$/i);
      if (tipeMatch) {
        type = normalizeQuestionType(tipeMatch[1]);
        continue;
      }
      const kunciMatch = line.match(/^(?:Kunci|Jawaban)\s*:\s*(.*)$/i);
      if (kunciMatch) {
        rawAnswer = kunciMatch[1].trim() || null;
        continue;
      }
      const bobotMatch = line.match(/^(?:Bobot|Skor)\s*:\s*(\d+(?:[.,]\d+)?)/i);
      if (bobotMatch) {
        weight = Number(bobotMatch[1].replace(',', '.')) || 10;
        continue;
      }
      const optMatch = line.match(/^([A-Ea-e])[.)]\s+(.+)$/);
      if (optMatch) {
        options.push({ id: optMatch[1].toLowerCase(), text: optMatch[2].trim() });
        continue;
      }
      // Baris lanjutan teks soal jika belum masuk opsi/metadata
      if (options.length === 0 && rawAnswer === null) {
        questionLines.push(line);
      }
    }

    const questionText = questionLines.join('\n').trim();
    if (!questionText) continue;

    let finalOptions = options;
    if (type === 'true_false') {
      finalOptions = [
        { id: 'true', text: 'Benar' },
        { id: 'false', text: 'Salah' },
      ];
    } else if (type === 'short_answer' || type === 'essay') {
      finalOptions = [];
    }

    const normalizedAnswer = normalizeAnswerForType(type, rawAnswer, finalOptions);
    const missingOptions =
      (type === 'multiple_choice' || type === 'complex_multiple_choice') && finalOptions.length < 2;
    const needsReview = normalizedAnswer === null || missingOptions;

    results.push({
      localId: makeId(),
      type,
      question: questionText,
      options: finalOptions,
      answer: normalizedAnswer,
      weight,
      needs_review: needsReview,
      image_url: null,
    });
  }

  return results;
}

function parseExcelSheetRows(rows: Record<string, unknown>[]): ImportedQuestionDraft[] {
  const results: ImportedQuestionDraft[] = [];

  for (const rawRow of rows) {
    // Normalisasi nama kolom menjadi lowercase tanpa spasi berlebih
    const row: Record<string, string> = {};
    Object.entries(rawRow).forEach(([k, v]) => {
      row[k.trim().toLowerCase()] = String(v ?? '').trim();
    });

    const questionText = row.soal || row.pertanyaan || row.question || '';
    if (!questionText) continue;

    const type = normalizeQuestionType(row.tipe || row.jenis || row.type || 'pilihan ganda');
    const rawWeight = Number((row.bobot || row.skor || row.weight || '10').replace(',', '.'));
    const weight = rawWeight > 0 ? rawWeight : 10;

    let options: QuestionOption[] = [];
    if (type === 'multiple_choice' || type === 'complex_multiple_choice') {
      OPTION_IDS.forEach((oid) => {
        const text = row[oid] || row[`opsi ${oid}`] || row[`opsi_${oid}`] || row[`pilihan ${oid}`] || '';
        if (text) options.push({ id: oid, text });
      });
    } else if (type === 'true_false') {
      options = [
        { id: 'true', text: 'Benar' },
        { id: 'false', text: 'Salah' },
      ];
    }

    const rawAnswer = row.kunci || row.jawaban || row.answer || null;
    const normalizedAnswer = normalizeAnswerForType(type, rawAnswer, options);
    const missingOptions =
      (type === 'multiple_choice' || type === 'complex_multiple_choice') && options.length < 2;

    results.push({
      localId: makeId(),
      type,
      question: questionText,
      options,
      answer: normalizedAnswer,
      weight,
      needs_review: normalizedAnswer === null || missingOptions,
      image_url: null,
    });
  }

  return results;
}

async function extractPdfText(buffer: ArrayBuffer): Promise<string> {
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;
  const pageTexts: string[] = [];

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const lines: string[] = [];
    let currentLine = '';
    for (const item of content.items as Array<{ str?: string; hasEOL?: boolean }>) {
      if (item.str) currentLine += item.str + ' ';
      if (item.hasEOL) {
        lines.push(currentLine.trim());
        currentLine = '';
      }
    }
    if (currentLine.trim()) lines.push(currentLine.trim());
    pageTexts.push(lines.join('\n'));
  }

  return pageTexts.join('\n');
}

export async function parseTemplateFile(file: File): Promise<ImportedQuestionDraft[]> {
  if (!file || file.size === 0) {
    throw new Error('File kosong atau tidak dapat dibaca.');
  }

  const name = file.name.toLowerCase();
  const isDocx = name.endsWith('.docx');
  const isXlsx = name.endsWith('.xlsx') || name.endsWith('.xls');
  const isPdf = name.endsWith('.pdf');

  if (!isDocx && !isXlsx && !isPdf) {
    throw new Error('Format file tidak sesuai. Unggah file template berformat .docx, .xlsx, atau .pdf.');
  }

  const buffer = await file.arrayBuffer();

  if (isDocx) {
    let rawText = '';
    try {
      const res = await mammoth.extractRawText({ arrayBuffer: buffer });
      rawText = res.value || '';
    } catch {
      throw new Error('File .docx rusak atau bukan dokumen Word yang valid.');
    }
    const parsed = parseFormattedTextQuestions(rawText);
    if (parsed.length === 0) {
      throw new Error(
        'Tidak ada soal berformat baku ditemukan di .docx. Pastikan menggunakan nomor (1., 2.), opsi A-E, "Tipe:", "Kunci:", dan "Bobot:".'
      );
    }
    return parsed;
  }

  if (isXlsx) {
    let workbook: XLSX.WorkBook;
    try {
      workbook = XLSX.read(buffer, { type: 'array' });
    } catch {
      throw new Error('File Excel (.xlsx) rusak atau format spreadsheet tidak valid.');
    }
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      throw new Error('Workbook Excel tidak memiliki lembar kerja (sheet).');
    }
    const sheet = workbook.Sheets[firstSheetName];
    const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
    const parsed = parseExcelSheetRows(jsonRows);
    if (parsed.length === 0) {
      throw new Error(
        'Kolom pada Excel tidak sesuai format baku. Unduh template .xlsx lalu isi kolom Tipe, Soal, A–E, Kunci, dan Bobot.'
      );
    }
    return parsed;
  }

  // PDF teks via pdf.js
  let pdfText = '';
  try {
    pdfText = await extractPdfText(buffer);
  } catch {
    throw new Error('Gagal membaca file PDF. Pastikan file PDF tidak terenkripsi atau rusak.');
  }
  if (pdfText.trim().length < 15) {
    throw new Error(
      'PDF tidak memiliki lapisan teks (kemungkinan hasil scan gambar). Gunakan tab "Import dengan AI" untuk memproses PDF scan.'
    );
  }
  const parsed = parseFormattedTextQuestions(pdfText);
  if (parsed.length === 0) {
    throw new Error(
      'Teks PDF tidak sesuai format template baku (nomor soal, opsi A-E, Tipe:, Kunci:, Bobot:). Anda dapat mencoba tab "Import dengan AI".'
    );
  }
  return parsed;
}

// ============================================================================
// 3. IMPORT DENGAN AI (Edge Function "parse-questions" / Server Proxy)
// ============================================================================

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

interface RawAIQuestion {
  type: string;
  question: string;
  options: string[];
  answer: string | null;
  weight: number;
  needs_review: boolean;
}

export async function parseWithAI(file: File): Promise<ImportedQuestionDraft[]> {
  if (!file || file.size === 0) {
    throw new Error('File kosong atau tidak dapat dibaca.');
  }

  const name = file.name.toLowerCase();
  const isPdf = name.endsWith('.pdf');
  const isDocx = name.endsWith('.docx');

  if (!isPdf && !isDocx) {
    throw new Error('Format file tidak sesuai. Import dengan AI hanya mendukung file .pdf atau .docx.');
  }

  if (file.size > MAX_AI_FILE_BYTES) {
    throw new Error('Ukuran file melebihi batas maksimal 5 MB.');
  }

  const buffer = await file.arrayBuffer();
  let payload: {
    file_name: string;
    mime_type: string;
    file_base64?: string;
    extracted_text?: string;
  };

  if (isDocx) {
    let extracted = '';
    try {
      const res = await mammoth.extractRawText({ arrayBuffer: buffer });
      extracted = res.value || '';
    } catch {
      throw new Error('File .docx rusak atau tidak dapat diekstrak.');
    }
    if (!extracted.trim()) {
      throw new Error('Dokumen .docx tidak mengandung teks soal.');
    }
    payload = {
      file_name: file.name,
      mime_type: file.type || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      extracted_text: extracted,
    };
  } else {
    payload = {
      file_name: file.name,
      mime_type: file.type || 'application/pdf',
      file_base64: arrayBufferToBase64(buffer),
    };
  }

  let rawQuestions: RawAIQuestion[] = [];

  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase.functions.invoke('parse-questions', {
      body: payload,
    });
    if (error) {
      const errObj = error as { name?: string; message?: string; context?: Response };
      const msgLower = (errObj.message || '').toLowerCase();
      const isTransportErr =
        errObj.name === 'FunctionsFetchError' ||
        errObj.name === 'FunctionsRelayError' ||
        errObj.context?.status === 404 ||
        errObj.context?.status === 502 ||
        errObj.context?.status === 503 ||
        msgLower.includes('failed to send a request to the edge function') ||
        msgLower.includes('failed to fetch') ||
        msgLower.includes('networkerror');

      if (isTransportErr) {
        let res: Response | null = null;
        try {
          res = await fetch('/api/parse-questions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
        } catch {
          res = null;
        }
        if (res && res.ok) {
          const fallbackData = await res.json();
          if (fallbackData?.error) throw new Error(fallbackData.error);
          rawQuestions = (fallbackData?.questions || []) as RawAIQuestion[];
        } else {
          let fallbackErr = '';
          if (res) {
            try {
              const errBody = (await res.json()) as { error?: string };
              fallbackErr = errBody?.error || '';
            } catch {
              // ignore non-JSON response
            }
          }
          throw new Error(
            fallbackErr ||
              'Edge Function "parse-questions" belum di-deploy ke Supabase dan server AI lokal tidak tersedia.'
          );
        }
      } else {
        if (errObj.context && typeof errObj.context.json === 'function') {
          try {
            const errJson = (await errObj.context.clone().json()) as { error?: string };
            if (errJson?.error) throw new Error(errJson.error);
          } catch (inner) {
            if (inner instanceof Error && inner.message) throw inner;
          }
        }
        throw new Error(error.message || 'Gagal memanggil Edge Function parse-questions.');
      }
    } else {
      if (data?.error) {
        throw new Error(data.error);
      }
      rawQuestions = (data?.questions || []) as RawAIQuestion[];
    }
  } else {
    const res = await fetch('/api/parse-questions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || data?.error) {
      throw new Error(data?.error || 'Gagal memproses dokumen melalui server AI.');
    }
    rawQuestions = (data?.questions || []) as RawAIQuestion[];
  }

  if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) {
    throw new Error('AI tidak menemukan butir soal di dalam dokumen tersebut.');
  }

  return rawQuestions.slice(0, MAX_AI_QUESTIONS).map((item) => {
    const type = normalizeQuestionType(item.type);
    let options: QuestionOption[] = [];

    if (type === 'multiple_choice' || type === 'complex_multiple_choice') {
      options = (item.options || []).slice(0, 5).map((optText, idx) => ({
        id: OPTION_IDS[idx] || String(idx + 1),
        text: String(optText).replace(/^[A-Ea-e][.)]\s+/, '').trim(),
      }));
    } else if (type === 'true_false') {
      options = [
        { id: 'true', text: 'Benar' },
        { id: 'false', text: 'Salah' },
      ];
    }

    const normalizedAnswer = normalizeAnswerForType(type, item.answer, options);
    const needsReview = Boolean(item.needs_review) || normalizedAnswer === null;

    return {
      localId: makeId(),
      type,
      question: String(item.question || '').trim(),
      options,
      answer: normalizedAnswer,
      weight: Number(item.weight) > 0 ? Number(item.weight) : 10,
      needs_review: needsReview,
      image_url: null,
    };
  });
}
