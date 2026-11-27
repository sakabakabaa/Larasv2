import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Download,
  FileText,
  LayoutGrid,
  Megaphone,
  PlayCircle,
  Plus,
  Presentation,
  SlidersHorizontal,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { Course, CourseSection, Lesson, LessonType } from '../types/lms';
import { TERM_EXPLANATION_KEYS } from '../shared/navigation';
import { api, generateRequestId, unwrapResult } from '../data/api';
import { downloadTextFile } from '../utils/formatters';
import { VisualBlocksRenderer } from './VisualBlocksRenderer';
import { useT } from '../i18n';
import { AnimatedAccordion, AnimatedModal } from './motion';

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
    resolveCourseRpsDiff,
    updateCourseAILimits,
    navigate,
    pushToast,
  } = useLMS();
  const t = useT();

  const courseLessons = useMemo(
    () =>
      lessons
        .filter((l) => l.courseId === course.id)
        .sort((a, b) => a.week - b.week),
    [lessons, course.id]
  );
  const courseAnnouncements = announcements.filter((a) => a.courseId === course.id);

  const [selectedLesson, setSelectedLesson] = useState<Lesson | null>(
    () => courseLessons.find((l) => l.id === initialOpenLessonId) ?? null
  );

  // Sync when user clicks a node on the CourseWorkspace SVG milestone path or breadcrumb
  useEffect(() => {
    if (initialOpenLessonId) {
      const match = courseLessons.find((l) => l.id === initialOpenLessonId);
      if (match) setSelectedLesson(match);
    } else {
      setSelectedLesson(null);
    }
  }, [initialOpenLessonId, courseLessons]);

  const closeLessonModal = useCallback(() => {
    setSelectedLesson(null);
    if (initialOpenLessonId) {
      navigate({ view: 'course', courseId: course.id, tab: 'ringkasan' });
    }
  }, [initialOpenLessonId, navigate, course.id]);

  useEffect(() => {
    if (!selectedLesson) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeLessonModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedLesson, closeLessonModal]);

  const [addLessonOpen, setAddLessonOpen] = useState(false);
  const [newLessonTitle, setNewLessonTitle] = useState('');
  const [newLessonWeek, setNewLessonWeek] = useState(courseLessons.length + 1);
  const [newLessonTopic, setNewLessonTopic] = useState('');
  const [newLessonType, setNewLessonType] = useState<LessonType>('reading');
  const [newLessonDuration, setNewLessonDuration] = useState('15 min read');
  const [newLessonContent, setNewLessonContent] = useState('');

  // Announcements state
  const [annOpen, setAnnOpen] = useState(false);
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');

  // Syllabus Plan expandable drawer (tucked cleanly for dosen, collapsed by default)
  const [syllabusOpen, setSyllabusOpen] = useState(false);
  const [importSyllabusOpen, setImportSyllabusOpen] = useState(false);
  const [importSyllabusText, setImportSyllabusText] = useState('');
  const [rpsDiffChanges, setRpsDiffChanges] = useState<{ id: string; before?: CourseSection; after?: CourseSection }[]>([]);
  const [rpsProposedSections, setRpsProposedSections] = useState<CourseSection[]>([]);
  const [rpsDecisions, setRpsDecisions] = useState<Record<string, 'accept' | 'reject'>>({});
  const [coverageRows, setCoverageRows] = useState<
    { code: string; cplCode: string; description: string; assessed: boolean; sections: { id: string; week: number; assessmentNote: string }[] }[] | null
  >(null);
  const [aiSyllabusBusy, setAiSyllabusBusy] = useState(false);
  const [aiSyllabusDraft, setAiSyllabusDraft] = useState<string | null>(null);
  const [aiSyllabusSources, setAiSyllabusSources] = useState<{ fileId: string; fileName: string }[]>([]);
  const [addingWeek, setAddingWeek] = useState(false);
  const [weekTitle, setWeekTitle] = useState('');
  const [weekTopic, setWeekTopic] = useState('');
  const [weekGoal, setWeekGoal] = useState(course.cpmkOutcomes[0]?.code ?? 'Goal-1');

  useEffect(() => {
    if (!syllabusOpen || role !== 'dosen') return;
    let cancelled = false;
    api.courses
      .getRpsCoverage(course.id)
      .then((res) => {
        if (!cancelled) setCoverageRows(res.ok ? res.data.coverage : null);
      })
      .catch(() => {
        if (!cancelled) setCoverageRows(null);
      });
    return () => {
      cancelled = true;
    };
  }, [syllabusOpen, role, course.id, course.sections]);

  if (role === 'admin') {
    return null;
  }

  const firstIncompleteId = courseLessons.find((l) => !l.completed)?.id;

  const handleAddLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLessonTitle.trim()) return;
    const created = await addLesson(course.id, {
      title: newLessonTitle,
      topic: newLessonTopic || 'Weekly Topic',
      week: newLessonWeek,
      type: newLessonType,
      duration: newLessonDuration,
      summary: newLessonContent.slice(0, 140),
      content: newLessonContent || 'Lesson notes added by lecturer.',
    });
    if (!created) return;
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

  const handleImportSyllabus = () => {
    if (!importSyllabusText.trim()) return;
    const lines = importSyllabusText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const imported: CourseSection[] = lines.map((line, i) => {
      const [titlePart, topicPart] = line.split('|').map((s) => s.trim());
      return {
        id: `sec-imp-${Date.now()}-${i}`,
        week: course.sections.length + i + 1,
        title: titlePart || `Week ${course.sections.length + i + 1}`,
        topic: topicPart || 'Imported from course outline',
        cpmkCodes: [course.cpmkOutcomes[0]?.code ?? 'Goal-1'],
        learningActivity: 'Live class & guided exercise',
        assessmentNote: 'Quick check-in',
      };
    });
    updateCourseRPS(course.id, [...course.sections, ...imported]);
    setImportSyllabusOpen(false);
    setImportSyllabusText('');
  };

  const handlePreviewRpsDiff = async () => {
    if (!importSyllabusText.trim()) return;
    const lines = importSyllabusText.split('\n').map((l) => l.trim()).filter(Boolean);
    const nextSections = [...course.sections];
    lines.forEach((line, i) => {
      const [titlePart, topicPart, assessPart] = line.split('|').map((s) => s.trim());
      if (i < nextSections.length) {
        nextSections[i] = {
          ...nextSections[i],
          title: titlePart || nextSections[i].title,
          topic: topicPart || nextSections[i].topic,
          ...(assessPart !== undefined ? { assessmentNote: assessPart } : {}),
        };
      } else {
        nextSections.push({
          id: `sec-diff-${Date.now()}-${i}`,
          week: nextSections.length + 1,
          title: titlePart || `Week ${nextSections.length + 1}`,
          topic: topicPart || 'Proposed update',
          cpmkCodes: [course.cpmkOutcomes[0]?.code ?? 'Goal-1'],
          learningActivity: 'Live class & guided exercise',
          assessmentNote: assessPart ?? 'Quick check-in',
        });
      }
    });
    try {
      const data = unwrapResult(
        await api.courses.diffRps(course.id, nextSections, generateRequestId())
      );
      setRpsProposedSections(nextSections);
      setRpsDiffChanges(data.changes);
      setRpsDecisions(Object.fromEntries(data.changes.map((c) => [c.id, 'accept'])));
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('courseOv.diffFailed'), 'error');
    }
  };

  const handleApplyRpsDiff = async () => {
    const applied = await resolveCourseRpsDiff(course.id, rpsProposedSections, rpsDecisions);
    if (applied) {
      setRpsDiffChanges([]);
      setRpsProposedSections([]);
      setRpsDecisions({});
      setImportSyllabusOpen(false);
      setImportSyllabusText('');
    }
  };

  const handleAddSyllabusSection = (e: React.FormEvent) => {
    e.preventDefault();
    if (!weekTitle.trim()) return;
    const nextWeek = course.sections.length + 1;
    const nextSec: CourseSection = {
      id: `sec-${Date.now()}`,
      week: nextWeek,
      title: weekTitle.trim(),
      topic: weekTopic.trim() || 'Core reading and class practice',
      cpmkCodes: [weekGoal],
      learningActivity: 'Interactive live session',
      assessmentNote: 'Quiz / Discussion',
    };
    updateCourseRPS(course.id, [...course.sections, nextSec]);
    setAddingWeek(false);
    setWeekTitle('');
    setWeekTopic('');
  };

  const handleAiEditSyllabus = async () => {
    setAiSyllabusBusy(true);
    setAiSyllabusDraft(null);
    setAiSyllabusSources([]);
    try {
      const data = unwrapResult(
        await api.ai.fileSuggestions(
          {
            courseId: course.id,
            mode: 'rps',
          },
          generateRequestId()
        )
      );
      setAiSyllabusDraft(data.output);
      setAiSyllabusSources(data.sources ?? []);
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : t('courseOv.aiFailed'),
        'error'
      );
    } finally {
      setAiSyllabusBusy(false);
    }
  };

  const lessonTypeMeta = (type: LessonType) => {
    if (type === 'video') {
      return {
        label: t('courseOv.type.video'),
        icon: <PlayCircle className="w-4 h-4 text-[var(--brand-text)]" />,
        bg: 'bg-[var(--brand-tint)] text-[var(--brand-text)]',
      };
    }
    if (type === 'slides') {
      return {
        label: t('courseOv.type.slides'),
        icon: <Presentation className="w-4 h-4 text-[var(--semantic-accent)]" />,
        bg: 'bg-[var(--semantic-accent-tint)] text-[var(--semantic-accent)]',
      };
    }
    return {
      label: type === 'lab' ? t('courseOv.type.lab') : t('courseOv.type.reading'),
      icon: <FileText className="w-4 h-4 text-[var(--text-ink-2)]" />,
      bg: 'bg-[var(--bg-surface-3)] text-[var(--text-ink-2)]',
    };
  };

  return (
    <div className="space-y-6">
      {/* 2-Column Visual Highlights Grid: Lessons & Key Materials */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <h2 className="text-lg font-bold text-[var(--text-ink)] tracking-tight">
              {t('courseOv.lessonsTitle')}
            </h2>
            <span className="font-mono-tabular text-xs font-semibold text-[var(--text-ink-3)]">
              {courseLessons.length}
            </span>
          </div>

          {role === 'dosen' && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  const created = await addLesson(course.id, {
                    title: `Week ${courseLessons.length + 1} Interactive Lesson`,
                    topic: 'Interactive Module',
                    week: courseLessons.length + 1,
                    type: 'reading',
                    duration: '15 min',
                    summary: 'Built with the visual drag-and-drop lesson studio.',
                    content: '',
                  });
                  if (!created) return;
                  navigate({
                    view: 'builder',
                    courseId: course.id,
                    targetType: 'lesson',
                    targetId: created.id,
                  });
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--brand-action)]/50 text-[var(--text-ink-2)] hover:text-[var(--brand-text)] shadow-[var(--pill-shadow)] transition-all whitespace-nowrap"
              >
                <LayoutGrid className="w-3.5 h-3.5 text-[var(--brand-text)]" />
                <span>{t('courseOv.visualBuilder')}</span>
              </button>
              <button
                type="button"
                onClick={() => setAddLessonOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white shadow-[0_8px_20px_rgba(37,99,235,0.25)] transition-all whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t('courseOv.addLesson')}</span>
              </button>
            </div>
          )}
        </div>

        {courseLessons.length === 0 ? (
          <div className="bento-card p-10 text-center space-y-3">
            <BookOpen className="w-7 h-7 text-[var(--text-ink-3)] opacity-50 mx-auto" />
            <p className="text-sm font-semibold text-[var(--text-ink-2)]">{t('courseOv.noLessons')}</p>
            {role === 'dosen' && (
              <button
                type="button"
                onClick={() => setAddLessonOpen(true)}
                className="px-4 py-2 rounded-full text-xs font-semibold bg-[var(--brand-action)] text-white"
              >
                {t('courseOv.addLessonPlus')}
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {courseLessons.map((lesson) => {
              const meta = lessonTypeMeta(lesson.type);
              const isCurrent = !lesson.completed && lesson.id === firstIncompleteId;

              return (
                <div
                  key={lesson.id}
                  onClick={() => setSelectedLesson(lesson)}
                  className="group bento-card p-5 hover:shadow-[0_16px_38px_rgba(15,23,42,0.1)] hover:-translate-y-0.5 transition-all cursor-pointer flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    {/* Top row: week + type icon + status */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 ${meta.bg}`}
                        >
                          {meta.icon}
                        </span>
                        <div>
                          <p className="text-[11px] font-semibold text-[var(--text-ink-3)]">
                            {t('courseOv.weekType', { week: lesson.week, type: meta.label })}
                          </p>
                          <p className="text-[11px] font-mono-tabular text-[var(--text-ink-3)]">
                            {lesson.duration}
                          </p>
                        </div>
                      </div>

                      {lesson.completed ? (
                        <span className="px-3 py-1 rounded-full text-[11px] font-semibold bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] whitespace-nowrap">
                          {t('courseOv.done')}
                        </span>
                      ) : isCurrent ? (
                        <span className="px-3 py-1 rounded-full text-[11px] font-semibold bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] whitespace-nowrap">
                          {t('courseOv.upNext')}
                        </span>
                      ) : (
                        <span className="px-3 py-1 rounded-full text-[11px] font-semibold bg-[var(--bg-surface-3)] text-[var(--text-ink-3)] whitespace-nowrap">
                          {t('courseOv.upcoming')}
                        </span>
                      )}
                    </div>

                    {/* Title + summary */}
                    <div>
                      <h3 className="text-[15px] font-bold text-[var(--text-ink)] group-hover:text-[var(--brand-text)] transition-colors tracking-tight leading-snug">
                        {lesson.title}
                      </h3>
                      <p className="mt-1 text-xs text-[var(--text-ink-3)] line-clamp-2 leading-relaxed">
                        {lesson.summary}
                      </p>
                    </div>
                  </div>

                  {/* Card Footer: 1-click completion toggle or student read count */}
                  <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-3">
                    {role === 'mahasiswa' ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleLessonComplete(lesson.id);
                        }}
                        className={`inline-flex items-center gap-1.5 text-xs font-semibold transition-colors ${
                          lesson.completed
                            ? 'text-[var(--semantic-success)]'
                            : 'text-[var(--text-ink-3)] hover:text-[var(--semantic-success)]'
                        }`}
                      >
                        {lesson.completed ? (
                          <CheckCircle2 className="w-4 h-4 text-[var(--semantic-success)]" />
                        ) : (
                          <Circle className="w-4 h-4" />
                        )}
                        <span>{lesson.completed ? t('courseOv.completed') : t('courseOv.markComplete')}</span>
                      </button>
                    ) : (
                      <span className="text-xs font-mono-tabular text-[var(--text-ink-3)]">
                        {t('courseOv.readCount', { read: lesson.studentsCompletedCount, total: course.enrolledCount })}
                      </span>
                    )}

                    <div className="flex items-center gap-2.5">
                      {role === 'dosen' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate({
                              view: 'builder',
                              courseId: course.id,
                              targetType: 'lesson',
                              targetId: lesson.id,
                            });
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--brand-tint)] hover:bg-[var(--brand-tint)] text-[var(--brand-text)] text-[11px] font-semibold transition-colors whitespace-nowrap"
                        >
                          <LayoutGrid className="w-3 h-3" />
                          <span>{t('courseOv.builder')}</span>
                        </button>
                      )}
                      <span className="text-xs font-semibold text-[var(--brand-text)]">
                        {t('courseOv.openLesson')}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Announcements Bento Card */}
      <section className="bento-card p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-2xl bg-[var(--brand-tint)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
              <Megaphone className="w-4 h-4" />
            </span>
            <h2 className="text-base font-bold text-[var(--text-ink)] tracking-tight">
              {t('courseOv.announcements')}
            </h2>
          </div>

          {role === 'dosen' && (
            <button
              type="button"
              onClick={() => setAnnOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold bg-[var(--brand-tint)] text-[var(--brand-text)] hover:bg-[var(--brand-tint)] transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t('courseOv.postUpdate')}</span>
            </button>
          )}
        </div>

        <AnimatedAccordion open={annOpen && role === 'dosen'}>
          <form
            onSubmit={handlePostAnnouncement}
            className="p-4 rounded-2xl bg-[var(--bg-canvas)] space-y-3"
          >
            <input
              required
              value={annTitle}
              onChange={(e) => setAnnTitle(e.target.value)}
              placeholder={t('courseOv.annTitlePlaceholder')}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-surface)] text-sm text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
            />
            <textarea
              required
              rows={2}
              value={annBody}
              onChange={(e) => setAnnBody(e.target.value)}
              placeholder={t('courseOv.annBodyPlaceholder')}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-surface)] text-sm text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAnnOpen(false)}
                className="px-3.5 py-1.5 rounded-full text-xs font-medium text-[var(--text-ink-3)] hover:bg-[var(--bg-surface)]"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-full text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
              >
                {t('courseOv.publish')}
              </button>
            </div>
          </form>
        </AnimatedAccordion>

        <div className="divide-y divide-[var(--border-subtle)]">
          {courseAnnouncements.length === 0 ? (
            <p className="py-3 text-xs text-[var(--text-ink-3)]">{t('courseOv.noAnnouncements')}</p>
          ) : (
            courseAnnouncements.map((a) => (
              <div key={a.id} className="py-3.5 first:pt-1 last:pb-1">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-semibold text-[var(--text-ink)]">{a.title}</p>
                  <span className="text-xs text-[var(--text-ink-3)] shrink-0">{a.postedAt}</span>
                </div>
                <p className="text-xs text-[var(--text-ink-3)] mt-1 leading-relaxed">{a.body}</p>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Lecturer-Only Expandable Syllabus Plan Drawer (tucked away cleanly) */}
      {role === 'dosen' && (
        <section className="bento-card overflow-hidden">
          <button
            type="button"
            onClick={() => setSyllabusOpen((v) => !v)}
            className="w-full px-6 py-4 flex items-center justify-between gap-4 hover:bg-[var(--bg-surface-2)]/70 transition-colors text-left"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-2xl bg-[var(--semantic-accent-tint)] text-[var(--semantic-accent)] flex items-center justify-center shrink-0">
                <SlidersHorizontal className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <h2
                  className="text-sm font-bold text-[var(--text-ink)] tracking-tight"
                  title={t(TERM_EXPLANATION_KEYS.RPS)}
                >
                  {t('courseOv.rpsTitle')}
                </h2>
                <p className="text-xs text-[var(--text-ink-3)] truncate">
                  {t(TERM_EXPLANATION_KEYS.RPS)}
                </p>
                <p className="text-xs text-[var(--text-ink-3)] truncate mt-0.5">
                  {t('courseOv.summary', {
                    topics: course.sections.length,
                    cpmk: course.cpmkOutcomes.length,
                    status: course.studentAILimits.enabled ? t('courseOv.active') : t('courseOv.inactive'),
                  })}
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-canvas)] text-xs font-semibold text-[var(--text-ink-2)] shrink-0">
              <span>{syllabusOpen ? t('courseOv.hide') : t('courseOv.manage')}</span>
              {syllabusOpen ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </span>
          </button>

          <AnimatedAccordion open={syllabusOpen}>
            <div className="px-6 pb-6 pt-2 border-t border-[var(--border-subtle)] space-y-5">
              {/* Action Buttons */}
              <div className="flex flex-wrap items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setImportSyllabusOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold bg-[var(--bg-canvas)] text-[var(--text-ink-2)] hover:bg-[var(--border-strong)]/70 whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{t('courseOv.importOutline')}</span>
                </button>
                <button
                  type="button"
                  disabled={aiSyllabusBusy}
                  onClick={handleAiEditSyllabus}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold bg-[var(--semantic-accent-tint)] text-[var(--semantic-accent)] hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{aiSyllabusBusy ? t('courseOv.drafting') : t('courseOv.aiSuggestions')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAddingWeek((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t('courseOv.addWeek')}</span>
                </button>
              </div>

              <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)]">
                <table className="w-full text-left text-xs">
                  <caption className="px-3 py-2 text-left font-semibold text-[var(--text-ink-2)]">
                    {t('courseOv.mappingCaption')}{' '}
                    <abbr title={t(TERM_EXPLANATION_KEYS.CPL)} className="underline decoration-dotted cursor-help">
                      CPL
                    </abbr>{' '}
                    /{' '}
                    <abbr title={t(TERM_EXPLANATION_KEYS.CPMK)} className="underline decoration-dotted cursor-help">
                      CPMK
                    </abbr>
                    <span className="block font-normal text-[11px] text-[var(--text-ink-3)] mt-0.5">
                      {t(TERM_EXPLANATION_KEYS.CPMK)} {t(TERM_EXPLANATION_KEYS.CPL)}
                    </span>
                  </caption>
                  <thead className="bg-[var(--bg-canvas)] text-[var(--text-ink-3)]">
                    <tr>
                      <th className="px-3 py-2" title={t(TERM_EXPLANATION_KEYS.CPMK)}>CPMK</th>
                      <th className="px-3 py-2" title={t(TERM_EXPLANATION_KEYS.CPL)}>CPL</th>
                      <th className="px-3 py-2">{t('courseOv.weeks')}</th>
                      <th className="px-3 py-2">{t('courseOv.coverage')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(coverageRows ??
                      course.cpmkOutcomes.map((outcome) => {
                        const linked = course.sections.filter(
                          (section) =>
                            outcome.linkedSectionIds.includes(section.id) ||
                            section.cpmkCodes?.includes(outcome.code)
                        );
                        return {
                          code: outcome.code,
                          cplCode: outcome.cplCode,
                          description: outcome.description,
                          assessed: linked.some((section) => Boolean(section.assessmentNote?.trim())),
                          sections: linked.map((section) => ({
                            id: section.id,
                            week: section.week,
                            assessmentNote: section.assessmentNote,
                          })),
                        };
                      })
                    ).map((row) => (
                      <tr key={row.code} className="border-t border-[var(--border-subtle)]">
                        <th className="px-3 py-2 font-medium">{row.code}</th>
                        <td className="px-3 py-2">{row.cplCode}</td>
                        <td className="px-3 py-2 font-mono-tabular">
                          {row.sections.length > 0 ? row.sections.map((s) => t('courseOv.weekShort', { week: s.week })).join(', ') : '-'}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                              row.assessed
                                ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                                : 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
                            }`}
                          >
                            {row.assessed ? t('courseOv.assessed') : t('courseOv.noAssessment')}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <AnimatedAccordion open={importSyllabusOpen}>
                <div className="p-4 rounded-2xl bg-[var(--bg-canvas)] space-y-2.5">
                  <label className="block text-xs font-semibold text-[var(--text-ink-2)]">
                    {t('courseOv.importLabel')}
                  </label>
                  <textarea
                    rows={3}
                    value={importSyllabusText}
                    onChange={(e) => setImportSyllabusText(e.target.value)}
                    placeholder={
                      'Einkaufen & Dativ | Artikel, Mengenangaben & Dialog | Grammatik-Quiz\nGesundheit & Arzttermin | Modalverben & Körperteile'
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-surface)] text-xs font-mono"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setImportSyllabusOpen(false);
                        setRpsDiffChanges([]);
                      }}
                      className="px-3 py-1.5 rounded-full text-xs text-[var(--text-ink-3)]"
                    >
                      {t('common.cancel')}
                    </button>
                    <button
                      type="button"
                      onClick={handlePreviewRpsDiff}
                      className="px-3.5 py-1.5 rounded-full text-xs font-semibold bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink-2)]"
                    >
                      {t('courseOv.previewDiff')}
                    </button>
                    <button
                      type="button"
                      onClick={handleImportSyllabus}
                      className="px-4 py-1.5 rounded-full text-xs font-semibold bg-[var(--brand-action)] text-white"
                    >
                      {t('courseOv.import')}
                    </button>
                  </div>

                  {rpsDiffChanges.length > 0 && (
                    <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
                      <p className="text-xs font-semibold text-[var(--text-ink)]">
                        {t('courseOv.reviewDiff', { count: rpsDiffChanges.length })}
                      </p>
                      {rpsDiffChanges.map((change) => (
                        <div
                          key={change.id}
                          className="p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-[var(--text-ink)] truncate">
                              {change.after
                                ? `${t('courseOv.weekShort', { week: change.after.week })}: ${change.after.title}`
                                : t('courseOv.removeChange', { title: change.before?.title ?? '' })}
                            </p>
                            {change.before && change.after && (
                              <p className="text-[11px] text-[var(--text-ink-3)] truncate">
                                {t('courseOv.was', { title: change.before.title, topic: change.before.topic })}
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setRpsDecisions((prev) => ({ ...prev, [change.id]: 'accept' }))}
                              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                                rpsDecisions[change.id] === 'accept'
                                  ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                                  : 'bg-[var(--bg-canvas)] text-[var(--text-ink-3)]'
                              }`}
                            >
                              {t('courseOv.accept')}
                            </button>
                            <button
                              type="button"
                              onClick={() => setRpsDecisions((prev) => ({ ...prev, [change.id]: 'reject' }))}
                              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                                rpsDecisions[change.id] === 'reject'
                                  ? 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]'
                                  : 'bg-[var(--bg-canvas)] text-[var(--text-ink-3)]'
                              }`}
                            >
                              {t('courseOv.reject')}
                            </button>
                          </div>
                        </div>
                      ))}
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={handleApplyRpsDiff}
                          className="px-4 py-1.5 rounded-full text-xs font-semibold bg-[var(--brand-action)] text-white"
                        >
                          {t('courseOv.applyDecisions')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </AnimatedAccordion>

              <AnimatedAccordion open={addingWeek}>
                <form
                  onSubmit={handleAddSyllabusSection}
                  className="p-4 rounded-2xl bg-[var(--bg-canvas)] grid grid-cols-1 sm:grid-cols-4 gap-3"
                >
                  <input
                    required
                    value={weekTitle}
                    onChange={(e) => setWeekTitle(e.target.value)}
                    placeholder={t('courseOv.weekTitlePlaceholder')}
                    className="px-3 py-2 rounded-xl bg-[var(--bg-surface)] text-xs"
                  />
                  <input
                    value={weekTopic}
                    onChange={(e) => setWeekTopic(e.target.value)}
                    placeholder={t('courseOv.keyConceptsPlaceholder')}
                    className="px-3 py-2 rounded-xl bg-[var(--bg-surface)] text-xs"
                  />
                  <select
                    value={weekGoal}
                    onChange={(e) => setWeekGoal(e.target.value)}
                    className="px-3 py-2 rounded-xl bg-[var(--bg-surface)] text-xs"
                  >
                    {course.cpmkOutcomes.map((o) => (
                      <option key={o.code} value={o.code}>
                        {o.code}
                      </option>
                    ))}
                  </select>
                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      className="flex-1 py-2 rounded-xl text-xs font-semibold bg-[var(--brand-action)] text-white"
                    >
                      {t('common.save')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setAddingWeek(false)}
                      className="px-2.5 py-2 rounded-xl text-xs text-[var(--text-ink-3)]"
                    >
                      {t('common.cancel')}
                    </button>
                  </div>
                </form>
              </AnimatedAccordion>

              {aiSyllabusDraft && (
                <div className="p-4 rounded-2xl bg-[var(--brand-tint-soft)] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[var(--brand-900)]">
                      {t('courseOv.aiSuggestionsTitle')}
                    </span>
                    <button
                      type="button"
                      onClick={() => setAiSyllabusDraft(null)}
                      className="text-xs font-semibold text-[var(--brand-text)]"
                    >
                      {t('common.close')}
                    </button>
                  </div>
                  <p className="text-xs text-[var(--text-ink-2)] whitespace-pre-wrap leading-relaxed">
                    {aiSyllabusDraft}
                  </p>
                  {aiSyllabusSources.length > 0 && (
                    <p className="text-[11px] text-[var(--text-ink-3)] pt-1 border-t border-[var(--border-subtle)]">
                      {t('courseOv.sources', { files: aiSyllabusSources.map((s) => s.fileName).join(', ') })}
                    </p>
                  )}
                </div>
              )}

              {/* Clean Weekly Outline List */}
              <div className="divide-y divide-[var(--border-subtle)] rounded-2xl bg-[var(--bg-canvas)]/70 px-4">
                {course.sections.map((sec) => (
                  <div
                    key={sec.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <span className="font-mono-tabular font-bold text-[var(--brand-text)] shrink-0">
                        {t('courseOv.weekShort', { week: sec.week })}
                      </span>
                      <div className="min-w-0">
                        <p className="font-semibold text-[var(--text-ink)]">{sec.title}</p>
                        <p className="text-[var(--text-ink-3)] mt-0.5">{sec.topic}</p>
                      </div>
                    </div>
                    <span className="text-[11px] font-medium text-[var(--text-ink-3)] shrink-0">
                      {sec.learningActivity}
                    </span>
                  </div>
                ))}
              </div>

              {/* Student AI Helper Settings */}
              <div className="p-4 rounded-2xl bg-[var(--bg-canvas)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-[var(--text-ink)]">{t('courseOv.aiLimitsTitle')}</p>
                  <p className="text-[11px] text-[var(--text-ink-3)]">
                    {t('courseOv.aiLimitsDesc')}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <label className="inline-flex items-center gap-2 text-[var(--text-ink-2)] font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={course.studentAILimits.enabled}
                      onChange={(e) =>
                        updateCourseAILimits(course.id, {
                          ...course.studentAILimits,
                          enabled: e.target.checked,
                        })
                      }
                      className="rounded text-[var(--brand-text)]"
                    />
                    {t('courseOv.enabled')}
                  </label>
                  {(['assistant', 'practice'] as const).map((feature) => (
                    <label key={feature} className="inline-flex items-center gap-2 text-[var(--text-ink-2)] font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={(course.studentAILimits.allowedFeatures ?? ['assistant', 'practice']).includes(feature)}
                        onChange={(e) => {
                          const current = course.studentAILimits.allowedFeatures ?? ['assistant', 'practice'];
                          const allowedFeatures = e.target.checked
                            ? [...new Set([...current, feature])]
                            : current.filter((item) => item !== feature);
                          updateCourseAILimits(course.id, { ...course.studentAILimits, allowedFeatures });
                        }}
                        className="rounded text-[var(--brand-text)]"
                      />
                      {feature === 'assistant' ? t('courseOv.featureAssistant') : t('courseOv.featurePractice')}
                    </label>
                  ))}
                  <label className="inline-flex items-center gap-2 text-[var(--text-ink-2)] font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={course.studentAILimits.hintsOnly}
                      onChange={(e) =>
                        updateCourseAILimits(course.id, {
                          ...course.studentAILimits,
                          hintsOnly: e.target.checked,
                        })
                      }
                      className="rounded text-[var(--brand-text)]"
                    />
                    {t('courseOv.hintsOnly')}
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-[var(--text-ink-2)]">
                    {t('courseOv.dailyCap')}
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
                      className="w-16 px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] font-mono-tabular text-xs"
                    />
                  </label>
                </div>
              </div>
            </div>
          </AnimatedAccordion>
        </section>
      )}

      {/* Lesson Reader Modal */}
      <AnimatedModal
        open={Boolean(selectedLesson)}
        onBackdropClick={closeLessonModal}
        ariaLabel={selectedLesson?.title}
        scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
        panelClassName={`bg-[var(--bg-surface)] rounded-[28px] shadow-2xl w-full max-h-[86vh] flex flex-col overflow-hidden ${
          selectedLesson?.elements && selectedLesson.elements.length > 0
            ? 'max-w-4xl'
            : 'max-w-2xl'
        }`}
      >
        {selectedLesson && (
          <>
            <div className="px-6 py-5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--brand-text)]">
                  {t('courseOv.lessonMeta', {
                    week: selectedLesson.week,
                    topic: selectedLesson.topic,
                    duration: selectedLesson.duration,
                  })}
                </p>
                <h3 className="text-lg font-bold text-[var(--text-ink)] truncate mt-0.5">
                  {selectedLesson.title}
                </h3>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {role === 'dosen' && (
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = selectedLesson.id;
                      setSelectedLesson(null);
                      navigate({
                        view: 'builder',
                        courseId: course.id,
                        targetType: 'lesson',
                        targetId,
                      });
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--brand-tint)] hover:bg-[var(--brand-tint)] text-[var(--brand-text)] text-xs font-semibold transition-colors whitespace-nowrap"
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    <span>{t('courseOv.editVisual')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={closeLessonModal}
                  aria-label={t('courseOv.closeLesson')}
                  className="w-9 h-9 rounded-full bg-[var(--bg-canvas)] hover:bg-[var(--border-strong)]/70 flex items-center justify-center text-[var(--text-ink-3)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-6 overflow-y-auto space-y-5 text-sm text-[var(--text-ink-2)] leading-relaxed">
              {selectedLesson.elements && selectedLesson.elements.length > 0 ? (
                <VisualBlocksRenderer elements={selectedLesson.elements} />
              ) : (
                <>
                  {selectedLesson.contentBlocks.map((block, i) => (
                    <p key={i}>{block}</p>
                  ))}

                  {selectedLesson.slides && selectedLesson.slides.length > 0 && (
                    <div className="space-y-2.5 pt-2">
                      <p className="text-xs font-bold text-[var(--text-ink-3)]">{t('courseOv.slideHighlights')}</p>
                      {selectedLesson.slides.map((sl, idx) => (
                        <div key={idx} className="p-4 rounded-2xl bg-[var(--bg-canvas)]">
                          <p className="font-bold text-[var(--text-ink)] text-xs">{sl.title}</p>
                          <ul className="mt-1.5 list-disc list-inside text-xs text-[var(--text-ink-2)] space-y-1">
                            {sl.points.map((pt, j) => (
                              <li key={j}>{pt}</li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}

              {selectedLesson.attachments.length > 0 && (
                <div className="pt-2 space-y-2">
                  <p className="text-xs font-bold text-[var(--text-ink-3)]">{t('courseOv.downloads')}</p>
                  {selectedLesson.attachments.map((att) => (
                    <button
                      key={att.id}
                      type="button"
                      onClick={() => downloadTextFile(att.name, att.content)}
                      className="w-full px-4 py-3 rounded-2xl bg-[var(--bg-canvas)] hover:bg-[var(--brand-tint)] flex items-center justify-between text-xs transition-colors"
                    >
                      <span className="font-semibold text-[var(--text-ink)]">{att.name}</span>
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--brand-text)]">
                        {att.size} <Download className="w-3.5 h-3.5" />
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-[var(--border-subtle)] flex items-center justify-between">
              {role === 'mahasiswa' ? (
                <button
                  type="button"
                  onClick={() => {
                    toggleLessonComplete(selectedLesson.id);
                    setSelectedLesson({
                      ...selectedLesson,
                      completed: !selectedLesson.completed,
                    });
                  }}
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold transition-colors ${
                    selectedLesson.completed
                      ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                      : 'bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] hover:bg-[var(--semantic-success-solid-hover)]'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{selectedLesson.completed ? t('courseOv.completed') : t('courseOv.markAsComplete')}</span>
                </button>
              ) : (
                <span className="text-xs font-mono-tabular text-[var(--text-ink-3)]">
                  {t('courseOv.studentsCompleted', { count: selectedLesson.studentsCompletedCount })}
                </span>
              )}
              <button
                type="button"
                onClick={closeLessonModal}
                className="px-4 py-2 rounded-full text-xs font-semibold bg-[var(--bg-canvas)] text-[var(--text-ink-2)] hover:bg-[var(--border-strong)]/70"
              >
                {t('common.close')}
              </button>
            </div>
          </>
        )}
      </AnimatedModal>

      {/* Add Lesson Modal */}
      <AnimatedModal
        open={addLessonOpen}
        onBackdropClick={() => setAddLessonOpen(false)}
        scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
        panelClassName="bg-[var(--bg-surface)] rounded-[28px] shadow-2xl max-w-lg w-full overflow-hidden"
      >
            <div className="px-6 py-5 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <h3 className="text-base font-bold text-[var(--text-ink)]">{t('courseOv.addLesson')}</h3>
              <button
                type="button"
                onClick={() => setAddLessonOpen(false)}
                aria-label={t('common.close')}
                className="w-8 h-8 rounded-full bg-[var(--bg-canvas)] flex items-center justify-center text-[var(--text-ink-3)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddLesson} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                  {t('courseOv.lessonTitle')}
                </label>
                <input
                  required
                  value={newLessonTitle}
                  onChange={(e) => setNewLessonTitle(e.target.value)}
                  placeholder="Perfekt mit haben und sein (A2)"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-canvas)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                    {t('courseOv.week')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={16}
                    value={newLessonWeek}
                    onChange={(e) => setNewLessonWeek(Number(e.target.value) || 1)}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-canvas)] text-sm font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                    {t('courseOv.type')}
                  </label>
                  <select
                    value={newLessonType}
                    onChange={(e) => setNewLessonType(e.target.value as LessonType)}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-canvas)] text-sm"
                  >
                    <option value="reading">{t('courseOv.type.reading')}</option>
                    <option value="slides">{t('courseOv.type.slides')}</option>
                    <option value="video">{t('courseOv.type.video')}</option>
                    <option value="lab">{t('courseOv.type.lab')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                    {t('courseOv.duration')}
                  </label>
                  <input
                    value={newLessonDuration}
                    onChange={(e) => setNewLessonDuration(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-canvas)] text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                  {t('courseOv.topic')}
                </label>
                <input
                  value={newLessonTopic}
                  onChange={(e) => setNewLessonTopic(e.target.value)}
                  placeholder="Grammatik A2"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-canvas)] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                  {t('courseOv.lessonContent')}
                </label>
                <textarea
                  rows={4}
                  value={newLessonContent}
                  onChange={(e) => setNewLessonContent(e.target.value)}
                  placeholder={t('courseOv.contentPlaceholder')}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-canvas)] text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddLessonOpen(false)}
                  className="px-4 py-2 rounded-full text-xs font-semibold text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)]"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-full text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
                >
                  {t('courseOv.publishLesson')}
                </button>
              </div>
            </form>
      </AnimatedModal>
    </div>
  );
};
