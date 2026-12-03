import React, { useEffect, useRef, useState } from 'react';
import { Palette, Sparkles } from 'lucide-react';
import { Modal } from './UI';
import type { School } from '../types/database';

interface ThemePreset {
  id: string;
  label: string;
  bgStart: string;
  bgEnd: string;
  accent: string;
}

const THEME_PRESETS: ThemePreset[] = [
  { id: 'cobalt', label: 'Biru Akademik', bgStart: '#1e3a8a', bgEnd: '#2563eb', accent: '#60a5fa' },
  { id: 'emerald', label: 'Hijau Sains', bgStart: '#064e3b', bgEnd: '#059669', accent: '#34d399' },
  { id: 'slate', label: 'Navy Profesional', bgStart: '#0f172a', bgEnd: '#1e293b', accent: '#38bdf8' },
  { id: 'indigo', label: 'Indigo Modern', bgStart: '#312e81', bgEnd: '#4f46e5', accent: '#a5b4fc' },
  { id: 'crimson', label: 'Marun Prestasi', bgStart: '#7f1d1d', bgEnd: '#b91c1c', accent: '#fca5a5' },
];

export const SchoolLoginStudioModal: React.FC<{
  open: boolean;
  school: School | null;
  onClose: () => void;
  onSaveBlob: (blob: Blob, title: string, subtitle: string) => Promise<void>;
}> = ({ open, school, onClose, onSaveBlob }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [presetId, setPresetId] = useState<string>('cobalt');
  const [headline, setHeadline] = useState<string>('');
  const [tagline, setTagline] = useState<string>('');
  const [badgeText, setBadgeText] = useState<string>('UJIAN TERPROTEKSI');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && school) {
      setHeadline(school.login_title || school.name);
      setTagline(
        school.login_subtitle ||
          `Portal Ujian Resmi ${school.name} · Kode Sekolah: ${school.code}`
      );
      setBadgeText(`PORTAL RESMI · ${school.code}`);
    }
  }, [open, school]);

  useEffect(() => {
    if (!open || !school || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 1200;
    const H = 720;
    const theme = THEME_PRESETS.find((t) => t.id === presetId) || THEME_PRESETS[0];

    // Background gradient
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, theme.bgStart);
    grad.addColorStop(1, theme.bgEnd);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Subtle geometric circles & grid accents
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
    ctx.lineWidth = 1.5;
    for (let x = 80; x < W; x += 80) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 80; y < H; y += 80) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.beginPath();
    ctx.arc(W - 140, 140, 220, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(W - 60, H - 80, 160, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Top badge
    ctx.save();
    const badgePadX = 24;
    ctx.font = '600 20px Inter, system-ui, sans-serif';
    const cleanBadge = badgeText.trim().toUpperCase() || school.code;
    const badgeWidth = ctx.measureText(cleanBadge).width + badgePadX * 2;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.beginPath();
    ctx.roundRect(80, 88, badgeWidth, 44, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(cleanBadge, 80 + badgePadX, 110);
    ctx.restore();

    // School emblem circle on top right
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.beginPath();
    ctx.roundRect(W - 220, 80, 140, 140, 32);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 44px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const initials = school.code.slice(0, 5).toUpperCase();
    ctx.fillText(initials, W - 150, 150);
    ctx.restore();

    // Wrap & draw Headline
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 58px Inter, system-ui, sans-serif';
    ctx.textBaseline = 'top';
    const words = (headline.trim() || school.name).split(/\s+/);
    const lines: string[] = [];
    let current = '';
    const maxW = W - 160;
    for (const w of words) {
      const test = current ? `${current} ${w}` : w;
      if (ctx.measureText(test).width > maxW && current) {
        lines.push(current);
        current = w;
      } else {
        current = test;
      }
    }
    if (current) lines.push(current);

    let yCursor = 240;
    lines.slice(0, 3).forEach((line) => {
      ctx.fillText(line, 80, yCursor);
      yCursor += 72;
    });

    // Tagline
    ctx.fillStyle = 'rgba(255, 255, 255, 0.86)';
    ctx.font = '400 28px Inter, system-ui, sans-serif';
    const subWords = (tagline.trim() || '').split(/\s+/);
    const subLines: string[] = [];
    let subCurr = '';
    for (const w of subWords) {
      const test = subCurr ? `${subCurr} ${w}` : w;
      if (ctx.measureText(test).width > maxW && subCurr) {
        subLines.push(subCurr);
        subCurr = w;
      } else {
        subCurr = test;
      }
    }
    if (subCurr) subLines.push(subCurr);

    yCursor += 18;
    subLines.slice(0, 3).forEach((line) => {
      ctx.fillText(line, 80, yCursor);
      yCursor += 40;
    });
    ctx.restore();

    // Footer bar inside banner
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
    ctx.fillRect(0, H - 84, W, 84);
    ctx.fillStyle = theme.accent;
    ctx.beginPath();
    ctx.arc(92, H - 42, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.font = '500 22px Inter, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText(`[EXAM'S] · Database & Login Khusus ${school.name}`, 114, H - 42);
    ctx.restore();
  }, [open, school, presetId, headline, tagline, badgeText]);

  const handleApply = async () => {
    if (!canvasRef.current) return;
    setSaving(true);
    try {
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvasRef.current!.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Gagal menghasilkan gambar banner.'))),
          'image/png',
          0.95
        );
      });
      await onSaveBlob(blob, headline.trim(), tagline.trim());
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Buat Gambar Login Sekolah"
      subtitle={school ? `Desain otomatis banner halaman login khusus ${school.name} (${school.code})` : ''}
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4">
        <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-900">
          <canvas
            ref={canvasRef}
            width={1200}
            height={720}
            className="w-full h-auto block aspect-[5/3]"
          />
        </div>

        <div className="space-y-2">
          <label className="text-xs font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
            <Palette className="w-3.5 h-3.5 text-blue-600" />
            <span>Tema Warna Sekolah</span>
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {THEME_PRESETS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setPresetId(t.id)}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                  presetId === t.id
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <span
                  className="w-3.5 h-3.5 rounded-full shrink-0"
                  style={{ background: `linear-gradient(135deg, ${t.bgStart}, ${t.bgEnd})` }}
                />
                <span className="truncate">{t.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium mb-1">Judul Utama di Gambar</label>
            <input
              type="text"
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Label Lencana Atas</label>
            <input
              type="text"
              value={badgeText}
              onChange={(e) => setBadgeText(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm font-mono uppercase"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium mb-1">Subjudul / Pesan Sekolah</label>
          <input
            type="text"
            value={tagline}
            onChange={(e) => setTagline(e.target.value)}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-medium"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleApply}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white px-4 py-2 text-sm font-medium"
          >
            <Sparkles className="w-4 h-4" />
            <span>{saving ? 'Menyimpan gambar...' : 'Terapkan sebagai Gambar Login'}</span>
          </button>
        </div>
      </div>
    </Modal>
  );
};
