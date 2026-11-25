import React, { useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Circle,
  Download,
  FileText,
  Megaphone,
  PlayCircle,
  Plus,
  Presentation,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { Course, CourseSection, Lesson, LessonType } from '../types/lms';
import { apiRequest } from '../utils/apiClient';
import { downloadTextFile } from '../utils/formatters';

interface CourseOverviewTabProps {
  course: Course;
  initialOpenLessonId?: string;
}

export const CourseOverviewTab: React.FC<CourseOverviewTabProps> = ({
  course,
  initialOpenLessonId,
}) => {
  const {
    role,
    lessons,
    announcements,
    toggleLessonComplete,
    addLesson,
    postAnnouncement,
    updateCourseRPS,
    updateCourseAILimits,
    pushToast,
  } = useLMS();

  const courseLessons = lessons.filter((l) => l.courseId === course.id);
  const courseAnnouncements = announcements.filter((a) => a.courseId === course.id);

  const [selectedLesson, setSelectedLesson] = useState<Lesson | null>(
    () => courseLessons.find((l) => l.id === initialOpenLessonId) ?? null
  );
  const [addLessonOpen, setAddLessonOpen] = useState(false);
  const [newLessonTitle, setNewLessonTitle] = useState('');
  const [newLessonWeek, setNewLessonWeek] = useState(5);
  const [newLessonTopic, setNewLessonTopic] = useState('');
  const [newLessonType, setNewLessonType] = useState<LessonType>('reading');
  const [newLessonDuration, setNewLessonDuration] = useState('15 min read');
  const [newLessonContent, setNewLessonContent] = useState('');

  // Announcements state
  const [annOpen, setAnnOpen] = useState(false);
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');

  // RPS state
  const [rpsExpanded, setRpsExpanded] = useState(true);
  const [importRpsOpen, setImportRpsOpen] = useState(false);
  const [importRpsText, setImportRpsText] = useState('');
  const [aiRpsBusy, setAiRpsBusy] = useState(false);
  const [aiRpsDraft, setAiRpsDraft] = useState<string | null>(null);
  const [addingWeek, setAddingWeek] = useState(false);
  const [weekTitle, setWeekTitle] = useState('');
  const [weekTopic, setWeekTopic] = useState('');
  const [weekCpmk, setWeekCpmk] = useState(course.cpmkOutcomes[0]?.code ?? 'CPMK-1');

  const handleAddLesson = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLessonTitle.trim()) return;
    addLesson(course.id, {
      title: newLessonTitle,
      topic: newLessonTopic || 'Weekly Topic',
      week: newLessonWeek,
      type: newLessonType,
      duration: newLessonDuration,
      summary: newLessonContent.slice(0, 140),
      content: newLessonContent || 'Lesson notes added by lecturer.',
    });
    setAddLessonOpen(false);
    setNewLessonTitle('');
    setNewLessonTopic('');
    setNewLessonContent('');
  };

  const handlePostAnnouncement = (e: React.FormEvent) => {
    e.preventDefault();
    if (!annTitle.trim() || !annBody.trim()) return;
    postAnnouncement(course.id, annTitle, annBody);
    setAnnOpen(false);
    setAnnTitle('');
    setAnnBody('');
  };

  const handleImportRPS = () => {
    if (!importRpsText.trim()) return;
    const lines = importRpsText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const imported: CourseSection[] = lines.map((line, i) => {
      const [titlePart, topicPart] = line.split('|').map((s) => s.trim());
      return {
        id: `sec-imp-${Date.now()}-${i}`,
        week: course.sections.length + i + 1,
        title: titlePart || `Week ${course.sections.length + i + 1}`,
        topic: topicPart || 'Imported from RPS document',
        cpmkCodes: [course.cpmkOutcomes[0]?.code ?? 'CPMK-1'],
        learningActivity: 'Live class & guided exercise',
        assessmentNote: 'Formative check',
      };
    });
    updateCourseRPS(course.id, [...course.sections, ...imported]);
    setImportRpsOpen(false);
    setImportRpsText('');
  };

  const handleAddRpsSection = (e: React.FormEvent) => {
    e.preventDefault();
    if (!weekTitle.trim()) return;
    const nextWeek = course.sections.length + 1;
    const nextSec: CourseSection = {
      id: `sec-${Date.now()}`,
      week: nextWeek,
      title: weekTitle.trim(),
      topic: weekTopic.trim() || 'Core reading and class practice',
      cpmkCodes: [weekCpmk],
      learningActivity: 'Interactive live session',
      assessmentNote: 'Quiz / Discussion',
    };
    updateCourseRPS(course.id, [...course.sections, nextSec]);
    setAddingWeek(false);
    setWeekTitle('');
    setWeekTopic('');
  };

  const handleAiEditRPS = async () => {
    setAiRpsBusy(true);
    setAiRpsDraft(null);
    try {
      const rpsSummary = [
        `Course: ${course.code} ${course.title}`,
        `CPL: ${course.cplOutcomes.map((c) => `${c.code} ${c.description}`).join('; ')}`,
        `CPMK: ${course.cpmkOutcomes.map((c) => `${c.code} (${c.cplCode}) ${c.description}`).join('; ')}`,
        `Current Weeks:\n${course.sections.map((s) => `Week ${s.week}: ${s.title} - ${s.topic} [${s.cpmkCodes.join(',')}]`).join('\n')}`,
      ].join('\n');

      const data = await apiRequest<{ output: string }>('/api/ai/file-suggestions', {
        method: 'POST',
        body: {
          fileName: `${course.code} RPS Lesson Plan`,
          extractedText: rpsSummary,
          mode: 'rps',
        },
      });
      setAiRpsDraft(data.output);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'AI RPS suggestion failed.', 'error');
    } finally {
      setAiRpsBusy(false);
    }
  };

  const lessonIcon = (type: LessonType) => {
    if (type === 'video') return <PlayCircle className="w-4 h-4 text-indigo-600 shrink-0" />;
    if (type === 'slides') return <Presentation className="w-4 h-4 text-amber-600 shrink-0" />;
    return <FileText className="w-4 h-4 text-gray-500 shrink-0" />;
  };

  return (
    <div className="space-y-6">
      {/* Announcements */}
      <section className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-indigo-700" />
            <h2 className="text-base font-semibold text-gray-900">Announcements</h2>
          </div>
          {role === 'dosen' && (
            <button
              type="button"
              onClick={() => setAnnOpen((v) => !v)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Post Announcement
            </button>
          )}
        </div>

        {annOpen && role === 'dosen' && (
          <form onSubmit={handlePostAnnouncement} className="p-4 bg-gray-50 border-b border-gray-100 space-y-3">
            <input
              required
              value={annTitle}
              onChange={(e) => setAnnTitle(e.target.value)}
              placeholder="Announcement title"
              className="w-full px-3 py-2 rounded-lg border border-gray-300 bg-white text-sm"
            />
            <textarea
              required
              rows={2}
              value={annBody}
              onChange={(e) => setAnnBody(e.target.value)}
              placeholder="Write a concise update for the class..."
              className="w-full px-3 py-2 rounded-lg border border-gray-300 bg-white text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAnnOpen(false)}
                className="px-3 py-1.5 rounded-lg text-xs text-gray-600 hover:bg-gray-200/70"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800"
              >
                Publish
              </button>
            </div>
          </form>
        )}

        <div className="divide-y divide-gray-100">
          {courseAnnouncements.length === 0 ? (
            <p className="px-5 py-4 text-xs text-gray-500">No announcements posted yet.</p>
          ) : (
            courseAnnouncements.map((a) => (
              <div key={a.id} className="px-5 py-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium text-gray-900">{a.title}</p>
                  <span className="text-xs text-gray-400 shrink-0">{a.postedAt}</span>
                </div>
                <p className="text-xs text-gray-600 mt-1 leading-relaxed">{a.body}</p>
              </div>
            ))
          )}
        </div>
      </section>

      {/* RPS (Rencana Pembelajaran Semester) + CPL & CPMK */}
      <section className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-gray-900">
              Course Lesson Plan (RPS) · CPL & CPMK
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">
              {course.cplOutcomes.length} program outcomes (CPL) · {course.cpmkOutcomes.length} course outcomes (CPMK) · {course.sections.length} weekly sections
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {role === 'dosen' && (
              <>
                <button
                  type="button"
                  onClick={() => setImportRpsOpen((v) => !v)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium border border-gray-200 text-gray-700 hover:bg-gray-50 whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Import RPS
                </button>
                <button
                  type="button"
                  disabled={aiRpsBusy}
                  onClick={handleAiEditRPS}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-50 text-indigo-800 border border-indigo-200/80 hover:bg-indigo-100 disabled:opacity-50 whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {aiRpsBusy ? 'Drafting...' : 'AI-Assisted RPS Edit'}
                </button>
                <button
                  type="button"
                  onClick={() => setAddingWeek((v) => !v)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Section
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setRpsExpanded((v) => !v)}
              className="text-xs text-gray-500 hover:text-gray-800 px-2 py-1"
            >
              {rpsExpanded ? 'Hide' : 'Show'}
            </button>
          </div>
        </div>

        {importRpsOpen && role === 'dosen' && (
          <div className="p-4 bg-gray-50 border-b border-gray-100 space-y-2.5">
            <label className="block text-xs font-medium text-gray-700">
              Paste RPS weekly outline (one section per line: <code className="font-mono">Section Title | Topic</code>)
            </label>
            <textarea
              rows={3}
              value={importRpsText}
              onChange={(e) => setImportRpsText(e.target.value)}
              placeholder={'Logistic Regression | Classification & evaluation metrics\nModel Ethics | Bias auditing and fairness'}
              className="w-full px-3 py-2 rounded-lg border border-gray-300 bg-white text-sm font-mono"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportRpsOpen(false)}
                className="px-3 py-1.5 rounded-lg text-xs text-gray-600 hover:bg-gray-200/70"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleImportRPS}
                className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800"
              >
                Import into RPS
              </button>
            </div>
          </div>
        )}

        {addingWeek && role === 'dosen' && (
          <form onSubmit={handleAddRpsSection} className="p-4 bg-gray-50 border-b border-gray-100 grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              required
              value={weekTitle}
              onChange={(e) => setWeekTitle(e.target.value)}
              placeholder="Section title"
              className="px-3 py-2 rounded-lg border border-gray-300 bg-white text-sm"
            />
            <input
              value={weekTopic}
              onChange={(e) => setWeekTopic(e.target.value)}
              placeholder="Topic & key concepts"
              className="px-3 py-2 rounded-lg border border-gray-300 bg-white text-sm"
            />
            <select
              value={weekCpmk}
              onChange={(e) => setWeekCpmk(e.target.value)}
              className="px-3 py-2 rounded-lg border border-gray-300 bg-white text-sm"
            >
              {course.cpmkOutcomes.map((o) => (
                <option key={o.code} value={o.code}>
                  Link {o.code} ({o.cplCode})
                </option>
              ))}
            </select>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="flex-1 py-2 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800"
              >
                Save Week
              </button>
              <button
                type="button"
                onClick={() => setAddingWeek(false)}
                className="px-2.5 py-2 rounded-lg text-xs text-gray-600 hover:bg-gray-200/70"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {aiRpsDraft && (
          <div className="p-4 bg-indigo-50/60 border-b border-indigo-100 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-indigo-900">
                AI RPS Suggestions (Draft — review before editing sections)
              </span>
              <button
                type="button"
                onClick={() => setAiRpsDraft(null)}
                className="text-xs text-indigo-700 hover:underline"
              >
                Close
              </button>
            </div>
            <p className="text-xs text-gray-800 whitespace-pre-wrap leading-relaxed">{aiRpsDraft}</p>
          </div>
        )}

        {rpsExpanded && (
          <div className="p-5 space-y-5">
            {/* CPL & CPMK Matrix */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-3.5 rounded-lg bg-gray-50 border border-gray-200/80 space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                  Program Learning Outcomes (CPL)
                </p>
                {course.cplOutcomes.map((cpl) => (
                  <div key={cpl.code} className="text-xs text-gray-700">
                    <span className="font-mono font-semibold text-gray-900 mr-1.5">{cpl.code}</span>
                    {cpl.description}
                  </div>
                ))}
              </div>
              <div className="p-3.5 rounded-lg bg-gray-50 border border-gray-200/80 space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                  Course Learning Outcomes (CPMK)
                </p>
                {course.cpmkOutcomes.map((cpmk) => (
                  <div key={cpmk.code} className="text-xs text-gray-700">
                    <span className="font-mono font-semibold text-indigo-800 mr-1.5">{cpmk.code}</span>
                    <span className="text-[11px] font-mono text-gray-400 mr-1.5">({cpmk.cplCode})</span>
                    {cpmk.description}
                  </div>
                ))}
              </div>
            </div>

            {/* Weekly RPS Table */}
            <div className="overflow-x-auto border border-gray-200 rounded-lg">
              <table className="w-full text-left text-xs">
                <thead className="bg-gray-50 border-b border-gray-200 text-gray-500 uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-2.5 px-3 font-medium">Week</th>
                    <th className="py-2.5 px-3 font-medium">Section & Topic</th>
                    <th className="py-2.5 px-3 font-medium">Linked CPMK</th>
                    <th className="py-2.5 px-3 font-medium">Activity</th>
                    <th className="py-2.5 px-3 font-medium">Assessment</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {course.sections.map((sec) => (
                    <tr key={sec.id} className="hover:bg-gray-50/70">
                      <td className="py-2.5 px-3 font-mono font-medium text-gray-900 tabular-nums whitespace-nowrap">
                        W{sec.week}
                      </td>
                      <td className="py-2.5 px-3">
                        <p className="font-medium text-gray-900">{sec.title}</p>
                        <p className="text-gray-500 mt-0.5">{sec.topic}</p>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex flex-wrap gap-1">
                          {sec.cpmkCodes.map((code) => (
                            <span
                              key={code}
                              className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 font-mono text-[11px] border border-indigo-200/70"
                            >
                              {code}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-gray-700">{sec.learningActivity}</td>
                      <td className="py-2.5 px-3 text-gray-600">{sec.assessmentNote}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Lessons List */}
      <section className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-indigo-700" />
            <h2 className="text-base font-semibold text-gray-900">Lessons & readings</h2>
          </div>
          {role === 'dosen' && (
            <button
              type="button"
              onClick={() => setAddLessonOpen(true)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Lesson
            </button>
          )}
        </div>

        <div className="divide-y divide-gray-100">
          {courseLessons.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm text-gray-500">No lessons published yet.</p>
              {role === 'dosen' && (
                <button
                  type="button"
                  onClick={() => setAddLessonOpen(true)}
                  className="mt-3 px-3.5 py-2 rounded-lg text-xs font-medium bg-indigo-700 text-white"
                >
                  + Add Lesson
                </button>
              )}
            </div>
          ) : (
            courseLessons.map((lesson) => (
              <div
                key={lesson.id}
                onClick={() => setSelectedLesson(lesson)}
                className="px-5 py-3.5 hover:bg-gray-50/80 transition-colors cursor-pointer flex items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {role === 'mahasiswa' ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleLessonComplete(lesson.id);
                      }}
                      className="text-gray-400 hover:text-emerald-600 shrink-0"
                      aria-label={lesson.completed ? 'Mark incomplete' : 'Mark complete'}
                    >
                      {lesson.completed ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                      ) : (
                        <Circle className="w-5 h-5" />
                      )}
                    </button>
                  ) : (
                    lessonIcon(lesson.type)
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">
                      <span className="font-mono text-xs text-gray-400 mr-2">W{lesson.week}</span>
                      {lesson.title}
                    </p>
                    <p className="text-xs text-gray-500 truncate mt-0.5">{lesson.summary}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0 text-xs text-gray-500 tabular-nums">
                  <span>{lesson.duration}</span>
                  {role === 'dosen' && (
                    <span className="hidden sm:inline font-mono text-gray-400">
                      {lesson.studentsCompletedCount}/{course.enrolledCount} read
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Dosen: Student AI Assistant Course Limits */}
      {role === 'dosen' && (
        <section className="bg-white border border-gray-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-gray-900">Student Course AI Assistant limits</h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Control whether students can query course materials with AI and enforce hints-only study guidance.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="inline-flex items-center gap-2 text-gray-700 font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={course.studentAILimits.enabled}
                onChange={(e) =>
                  updateCourseAILimits(course.id, {
                    ...course.studentAILimits,
                    enabled: e.target.checked,
                  })
                }
                className="rounded border-gray-300 text-indigo-700"
              />
              Enabled
            </label>
            <label className="inline-flex items-center gap-2 text-gray-700 font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={course.studentAILimits.hintsOnly}
                onChange={(e) =>
                  updateCourseAILimits(course.id, {
                    ...course.studentAILimits,
                    hintsOnly: e.target.checked,
                  })
                }
                className="rounded border-gray-300 text-indigo-700"
              />
              Hints-Only Mode
            </label>
            <label className="inline-flex items-center gap-1.5 text-gray-700">
              Daily cap:
              <input
                type="number"
                min={1}
                max={50}
                value={course.studentAILimits.dailyMessageLimit}
                onChange={(e) =>
                  updateCourseAILimits(course.id, {
                    ...course.studentAILimits,
                    dailyMessageLimit: Math.max(1, Number(e.target.value) || 10),
                  })
                }
                className="w-16 px-2 py-1 rounded border border-gray-300 font-mono text-xs tabular-nums"
              />
            </label>
          </div>
        </section>
      )}

      {/* Lesson Reader Modal */}
      {selectedLesson && (
        <div className="fixed inset-0 z-50 bg-gray-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-gray-200 rounded-2xl shadow-xl max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-mono text-gray-500">
                  Week {selectedLesson.week} · {selectedLesson.topic} · {selectedLesson.duration}
                </p>
                <h3 className="text-lg font-semibold text-gray-900 truncate">{selectedLesson.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLesson(null)}
                className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-4 text-sm text-gray-700 leading-relaxed">
              {selectedLesson.contentBlocks.map((block, i) => (
                <p key={i}>{block}</p>
              ))}
              {selectedLesson.slides && selectedLesson.slides.length > 0 && (
                <div className="space-y-2.5 pt-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">Slide Deck Summary</p>
                  {selectedLesson.slides.map((sl, idx) => (
                    <div key={idx} className="p-3.5 rounded-lg bg-gray-50 border border-gray-200">
                      <p className="font-semibold text-gray-900 text-xs">{sl.title}</p>
                      <ul className="mt-1.5 list-disc list-inside text-xs text-gray-700 space-y-1">
                        {sl.points.map((pt, j) => (
                          <li key={j}>{pt}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
              {selectedLesson.attachments.length > 0 && (
                <div className="pt-2 space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">Attachments</p>
                  {selectedLesson.attachments.map((att) => (
                    <button
                      key={att.id}
                      type="button"
                      onClick={() => downloadTextFile(att.name, att.content)}
                      className="w-full px-3.5 py-2.5 rounded-lg border border-gray-200 hover:bg-gray-50 flex items-center justify-between text-xs"
                    >
                      <span className="font-medium text-gray-900">{att.name}</span>
                      <span className="inline-flex items-center gap-1.5 text-indigo-700">
                        {att.size} <Download className="w-3.5 h-3.5" />
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="px-6 py-3.5 border-t border-gray-100 flex items-center justify-between">
              {role === 'mahasiswa' ? (
                <button
                  type="button"
                  onClick={() => {
                    toggleLessonComplete(selectedLesson.id);
                    setSelectedLesson({ ...selectedLesson, completed: !selectedLesson.completed });
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium ${
                    selectedLesson.completed
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : 'bg-indigo-700 text-white hover:bg-indigo-800'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {selectedLesson.completed ? 'Completed' : 'Mark as Complete'}
                </button>
              ) : (
                <span className="text-xs text-gray-500">
                  {selectedLesson.studentsCompletedCount} students completed
                </span>
              )}
              <button
                type="button"
                onClick={() => setSelectedLesson(null)}
                className="px-4 py-2 rounded-lg text-xs font-medium border border-gray-200 text-gray-700 hover:bg-gray-50"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Lesson Modal */}
      {addLessonOpen && (
        <div className="fixed inset-0 z-50 bg-gray-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-gray-200 rounded-2xl shadow-xl max-w-lg w-full overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
              <h3 className="text-base font-semibold text-gray-900">Add lesson</h3>
              <button
                type="button"
                onClick={() => setAddLessonOpen(false)}
                className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddLesson} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Lesson title</label>
                <input
                  required
                  value={newLessonTitle}
                  onChange={(e) => setNewLessonTitle(e.target.value)}
                  placeholder="Introduction to Cross-Validation"
                  className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Week</label>
                  <input
                    type="number"
                    min={1}
                    max={16}
                    value={newLessonWeek}
                    onChange={(e) => setNewLessonWeek(Number(e.target.value) || 1)}
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Type</label>
                  <select
                    value={newLessonType}
                    onChange={(e) => setNewLessonType(e.target.value as LessonType)}
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm"
                  >
                    <option value="reading">Reading</option>
                    <option value="slides">Slides</option>
                    <option value="video">Video</option>
                    <option value="lab">Lab</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Duration</label>
                  <input
                    value={newLessonDuration}
                    onChange={(e) => setNewLessonDuration(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Topic</label>
                <input
                  value={newLessonTopic}
                  onChange={(e) => setNewLessonTopic(e.target.value)}
                  placeholder="Model Evaluation"
                  className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Lesson content</label>
                <textarea
                  rows={4}
                  value={newLessonContent}
                  onChange={(e) => setNewLessonContent(e.target.value)}
                  placeholder="Write reading paragraphs or lab notes..."
                  className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddLessonOpen(false)}
                  className="px-4 py-2 rounded-lg text-xs text-gray-600 hover:bg-gray-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800"
                >
                  Publish Lesson
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
