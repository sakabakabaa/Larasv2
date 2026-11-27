import React, { useState } from 'react';
import { CheckCircle2, MessageCircle, Plus, Send } from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { Course } from '../types/lms';
import { ForbiddenState } from './states';
import { useT } from '../i18n';

export const CourseQATab: React.FC<{ course: Course }> = ({ course }) => {
  const { role, qaPosts, addQuestion, addReply, toggleVerifyReply, navigate } = useLMS();
  const t = useT();
  const posts = qaPosts.filter((p) => p.courseId === course.id);

  const [askOpen, setAskOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  if (role === 'admin') {
    return <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />;
  }

  const handleAsk = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) return;
    addQuestion(course.id, title, body);
    setAskOpen(false);
    setTitle('');
    setBody('');
  };

  const handleReply = (postId: string, e: React.FormEvent) => {
    e.preventDefault();
    const text = (replyDrafts[postId] ?? '').trim();
    if (!text) return;
    addReply(postId, text);
    setReplyDrafts((prev) => ({ ...prev, [postId]: '' }));
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-ink)]">{t('courseQa.title')}</h2>
          <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
            {t('courseQa.intro')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setAskOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          {t('courseQa.ask')}
        </button>
      </div>

      {askOpen && (
        <form onSubmit={handleAsk} className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-3">
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('courseQa.summaryPlaceholder')}
            className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] text-sm"
          />
          <textarea
            required
            rows={3}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={t('courseQa.bodyPlaceholder')}
            className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] text-sm"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setAskOpen(false)}
              className="px-3.5 py-1.5 rounded-lg text-xs text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
            >
              {t('courseQa.post')}
            </button>
          </div>
        </form>
      )}

      {posts.length === 0 ? (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-10 text-center">
          <MessageCircle className="w-7 h-7 text-[var(--text-ink-3)] mx-auto" />
          <p className="text-sm font-medium text-[var(--text-ink)] mt-2">{t('courseQa.empty')}</p>
          <button
            type="button"
            onClick={() => setAskOpen(true)}
            className="mt-3 px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white"
          >
            {t('courseQa.askFirst')}
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {posts.map((post) => (
            <article key={post.id} className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[var(--text-ink)]">{post.title}</h3>
                  <span className="text-xs text-[var(--text-ink-3)] shrink-0">{post.postedAt}</span>
                </div>
                <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                  {t('courseQa.askedBy', { name: post.authorName })}
                </p>
                <p className="text-sm text-[var(--text-ink-2)] mt-2 leading-relaxed">{post.body}</p>
              </div>

              {post.replies.length > 0 && (
                <div className="space-y-2.5 pl-4 border-l border-[var(--border-subtle)]">
                  {post.replies.map((rep) => (
                    <div
                      key={rep.id}
                      className={`p-3 rounded-lg border text-xs space-y-1 ${
                        rep.verifiedByInstructor
                          ? 'bg-[var(--semantic-success-tint)] border-[var(--semantic-success)]/30'
                          : 'bg-[var(--bg-surface-2)] border-[var(--border-subtle)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-[var(--text-ink)]">{rep.authorName}</span>
                          {rep.authorRole === 'dosen' && (
                            <span className="px-1.5 py-0.5 rounded bg-[var(--brand-tint)] text-[var(--brand-text)] text-[10px] font-medium">
                              {t('courseQa.lecturerBadge')}
                            </span>
                          )}
                          {rep.verifiedByInstructor && (
                            <span className="inline-flex items-center gap-1 text-[var(--semantic-success)] font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {t('courseQa.verifiedAnswer')}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[var(--text-ink-3)]">{rep.postedAt}</span>
                          {role === 'dosen' && (
                            <button
                              type="button"
                              onClick={() => toggleVerifyReply(post.id, rep.id)}
                              className="text-[var(--brand-text)] hover:underline font-medium"
                            >
                              {rep.verifiedByInstructor ? t('courseQa.unverify') : t('courseQa.verify')}
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="text-[var(--text-ink-2)] leading-relaxed">{rep.body}</p>
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={(e) => handleReply(post.id, e)} className="flex gap-2">
                <input
                  value={replyDrafts[post.id] ?? ''}
                  onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [post.id]: e.target.value }))}
                  placeholder={t('courseQa.replyPlaceholder')}
                  className="flex-1 px-3 py-2 rounded-lg border border-[var(--border-strong)] text-xs"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg text-xs font-medium bg-[var(--control-dark)] dark:border dark:border-[var(--border-strong)] text-[var(--on-control-dark)] hover:bg-[var(--control-dark-hover)] whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  {t('courseQa.reply')}
                </button>
              </form>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
