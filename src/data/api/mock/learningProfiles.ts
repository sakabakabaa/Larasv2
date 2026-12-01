import type { LearningProfilesApi, StudentLearningProfileInput } from '../types';
import type { StudentLearningProfile } from '../../../types/lms';
import { MockStore } from './state';

export function createMockLearningProfilesApi(store: MockStore): LearningProfilesApi {
  const profiles = new Map<string, StudentLearningProfile>();

  const defaultFor = (studentId: string): StudentLearningProfile => ({
    id: `slp-mock-${studentId}`,
    studentId,
    goals: '',
    priorExperience: '',
    confidence: 3,
    preferredExplanationLanguage: 'id',
    supportStyle: 'step_by_step',
    entryCefrLevel: 'none',
    onboardingPromptedAt: null,
    sharedWithLecturer: false,
    sharedUpdatedAt: null,
  });

  return {
    getMine() {
      return store.runQuery(() => {
        const studentId = store.currentUser?.id ?? 'stu-mock';
        return { profile: { ...(profiles.get(studentId) ?? defaultFor(studentId)) } };
      });
    },
    updateMine(input: StudentLearningProfileInput, requestId) {
      return store.runMutation(
        'learningProfiles.updateMine',
        requestId ?? `mock-slp-${Date.now()}`,
        () => {
          const studentId = store.currentUser?.id ?? 'stu-mock';
          const prev = profiles.get(studentId) ?? defaultFor(studentId);
          const now = new Date().toISOString();
          const next: StudentLearningProfile = {
            ...prev,
            goals: input.goals ?? prev.goals,
            priorExperience: input.priorExperience ?? prev.priorExperience,
            confidence: input.confidence ?? prev.confidence,
            preferredExplanationLanguage:
              input.preferredExplanationLanguage ?? prev.preferredExplanationLanguage,
            supportStyle: input.supportStyle ?? prev.supportStyle,
            entryCefrLevel: input.entryCefrLevel ?? prev.entryCefrLevel ?? 'none',
            onboardingPromptedAt: input.markOnboardingPrompted ? now : prev.onboardingPromptedAt ?? null,
            sharedWithLecturer: input.sharedWithLecturer ?? prev.sharedWithLecturer,
            sharedUpdatedAt:
              input.sharedWithLecturer !== undefined &&
              input.sharedWithLecturer !== prev.sharedWithLecturer
                ? now
                : prev.sharedUpdatedAt ?? null,
            updatedAt: now,
          };
          profiles.set(studentId, next);
          return { profile: { ...next } };
        }
      );
    },
    listCourseSharingStatuses() {
      return store.runQuery(() => {
        const sharedByStudentId: Record<string, boolean> = {};
        for (const [sid, p] of profiles.entries()) {
          sharedByStudentId[sid] = p.sharedWithLecturer;
        }
        return { sharedByStudentId };
      });
    },
    getStudentProfileForCourse(_courseId, studentId) {
      return store.runQuery(() => {
        const p = profiles.get(studentId);
        if (!p || !p.sharedWithLecturer) {
          return { shared: false, profile: null };
        }
        return { shared: true, profile: { ...p } };
      });
    },
  };
}
