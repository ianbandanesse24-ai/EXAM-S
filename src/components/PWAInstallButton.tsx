import React, { useState } from 'react';
import { Download, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { Modal } from './UI';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-3 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-colors min-h-[40px]"
      >
        <Download className="w-4 h-4" />
        <span>Install Aplikasi</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 transition-colors min-h-[40px]"
        >
          <Smartphone className="w-4 h-4" />
          <span>Pasang di iOS</span>
        </button>

        <Modal open={showIOSGuide} onClose={() => setShowIOSGuide(false)} title="Pasang [EXAM'S] di iPhone / iPad">
          <ol className="space-y-2 text-sm text-slate-600 dark:text-slate-300 list-decimal pl-5">
            <li>Ketuk ikon <strong>Bagikan (Share)</strong> pada bilah Safari.</li>
            <li>Gulir ke bawah lalu pilih <strong>Tambahkan ke Layar Utama (Add to Home Screen)</strong>.</li>
            <li>Ketuk <strong>Tambah</strong> untuk menjalankan [EXAM'S] dalam mode layar penuh.</li>
          </ol>
          <button
            type="button"
            onClick={() => setShowIOSGuide(false)}
            className="mt-5 w-full rounded-xl bg-blue-600 text-white py-2.5 text-sm font-medium hover:bg-blue-700"
          >
            Mengerti
          </button>
        </Modal>
      </>
    );
  }

  return null;
};
