import React from 'react';
import { LayoutGrid, Sparkles } from 'lucide-react';
import { generateRequestId, getApi } from '../data/api';
import { useLMS } from '../context/LMSContext';
import { useI18n } from '../i18n';
import { LessonReader } from './activities/LessonReader';
import { LogoLoader, NotFoundState } from './states';
import { BackButton } from './ui/BackButton';

interface LessonViewProps {
  courseId: string;
  lessonId: string;
}

/**
 * Dedicated lesson page (replaces the old lesson pop-up). The reading experience itself lives in
 * `LessonReader`, which the Builder preview shares.
 */
export const LessonView: React.FC<LessonViewProps> = ({ courseId, lessonId }) => {
  const {
    role,
    authUser,
    currentStudent,
    lessons,
    workspaceLoading,
    getCourseById,
    toggleLessonComplete,
    refreshWorkspace,
    openAssistantWithContext,
    pushToast,
    navigate,
  } = useLMS();
  const { locale, t } = useI18n();
  const isEn = locale === 'en';

  const course = getCourseById(courseId);
  const lesson = lessons.find((l) => l.id === lessonId && l.courseId === courseId);

  if (workspaceLoading && (!course || !lesson)) {
    return <LogoLoader skeleton="detail" label={t('states.loading.lesson')} />;
  }

  if (!course || !lesson) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-4">
        <BackButton fallback={{ view: 'course', courseId, tab: 'materi' }} variant="link" />
        <NotFoundState
          title={t('lesson.page.notFoundTitle')}
          description={t('lesson.page.notFoundDescription')}
          actionLabel={t('lesson.page.backToMaterials')}
          onBack={() => navigate({ view: 'course', courseId, tab: 'materi' })}
        />
      </div>
    );
  }

  const canStudentAskAi =
    role === 'mahasiswa' &&
    Boolean(course.studentAILimits?.enabled) &&
    (course.studentAILimits.allowedFeatures ?? ['assistant', 'practice']).includes('assistant');

  return (
    <LessonReader
      key={lesson.id}
      lesson={lesson}
      role={role}
      viewerId={authUser?.id ?? currentStudent?.id}
      backSlot={<BackButton fallback={{ view: 'course', courseId: course.id, tab: 'materi' }} variant="link" />}
      headerAction={
        role === 'dosen' ? (
          <button
            type="button"
            onClick={() =>
              navigate({
                view: 'builder',
                courseId: course.id,
                targetType: 'lesson',
                targetId: lesson.id,
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--brand-text)] text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>{t('courseOv.editVisual')}</span>
          </button>
        ) : canStudentAskAi ? (
          <button
            type="button"
            onClick={() =>
              openAssistantWithContext({
                courseId: course.id,
                mode: 'assistant',
                prompt: isEn
                  ? `Explain the key concepts from Week ${lesson.week} lesson "${lesson.title}" and give me 2 simple examples: `
                  : `Jelaskan konsep utama dari materi Minggu ${lesson.week} "${lesson.title}" dan berikan 2 contoh sederhana: `,
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--brand-action)]/30 bg-[var(--brand-tint)] text-[var(--brand-text)] hover:opacity-90 text-xs font-semibold transition-opacity whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{isEn ? 'Ask AI' : 'Tanya AI'}</span>
          </button>
        ) : undefined
      }
      onToggleComplete={() => void toggleLessonComplete(lesson.id)}
      onSavePlanMeta={async (patch) => {
        const res = await getApi().courses.updateLessonPlanMeta(
          lesson.id,
          patch,
          generateRequestId()
        );
        if (!res.ok) {
          pushToast(res.error.message, 'error');
          return;
        }
        pushToast(t('lessonPlanMeta.savedToast'), 'success');
        await refreshWorkspace();
      }}
    />
  );
};
