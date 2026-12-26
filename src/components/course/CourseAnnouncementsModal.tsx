import React, { useEffect, useState } from 'react';
import { Megaphone, Plus, X } from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import { Announcement, Course } from '../../types/lms';
import { useT } from '../../i18n';
import { AnimatedAccordion, AnimatedModal } from '../motion';

interface CourseAnnouncementsModalProps {
  course: Course;
  announcements: Announcement[];
  open: boolean;
  startComposerOpen?: boolean;
  onClose: () => void;
}

export const CourseAnnouncementsModal: React.FC<CourseAnnouncementsModalProps> = ({
  course,
  announcements,
  open,
  startComposerOpen = false,
  onClose,
}) => {
  const { role, postAnnouncement } = useLMS();
  const t = useT();

  const [composerOpen, setComposerOpen] = useState(startComposerOpen);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');

  useEffect(() => {
    if (open) {
      setComposerOpen(startComposerOpen);
    }
  }, [open, startComposerOpen]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) return;
    postAnnouncement(course.id, title.trim(), body.trim());
    setTitle('');
    setBody('');
    setComposerOpen(false);
  };

  return (
    <AnimatedModal
      open={open}
      onBackdropClick={onClose}
      ariaLabel={t('courseOv.announcements')}
      scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
      panelClassName="bg-[var(--bg-surface)] rounded-[24px] border border-[var(--border-subtle)] shadow-2xl max-w-xl w-full max-h-[84vh] flex flex-col overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Megaphone className="w-4 h-4 text-[var(--brand-text)] shrink-0" />
          <h2 className="text-base font-bold text-[var(--text-ink)] tracking-tight truncate">
            {t('courseOv.announcements')}
          </h2>
          <span className="tabular-nums text-xs text-[var(--text-ink-3)]">
            {announcements.length}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {role === 'dosen' && (
            <button
              type="button"
              onClick={() => setComposerOpen((v) => !v)}
              aria-label={t('courseOv.postUpdate')}
              title={t('courseOv.postUpdate')}
              className="inline-flex h-8 min-w-8 items-center justify-center gap-1.5 px-2 sm:px-3 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t('courseOv.postUpdate')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="w-8 h-8 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)] flex items-center justify-center text-[var(--text-ink-3)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="p-5 overflow-y-auto space-y-4">
        <AnimatedAccordion open={composerOpen && role === 'dosen'}>
          <form
            onSubmit={handleSubmit}
            className="p-4 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-3"
          >
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('courseOv.annTitlePlaceholder')}
              className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-sm text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
            />
            <textarea
              required
              rows={3}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder={t('courseOv.annBodyPlaceholder')}
              className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-sm text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--text-ink-3)] hover:bg-[var(--bg-surface)]"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
              >
                {t('courseOv.publish')}
              </button>
            </div>
          </form>
        </AnimatedAccordion>

        {announcements.length === 0 ? (
          <p className="py-6 text-center text-xs text-[var(--text-ink-3)]">
            {t('courseOv.noAnnouncements')}
          </p>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {announcements.map((a) => (
              <article key={a.id} className="py-3.5 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold text-[var(--text-ink)]">{a.title}</h3>
                  <span className="text-xs tabular-nums text-[var(--text-ink-3)] shrink-0">
                    {a.postedAt}
                  </span>
                </div>
                <p className="text-xs text-[var(--text-ink-2)] mt-1 leading-relaxed">{a.body}</p>
              </article>
            ))}
          </div>
        )}
      </div>
    </AnimatedModal>
  );
};
