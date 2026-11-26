import { AgentTask } from '../../../types/lms';
import { AiApi, ApiError } from '../types';
import { MockStore } from './state';

export function createMockAiApi(store: MockStore): AiApi {
  return {
    getSettings() {
      return store.runQuery(() => ({
        providers: JSON.parse(JSON.stringify(store.aiProviders)),
        routing: JSON.parse(JSON.stringify(store.aiRouting)),
        usage: { totalRequests: 12, estimatedTokens: 4800, byFeature: { lecturerAssistant: 5 } },
        geminiConfigured: true,
        defaultProviderId: store.aiDefaultProviderId,
      }));
    },
    listProviderModels() {
      return store.runQuery(() => ({
        models: ['gemini-2.5-flash', 'gemini-2.5-pro'],
      }));
    },
    saveProvider(payload, requestId) {
      return store.runMutation('ai.saveProvider', requestId, () => {
        const provider = {
          id: `prov-${Date.now().toString(36)}`,
          name: payload.name,
          kind: payload.kind,
          baseUrl: payload.baseUrl,
          model: payload.model,
          apiKeyMasked: payload.apiKey ? `${payload.apiKey.slice(0, 4)}...mock` : null,
        };
        store.aiProviders = [...store.aiProviders, provider];
        return { provider, providers: store.aiProviders };
      });
    },
    updateRouting(patch, requestId) {
      return store.runMutation('ai.updateRouting', requestId, () => {
        if (patch.routing) store.aiRouting = patch.routing;
        if (patch.defaultProviderId !== undefined) {
          store.aiDefaultProviderId = patch.defaultProviderId;
        }
        return { ok: true };
      });
    },
    lecturerAssistant(payload, requestId) {
      return store.runMutation('ai.lecturerAssistant', requestId, () => {
        const courseFiles = store.workspace.files.filter(
          (f) => f.courseId === payload.courseId && f.attachedToAI && !f.trashed
        );
        const sources = courseFiles.slice(0, 2).map((f) => ({ fileId: f.id, fileName: f.name }));
        if (payload.toolAction === 'draft_assignment') {
          return {
            output: JSON.stringify({
              title: 'Applied Practice Draft (Mock AI)',
              brief: 'Review the attached course readings and submit a structured response.',
              instructions: ['Read the attached reference file.', 'Address each rubric criterion clearly.'],
              rubric: [
                {
                  title: 'Conceptual Accuracy',
                  maxPoints: 50,
                  exemplary: 'Clear and complete explanation',
                  proficient: 'Mostly accurate explanation',
                  developing: 'Needs deeper analysis',
                },
                {
                  title: 'Evidence & Examples',
                  maxPoints: 50,
                  exemplary: 'Cites specific examples from course files',
                  proficient: 'Includes relevant examples',
                  developing: 'Missing concrete examples',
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
        };
      });
    },
    draftEvaluation(payload, requestId) {
      return store.runMutation('ai.draftEvaluation', requestId, () => {
        const sub = store.workspace.submissions.find((s) => s.id === payload.submissionId);
        const asg = sub
          ? store.workspace.assignments.find((a) => a.id === sub.assignmentId)
          : undefined;
        const maxPoints = asg?.points ?? 100;
        const outputObj = {
          suggestedScore: Math.round(maxPoints * 0.85),
          summaryFeedback: `Mock AI evaluation draft for ${asg?.title ?? 'assignment'}.`,
          strengths: ['Clear structure', 'Addresses the main prompt'],
          improvements: ['Add one more supporting example'],
          annotations: [],
          findings: [
            {
              id: `fnd-mock-${Date.now().toString(36)}-1`,
              quote: (sub?.textResponse ?? '').slice(0, 60) || 'Paragraph 1',
              comment: 'Argument is clear, consider adding quantitative evidence.',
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
        const courseFiles = store.workspace.files.filter(
          (f) => f.courseId === payload.courseId && f.attachedToAI && !f.trashed
        );
        const sources = courseFiles.slice(0, 2).map((f) => ({ fileId: f.id, fileName: f.name }));
        return {
          output:
            payload.mode === 'rps'
              ? 'Mock AI RPS suggestion: add a formative check-in in Week 5 and align CPL-1 with the midterm project.'
              : 'Mock AI file suggestion: turn key definitions in this file into a 3-question warm-up quiz.',
          sources,
        };
      });
    },
    studentHelp(payload, requestId) {
      return store.runMutation('ai.studentHelp', requestId, () => {
        const course = store.workspace.courses.find((c) => c.id === payload.courseId);
        const nextUsed = (course?.studentAILimits.usedToday ?? 0) + 1;
        if (course) {
          course.studentAILimits = { ...course.studentAILimits, usedToday: nextUsed };
        }
        if (payload.mode === 'generate_quiz') {
          return {
            output: JSON.stringify({
              title: `${course?.code ?? 'Course'} Practice Quiz`,
              questions: [
                {
                  question: 'Which approach best validates generalization on imbalanced data?',
                  options: ['Stratified K-Fold', 'Single random split', 'Training on test set'],
                  correctIndex: 0,
                  explanation: 'Stratified K-Fold preserves class proportions across folds.',
                },
              ],
            }),
            usedToday: nextUsed,
            sources: [],
          };
        }
        return {
          output: `[Mock Student Helper (${payload.language})] Hint for "${payload.prompt}": break the problem into smaller steps and check your course notes.`,
          usedToday: nextUsed,
          sources: [],
        };
      });
    },
    updateRecommendationStatus(recId, status, requestId) {
      return store.runMutation('ai.updateRecommendationStatus', requestId, () => {
        const rec = store.workspace.recommendations.find((r) => r.id === recId);
        if (!rec) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Recommendation not found.' });
        rec.status = status;
        return { id: recId, status };
      });
    },
    launchAgentTask(courseId, payload, requestId) {
      return store.runMutation('ai.launchAgentTask', requestId, () => {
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
        const task = store.workspace.agentTasks.find((t) => t.id === taskId);
        if (!task) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Agent task not found.' });
        task.status = status;
        return { id: taskId, status };
      });
    },
  };
}
