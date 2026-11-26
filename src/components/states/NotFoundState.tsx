import React from 'react';
import { SearchX } from 'lucide-react';

export interface NotFoundStateProps {
  title?: string;
  description?: string;
  actionLabel?: string;
  onBack?: () => void;
  className?: string;
}

export const NotFoundState: React.FC<NotFoundStateProps> = ({
  title = 'Halaman atau data tidak ditemukan',
  description = 'Konten yang Anda buka mungkin telah dihapus, dipindahkan, atau tautannya sudah kedaluwarsa.',
  actionLabel = 'Kembali ke Beranda',
  onBack,
  className = '',
}) => {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`bento-card p-6 sm:p-8 flex flex-col items-center text-center border border-[var(--border-subtle)] bg-[var(--bg-surface)] ${className}`}
    >
      <div className="w-12 h-12 rounded-2xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-ink-2)] flex items-center justify-center mb-3.5">
        <SearchX className="w-6 h-6" aria-hidden="true" />
      </div>
      <h2 className="text-base sm:text-lg font-semibold text-[var(--text-ink)]">
        {title}
      </h2>
      <p className="mt-1.5 text-xs sm:text-sm text-[var(--text-ink-2)] max-w-md leading-relaxed">
        {description}
      </p>
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="mt-4 btn-brand px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
};
