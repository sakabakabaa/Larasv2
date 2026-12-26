import React from 'react';
import { ChevronRight } from 'lucide-react';

export const TASK_BUTTON_PRIMARY =
  'inline-flex items-center justify-center min-h-9 px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap tabular-nums bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] transition-colors';
export const TASK_BUTTON_QUIET =
  'inline-flex items-center justify-center min-h-9 px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors';

const TILE = 'flex w-12 min-h-12 shrink-0 flex-col items-center justify-center rounded-lg';

/** Same size as a date tile, for tasks where a date is not the point. */
export const TaskTile: React.FC<{ tone: 'draft' | 'success' | 'neutral'; children: React.ReactNode }> = ({
  tone,
  children,
}) => (
  <div
    className={`${TILE} ${
      tone === 'draft'
        ? 'border-[1.5px] border-dashed border-[var(--border-strong)] text-[var(--text-ink-3)]'
        : tone === 'success'
          ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
          : 'bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]'
    }`}
  >
    {children}
  </div>
);

interface TaskRowProps {
  lead: React.ReactNode;
  title: string;
  meta: React.ReactNode[];
  progress?: React.ReactNode;
  action?: React.ReactNode;
  /** The "..." menu. On phones it sits in the corner so the title keeps its width. */
  menu?: React.ReactNode;
  onOpen: () => void;
}

/** One task. The whole row opens it; the title is the keyboard target. */
export const TaskRow: React.FC<TaskRowProps> = ({ lead, title, meta, progress, action, menu, onOpen }) => {
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  return (
    <li
      onClick={onOpen}
      className={`group relative flex gap-3 border-t border-[var(--border-subtle)] px-3 py-2.5 first:border-t-0 cursor-pointer hover:bg-[var(--bg-surface-2)]/60 transition-colors ${
        menu ? 'flex-wrap items-start sm:flex-nowrap sm:items-center' : 'items-center'
      }`}
    >
      {lead}
      <div className={`min-w-0 flex-1 ${menu ? 'basis-[calc(100%-3.75rem)] pr-9 sm:basis-0 sm:pr-0' : ''}`}>
        <h3>
          <button
            type="button"
            className="max-w-full cursor-pointer text-left text-sm font-semibold leading-snug text-[var(--text-ink)] line-clamp-2 group-hover:text-[var(--brand-text)]"
          >
            {title}
          </button>
        </h3>
        <p className="mt-0.5 text-xs tabular-nums text-[var(--text-ink-3)]">
          {meta.filter(Boolean).map((part, i) => (
            <React.Fragment key={i}>
              {i > 0 && <span aria-hidden="true"> · </span>}
              <span className="whitespace-nowrap">{part}</span>
            </React.Fragment>
          ))}
        </p>
        {progress}
      </div>
      {action && (
        <div className={`shrink-0 ${menu ? 'ml-[3.75rem] sm:ml-0' : ''}`} onClick={stop}>
          {action}
        </div>
      )}
      {menu && (
        <div className="absolute right-1.5 top-1.5 sm:static" onClick={stop}>
          {menu}
        </div>
      )}
      {!menu && !action && (
        <ChevronRight className="w-4 h-4 shrink-0 text-[var(--text-ink-3)]" aria-hidden="true" />
      )}
    </li>
  );
};
