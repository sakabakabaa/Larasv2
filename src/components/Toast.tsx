import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, Info, X } from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { useMotionPreference } from '../context/MotionContext';
import { useT } from '../i18n';
import { CALM_EASE, CRISP_SPRING, MilestoneCheckBurst } from './motion';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useLMS();
  const { reducedMotion } = useMotionPreference();
  const t = useT();

  return (
    <div className="fixed bottom-24 lg:bottom-5 right-5 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2.5rem)] max-h-[calc(100vh-var(--impersonation-bar-h)-1.5rem)] pointer-events-none">
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const isError = toast.tone === 'error';
          const isInfo = toast.tone === 'info';
          return (
            <motion.div
              key={toast.id}
              layout={reducedMotion ? false : 'position'}
              role="status"
              initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, x: 18, scale: 0.97 }}
              transition={
                reducedMotion
                  ? { duration: 0.08 }
                  : { duration: 0.19, ease: CALM_EASE, layout: CRISP_SPRING }
              }
              className={`pointer-events-auto flex items-center justify-between gap-3 px-4 py-3 rounded-xl border shadow-lg text-xs font-medium ${
                isError
                  ? 'bg-[var(--semantic-danger-tint)] border-[var(--semantic-danger)]/35 text-[var(--semantic-danger)]'
                  : isInfo
                  ? 'bg-[var(--bg-surface)] border-[var(--border-strong)] text-[var(--text-ink)]'
                  : 'bg-[var(--bg-surface)] border-[var(--semantic-success)]/35 text-[var(--text-ink)]'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                {isError ? (
                  <AlertCircle className="w-4 h-4 text-[var(--semantic-danger)] shrink-0" />
                ) : isInfo ? (
                  <Info className="w-4 h-4 text-[var(--semantic-info)] shrink-0" />
                ) : (
                  <MilestoneCheckBurst size={18} />
                )}
                <span className="break-words">{toast.message}</span>
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                className="opacity-70 hover:opacity-100 shrink-0"
                aria-label={t('toast.dismiss')}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
};
