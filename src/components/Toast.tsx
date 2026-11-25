import React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useLMS } from '../context/LMSContext';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useLMS();
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2.5rem)] pointer-events-none">
      {toasts.map((toast) => {
        const isError = toast.tone === 'error';
        const isInfo = toast.tone === 'info';
        return (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto flex items-center justify-between gap-3 px-4 py-3 rounded-xl border shadow-lg text-xs font-medium ${
              isError
                ? 'bg-rose-50 border-rose-200 text-rose-900'
                : isInfo
                ? 'bg-white border-gray-200 text-gray-800'
                : 'bg-gray-900 border-gray-800 text-white'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {isError ? (
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              ) : isInfo ? (
                <Info className="w-4 h-4 text-indigo-600 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              )}
              <span className="truncate">{toast.message}</span>
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="opacity-70 hover:opacity-100 shrink-0"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
