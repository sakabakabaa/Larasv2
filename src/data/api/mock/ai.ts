import { AgentTask } from '../../../types/lms';
import { canStudentSeeFile } from '../../../shared/fileVisibility';
import {
  DEFAULT_AI_QUOTA_POLICY,
  combineQuotaStatuses,
  computeQuotaStatus,
  getMonthBounds,
  getRangeBounds,
  normalizeQuotaDefaults,
  type AiQuotaDefaults,
  type AiUsageRange,
} from '../../../shared/aiUsageQuotas';
import { AiApi, ApiError } from '../types';
import {
  deriveStudentThreadTitle,
  type StudentStudioThreadDetail,
  type StudentStudioTurn,
} from '../../../shared/studentStudio';
import { getMockStudentSectionId } from './files';
import { MockStore } from './state';

const mockStudentThreads = new Map<string, StudentStudioThreadDetail>();

let mockQuotaDefaults: AiQuotaDefaults = { ...DEFAULT_AI_QUOTA_POLICY };
const mockLecturerOverrides = new Map<
  string,
  { monthlyTokenLimit: number | null; monthlyGenerationLimit: number | null; note: string | null }
>();

export function createMockAiApi(store: MockStore): AiApi {
  return {
    status() {
      return store.runQuery(() => {
        if (!store.currentUser || (store.currentUser.role !== 'dosen' && store.currentUser.role !== 'admin')) {
          throw new ApiError({
            code: 'FORBIDDEN',
            status: 403,
            message: 'Lecturer or administrator access required.',
          });
        }
        const defaultProvider =
          store.aiProviders.find((p) => p.id === store.aiDefaultProviderId && p.active !== false) ??
          store.aiProviders[0];
        const resolveFeature = (key: keyof typeof store.aiRouting) => {
          const choice = store.aiRouting[key];
          const prov =
            store.aiProviders.find((p) => p.id === choice.providerId && p.active !== false) ??
            defaultProvider;
          return {
            providerName: prov?.name ?? 'Gemini (Server Env)',
            model: choice.model || prov?.model || 'gemini-2.5-flash',
            configured: Boolean(prov),
          };
        };
        return {
          configured: store.aiProviders.some((p) => p.active !== false),
          geminiConfigured: true,
          defaultProviderName: defaultProvider?.name ?? 'Gemini (Server Env)',
          defaultModel: defaultProvider?.model ?? 'gemini-2.5-flash',
          features: {
            lecturerAssistant: resolveFeature('lecturerAssistant'),
            gradingDraft: resolveFeature('gradingDraft'),
            rpsAndActivity: resolveFeature('rpsAndActivity'),
            studentAssistant: resolveFeature('studentAssistant'),
            practiceAndQuiz: resolveFeature('practiceAndQuiz'),
          },
        };
      });
    },
    getLecturerUsage() {
      return store.runQuery(() => {
        store.assertDosen();
        const month = getMonthBounds();
        const uid = store.currentUser?.id ?? 'lecturer-1';
        const override = mockLecturerOverrides.get(uid);
        const tokenLimit = override?.monthlyTokenLimit ?? mockQuotaDefaults.monthlyTokenLimit;
        const generationLimit =
          override?.monthlyGenerationLimit ?? mockQuotaDefaults.monthlyGenerationLimit;
        const tokensUsed = 48_200;
        const generationsUsed = 14;
        const tEval = computeQuotaStatus(tokensUsed, tokenLimit, mockQuotaDefaults.warningThresholdPct);
        const gEval = computeQuotaStatus(
          generationsUsed,
          generationLimit,
          mockQuotaDefaults.warningThresholdPct
        );
        return {
          monthKey: month.monthKey,
          resetsAt: month.resetsAt,
          tokensUsed,
          tokenLimit,
          tokenPct: tEval.pct,
          generationsUsed,
          generationLimit,
          generationPct: gEval.pct,
          requestsThisMonth: 38,
          warningThresholdPct: mockQuotaDefaults.warningThresholdPct,
          tokenStatus: tEval.status,
          generationStatus: gEval.status,
          status: combineQuotaStatuses(tEval.status, gEval.status),
          hasCustomOverride: Boolean(override),
          overrideNote: override?.note ?? null,
          byFeature: [
            { feature: 'lecturerAssistant', tokens: 32_400, requests: 24, sharePct: 67 },
            { feature: 'gradingDraft', tokens: 10_200, requests: 9, sharePct: 21 },
            { feature: 'rpsAndActivity', tokens: 5_600, requests: 5, sharePct: 12 },
          ],
        };
      });
    },
    getAdminUsage(range: AiUsageRange = 'month') {
      return store.runQuery(() => {
        store.assertAdmin();
        const month = getMonthBounds();
        const bounds = getRangeBounds(range);
        const dailySeries = bounds.days.map((day, idx) => ({
          day,
          tokens: 6_500 + ((idx * 3_100) % 14_000),
          requests: 6 + (idx % 9),
          generations: 1 + (idx % 4),
        }));
        const totalTokens = dailySeries.reduce((s, d) => s + d.tokens, 0);
        const totalRequests = dailySeries.reduce((s, d) => s + d.requests, 0);
        const totalGenerations = dailySeries.reduce((s, d) => s + d.generations, 0);
        const override = mockLecturerOverrides.get('u-dosen-1');
        const tokenLimit = override?.monthlyTokenLimit ?? mockQuotaDefaults.monthlyTokenLimit;
        const generationLimit =
          override?.monthlyGenerationLimit ?? mockQuotaDefaults.monthlyGenerationLimit;
        const tEval = computeQuotaStatus(48_200, tokenLimit, mockQuotaDefaults.warningThresholdPct);
        const gEval = computeQuotaStatus(14, generationLimit, mockQuotaDefaults.warningThresholdPct);
        const status = combineQuotaStatuses(tEval.status, gEval.status);
        return {
          range,
          startDay: bounds.startDay,
          endDay: bounds.endDay,
          monthKey: month.monthKey,
          resetsAt: month.resetsAt,
          geminiConfigured: true,
          activeProviderCount: store.aiProviders.filter((p) => p.active !== false).length,
          totals: {
            tokens: totalTokens,
            requests: totalRequests,
            generations: totalGenerations,
            activeLecturers: 1,
            nearLimitLecturers: status === 'approaching' ? 1 : 0,
            overLimitLecturers: status === 'exceeded' ? 1 : 0,
            prevTokens: Math.round(totalTokens * 0.88),
            prevRequests: Math.round(totalRequests * 0.9),
            tokenDeltaPct: 14,
            lecturerTokens: Math.round(totalTokens * 0.78),
            lecturerRequests: Math.round(totalRequests * 0.7),
            studentTokens: Math.round(totalTokens * 0.22),
            studentRequests: Math.round(totalRequests * 0.3),
            activeStudents: 2,
          },
          dailySeries,
          byFeature: [
            { feature: 'lecturerAssistant', tokens: Math.round(totalTokens * 0.54), requests: Math.round(totalRequests * 0.48), sharePct: 54 },
            { feature: 'gradingDraft', tokens: Math.round(totalTokens * 0.24), requests: Math.round(totalRequests * 0.22), sharePct: 24 },
            { feature: 'studentAssistant', tokens: Math.round(totalTokens * 0.22), requests: Math.round(totalRequests * 0.3), sharePct: 22 },
          ],
          byModel: [
            {
              providerId: 'builtin-gemini',
              providerName: 'LARAS Built-In Gemini',
              model: 'gemini-4-hydrogen',
              tokens: totalTokens,
              requests: totalRequests,
              sharePct: 100,
            },
          ],
          quotaDefaults: { ...mockQuotaDefaults },
          lecturers: [
            {
              lecturerId: 'u-dosen-1',
              name: 'Dr. Larasati',
              email: 'larasati@university.edu',
              initials: 'DL',
              rangeTokens: Math.round(totalTokens * 0.78),
              rangeRequests: Math.round(totalRequests * 0.7),
              rangeGenerations: totalGenerations,
              monthlyTokens: 48_200,
              tokenLimit,
              tokenPct: tEval.pct,
              monthlyGenerations: 14,
              generationLimit,
              generationPct: gEval.pct,
              status,
              hasCustomOverride: Boolean(override),
              overrideTokenLimit: override?.monthlyTokenLimit ?? null,
              overrideGenerationLimit: override?.monthlyGenerationLimit ?? null,
              overrideNote: override?.note ?? null,
              topFeature: 'lecturerAssistant',
              lastActiveDay: bounds.endDay,
            },
          ],
          students: [
            {
              studentId: 'stu-maya',
              name: 'Maya Sari',
              nim: '2401001',
              email: 'maya@student.edu',
              initials: 'MS',
              rangeTokens: Math.round(totalTokens * 0.14),
              rangeRequests: Math.max(1, Math.round(totalRequests * 0.18)),
              monthlyTokens: 14_200,
              monthlyRequests: 18,
              coursesUsed: [
                {
                  courseId: 'jr-241',
                  courseCode: 'JR241',
                  requests: 18,
                  tokens: 14_200,
                },
              ],
              lastActiveDay: bounds.endDay,
            },
            {
              studentId: 'stu-rafi',
              name: 'Rafi Pratama',
              nim: '2401002',
              email: 'rafi@student.edu',
              initials: 'RP',
              rangeTokens: Math.round(totalTokens * 0.08),
              rangeRequests: Math.max(1, Math.round(totalRequests * 0.12)),
              monthlyTokens: 8_400,
              monthlyRequests: 11,
              coursesUsed: [
                {
                  courseId: 'jr-241',
                  courseCode: 'JR241',
                  requests: 11,
                  tokens: 8_400,
                },
              ],
              lastActiveDay: bounds.endDay,
            },
          ],
          courses: [
            {
              courseId: 'jr-241',
              code: 'JR241',
              title: 'Deutsch A1',
              lecturerName: 'Dr. Larasati',
              studentRequests: Math.max(2, Math.round(totalRequests * 0.3)),
              studentTokens: Math.round(totalTokens * 0.22),
              uniqueStudents: 2,
              lastActiveDay: bounds.endDay,
            },
          ],
        };
      });
    },
    updateQuotaDefaults(payload, requestId) {
      return store.runMutation('ai.updateQuotaDefaults', requestId, () => {
        store.assertAdmin();
        mockQuotaDefaults = normalizeQuotaDefaults(payload);
        return { quotaDefaults: { ...mockQuotaDefaults } };
      });
    },
    setLecturerQuotaOverride(lecturerId, payload, requestId) {
      return store.runMutation('ai.setLecturerQuotaOverride', requestId, () => {
        store.assertAdmin();
        const next = {
          monthlyTokenLimit: payload.monthlyTokenLimit,
          monthlyGenerationLimit: payload.monthlyGenerationLimit,
          note: payload.note ?? null,
        };
        mockLecturerOverrides.set(lecturerId, next);
        return {
          override: {
            lecturerId,
            ...next,
            updatedBy: store.currentUser?.id ?? 'admin',
            updatedAt: new Date().toISOString(),
          },
        };
      });
    },
    resetLecturerQuotaOverride(lecturerId, requestId) {
      return store.runMutation('ai.resetLecturerQuotaOverride', requestId, () => {
        store.assertAdmin();
        mockLecturerOverrides.delete(lecturerId);
        return { ok: true };
      });
    },
    getSettings() {
      return store.runQuery(() => {
        store.assertAdmin();
        return {
          providers: JSON.parse(JSON.stringify(store.aiProviders)),
          routing: JSON.parse(JSON.stringify(store.aiRouting)),
          usage: { totalRequests: 12, estimatedTokens: 4800, byFeature: { lecturerAssistant: 5 } },
          geminiConfigured: true,
          defaultProviderId: store.aiDefaultProviderId,
        };
      });
    },
    listProviderModels() {
      return store.runQuery(() => {
        store.assertAdmin();
        return {
          models: ['gemini-2.5-flash', 'gemini-2.5-pro'],
        };
      });
    },
    saveProvider(payload, requestId) {
      return store.runMutation('ai.saveProvider', requestId, () => {
        store.assertAdmin();
        const provider = {
          id: `prov-${Date.now().toString(36)}`,
          name: payload.name,
          kind: payload.kind,
          baseUrl: payload.baseUrl,
          model: payload.model,
          apiKeyMasked: payload.apiKey ? `${payload.apiKey.slice(0, 4)}...mock` : null,
          active: true,
        };
        store.aiProviders = [...store.aiProviders, provider];
        return { provider, providers: store.aiProviders };
      });
    },
    updateProvider(providerId, patch, requestId) {
      return store.runMutation('ai.updateProvider', requestId, () => {
        store.assertAdmin();
        const idx = store.aiProviders.findIndex((p) => p.id === providerId);
        if (idx < 0) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Provider not found.' });
        const existing = store.aiProviders[idx];
        const updated = {
          ...existing,
          ...(patch.name !== undefined ? { name: patch.name } : {}),
          ...(patch.baseUrl !== undefined ? { baseUrl: patch.baseUrl } : {}),
          ...(patch.model !== undefined ? { model: patch.model } : {}),
          ...(patch.apiKey !== undefined ? { apiKeyMasked: `${patch.apiKey.slice(0, 4)}...mock` } : {}),
          ...(patch.active !== undefined ? { active: patch.active } : {}),
        };
        store.aiProviders = store.aiProviders.map((p, i) => (i === idx ? updated : p));
        return { provider: updated, providers: store.aiProviders };
      });
    },
    deleteProvider(providerId, requestId) {
      return store.runMutation('ai.deleteProvider', requestId, () => {
        store.assertAdmin();
        if (providerId === 'builtin-gemini') {
          throw new ApiError({ code: 'VALIDATION_ERROR', status: 400, message: 'Built-in Gemini provider cannot be deleted.' });
        }
        store.aiProviders = store.aiProviders.filter((p) => p.id !== providerId);
        return { ok: true, providers: store.aiProviders };
      });
    },
    testProvider(providerId, requestId) {
      return store.runMutation('ai.testProvider', requestId, () => {
        store.assertAdmin();
        const prov = store.aiProviders.find((p) => p.id === providerId);
        if (!prov) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Provider not found.' });
        return { ok: true, models: [prov.model, 'gpt-4o-mini'], manualEntry: false };
      });
    },
    updateRouting(patch, requestId) {
      return store.runMutation('ai.updateRouting', requestId, () => {
        store.assertAdmin();
        if (patch.routing) store.aiRouting = patch.routing;
        if (patch.defaultProviderId !== undefined) {
          store.aiDefaultProviderId = patch.defaultProviderId;
        }
        return { ok: true };
      });
    },
    lecturerAssistant(payload, requestId) {
      return store.runMutation('ai.lecturerAssistant', requestId, () => {
        store.assertDosen();
        if (payload.attachment?.contentBase64) {
          const mockProposal = {
            id: `prop-mock-rps-${Date.now().toString(36)}`,
            actionType: 'create_course_with_rps' as const,
            courseId: payload.courseId ?? '',
            summary: `Create course "JR246 · SCHREIBEN A2" with full RPS (16 weeks, 8 CPMKs)`,
            payload: {
              code: 'JR246',
              title: 'SCHREIBEN A2',
              semester: '2025/2026 Genap',
              curriculumSemester: 2,
              credits: 4,
              sourceFileName: payload.attachment.fileName,
              plan: {
                cplOutcomes: [{ code: 'CPL-1', description: 'Mock CPL from RPS PDF' }],
                cpmkOutcomes: [
                  {
                    code: 'CPMK-1',
                    cplCode: 'CPL-1',
                    description: 'Mock CPMK from RPS PDF',
                    linkedSectionIds: ['sec-rps-w1'],
                    taxonomy: 3,
                    weight: 10,
                  },
                ],
                subCpmkOutcomes: [
                  { code: '1.1', cpmkCode: 'CPMK-1', description: 'Mock Sub-CPMK 1.1' },
                ],
                sections: [
                  {
                    id: 'sec-rps-w1',
                    week: 1,
                    title: 'Pertemuan 1',
                    topic: 'Pengantar Schreiben A2',
                    cpmkCodes: ['CPMK-1'],
                    subCpmkCodes: ['1.1'],
                    learningActivity: 'Diskusi & latihan menulis',
                    assessmentNote: 'Portofolio (5%)',
                  },
                ],
                assessmentComponents: [
                  { code: 'UTS', title: 'Ujian Tengah Semester', weight: 15, kind: 'component' as const },
                  { code: 'UAS', title: 'Ujian Akhir Semester', weight: 15, kind: 'component' as const },
                ],
                courseDetails: { credits: 4 },
              },
            },
          };
          return {
            output: `Parsed **${payload.attachment.fileName}** into a new course proposal (**JR246 · SCHREIBEN A2**). Review and click Confirm to create it.`,
            modelUsed: 'mock-ai-studio',
            toolAction: payload.toolAction,
            sources: [],
            toolsUsed: ['extract_course_and_rps_from_pdf'],
            proposedActions: [mockProposal],
          };
        }
        const courseFiles = store.workspace.files.filter(
          (f) => f.courseId === payload.courseId && f.attachedToAI && !f.trashed
        );
        const sources = courseFiles.slice(0, 2).map((f) => ({ fileId: f.id, fileName: f.name }));
        if (payload.toolAction === 'draft_assignment') {
          return {
            output: JSON.stringify({
              title: 'Schreiben & Grammatik Übung (Mock AI)',
              brief: 'Pelajari bahan bacaan bahasa Jerman di kelas lalu tulis jawaban singkat sesuai rubrik.',
              instructions: ['Baca materi referensi pada berkas kelas.', 'Perhatikan struktur kalimat dan kriteria rubrik.'],
              rubric: [
                {
                  title: 'Grammatik & Satzbau',
                  maxPoints: 50,
                  exemplary: 'Konjugasi verba, kasus, dan posisi kata tepat',
                  proficient: 'Sebagian besar struktur kalimat akurat',
                  developing: 'Masih ada kesalahan tata bahasa yang mengganggu makna',
                },
                {
                  title: 'Aufgabenerfüllung & Wortschatz',
                  maxPoints: 50,
                  exemplary: 'Semua poin terjawab dengan kosakata yang tepat',
                  proficient: 'Poin utama terjawab dengan kosakata memadai',
                  developing: 'Kurang contoh atau poin tugas terlewat',
                },
              ],
            }),
            modelUsed: 'mock-ai-studio',
            toolAction: payload.toolAction,
            sources,
          };
        }
        return {
          output: `[Mock AI ${payload.toolAction}] Draft response for: ${payload.message}`,
          modelUsed: 'mock-ai-studio',
          toolAction: payload.toolAction,
          sources,
          toolsUsed: [],
          proposedActions: [],
        };
      });
    },
    undoLecturerAction(_undoId, requestId) {
      return store.runMutation('ai.undoLecturerAction', requestId, () => ({ ok: true as const, skipped: [] }));
    },
    executeLecturerAction(payload, requestId) {
      return store.runMutation('ai.executeLecturerAction', requestId, () => {
        store.assertDosen();
        const raw = (payload.payload ?? {}) as Record<string, unknown>;
        const title =
          payload.actionType === 'create_course_with_rps'
            ? `${String(raw.code ?? 'NEW101')} · ${String(raw.title ?? 'New Course')}`
            : typeof raw.title === 'string' && raw.title.trim()
              ? raw.title.trim()
              : typeof raw.targetTitle === 'string' && raw.targetTitle.trim()
                ? raw.targetTitle.trim()
                : 'AI Created Item';
        const targetType =
          raw.targetType === 'lesson' || raw.targetType === 'assignment' || raw.targetType === 'live_class'
            ? raw.targetType
            : undefined;
        const entityKind =
          payload.actionType === 'create_course_with_rps'
            ? 'course'
            : payload.actionType === 'create_lesson'
            ? 'lesson'
            : payload.actionType === 'create_assignment'
            ? 'assignment'
            : payload.actionType === 'create_live_session'
            ? 'live_session'
            : payload.actionType === 'update_visual_blocks'
            ? targetType === 'live_class'
              ? 'live_session'
              : targetType ?? 'lesson'
            : payload.actionType === 'create_announcement'
            ? 'announcement'
            : payload.actionType === 'create_exam'
            ? 'exam'
            : payload.actionType === 'update_rps_week'
            ? 'rps'
            : 'attendance';
        const createdId =
          payload.actionType === 'update_visual_blocks' && typeof raw.targetId === 'string' && raw.targetId
            ? raw.targetId
            : `mock-${entityKind}-${Date.now().toString(36)}`;
        const builderTargetType =
          entityKind === 'lesson'
            ? 'lesson'
            : entityKind === 'assignment'
            ? 'assignment'
            : entityKind === 'live_session'
            ? 'live_class'
            : undefined;
        return {
          ok: true as const,
          actionType: payload.actionType,
          courseId: payload.actionType === 'create_course_with_rps' ? createdId : payload.courseId,
          createdId,
          title,
          entityKind,
          draft:
            payload.actionType === 'create_lesson' ||
            payload.actionType === 'create_assignment' ||
            payload.actionType === 'create_live_session',
          ...(Array.isArray(raw.elements) ? { elementCount: raw.elements.length } : {}),
          ...(builderTargetType
            ? { builderTarget: { targetType: builderTargetType, targetId: createdId } }
            : {}),
        };
      });
    },
    draftEvaluation(payload, requestId) {
      return store.runMutation('ai.draftEvaluation', requestId, () => {
        store.assertDosen();
        const sub = store.workspace.submissions.find((s) => s.id === payload.submissionId);
        const asg = sub
          ? store.workspace.assignments.find((a) => a.id === sub.assignmentId)
          : undefined;
        const maxPoints = asg?.points ?? 100;
        const outputObj = {
          suggestedScore: Math.round(maxPoints * 0.85),
          summaryFeedback: `Mock AI evaluation draft for ${asg?.title ?? 'assignment'}.`,
          strengths: ['Struktur kalimat jelas', 'Menjawab seluruh poin instruksi'],
          improvements: ['Periksa kembali artikel dan huruf kapital pada nomina Jerman'],
          annotations: [],
          findings: [
            {
              id: `fnd-mock-${Date.now().toString(36)}-1`,
              quote: (sub?.textResponse ?? '').slice(0, 60) || 'Paragraph 1',
              comment: 'Struktur kalimat sudah jelas; perhatikan posisi verba dan kasus kata benda.',
              severity: 'minor' as const,
              status: 'pending' as const,
            },
          ],
        };
        if (sub) {
          sub.aiDraft = {
            generatedAt: new Date().toISOString(),
            generatedForRevision: sub.revisions.length,
            suggestedScore: outputObj.suggestedScore,
            summaryFeedback: outputObj.summaryFeedback,
            strengths: outputObj.strengths,
            improvements: outputObj.improvements,
            annotations: [],
            findings: outputObj.findings,
            approved: false,
            missedErrors: sub.aiDraft?.missedErrors ?? [],
          };
        }
        return {
          draft: true,
          output: JSON.stringify(outputObj),
          modelUsed: 'mock-ai-studio',
          submission: sub,
        };
      });
    },
    fileSuggestions(payload, requestId) {
      return store.runMutation('ai.fileSuggestions', requestId, () => {
        store.assertDosen();
        const courseFiles = store.workspace.files.filter(
          (f) => f.courseId === payload.courseId && f.attachedToAI && !f.trashed
        );
        const sources = courseFiles.slice(0, 2).map((f) => ({ fileId: f.id, fileName: f.name }));
        return {
          output:
            payload.mode === 'rps'
              ? 'Mock AI RPS suggestion: add a formative Grammatik check-in in Week 5 and align CPL-1 with the A1/B1 writing project.'
              : 'Mock AI file suggestion: turn key German vocabulary and Redemittel in this file into a 3-question warm-up quiz.',
          sources,
        };
      });
    },
    studentHelp(payload, requestId) {
      return store.runMutation('ai.studentHelp', requestId, () => {
        store.assertAcademic();
        const course = store.workspace.courses.find((c) => c.id === payload.courseId);
        const nextUsed = (course?.studentAILimits.usedToday ?? 0) + 1;
        if (course) {
          course.studentAILimits = { ...course.studentAILimits, usedToday: nextUsed };
        }
        const isStudent = store.currentUser?.role === 'mahasiswa';
        const sectionId =
          isStudent && payload.courseId ? getMockStudentSectionId(store, payload.courseId) : null;
        const contextFiles = store.workspace.files.filter((f) => {
          if (f.courseId !== payload.courseId || !f.attachedToAI || f.trashed) return false;
          if (isStudent) return canStudentSeeFile(store.currentUser!, sectionId, f);
          return true;
        });
        const sources = contextFiles.slice(0, 2).map((f) => ({ fileId: f.id, fileName: f.name }));
        if (payload.mode === 'generate_quiz') {
          return {
            output: JSON.stringify({
              title: `${course?.code ?? 'Course'} Übungsquiz`,
              questions: [
                {
                  question: 'Welcher Satz zeigt die richtige Wortstellung nach einem Modalverb (A1)?',
                  options: [
                    'Ich muss eine Fahrkarte am Schalter kaufen.',
                    'Ich muss kaufen eine Fahrkarte am Schalter.',
                    'Ich eine Fahrkarte am Schalter muss kaufen.',
                  ],
                  correctIndex: 0,
                  explanation: 'Pada Satzklammer, modalverb (muss) berada di posisi ke-2 dan infinitiv (kaufen) di akhir kalimat.',
                },
              ],
            }),
            usedToday: nextUsed,
            sources,
          };
        }
        return {
          output: `[Mock Student Helper (${payload.language})] Hint for "${payload.prompt}": break the problem into smaller steps and check your course notes.`,
          usedToday: nextUsed,
          sources,
        };
      });
    },
    listStudentThreads(courseId) {
      return store.runQuery(() => {
        store.assertAcademic();
        const items = Array.from(mockStudentThreads.values())
          .filter((t) => !courseId || t.courseId === courseId)
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .map(({ messages: _m, ...summary }) => summary);
        return { threads: items };
      });
    },
    createStudentThread(payload, requestId) {
      return store.runMutation('ai.createStudentThread', requestId, () => {
        store.assertAcademic();
        const now = new Date().toISOString();
        const thread: StudentStudioThreadDetail = {
          id: `sth-mock-${Date.now().toString(36)}`,
          courseId: payload.courseId,
          title: payload.title?.trim() || 'New study session',
          mode: payload.mode ?? 'assistant',
          messageCount: 0,
          createdAt: now,
          updatedAt: now,
          messages: [],
        };
        mockStudentThreads.set(thread.id, thread);
        return { thread };
      });
    },
    getStudentThread(threadId) {
      return store.runQuery(() => {
        store.assertAcademic();
        const thread = mockStudentThreads.get(threadId);
        if (!thread) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Study thread not found.' });
        }
        return { thread };
      });
    },
    updateStudentThread(threadId, patch, requestId) {
      return store.runMutation('ai.updateStudentThread', requestId, () => {
        store.assertAcademic();
        const thread = mockStudentThreads.get(threadId);
        if (!thread) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Study thread not found.' });
        }
        if (patch.title?.trim()) thread.title = patch.title.trim();
        if (patch.mode) thread.mode = patch.mode;
        thread.updatedAt = new Date().toISOString();
        const { messages: _m, ...summary } = thread;
        return { thread: summary };
      });
    },
    deleteStudentThread(threadId, requestId) {
      return store.runMutation('ai.deleteStudentThread', requestId, () => {
        store.assertAcademic();
        mockStudentThreads.delete(threadId);
        return { deleted: true, threadId };
      });
    },
    studentStudioChat(payload, requestId) {
      return store.runMutation('ai.studentStudioChat', requestId, () => {
        store.assertAcademic();
        const course = store.workspace.courses.find((c) => c.id === payload.courseId);
        const nextUsed = (course?.studentAILimits.usedToday ?? 0) + 1;
        if (course) {
          course.studentAILimits = { ...course.studentAILimits, usedToday: nextUsed };
        }
        const now = new Date().toISOString();
        let thread = payload.threadId ? mockStudentThreads.get(payload.threadId) : undefined;
        if (!thread) {
          thread = {
            id: `sth-mock-${Date.now().toString(36)}`,
            courseId: payload.courseId,
            title: deriveStudentThreadTitle(payload.message),
            mode: payload.mode,
            messageCount: 0,
            createdAt: now,
            updatedAt: now,
            messages: [],
          };
          mockStudentThreads.set(thread.id, thread);
        }
        const userMessage: StudentStudioTurn = {
          id: `stm-u-${Date.now().toString(36)}`,
          threadId: thread.id,
          role: 'student',
          mode: payload.mode,
          text: payload.message,
          createdAt: now,
        };
        const aiMessage: StudentStudioTurn = {
          id: `stm-a-${Date.now().toString(36)}`,
          threadId: thread.id,
          role: 'ai',
          mode: payload.mode,
          text: `[Mock Study Studio (${payload.mode})] Let's work through "${payload.message}" step by step.`,
          createdAt: now,
          modelUsed: 'mock-study-studio',
          sources: [],
          toolsUsed: [],
          practiceArtifacts: [],
          socraticGuardActive: payload.mode === 'hint' || Boolean(course?.studentAILimits.hintsOnly),
        };
        thread.messages = [...thread.messages, userMessage, aiMessage];
        thread.messageCount = thread.messages.length;
        thread.updatedAt = now;
        const { messages: _m, ...summary } = thread;
        return { thread: summary, userMessage, aiMessage, usedToday: nextUsed };
      });
    },
    quickPractice(payload, requestId) {
      return store.runMutation('ai.quickPractice', requestId, () => {
        store.assertAcademic();
        const course = store.workspace.courses.find((c) => c.id === payload.courseId);
        const nextUsed = (course?.studentAILimits.usedToday ?? 0) + 1;
        if (course && payload.fresh) {
          course.studentAILimits = { ...course.studentAILimits, usedToday: nextUsed };
        }
        const topicLabel = payload.topic?.trim() || course?.title || 'Course Review';
        const now = Date.now().toString(36);
        return {
          cached: !payload.fresh,
          modelUsed: 'mock-quick-practice',
          usedToday: course?.studentAILimits.usedToday ?? nextUsed,
          sources: [],
          artifact: {
            id: `qp-mock-${now}`,
            title: `${course?.code ?? 'Practice'} · ${topicLabel}`,
            subtitle: `5 exercises · ${payload.preset}`,
            elements: [
              {
                id: `qp-el-1-${now}`,
                type: 'flashcards' as const,
                title: '1. Key Vocabulary Flashcards',
                instruction: 'Flip each card to review core terms from this topic.',
                instructionDe: 'Drehen Sie jede Karte um, um die Begriffe zu wiederholen.',
                showGerman: true,
                points: 0,
                flashcards: [
                  { id: 'fc-1', front: 'der Bahnhof', back: 'train station', hint: 'masculine (der)' },
                  { id: 'fc-2', front: 'die Fahrkarte', back: 'ticket', hint: 'feminine (die)' },
                  { id: 'fc-3', front: 'abfahren', back: 'to depart', hint: 'separable verb: fährt ab' },
                  { id: 'fc-4', front: 'ankommen', back: 'to arrive', hint: 'separable verb: kommt an' },
                ],
              },
              {
                id: `qp-el-2-${now}`,
                type: 'mcq' as const,
                title: '2. Quick Concept Check',
                instruction: 'Choose the grammatically correct sentence with a modal verb.',
                instructionDe: 'Wählen Sie den grammatikalisch richtigen Satz mit einem Modalverb.',
                showGerman: true,
                points: 20,
                options: [
                  'Ich muss eine Fahrkarte kaufen.',
                  'Ich muss kaufen eine Fahrkarte.',
                  'Ich eine Fahrkarte muss kaufen.',
                  'Muss ich eine Fahrkarte kaufen.',
                ],
                correctOptionIndex: 0,
                explanation: 'In a German main clause, the modal verb takes position 2 and the infinitive goes to the end.',
              },
              {
                id: `qp-el-3-${now}`,
                type: 'gap_fill' as const,
                title: '3. Fill in the Blanks',
                instruction: 'Complete the sentence with the correct verb forms.',
                instructionDe: 'Ergänzen Sie den Satz mit der richtigen Verbform.',
                showGerman: true,
                points: 20,
                gapTemplate: 'Der Zug ___ um 08:15 Uhr ___ .',
                gapAnswers: ['fährt', 'ab'],
                explanation: 'The separable verb "abfahren" splits into "fährt" (pos. 2) and "ab" (end).',
              },
              {
                id: `qp-el-4-${now}`,
                type: 'pair_match' as const,
                title: '4. Match Questions & Answers',
                instruction: 'Pair each question with its natural reply.',
                instructionDe: 'Ordnen Sie jede Frage der passenden Antwort zu.',
                showGerman: true,
                points: 20,
                pairs: [
                  { id: 'pm-1', left: 'Wann fährt der Zug ab?', right: 'Um 09:30 Uhr.' },
                  { id: 'pm-2', left: 'Auf welchem Gleis?', right: 'Auf Gleis 4.' },
                  { id: 'pm-3', left: 'Was kostet die Fahrkarte?', right: '15 Euro.' },
                ],
              },
              {
                id: `qp-el-5-${now}`,
                type: 'sort_list' as const,
                title: '5. Put the Sentence in Order',
                instruction: 'Arrange the parts into a correct German sentence.',
                instructionDe: 'Bringen Sie die Satzteile in die richtige Reihenfolge.',
                showGerman: true,
                points: 20,
                sortItems: ['Morgen', 'fahre', 'ich', 'nach Berlin.'],
                explanation: 'When a time expression starts the sentence, the verb stays in position 2.',
              },
            ],
          },
        };
      });
    },
    updateRecommendationStatus(recId, status, requestId) {
      return store.runMutation('ai.updateRecommendationStatus', requestId, () => {
        store.assertDosen();
        const rec = store.workspace.recommendations.find((r) => r.id === recId);
        if (!rec) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Recommendation not found.' });
        rec.status = status;
        return { id: recId, status };
      });
    },
    launchAgentTask(courseId, payload, requestId) {
      return store.runMutation('ai.launchAgentTask', requestId, () => {
        store.assertDosen();
        const task: AgentTask = {
          id: `agt-${Date.now().toString(36)}`,
          title: payload.title,
          courseId,
          status: 'awaiting_approval',
          progressPct: 100,
          summary: payload.summary,
          createdAt: 'Just now',
        };
        store.workspace.agentTasks = [task, ...store.workspace.agentTasks];
        return { task };
      });
    },
    updateAgentTaskStatus(taskId, status, requestId) {
      return store.runMutation('ai.updateAgentTaskStatus', requestId, () => {
        store.assertDosen();
        const task = store.workspace.agentTasks.find((t) => t.id === taskId);
        if (!task) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Agent task not found.' });
        task.status = status;
        return { id: taskId, status };
      });
    },
  };
}
