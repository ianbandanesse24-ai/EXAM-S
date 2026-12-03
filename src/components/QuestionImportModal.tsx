import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useToast } from '../contexts/ToastContext';
import { dataService } from '../lib/dataService';
import {
  downloadQuestionDocxTemplate,
  downloadQuestionXlsxTemplate,
  hasValidAnswerKey,
  parseTemplateFile,
  parseWithAI,
  type ImportedQuestionDraft,
} from '../lib/questionImport';
import type { QuestionOption, QuestionType } from '../types/database';
import { QuestionImage } from './QuestionImage';
import { Modal } from './UI';

interface QuestionImportModalProps {
  open: boolean;
  onClose: () => void;
  bankId: string;
  schoolId: string;
  teacherId: string;
  onImported: () => Promise<void>;
}

type ImportMode = 'template' | 'ai';

const OPTION_IDS = ['a', 'b', 'c', 'd', 'e'];

const TYPE_OPTIONS: Array<{ value: QuestionType; label: string }> = [
  { value: 'multiple_choice', label: 'Pilihan Ganda' },
  { value: 'complex_multiple_choice', label: 'Pilihan Ganda Kompleks' },
  { value: 'true_false', label: 'Benar / Salah' },
  { value: 'short_answer', label: 'Isian Singkat' },
  { value: 'essay', label: 'Esai / Uraian' },
];

export const QuestionImportModal: React.FC<QuestionImportModalProps> = ({
  open,
  onClose,
  bankId,
  schoolId,
  teacherId,
  onImported,
}) => {
  const { showToast } = useToast();
  const [mode, setMode] = useState<ImportMode>('template');
  const [step, setStep] = useState<'upload' | 'preview'>('upload');
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingImageFor, setUploadingImageFor] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sourceFileName, setSourceFileName] = useState<string>('');
  const [drafts, setDrafts] = useState<ImportedQuestionDraft[]>([]);

  const templateInputRef = useRef<HTMLInputElement>(null);
  const aiInputRef = useRef<HTMLInputElement>(null);

  const resetModalState = () => {
    setStep('upload');
    setParsing(false);
    setSaving(false);
    setUploadingImageFor(null);
    setErrorMsg(null);
    setSourceFileName('');
    setDrafts([]);
  };

  const handleClose = () => {
    if (parsing || saving) return;
    resetModalState();
    onClose();
  };

  const reviewCount = useMemo(() => drafts.filter((d) => d.needs_review).length, [drafts]);
  const missingKeyCount = useMemo(() => drafts.filter((d) => !hasValidAnswerKey(d)).length, [drafts]);
  const canSaveToBank = drafts.length > 0 && missingKeyCount === 0 && !saving;

  const handleTemplateUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setParsing(true);
    try {
      const parsed = await parseTemplateFile(file);
      setSourceFileName(file.name);
      setDrafts(parsed);
      setStep('preview');
      showToast(`Berhasil membaca ${parsed.length} soal dari template.`, 'success');
    } catch (err) {
      setErrorMsg((err as Error).message || 'Gagal membaca file template.');
    } finally {
      setParsing(false);
    }
  };

  const handleAIUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setParsing(true);
    try {
      const parsed = await parseWithAI(file);
      setSourceFileName(file.name);
      setDrafts(parsed);
      setStep('preview');
      showToast(`AI berhasil mengekstrak ${parsed.length} soal untuk ditinjau.`, 'success');
    } catch (err) {
      setErrorMsg((err as Error).message || 'Gagal memproses dokumen menggunakan AI.');
    } finally {
      setParsing(false);
    }
  };

  const updateDraft = (localId: string, updater: (prev: ImportedQuestionDraft) => ImportedQuestionDraft) => {
    setDrafts((prev) => prev.map((d) => (d.localId === localId ? updater(d) : d)));
  };

  const handleTypeChange = (localId: string, nextType: QuestionType) => {
    updateDraft(localId, (prev) => {
      let options: QuestionOption[] = prev.options;
      let answer: string | string[] | null = prev.answer;

      if (nextType === 'true_false') {
        options = [
          { id: 'true', text: 'Benar' },
          { id: 'false', text: 'Salah' },
        ];
        answer = answer === 'true' || answer === 'false' ? answer : 'true';
      } else if (nextType === 'multiple_choice') {
        if (options.length < 2 || options.some((o) => o.id === 'true')) {
          options = [
            { id: 'a', text: '' },
            { id: 'b', text: '' },
            { id: 'c', text: '' },
            { id: 'd', text: '' },
          ];
        }
        answer = typeof answer === 'string' && OPTION_IDS.includes(answer) ? answer : null;
      } else if (nextType === 'complex_multiple_choice') {
        if (options.length < 2 || options.some((o) => o.id === 'true')) {
          options = [
            { id: 'a', text: '' },
            { id: 'b', text: '' },
            { id: 'c', text: '' },
            { id: 'd', text: '' },
          ];
        }
        answer = Array.isArray(answer) ? answer : [];
      } else {
        options = [];
        answer = typeof answer === 'string' && !OPTION_IDS.includes(answer) ? answer : '';
      }

      const next: ImportedQuestionDraft = {
        ...prev,
        type: nextType,
        options,
        answer,
      };
      next.needs_review = !hasValidAnswerKey(next);
      return next;
    });
  };

  const handleDraftImageUpload = async (localId: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadingImageFor(localId);
    try {
      const storedUrl = await dataService.uploadQuestionImage(file, teacherId);
      updateDraft(localId, (prev) => ({ ...prev, image_url: storedUrl }));
      showToast('Gambar soal berhasil diunggah.', 'success');
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setUploadingImageFor(null);
    }
  };

  const handleSaveAllToBank = async () => {
    if (!canSaveToBank) return;
    const emptyTextIndex = drafts.findIndex((d) => !d.question.trim());
    if (emptyTextIndex !== -1) {
      showToast(`Teks soal #${emptyTextIndex + 1} belum diisi.`, 'warning');
      return;
    }

    setSaving(true);
    try {
      const payload = drafts.map((d) => ({
        bank_id: bankId,
        school_id: schoolId,
        teacher_id: teacherId,
        type: d.type,
        question_text: d.question.trim(),
        image_url: d.image_url,
        options:
          d.type === 'multiple_choice' || d.type === 'complex_multiple_choice'
            ? d.options.filter((o) => o.text.trim() !== '')
            : d.type === 'true_false'
            ? [
                { id: 'true', text: 'Benar' },
                { id: 'false', text: 'Salah' },
              ]
            : [],
        correct_answer: d.answer,
        weight: Number(d.weight) > 0 ? Number(d.weight) : 10,
      }));

      await dataService.bulkInsertQuestions(payload);
      showToast(`${payload.length} soal berhasil disimpan ke Bank Soal.`, 'success');
      resetModalState();
      await onImported();
      onClose();
    } catch (err) {
      showToast((err as Error).message || 'Gagal menyimpan soal ke Bank Soal.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={step === 'upload' ? 'Import Soal ke Bank Soal' : `Pratinjau Hasil Import (${drafts.length} Soal)`}
      maxWidth="max-w-4xl"
    >
      {step === 'upload' ? (
        <div className="space-y-5">
          {/* Tab Pilihan Metode Import */}
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              disabled={parsing}
              onClick={() => {
                setMode('template');
                setErrorMsg(null);
              }}
              className={`flex items-center justify-center gap-2 rounded-lg py-2.5 px-3 text-xs sm:text-sm font-medium transition-colors ${
                mode === 'template'
                  ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              <FileSpreadsheet className="w-4 h-4 shrink-0" />
              <span>Import dari Template</span>
            </button>
            <button
              type="button"
              disabled={parsing}
              onClick={() => {
                setMode('ai');
                setErrorMsg(null);
              }}
              className={`flex items-center justify-center gap-2 rounded-lg py-2.5 px-3 text-xs sm:text-sm font-medium transition-colors ${
                mode === 'ai'
                  ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>Import dengan AI</span>
            </button>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 p-3.5 flex items-start gap-2.5 text-xs sm:text-sm text-rose-700 dark:text-rose-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {mode === 'template' ? (
            <div className="space-y-4">
              {/* Unduh Template */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-3">
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    1. Unduh Template Format Baku
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Gunakan format baku: nomor soal, teks soal, opsi A–E, &quot;Kunci:&quot;, &quot;Bobot:&quot;, dan
                    &quot;Tipe:&quot; (pilihan ganda, pilihan ganda kompleks, benar/salah, isian singkat, esai).
                  </p>
                </div>
                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => downloadQuestionDocxTemplate()}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Download className="w-4 h-4 text-blue-600" /> Unduh Template .DOCX
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadQuestionXlsxTemplate()}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Download className="w-4 h-4 text-emerald-600" /> Unduh Template .XLSX
                  </button>
                </div>
              </div>

              {/* Unggah File Template */}
              <div className="rounded-xl border-2 border-dashed border-slate-200 dark:border-slate-700 p-6 text-center space-y-3">
                <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center mx-auto">
                  {parsing ? <Loader2 className="w-5 h-5 animate-spin" /> : <Upload className="w-5 h-5" />}
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    2. Unggah File Soal Template (.docx, .xlsx, atau .pdf teks)
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Soal akan diparsing dan ditampilkan di halaman pratinjau sebelum disimpan.
                  </p>
                </div>
                <input
                  ref={templateInputRef}
                  type="file"
                  accept=".docx,.xlsx,.xls,.pdf"
                  onChange={handleTemplateUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={parsing}
                  onClick={() => templateInputRef.current?.click()}
                  className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white px-4 py-2.5 text-sm font-medium"
                >
                  {parsing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Memproses Dokumen...
                    </>
                  ) : (
                    <>
                      <FileText className="w-4 h-4" /> Pilih File Template
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/60 dark:bg-blue-950/30 p-4 space-y-1.5">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Ekstraksi Soal Otomatis dengan AI
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Unggah dokumen soal PDF atau DOCX dengan format bebas (maksimal <strong>5 MB</strong> dan maksimal{' '}
                  <strong>100 soal</strong>). Soal yang tidak memiliki kunci jawaban akan ditandai kuning agar Anda
                  lengkapi di halaman pratinjau.
                </p>
              </div>

              <div className="rounded-xl border-2 border-dashed border-slate-200 dark:border-slate-700 p-6 text-center space-y-3">
                <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center mx-auto">
                  {parsing ? <Loader2 className="w-5 h-5 animate-spin" /> : <Sparkles className="w-5 h-5" />}
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Unggah Dokumen PDF atau DOCX (Maks. 5 MB)
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    {parsing
                      ? 'AI sedang membaca dokumen dan menyusun daftar soal. Mohon tunggu sebentar...'
                      : 'Mendukung naskah soal campuran PG, PG Kompleks, Benar/Salah, Isian, maupun Esai.'}
                  </p>
                </div>
                <input
                  ref={aiInputRef}
                  type="file"
                  accept=".pdf,.docx"
                  onChange={handleAIUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={parsing}
                  onClick={() => aiInputRef.current?.click()}
                  className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white px-4 py-2.5 text-sm font-medium"
                >
                  {parsing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Mengekstrak Soal dengan AI...
                    </>
                  ) : (
                    <>
                      <Upload className="w-4 h-4" /> Pilih File PDF / DOCX
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* HALAMAN PRATINJAU WAJIB */
        <div className="space-y-4">
          {/* Ringkasan & Status Kelengkapan */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs space-y-0.5">
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                Sumber: {sourceFileName} · {drafts.length} butir soal
              </p>
              <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-slate-300">
                {reviewCount > 0 && (
                  <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 font-medium">
                    <AlertTriangle className="w-3.5 h-3.5" /> {reviewCount} perlu ditinjau
                  </span>
                )}
                {missingKeyCount > 0 ? (
                  <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-medium">
                    <AlertTriangle className="w-3.5 h-3.5" /> {missingKeyCount} soal belum memiliki kunci jawaban
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Semua soal sudah memiliki kunci jawaban
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setStep('upload');
                setErrorMsg(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Unggah File Lain
            </button>
          </div>

          {drafts.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500">
              Semua soal pada pratinjau telah dihapus. Silakan unggah ulang file soal.
            </div>
          ) : (
            <div className="space-y-4">
              {drafts.map((q, idx) => {
                const validKey = hasValidAnswerKey(q);
                const highlightYellow = q.needs_review || !validKey;
                return (
                  <div
                    key={q.localId}
                    className={`rounded-xl border p-4 space-y-3 transition-colors ${
                      highlightYellow
                        ? 'border-amber-300 dark:border-amber-700 bg-amber-50/70 dark:bg-amber-950/30'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                    }`}
                  >
                    {/* Header Baris Soal */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-blue-600 dark:text-blue-400">
                          Soal #{idx + 1}
                        </span>
                        {highlightYellow && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 dark:text-amber-300">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            {!validKey ? 'Kunci jawaban kosong — wajib diisi' : 'Perlu ditinjau'}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <select
                          value={q.type}
                          onChange={(e) => handleTypeChange(q.localId, e.target.value as QuestionType)}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-xs font-medium"
                        >
                          {TYPE_OPTIONS.map((t) => (
                            <option key={t.value} value={t.value}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                        <div className="flex items-center gap-1">
                          <span className="text-xs text-slate-500">Bobot:</span>
                          <input
                            type="number"
                            min={1}
                            step="0.5"
                            value={q.weight}
                            onChange={(e) =>
                              updateDraft(q.localId, (prev) => ({
                                ...prev,
                                weight: Number(e.target.value) || 1,
                              }))
                            }
                            className="w-16 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                          />
                        </div>
                        {q.needs_review && validKey && (
                          <button
                            type="button"
                            onClick={() =>
                              updateDraft(q.localId, (prev) => ({ ...prev, needs_review: false }))
                            }
                            className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-slate-900 px-2 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-400"
                          >
                            Tandai Siap
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setDrafts((prev) => prev.filter((item) => item.localId !== q.localId))
                          }
                          title="Hapus soal ini"
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Teks Soal */}
                    <div>
                      <textarea
                        rows={2}
                        value={q.question}
                        onChange={(e) =>
                          updateDraft(q.localId, (prev) => ({ ...prev, question: e.target.value }))
                        }
                        placeholder="Tulis teks pertanyaan..."
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                      />
                    </div>

                    {/* Gambar Soal */}
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-medium cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
                        {uploadingImageFor === q.localId ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ImageIcon className="w-3.5 h-3.5" />
                        )}
                        <span>{q.image_url ? 'Ganti Gambar' : 'Tambah Gambar'}</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          disabled={uploadingImageFor === q.localId}
                          onChange={(e) => handleDraftImageUpload(q.localId, e)}
                          className="hidden"
                        />
                      </label>
                      {q.image_url && (
                        <button
                          type="button"
                          onClick={() =>
                            updateDraft(q.localId, (prev) => ({ ...prev, image_url: null }))
                          }
                          className="inline-flex items-center gap-1 text-xs text-rose-600 hover:underline"
                        >
                          <X className="w-3.5 h-3.5" /> Hapus Gambar
                        </button>
                      )}
                    </div>
                    {q.image_url && (
                      <QuestionImage
                        src={q.image_url}
                        alt={`Ilustrasi pratinjau soal ${idx + 1}`}
                        className="max-h-36 rounded-lg border border-slate-200 dark:border-slate-700 object-contain"
                      />
                    )}

                    {/* Opsi & Kunci Jawaban per Tipe */}
                    {(q.type === 'multiple_choice' || q.type === 'complex_multiple_choice') && (
                      <div className="space-y-2 pt-1">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                            Opsi &amp; Kunci Jawaban (
                            {q.type === 'multiple_choice' ? 'pilih 1 kunci benar' : 'centang semua kunci benar'})
                          </span>
                          {q.options.length < 5 && (
                            <button
                              type="button"
                              onClick={() =>
                                updateDraft(q.localId, (prev) => {
                                  const nextId = OPTION_IDS[prev.options.length];
                                  if (!nextId) return prev;
                                  return {
                                    ...prev,
                                    options: [...prev.options, { id: nextId, text: '' }],
                                  };
                                })
                              }
                              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"
                            >
                              <Plus className="w-3.5 h-3.5" /> Tambah Opsi
                            </button>
                          )}
                        </div>
                        {q.options.map((opt, optIdx) => {
                          const isChecked =
                            q.type === 'multiple_choice'
                              ? String(q.answer ?? '') === opt.id
                              : Array.isArray(q.answer) && q.answer.includes(opt.id);
                          return (
                            <div key={opt.id} className="flex items-center gap-2">
                              {q.type === 'multiple_choice' ? (
                                <input
                                  type="radio"
                                  name={`key-${q.localId}`}
                                  checked={isChecked}
                                  onChange={() =>
                                    updateDraft(q.localId, (prev) => ({
                                      ...prev,
                                      answer: opt.id,
                                      needs_review: false,
                                    }))
                                  }
                                />
                              ) : (
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={(e) =>
                                    updateDraft(q.localId, (prev) => {
                                      const currentArr = Array.isArray(prev.answer) ? prev.answer : [];
                                      const nextArr = e.target.checked
                                        ? Array.from(new Set([...currentArr, opt.id]))
                                        : currentArr.filter((x) => x !== opt.id);
                                      return {
                                        ...prev,
                                        answer: nextArr,
                                        needs_review: nextArr.length === 0,
                                      };
                                    })
                                  }
                                />
                              )}
                              <span className="font-mono text-xs uppercase w-5 text-slate-600 dark:text-slate-300">
                                {opt.id}.
                              </span>
                              <input
                                type="text"
                                value={opt.text}
                                onChange={(e) =>
                                  updateDraft(q.localId, (prev) => {
                                    const nextOpts = [...prev.options];
                                    nextOpts[optIdx] = { ...opt, text: e.target.value };
                                    return { ...prev, options: nextOpts };
                                  })
                                }
                                placeholder={`Teks opsi ${opt.id.toUpperCase()}`}
                                className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs sm:text-sm"
                              />
                              {q.options.length > 2 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateDraft(q.localId, (prev) => {
                                      const filtered = prev.options
                                        .filter((item) => item.id !== opt.id)
                                        .map((item, i) => ({ ...item, id: OPTION_IDS[i] }));
                                      return { ...prev, options: filtered };
                                    })
                                  }
                                  className="p-1 text-slate-400 hover:text-rose-600"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {q.type === 'true_false' && (
                      <div className="flex items-center gap-3">
                        <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Kunci:</span>
                        <select
                          value={typeof q.answer === 'string' ? q.answer : ''}
                          onChange={(e) =>
                            updateDraft(q.localId, (prev) => ({
                              ...prev,
                              answer: e.target.value || null,
                              needs_review: !e.target.value,
                            }))
                          }
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs font-medium"
                        >
                          <option value="">-- Pilih Kunci --</option>
                          <option value="true">Benar</option>
                          <option value="false">Salah</option>
                        </select>
                      </div>
                    )}

                    {(q.type === 'short_answer' || q.type === 'essay') && (
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          {q.type === 'short_answer'
                            ? 'Kunci Jawaban Singkat'
                            : 'Kunci / Pedoman Penskoran Esai'}
                        </label>
                        <input
                          type="text"
                          value={typeof q.answer === 'string' ? q.answer : ''}
                          onChange={(e) =>
                            updateDraft(q.localId, (prev) => ({
                              ...prev,
                              answer: e.target.value,
                              needs_review: e.target.value.trim().length === 0,
                            }))
                          }
                          placeholder={
                            q.type === 'short_answer'
                              ? 'Masukkan jawaban singkat yang benar...'
                              : 'Masukkan poin-poin kunci jawaban atau rubrik penilaian...'
                          }
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs sm:text-sm"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Footer Aksi Pratinjau */}
          <div className="sticky bottom-0 -mx-6 -mb-6 mt-4 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur px-6 py-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {missingKeyCount > 0
                ? `Lengkapi ${missingKeyCount} kunci jawaban yang masih kosong untuk mengaktifkan simpan.`
                : `${drafts.length} soal siap disimpan ke Bank Soal.`}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleClose}
                disabled={saving}
                className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={!canSaveToBank}
                onClick={handleSaveAllToBank}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-45 disabled:cursor-not-allowed text-white px-4 py-2 text-sm font-semibold"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" /> Menyimpan...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" /> Simpan ke Bank Soal
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
};
