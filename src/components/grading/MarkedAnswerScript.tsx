import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Edit3,
  MessageSquare,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useMotionPreference } from '../../context/MotionContext';
import { CALM_EASE } from '../motion';
import { ShowToStudentButton, StudentNotePreview } from './AiCommentHint';
import type { AnnotationSeverity } from '../../types/lms';
import { useT, type TKey } from '../../i18n';
import {
  ScriptMarkItem,
  buildMarkedSegments,
  countWords,
  formatCorrectionComment,
  parseCorrectionComment,
  sliceSegmentsByLines,
} from '../../shared/markedScript';

export interface MarkedAnswerScriptProps {
  text: string;
  marks: ScriptMarkItem[];
  activeMarkId: string | null;
  onSelectMark: (markId: string | null) => void;
  onAddAnnotation: (quote: string, comment: string, severity: AnnotationSeverity) => Promise<void>;
  onUpdateAnnotation: (
    annotationId: string,
    payload: { quote?: string; comment?: string; severity?: AnnotationSeverity }
  ) => Promise<void>;
  onDeleteAnnotation: (annotationId: string) => Promise<void>;
  onReviewAiFinding: (payload: {
    action: 'approve' | 'edit' | 'reject';
    findingId: string;
    editedComment?: string;
  }) => Promise<void>;
  /** Lets the lecturer decide whether the student sees an AI note. */
  onShowToStudent?: (mark: ScriptMarkItem, show: boolean) => void;
  onFocusFeedback?: () => void;
  onOpenManualNote?: () => void;
  reviewBusy?: boolean;
  label?: string;
  embedded?: boolean;
  readOnly?: boolean;
  hideSourceLabel?: boolean;
}

const SEVERITY_LABEL_KEY: Record<AnnotationSeverity, TKey> = {
  major: 'aiReview.severity.major',
  minor: 'aiReview.severity.minor',
  positive: 'aiReview.severity.positive',
};

function severityBadgeClasses(severity: AnnotationSeverity): string {
  if (severity === 'major') {
    return 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]';
  }
  if (severity === 'positive') {
    return 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]';
  }
  return 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]';
}

function markHighlightClasses(
  severity: AnnotationSeverity,
  isPending: boolean,
  isFocused: boolean
): string {
  const base =
    severity === 'major'
      ? 'bg-[var(--semantic-danger-tint)] text-[var(--text-ink)] border-b-2 border-[var(--semantic-danger)]'
      : severity === 'positive'
      ? 'bg-[var(--semantic-success-tint)] text-[var(--text-ink)] border-b-2 border-[var(--semantic-success)]'
      : 'bg-[var(--semantic-warning-tint)] text-[var(--text-ink)] border-b-2 border-[var(--semantic-warning)]';

  const style = isPending ? 'border-dashed' : 'border-solid';
  const ring = isFocused
    ? 'ring-2 ring-[var(--brand-action)]/45 rounded-[3px] px-0.5 -mx-0.5'
    : 'rounded-[2px] hover:brightness-95 dark:hover:brightness-110';

  return `${base} ${style} ${ring} cursor-pointer transition-all`;
}

export const MarkedAnswerScript: React.FC<MarkedAnswerScriptProps> = ({
  text,
  marks,
  activeMarkId,
  onSelectMark,
  onAddAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onReviewAiFinding,
  onShowToStudent,
  onFocusFeedback,
  onOpenManualNote,
  reviewBusy = false,
  label,
  embedded = false,
  readOnly = false,
  hideSourceLabel = false,
}) => {
  const t = useT();
  const { reducedMotion } = useMotionPreference();
  const scriptRef = useRef<HTMLDivElement | null>(null);
  const popupRef = useRef<HTMLDivElement | null>(null);
  const markPopoverRef = useRef<HTMLDivElement | null>(null);
  const correctionInputRef = useRef<HTMLInputElement | null>(null);

  const [selectionPopup, setSelectionPopup] = useState<{
    quote: string;
    left: number;
    top: number;
  } | null>(null);

  // Floating popover position anchored to the clicked <mark> element
  const [markPopoverPos, setMarkPopoverPos] = useState<{
    left: number;
    top: number;
    placement: 'below' | 'above';
  } | null>(null);

  const [pendingDraft, setPendingDraft] = useState<{
    quote: string;
    severity: AnnotationSeverity;
  } | null>(null);
  const [draftCorrection, setDraftCorrection] = useState('');
  const [draftComment, setDraftComment] = useState('');
  const [savingAnn, setSavingAnn] = useState(false);

  const [editingActive, setEditingActive] = useState(false);
  const [editCorrection, setEditCorrection] = useState('');
  const [editComment, setEditComment] = useState('');
  const [editSeverity, setEditSeverity] = useState<AnnotationSeverity>('minor');

  const markMap = useMemo(() => new Map(marks.map((m) => [m.id, m])), [marks]);
  const built = useMemo(() => buildMarkedSegments(text, marks), [text, marks]);
  const lines = useMemo(
    () => sliceSegmentsByLines(text, built.segments),
    [text, built.segments]
  );

  const navMarkIds = useMemo(() => {
    const ids: string[] = [];
    for (const seg of built.segments) {
      if (seg.markId && !ids.includes(seg.markId)) ids.push(seg.markId);
    }
    return ids;
  }, [built.segments]);

  const activeMark = activeMarkId ? markMap.get(activeMarkId) ?? null : null;
  const activeNavIndex = activeMark ? navMarkIds.indexOf(activeMark.id) : -1;
  const parsedActive = useMemo(
    () => (activeMark ? parseCorrectionComment(activeMark.comment) : null),
    [activeMark]
  );
  const isLegacyAiAnnotation = Boolean(
    activeMark && activeMark.source === 'ai' && activeMark.id.startsWith('ai-ann-')
  );

  useEffect(() => {
    setSelectionPopup(null);
    setPendingDraft(null);
    setDraftCorrection('');
    setDraftComment('');
    setEditingActive(false);
    setMarkPopoverPos(null);
  }, [text]);

  useEffect(() => {
    setEditingActive(false);
  }, [activeMarkId]);

  // Anchor the floating inline correction popover to the active <mark> element
  useEffect(() => {
    if (!activeMarkId || !scriptRef.current) {
      setMarkPopoverPos(null);
      return;
    }

    const positionPopover = () => {
      const markEl = scriptRef.current?.querySelector<HTMLElement>(
        `mark[data-mark-id="${CSS.escape(activeMarkId)}"]`
      );
      if (!markEl) {
        setMarkPopoverPos(null);
        return;
      }
      const rect = markEl.getBoundingClientRect();
      const popWidth = Math.min(340, window.innerWidth - 24);
      const left = Math.max(
        12,
        Math.min(rect.left + rect.width / 2 - popWidth / 2, window.innerWidth - popWidth - 12)
      );
      const spaceBelow = window.innerHeight - rect.bottom;
      const placement = spaceBelow >= 190 ? 'below' : 'above';
      const top =
        placement === 'below' ? rect.bottom + 8 : Math.max(12, rect.top - 8);
      setMarkPopoverPos({ left, top, placement });
    };

    positionPopover();
    const onResizeOrScroll = () => positionPopover();
    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);
    return () => {
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
    };
  }, [activeMarkId, marks]);

  // Close mark popover on outside click or Escape
  useEffect(() => {
    if (!activeMarkId) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (markPopoverRef.current?.contains(target)) return;
      if (target?.closest('mark[data-mark-id]')) return;
      onSelectMark(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onSelectMark(null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [activeMarkId, onSelectMark]);

  useEffect(() => {
    if (pendingDraft) {
      window.setTimeout(() => correctionInputRef.current?.focus(), 20);
    }
  }, [pendingDraft]);

  useEffect(() => {
    if (!text || readOnly) {
      setSelectionPopup(null);
      return;
    }

    const captureSelection = () => {
      if (pendingDraft) return;
      if (popupRef.current?.contains(document.activeElement)) return;
      const root = scriptRef.current;
      const sel = window.getSelection();
      if (!root || !sel || !sel.rangeCount || sel.isCollapsed) {
        setSelectionPopup(null);
        return;
      }
      const range = sel.getRangeAt(0);
      if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) {
        setSelectionPopup(null);
        return;
      }
      const selected = sel.toString().trim();
      if (!selected || selected.length < 2 || selected.length > 300) {
        setSelectionPopup(null);
        return;
      }
      if (!text.includes(selected) && !text.toLowerCase().includes(selected.toLowerCase())) {
        setSelectionPopup(null);
        return;
      }
      const rect = range.getBoundingClientRect();
      const toolbarWidth = Math.min(310, window.innerWidth - 24);
      const left = Math.max(
        12,
        Math.min(
          rect.left + rect.width / 2 - toolbarWidth / 2,
          window.innerWidth - toolbarWidth - 12
        )
      );
      const top =
        rect.top > 64 ? rect.top - 46 : Math.min(rect.bottom + 8, window.innerHeight - 56);

      setSelectionPopup({ quote: selected, left, top });
    };

    const onPointerUp = (e: Event) => {
      if (popupRef.current?.contains(e.target as Node)) return;
      window.setTimeout(captureSelection, 0);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectionPopup(null);
        return;
      }
      if (!popupRef.current?.contains(e.target as Node)) {
        window.setTimeout(captureSelection, 0);
      }
    };
    const onDismiss = () => setSelectionPopup(null);

    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('keyup', onKeyUp);
    window.addEventListener('resize', onDismiss);
    return () => {
      document.removeEventListener('pointerup', onPointerUp);
      document.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('resize', onDismiss);
    };
  }, [text, pendingDraft, readOnly]);

  const startMarkFromSelection = (severity: AnnotationSeverity) => {
    if (!selectionPopup) return;
    setPendingDraft({ quote: selectionPopup.quote, severity });
    setDraftCorrection('');
    setDraftComment('');
    setSelectionPopup(null);
    onSelectMark(null);
    window.getSelection()?.removeAllRanges();
  };

  const handleCommitNewMark = async (e: React.FormEvent) => {
    e.preventDefault();
    const formatted = formatCorrectionComment(draftCorrection, draftComment);
    if (!pendingDraft || !formatted || savingAnn) return;
    setSavingAnn(true);
    try {
      await onAddAnnotation(pendingDraft.quote, formatted, pendingDraft.severity);
      setPendingDraft(null);
      setDraftCorrection('');
      setDraftComment('');
    } finally {
      setSavingAnn(false);
    }
  };

  const handleCommitActiveEdit = async () => {
    const formatted = formatCorrectionComment(editCorrection, editComment);
    if (!activeMark || !formatted) return;
    if (activeMark.source === 'lecturer') {
      await onUpdateAnnotation(activeMark.id, {
        comment: formatted,
        severity: editSeverity,
      });
    } else if (!isLegacyAiAnnotation) {
      await onReviewAiFinding({
        action: 'edit',
        findingId: activeMark.id,
        editedComment: formatted,
      });
    }
    setEditingActive(false);
  };

  const wordCount = useMemo(() => countWords(text), [text]);
  const anchoredMarks = useMemo(
    () => marks.filter((m) => built.anchoredMarkIds.has(m.id)),
    [marks, built.anchoredMarkIds]
  );
  const majorCount = anchoredMarks.filter((m) => m.severity === 'major').length;
  const minorCount = anchoredMarks.filter((m) => m.severity === 'minor').length;
  const positiveCount = anchoredMarks.filter((m) => m.severity === 'positive').length;

  return (
    <div
      className={
        embedded
          ? 'overflow-hidden'
          : 'rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden'
      }
    >
      {/* Inline Language Correction Composer (opens when lecturer highlights a phrase) */}
      {!readOnly && pendingDraft && (
        <form
          onSubmit={(e) => void handleCommitNewMark(e)}
          className="px-5 py-3.5 bg-[var(--brand-tint-soft)] border-b border-[var(--brand-action)]/20 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[11.5px] text-[var(--brand-text)] truncate">
              &ldquo;{pendingDraft.quote}&rdquo;
            </span>
            <div className="flex items-center gap-1 shrink-0">
              {(['minor', 'major', 'positive'] as AnnotationSeverity[]).map((sev) => (
                <button
                  key={sev}
                  type="button"
                  onClick={() => setPendingDraft({ ...pendingDraft, severity: sev })}
                  className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold transition-colors ${
                    pendingDraft.severity === sev
                      ? severityBadgeClasses(sev)
                      : 'text-[var(--text-ink-3)] hover:bg-[var(--bg-surface)]'
                  }`}
                >
                  {t(SEVERITY_LABEL_KEY[sev])}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <input
              ref={correctionInputRef}
              value={draftCorrection}
              onChange={(e) => setDraftCorrection(e.target.value)}
              placeholder={t('markedScript.correctionPlaceholder')}
              aria-label={t('markedScript.correctionAria')}
              lang="de"
              className="sm:col-span-5 px-3 py-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/30"
            />
            <input
              value={draftComment}
              onChange={(e) => setDraftComment(e.target.value)}
              placeholder={t('markedScript.explanationPlaceholder')}
              aria-label={t('markedScript.explanationAria')}
              className="sm:col-span-7 px-3 py-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/30"
            />
          </div>

          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => {
                setPendingDraft(null);
                setDraftCorrection('');
                setDraftComment('');
              }}
              className="px-2.5 py-1 rounded-lg text-xs text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={savingAnn || (!draftCorrection.trim() && !draftComment.trim())}
              className="px-3 py-1 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-45"
            >
              {savingAnn ? '...' : t('markedScript.saveCorrection')}
            </button>
          </div>
        </form>
      )}

      {/* Calm, Airy Reading Body */}
      <div
        ref={scriptRef}
        aria-label={label ?? t('markedScript.label')}
        lang="de"
        className="py-5 px-3 sm:px-5 text-[14.5px] leading-[1.85] text-[var(--text-ink)] select-text"
      >
        {lines.map((line) => (
          <div
            key={line.lineNumber}
            className="grid grid-cols-[2rem_minmax(0,1fr)] gap-3 px-1 rounded-md hover:bg-[var(--bg-surface-2)]/35 transition-colors"
          >
            <span
              aria-hidden="true"
              className="text-right font-mono text-[11px] leading-[1.85] text-[var(--text-ink-3)]/50 select-none tabular-nums pt-[3px]"
            >
              {line.lineNumber}
            </span>
            <div className="min-w-0 whitespace-pre-wrap break-words">
              {line.segments.length === 0 ? (
                <span>&nbsp;</span>
              ) : (
                line.segments.map((seg, idx) => {
                  if (!seg.markId || !seg.severity) {
                    return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
                  }
                  const isPending = seg.source === 'ai' && seg.status === 'pending';
                  const isFocused = seg.markId === activeMarkId;
                  const item = markMap.get(seg.markId);
                  return (
                    <mark
                      key={idx}
                      data-mark-id={seg.markId}
                      tabIndex={0}
                      title={item ? `${t(SEVERITY_LABEL_KEY[seg.severity])}: ${item.comment}` : undefined}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectMark(isFocused ? null : seg.markId!);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectMark(isFocused ? null : seg.markId!);
                        }
                      }}
                      className={markHighlightClasses(seg.severity, isPending, isFocused)}
                    >
                      {seg.text}
                    </mark>
                  );
                })
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Quiet Minimal Footer Strip */}
      <div className="px-5 py-2.5 border-t border-[var(--border-subtle)]/70 flex items-center justify-between gap-2 text-[11px] text-[var(--text-ink-3)] tabular-nums">
        <div className="flex items-center gap-3">
          <span className="font-mono">{t('markedScript.words', { count: wordCount })}</span>
          {anchoredMarks.length > 0 && (
            <div className="flex items-center gap-2.5">
              {majorCount > 0 && (
                <span className="inline-flex items-center gap-1 text-[var(--semantic-danger)] font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--semantic-danger)]" />
                  {t('markedScript.major', { count: majorCount })}
                </span>
              )}
              {minorCount > 0 && (
                <span className="inline-flex items-center gap-1 text-[var(--semantic-warning)] font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--semantic-warning)]" />
                  {t('markedScript.minor', { count: minorCount })}
                </span>
              )}
              {positiveCount > 0 && (
                <span className="inline-flex items-center gap-1 text-[var(--semantic-success)] font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--semantic-success)]" />
                  {t('markedScript.positive', { count: positiveCount })}
                </span>
              )}
            </div>
          )}
        </div>

        {!readOnly && (
          <div className="flex items-center gap-2">
            <span className="hidden sm:inline text-[var(--text-ink-3)]/75">
              {t('markedScript.hint')}
            </span>
            {onOpenManualNote && (
              <button
                type="button"
                onClick={onOpenManualNote}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] transition-colors"
              >
                <Plus className="w-3 h-3" />
                {t('markedScript.correction')}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Anchored Floating Inline Correction Popover (Original Laras Parity) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {activeMark && markPopoverPos && (
              <div
                key={activeMark.id}
                style={{
                  left: markPopoverPos.left,
                  top: markPopoverPos.top,
                  transform: markPopoverPos.placement === 'above' ? 'translateY(-100%)' : undefined,
                }}
                className="fixed z-50"
              >
                <motion.div
                  ref={markPopoverRef}
                  role="dialog"
                  aria-label={t('markedScript.popoverAria')}
                  initial={{
                    opacity: 0,
                    scale: reducedMotion ? 1 : 0.96,
                    y: reducedMotion ? 0 : markPopoverPos.placement === 'above' ? 5 : -5,
                  }}
                  animate={{
                    opacity: 1,
                    scale: 1,
                    y: 0,
                    transition: reducedMotion
                      ? { duration: 0.08 }
                      : { duration: 0.15, ease: CALM_EASE },
                  }}
                  exit={{
                    opacity: 0,
                    scale: reducedMotion ? 1 : 0.97,
                    y: reducedMotion ? 0 : markPopoverPos.placement === 'above' ? 3 : -3,
                    transition: reducedMotion
                      ? { duration: 0.08 }
                      : { duration: 0.11, ease: CALM_EASE },
                  }}
                  style={{
                    transformOrigin: markPopoverPos.placement === 'above' ? 'bottom center' : 'top center',
                  }}
                  className="w-[340px] max-w-[calc(100vw-24px)] rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-2xl p-3.5 space-y-2.5 text-xs"
                >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${severityBadgeClasses(
                    activeMark.severity
                  )}`}
                >
                  {t(SEVERITY_LABEL_KEY[activeMark.severity])}
                </span>
                {!hideSourceLabel && (
                  <span className="text-[11px] font-medium text-[var(--text-ink-3)]">
                    {activeMark.source === 'ai' || activeMark.authoredByAi
                      ? t('markedScript.source.ai')
                      : t('markedScript.source.lecturer')}
                  </span>
                )}
                {!hideSourceLabel && activeMark.source === 'ai' && (
                  <span
                    className={`text-[10px] font-medium ${
                      activeMark.status === 'approved'
                        ? 'text-[var(--semantic-success)]'
                        : 'text-[var(--semantic-warning)]'
                    }`}
                  >
                    · {activeMark.status === 'approved' ? t('aiReview.status.approved') : t('aiReview.status.pending')}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {navMarkIds.length > 1 && activeNavIndex >= 0 && (
                  <div className="inline-flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] overflow-hidden">
                    <button
                      type="button"
                      disabled={activeNavIndex <= 0}
                      onClick={() => onSelectMark(navMarkIds[activeNavIndex - 1])}
                      aria-label={t('markedScript.prevMark')}
                      className="p-1 text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)] disabled:opacity-30"
                    >
                      <ChevronLeft className="w-3 h-3" />
                    </button>
                    <span className="px-1.5 text-[10px] font-mono tabular-nums text-[var(--text-ink-3)]">
                      {activeNavIndex + 1}/{navMarkIds.length}
                    </span>
                    <button
                      type="button"
                      disabled={activeNavIndex >= navMarkIds.length - 1}
                      onClick={() => onSelectMark(navMarkIds[activeNavIndex + 1])}
                      aria-label={t('markedScript.nextMark')}
                      className="p-1 text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)] disabled:opacity-30"
                    >
                      <ChevronRight className="w-3 h-3" />
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => onSelectMark(null)}
                  aria-label={t('markedScript.closePopover')}
                  className="p-1 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {!readOnly && editingActive ? (
              <div className="space-y-2">
                {activeMark.source === 'lecturer' && (
                  <div className="flex items-center gap-1">
                    {(['minor', 'major', 'positive'] as AnnotationSeverity[]).map((sev) => (
                      <button
                        key={sev}
                        type="button"
                        onClick={() => setEditSeverity(sev)}
                        className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold ${
                          editSeverity === sev
                            ? severityBadgeClasses(sev)
                            : 'bg-[var(--bg-surface-2)] text-[var(--text-ink-3)]'
                        }`}
                      >
                        {t(SEVERITY_LABEL_KEY[sev])}
                      </button>
                    ))}
                  </div>
                )}
                <input
                  value={editCorrection}
                  onChange={(e) => setEditCorrection(e.target.value)}
                  placeholder={t('markedScript.correctionOptional')}
                  lang="de"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-2)]/50 text-xs text-[var(--text-ink)]"
                />
                <textarea
                  rows={2}
                  value={editComment}
                  onChange={(e) => setEditComment(e.target.value)}
                  placeholder={t('markedScript.explanation')}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-2)]/50 text-xs text-[var(--text-ink)]"
                />
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEditingActive(false)}
                    className="px-2.5 py-1 rounded-lg text-[11px] text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="button"
                    disabled={reviewBusy || (!editCorrection.trim() && !editComment.trim())}
                    onClick={() => void handleCommitActiveEdit()}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[var(--brand-action)] text-white disabled:opacity-45"
                  >
                    {t('common.save')}
                  </button>
                </div>
              </div>
            ) : (
              <>
                {parsedActive?.correction && (
                  <div className="px-2.5 py-2 rounded-xl bg-[var(--semantic-success-tint)]/75 border border-[var(--semantic-success)]/25 flex items-center gap-2 text-[11.5px]">
                    <span className="line-through text-[var(--text-ink-3)] truncate max-w-[110px]">
                      {activeMark.quote}
                    </span>
                    <ArrowRight className="w-3 h-3 text-[var(--semantic-success)] shrink-0" />
                    <span
                      lang="de"
                      className="font-semibold text-[var(--semantic-success)] break-words"
                    >
                      {parsedActive.correction}
                    </span>
                  </div>
                )}

                {parsedActive?.explanation && (
                  <p className="text-[12px] text-[var(--text-ink-2)] leading-relaxed">
                    {parsedActive.explanation}
                  </p>
                )}

                {!readOnly && (activeMark.source === 'ai' || activeMark.authoredByAi) && (
                  <StudentNotePreview text={activeMark.studentText} />
                )}

                {!readOnly && (
                  <div className="flex items-center justify-end gap-1 pt-1 border-t border-[var(--border-subtle)]/70">
                    {onShowToStudent &&
                      !isLegacyAiAnnotation &&
                      (activeMark.source === 'ai' || activeMark.authoredByAi) && (
                        <ShowToStudentButton
                          shown={typeof activeMark.studentText === 'string'}
                          disabled={reviewBusy}
                          onToggle={(show) => onShowToStudent(activeMark, show)}
                        />
                      )}
                    {!onShowToStudent &&
                      activeMark.source === 'ai' &&
                      !isLegacyAiAnnotation &&
                      activeMark.status !== 'approved' && (
                        <button
                          type="button"
                          disabled={reviewBusy}
                          onClick={() =>
                            void onReviewAiFinding({ action: 'approve', findingId: activeMark.id })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] hover:brightness-95 disabled:opacity-45"
                        >
                          <Check className="w-3 h-3" />
                          {t('gradingInspector.approveAll')}
                        </button>
                      )}

                    {(!isLegacyAiAnnotation || activeMark.source === 'lecturer') && (
                      <button
                        type="button"
                        disabled={reviewBusy}
                        onClick={() => {
                          setEditCorrection(parsedActive?.correction ?? '');
                          setEditComment(parsedActive?.explanation ?? activeMark.comment);
                          setEditSeverity(activeMark.severity);
                          setEditingActive(true);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
                      >
                        <Edit3 className="w-3 h-3" />
                        {t('markedScript.edit')}
                      </button>
                    )}

                    {activeMark.source === 'ai' && !isLegacyAiAnnotation ? (
                      <button
                        type="button"
                        disabled={reviewBusy}
                        onClick={() => {
                          void onReviewAiFinding({ action: 'reject', findingId: activeMark.id });
                          onSelectMark(null);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)] disabled:opacity-45"
                      >
                        <X className="w-3 h-3" />
                        {t('markedScript.reject')}
                      </button>
                    ) : activeMark.source === 'lecturer' ? (
                      <button
                        type="button"
                        onClick={() => {
                          void onDeleteAnnotation(activeMark.id);
                          onSelectMark(null);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)]"
                      >
                        <Trash2 className="w-3 h-3" />
                        {t('markedScript.delete')}
                      </button>
                    ) : null}
                  </div>
                )}
              </>
            )}
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {/* Floating Selection Toolbar Portal */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {!readOnly && selectionPopup && (
              <motion.div
                key="marked-script-selection-toolbar"
                ref={popupRef}
                role="toolbar"
                aria-label={t('markedScript.toolbarAria')}
                initial={{
                  opacity: 0,
                  scale: reducedMotion ? 1 : 0.95,
                  y: reducedMotion ? 0 : 4,
                }}
                animate={{
                  opacity: 1,
                  scale: 1,
                  y: 0,
                  transition: reducedMotion
                    ? { duration: 0.08 }
                    : { duration: 0.14, ease: CALM_EASE },
                }}
                exit={{
                  opacity: 0,
                  scale: reducedMotion ? 1 : 0.96,
                  y: reducedMotion ? 0 : 2,
                  transition: reducedMotion
                    ? { duration: 0.08 }
                    : { duration: 0.1, ease: CALM_EASE },
                }}
                style={{
                  left: selectionPopup.left,
                  top: selectionPopup.top,
                  transformOrigin: 'bottom center',
                }}
                className="fixed z-50 inline-flex items-center gap-1 px-1.5 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-xl text-[11.5px]"
              >
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => startMarkFromSelection('minor')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-medium text-[var(--text-ink)] hover:bg-[var(--semantic-warning-tint)] transition-colors"
            >
              <span className="w-2 h-2 rounded-full bg-[var(--semantic-warning)]" />
              {t('aiReview.severity.minor')}
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => startMarkFromSelection('major')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-medium text-[var(--text-ink)] hover:bg-[var(--semantic-danger-tint)] transition-colors"
            >
              <span className="w-2 h-2 rounded-full bg-[var(--semantic-danger)]" />
              {t('aiReview.severity.major')}
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => startMarkFromSelection('positive')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-medium text-[var(--text-ink)] hover:bg-[var(--semantic-success-tint)] transition-colors"
            >
              <span className="w-2 h-2 rounded-full bg-[var(--semantic-success)]" />
              {t('aiReview.severity.positive')}
            </button>
            {onFocusFeedback && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setSelectionPopup(null);
                  onFocusFeedback();
                }}
                className="p-1.5 rounded-full text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)]"
                title={t('markedScript.feedbackTitle')}
              >
                <MessageSquare className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setSelectionPopup(null)}
              aria-label={t('common.close')}
              className="p-1 rounded-full text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-2)]"
            >
              <X className="w-3 h-3" />
            </button>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
};
