import React, { useState } from 'react';
import { CheckCircle2, MessageCircle, Plus, Send } from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { Course } from '../types/lms';

export const CourseQATab: React.FC<{ course: Course }> = ({ course }) => {
  const { role, qaPosts, addQuestion, addReply, toggleVerifyReply } = useLMS();
  const posts = qaPosts.filter((p) => p.courseId === course.id);

  const [askOpen, setAskOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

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
          <h2 className="text-base font-semibold text-gray-900">Class Questions (Q&A)</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Ask a question about lessons or assignments. Verified lecturer answers are highlighted.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setAskOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800 whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          Ask Question
        </button>
      </div>

      {askOpen && (
        <form onSubmit={handleAsk} className="bg-white border border-gray-200 rounded-xl p-5 space-y-3">
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Question summary"
            className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm"
          />
          <textarea
            required
            rows={3}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Include any context or section number..."
            className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setAskOpen(false)}
              className="px-3.5 py-1.5 rounded-lg text-xs text-gray-600 hover:bg-gray-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800"
            >
              Post Question
            </button>
          </div>
        </form>
      )}

      {posts.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-xl p-10 text-center">
          <MessageCircle className="w-7 h-7 text-gray-400 mx-auto" />
          <p className="text-sm font-medium text-gray-900 mt-2">No questions yet</p>
          <button
            type="button"
            onClick={() => setAskOpen(true)}
            className="mt-3 px-4 py-2 rounded-lg text-xs font-medium bg-indigo-700 text-white"
          >
            + Ask the first question
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {posts.map((post) => (
            <article key={post.id} className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-gray-900">{post.title}</h3>
                  <span className="text-xs text-gray-400 shrink-0">{post.postedAt}</span>
                </div>
                <p className="text-xs text-gray-500 mt-0.5">Asked by {post.authorName}</p>
                <p className="text-sm text-gray-700 mt-2 leading-relaxed">{post.body}</p>
              </div>

              {post.replies.length > 0 && (
                <div className="space-y-2.5 pl-4 border-l border-gray-200">
                  {post.replies.map((rep) => (
                    <div
                      key={rep.id}
                      className={`p-3 rounded-lg border text-xs space-y-1 ${
                        rep.verifiedByInstructor
                          ? 'bg-emerald-50/60 border-emerald-200'
                          : 'bg-gray-50 border-gray-200/80'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-gray-900">{rep.authorName}</span>
                          {rep.authorRole === 'dosen' && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-medium">
                              Dosen
                            </span>
                          )}
                          {rep.verifiedByInstructor && (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Verified answer
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-gray-400">{rep.postedAt}</span>
                          {role === 'dosen' && (
                            <button
                              type="button"
                              onClick={() => toggleVerifyReply(post.id, rep.id)}
                              className="text-indigo-700 hover:underline font-medium"
                            >
                              {rep.verifiedByInstructor ? 'Unverify' : 'Verify'}
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="text-gray-700 leading-relaxed">{rep.body}</p>
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={(e) => handleReply(post.id, e)} className="flex gap-2">
                <input
                  value={replyDrafts[post.id] ?? ''}
                  onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [post.id]: e.target.value }))}
                  placeholder="Write a reply..."
                  className="flex-1 px-3 py-2 rounded-lg border border-gray-300 text-xs"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg text-xs font-medium bg-gray-900 text-white hover:bg-gray-800 whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  Reply
                </button>
              </form>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
