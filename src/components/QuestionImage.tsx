import React, { useEffect, useState } from 'react';
import { ImageOff } from 'lucide-react';
import { dataService } from '../lib/dataService';

export const QuestionImage: React.FC<{
  src: string | null | undefined;
  alt: string;
  className?: string;
}> = ({ src, alt, className = 'max-h-60 rounded-xl border border-slate-200 dark:border-slate-700 object-contain' }) => {
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    if (!src) {
      setResolvedUrl(null);
      return;
    }

    dataService
      .resolveQuestionImageUrl(src)
      .then((url) => {
        if (active) setResolvedUrl(url);
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
    };
  }, [src]);

  if (!src) return null;

  if (failed) {
    return (
      <div className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs text-slate-500">
        <ImageOff className="w-4 h-4" />
        <span>Gambar soal tidak tersedia</span>
      </div>
    );
  }

  if (!resolvedUrl) {
    return <div className="h-32 w-48 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />;
  }

  return (
    <img
      src={resolvedUrl}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};
