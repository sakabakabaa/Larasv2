import React, { useEffect, useRef, useState } from 'react';
import { Ellipsis, EyeOff, LayoutGrid, MoreVertical, Play, Sparkles, Trash2 } from 'lucide-react';
import type { Assignment } from '../../types/lms';
import { useLMS } from '../../context/LMSContext';
import { useT } from '../../i18n';
import {
  checkAssignmentPublishIssues,
  deriveAssignmentBriefFromElements,
} from '../../shared/assignmentBuilder';
import { AnimatedPortalPopover } from '../motion';
import { ConfirmDialog } from '../states';

export interface AssignmentActionsMenuProps {
  assignment: Assignment;
  submissionCount: number;
  variant?: 'header' | 'row';
  onDeleted?: () => void;
  /** Optional Visual Builder action; shown inside overflow on mobile (`sm:hidden`) when provided. */
  onOpenBuilder?: () => void;
  /** Optional AI Batch Pre-Grade action; shown inside overflow when provided. */
  onPreGradeWithAi?: () => void;
  /** More actions of the page, listed first. */
  extraItems?: Array<{
    icon: React.ComponentType<{ className?: string }>;
    label: string;
    onSelect: () => void;
  }>;
}

export const AssignmentActionsMenu: React.FC<AssignmentActionsMenuProps> = ({
  assignment,
  submissionCount,
  variant = 'row',
  onDeleted,
  onOpenBuilder,
  onPreGradeWithAi,
  extraItems = [],
}) => {
  const { updateAssignmentElements, deleteAssignment, navigate, pushToast } = useLMS();
  const t = useT();

  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const [confirmUnpublishOpen, setConfirmUnpublishOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const hasSubmissions = submissionCount > 0;

  const openMenu = () => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const menuWidth = 244;
    const tallItems = (onOpenBuilder ? 1 : 0) + (onPreGradeWithAi ? 1 : 0);
    const estimatedHeight = 148 + tallItems * 54 + extraItems.length * 36;
    const left = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
    const openUp = rect.bottom + estimatedHeight > window.innerHeight && rect.top > estimatedHeight;
    const top = openUp
      ? Math.max(8, rect.top - estimatedHeight - 6)
      : Math.min(rect.bottom + 6, window.innerHeight - estimatedHeight - 8);
    setCoords({ top, left });
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (buttonRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    const handleScrollOrResize = () => setOpen(false);

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [open]);

  const handlePublish = async () => {
    setOpen(false);
    if (busy) return;
    const report = checkAssignmentPublishIssues({
      title: assignment.title,
      points: assignment.points,
      elements: assignment.elements ?? [],
      activities: assignment.activities ?? null,
      rubric: assignment.rubric,
    });
    if (report.mustFix.length > 0) {
      pushToast(t('builder.toast.mustFixBeforePublish'), 'error');
      navigate({
        view: 'builder',
        courseId: assignment.courseId,
        targetType: 'assignment',
        targetId: assignment.id,
      });
      return;
    }

    setBusy(true);
    try {
      const res = await updateAssignmentElements(
        assignment.id,
        assignment.elements ?? [],
        {
          brief: deriveAssignmentBriefFromElements(
            assignment.brief,
            assignment.elements ?? []
          ),
          activities: assignment.activities ?? null,
          published: true,
          saveVersionLabel: 'Published',
        }
      );
      if (res.ok) {
        pushToast(t('builder.assignment.toastPublished'), 'success');
      } else {
        pushToast(res.error.message || t('common.error'), 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleUnpublish = async () => {
    if (busy || hasSubmissions) return;
    setBusy(true);
    try {
      const res = await updateAssignmentElements(
        assignment.id,
        assignment.elements ?? [],
        {
          activities: assignment.activities ?? null,
          published: false,
        }
      );
      if (res.ok) {
        setConfirmUnpublishOpen(false);
        pushToast(t('builder.assignment.toastUnpublished'), 'info');
      } else {
        pushToast(res.error.message || t('common.error'), 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (busy || hasSubmissions) return;
    setBusy(true);
    try {
      const ok = await deleteAssignment(assignment.id);
      if (ok) {
        setConfirmDeleteOpen(false);
        onDeleted?.();
      }
    } finally {
      setBusy(false);
    }
  };

  const triggerClass =
    variant === 'header'
      ? 'inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]/40 shrink-0 disabled:opacity-50'
      : 'inline-flex items-center justify-center min-w-[36px] min-h-[36px] sm:min-w-8 sm:min-h-8 w-8 h-8 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]/40 shrink-0 disabled:opacity-50';

  return (
    <div className="inline-flex items-center" onClick={(e) => e.stopPropagation()}>
      <button
        ref={buttonRef}
        type="button"
        disabled={busy}
        aria-label={t('assignmentActions.menuAria', { title: assignment.title })}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          if (open) setOpen(false);
          else openMenu();
        }}
        className={triggerClass}
      >
        {variant === 'row' ? (
          <Ellipsis className="w-4 h-4" aria-hidden="true" />
        ) : (
          <MoreVertical className="w-4 h-4" aria-hidden="true" />
        )}
      </button>

      <AnimatedPortalPopover
        open={open && Boolean(coords)}
        placement="bottom-right"
        role="menu"
        panelRef={menuRef}
        style={coords ? { top: coords.top, left: coords.left } : undefined}
        onClick={(e) => e.stopPropagation()}
        className="fixed z-50 w-[244px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 shadow-xl"
      >
            {extraItems.map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                disabled={busy}
                onClick={() => {
                  setOpen(false);
                  item.onSelect();
                }}
                className="w-full flex items-center gap-2.5 px-2.5 min-h-9 rounded-lg text-left text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors disabled:opacity-45"
              >
                <item.icon className="w-4 h-4 shrink-0 text-[var(--text-ink-2)]" />
                {item.label}
              </button>
            ))}
            {extraItems.length > 0 && <div className="my-1 border-t border-[var(--border-subtle)]" />}

            {onOpenBuilder && (
              <button
                type="button"
                role="menuitem"
                disabled={busy}
                onClick={() => {
                  setOpen(false);
                  onOpenBuilder();
                }}
                className="sm:hidden w-full flex items-start gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-45"
              >
                <LayoutGrid className="w-4 h-4 text-[var(--brand-text)] shrink-0 mt-0.5" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block text-xs font-semibold leading-tight">
                    {t('assignmentDetail.visualBuilder')}
                  </span>
                  <span className="block text-[11px] text-[var(--text-ink-3)] mt-0.5 leading-snug">
                    {t('assignmentActions.builderSub')}
                  </span>
                </span>
              </button>
            )}

            {onPreGradeWithAi && (
              <button
                type="button"
                role="menuitem"
                disabled={busy}
                onClick={() => {
                  setOpen(false);
                  onPreGradeWithAi();
                }}
                className="w-full flex items-start gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-45"
              >
                <Sparkles className="w-4 h-4 text-[var(--brand-action)] shrink-0 mt-0.5" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block text-xs font-semibold leading-tight">
                    {t('batchPreGrade.action')}
                  </span>
                  <span className="block text-[11px] text-[var(--text-ink-3)] mt-0.5 leading-snug">
                    {t('assignmentActions.preGradeSub')}
                  </span>
                </span>
              </button>
            )}

            {(onOpenBuilder || onPreGradeWithAi) && (
              <div
                className={`my-1 border-t border-[var(--border-subtle)] ${
                  onOpenBuilder && !onPreGradeWithAi ? 'sm:hidden' : ''
                }`}
              />
            )}

            {assignment.published ? (
              <button
                type="button"
                role="menuitem"
                disabled={hasSubmissions || busy}
                title={
                  hasSubmissions
                    ? t('builder.assignment.cannotUnpublishHint', { count: submissionCount })
                    : undefined
                }
                onClick={() => {
                  setOpen(false);
                  setConfirmUnpublishOpen(true);
                }}
                className="w-full flex items-start gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-transparent"
              >
                <EyeOff className="w-4 h-4 text-[var(--text-ink-2)] shrink-0 mt-0.5" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block text-xs font-semibold leading-tight">
                    {t('assignmentActions.unpublish')}
                  </span>
                  <span className="block text-[11px] text-[var(--text-ink-3)] mt-0.5 leading-snug">
                    {hasSubmissions
                      ? t('builder.assignment.cannotUnpublishHint', { count: submissionCount })
                      : t('assignmentActions.unpublishSub')}
                  </span>
                </span>
              </button>
            ) : (
              <button
                type="button"
                role="menuitem"
                disabled={busy}
                onClick={() => void handlePublish()}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors text-left disabled:opacity-45"
              >
                <Play className="w-4 h-4 text-[var(--brand-action)] shrink-0" aria-hidden="true" />
                <span>{t('assignmentActions.publish')}</span>
              </button>
            )}

            <div className="my-1 border-t border-[var(--border-subtle)]" />

            <button
              type="button"
              role="menuitem"
              disabled={hasSubmissions || busy}
              title={
                hasSubmissions
                  ? t('assignmentActions.cannotDeleteHint', { count: submissionCount })
                  : undefined
              }
              onClick={() => {
                setOpen(false);
                setConfirmDeleteOpen(true);
              }}
              className={`w-full flex items-start gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-transparent ${
                hasSubmissions
                  ? 'text-[var(--text-ink-3)]'
                  : 'text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)]'
              }`}
            >
              <Trash2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-xs font-semibold leading-tight">
                  {t('assignmentActions.delete')}
                </span>
                {hasSubmissions && (
                  <span className="block text-[11px] text-[var(--text-ink-3)] mt-0.5 leading-snug">
                    {t('assignmentActions.cannotDeleteHint', { count: submissionCount })}
                  </span>
                )}
              </span>
            </button>
      </AnimatedPortalPopover>

      <ConfirmDialog
        open={confirmUnpublishOpen}
        destructive={false}
        busy={busy}
        title={t('builder.assignment.unpublishConfirmTitle')}
        itemName={assignment.title}
        description={t('builder.assignment.unpublishConfirmDesc')}
        confirmLabel={t('assignmentActions.unpublish')}
        onCancel={() => setConfirmUnpublishOpen(false)}
        onConfirm={handleUnpublish}
      />

      <ConfirmDialog
        open={confirmDeleteOpen}
        destructive
        busy={busy}
        title={
          assignment.published
            ? t('assignmentActions.deleteConfirmTitle')
            : t('builder.assignment.discardConfirmTitle')
        }
        itemName={assignment.title}
        description={
          assignment.published
            ? t('assignmentActions.deleteConfirmDesc')
            : t('builder.assignment.discardConfirmDesc')
        }
        confirmLabel={t('assignmentActions.delete')}
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={handleDelete}
      />
    </div>
  );
};
