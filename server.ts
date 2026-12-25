import 'dotenv/config';
import express, { NextFunction, Request, Response } from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket } from 'ws';
import { serveBuiltApp } from './server/staticApp';
import { asyncRoute } from './server/asyncRoute.ts';
import { attachChatUpgrade } from './server/chatUpgrade.ts';
import { assertStartupConfig, getServerConfig } from './server/config.ts';
import { checkDatabaseHealth, closeDatabase, runMigrations } from './server/db/client.ts';
import { hashInlineScripts, securityHeaders } from './server/middleware/securityHeaders.ts';
import { createLessonMediaHandler } from './server/lessonMedia.ts';
import { createShutdown } from './server/shutdown.ts';
import { runOneTimeSeedIfEnabled } from './server/db/seed.ts';
import {
  buildInteractiveSubmissionPlainText,
  isInteractiveAssignment,
  sanitizeActivityElementForStudent,
  scoreInteractiveAssignment,
  validateElementAnswersPayload,
} from './src/shared/interactiveAssignment.ts';
import { resolveSafeInlineMimeType } from './src/shared/filePreview.ts';
import { isAllowedAudioMimeType, normalizeAudioMimeType } from './src/shared/audioRecording.ts';
import {
  sendAccountReactivatedEmail,
  sendCredentialChangeNoticeEmail,
  sendEmailChangedInfoToNewAddress,
  sendEmailVerificationEmail,
  sendPasswordResetEmail,
  trySendMail,
} from './server/mailer.ts';
import {
  checkClientErrorRateLimit,
  checkLoginRateLimit,
  clearLoginRateLimit,
  checkRateLimit,
  clearRateLimit,
  clearStepUpRateLimit,
  extractTrustedClientIp,
  maskEmail,
  parseCookies,
  peekStepUpRateLimit,
  recordStepUpFailure,
  sha256Hex,
  verifyPassword,
  verifyPasswordWithUpgrade,
} from './server/security.ts';
import {
  computeRedactedUserId,
  ensureRequestId,
  logClientError,
  logServerError,
  requestIdMiddleware,
} from './server/errorLogger.ts';
import { validateProviderEndpointUrl, validateProviderHost } from './server/ai/hostGuard.ts';
import { fetchModelCatalog } from './server/ai/modelCatalog.ts';
import {
  buildCourseScopeSystemRule,
  buildStudentHelpContext,
  sanitizeConversationLanguage,
  sanitizeDelimiterText,
  sanitizePromptMetadata,
  UNTRUSTED_DATA_SYSTEM_RULE,
  wrapUntrustedStudentInput,
} from './server/ai/studentHelpPrompt.ts';
import {
  buildPrivateFileStoragePath,
  createSignedDownloadUrl,
  deletePrivateFileObject,
  detectSafeImageFormat,
  readPrivateFileObject,
  uploadPrivateAvatarObject,
  uploadPrivateFileObject,
  verifyAndReadDevSignedFile,
} from './server/storageService.ts';
import { idempotencyMiddleware } from './server/middleware/idempotency.ts';
import { runWithRequestActorContext } from './server/requestContext.ts';
import {
  ImpersonationError,
  STEP_UP_MAX_AGE_MS,
  isReadOnlyImpersonationAllowed,
  recordStepUp,
  requireRecentStepUp,
  startImpersonation,
  stopImpersonation,
  upgradeToFull,
} from './server/impersonation.ts';
import * as usersRepo from './server/repositories/usersRepo.ts';
import * as sessionsRepo from './server/repositories/sessionsRepo.ts';
import * as credentialNoticesRepo from './server/repositories/credentialNoticesRepo.ts';
import * as coursesRepo from './server/repositories/coursesRepo.ts';
import * as batchPreGradingRepo from './server/repositories/batchPreGradingRepo.ts';
import * as batchPreGradingService from './server/batchPreGradingService.ts';
import * as liveAiGradingService from './server/liveAiGradingService.ts';
import {
  extractWrittenLiveAnswerText,
  isWrittenLiveElement,
} from './src/shared/liveAiGrading.ts';
import * as gradingContextMatrixRepo from './server/repositories/gradingContextMatrixRepo.ts';
import * as gradingContextService from './server/gradingContextService.ts';
import * as enrollmentsRepo from './server/repositories/enrollmentsRepo.ts';
import * as courseSectionsRepo from './server/repositories/courseSectionsRepo.ts';
import { NIM_REGEX } from './server/rosterLogic.ts';
import { normalizeSectionName, SECTION_NAME_MAX, SECTIONS_PER_COURSE_MAX } from './src/shared/courseSections.ts';
import * as aiUndoRepo from './server/repositories/aiUndoRepo.ts';
import { undoLecturerAction } from './server/ai/undoAction.ts';
import { cleanAttachedTable, readAttachment } from './server/ai/readAttachment.ts';
import { buildAuthoritativeCourseGradebook, resolveGradebookClass } from './server/courseGradebook.ts';
import * as assignmentsRepo from './server/repositories/assignmentsRepo.ts';
import * as submissionsRepo from './server/repositories/submissionsRepo.ts';
import * as gradesRepo from './server/repositories/gradesRepo.ts';
import * as classGradebooksRepo from './server/repositories/classGradebooksRepo.ts';
import * as gradebookRepo from './server/repositories/gradebookRepo.ts';
import * as lessonPlansRepo from './server/repositories/lessonPlansRepo.ts';
import * as learningProfilesRepo from './server/repositories/learningProfilesRepo.ts';
import * as studentAiThreadsRepo from './server/repositories/studentAiThreadsRepo.ts';
import { runStudentStudyAgent } from './server/ai/studentAgent.ts';
import {
  buildQuickPracticeCacheKey,
  generateQuickPracticeSet,
  peekQuickPracticeCache,
  resolveQuickPracticeAudience,
} from './server/ai/quickPractice.ts';
import {
  normalizeStudentStudioMode,
  type QuickPracticeDifficulty,
  type QuickPracticePreset,
} from './src/shared/studentStudio.ts';
import * as selfEnrollRepo from './server/repositories/selfEnrollRepo.ts';
import { buildLearningProfileAiDirective } from './src/shared/academicCohort.ts';
import * as filesRepo from './server/repositories/filesRepo.ts';
import * as fileTidyRepo from './server/repositories/fileTidyRepo.ts';
import {
  canStudentSeeFile,
  foldersLeadingToFiles,
  isValidCourseFileVisibility,
  type CourseFileVisibility,
} from './src/shared/fileVisibility.ts';
import {
  parseAiUsageRange,
  validateLecturerOverrideInput,
  validateQuotaDefaultsInput,
} from './src/shared/aiUsageQuotas.ts';
import {
  ATTENDANCE_SOURCE_ID,
  formatGradebookCsv,
  inferRpsComponentCode,
} from './src/shared/gradebook.ts';
import { isTaskForClass } from './src/shared/taskClass.ts';
import type {
  AssessmentComponent,
  GradebookBulkAction,
  GradebookColumnKind,
  GradebookColumnSourceType,
  GradebookCsvScope,
  GradebookEntryStatus,
  RubricCriterion,
  SubmissionRevision,
} from './src/types/lms.ts';
import { computeOutcomeCoverage, diffRpsSections, validateRpsSections } from './server/rpsDiff.ts';
import { normalizeRpsPlanPayload } from './server/rpsPlanPayload.ts';
import * as liveSessionsRepo from './server/repositories/liveSessionsRepo.ts';
import { parseLiveStart } from './server/liveClassTime.ts';
import * as calendarEventsRepo from './server/repositories/calendarEventsRepo.ts';
import * as academicCalendarRepo from './server/repositories/academicCalendarRepo.ts';
import {
  extractAcademicCalendarFromPdf,
  MAX_CALENDAR_PDF_BASE64_CHARS,
} from './server/academicCalendarExtract.ts';
import {
  extractCourseAndRpsFromPdf,
  formatExtractedRpsSummaryMarkdown,
} from './server/rpsPdfExtract.ts';
import {
  isValidIsoDate,
  parseTimeToMinutes,
  validateCourseMeetingInput,
  validateExamInput,
  validatePersonalEventInput,
} from './src/shared/calendarLayout.ts';
import {
  ACADEMIC_EVENT_CATEGORIES,
  ACADEMIC_EXAM_KINDS,
  ACADEMIC_SEMESTERS,
  defaultBlocksTeachingForCategory,
  exportAcademicEventsToV1Json,
  isValidCurriculumSemester,
  validateAcademicYearFormat,
} from './src/shared/academicSchedule.ts';
import { liveAnswerIssue } from './src/utils/answerCompleteness.ts';
import * as supportRepo from './server/repositories/supportRepo.ts';
import * as guestSupportRepo from './server/repositories/guestSupportRepo.ts';
import * as adminCrmRepo from './server/repositories/adminCrmRepo.ts';
import * as auditRepo from './server/repositories/auditRepo.ts';
import * as aiSettingsRepo from './server/repositories/aiSettingsRepo.ts';
import * as errorEventsRepo from './server/repositories/errorEventsRepo.ts';
import {
  createGuestChallengeToken,
  createGuestToken,
  createGuestVerificationToken,
  hashGuestToken,
  hashNim,
  hashSupportIp,
  normalizeNim,
  safeNormalizedNameEqual,
  verifyGuestChallengeToken,
  verifyGuestVerificationToken,
  verifyPhantomToken,
} from './server/support/crypto.ts';
import {
  GUEST_NAME_VERIFY_MAX_ATTEMPTS,
  maskStudentName,
  normalizeGuestFullName,
} from './src/shared/guestVerification.ts';
import { redactSecrets } from './server/support/redaction.ts';
import { MemoryLimiter } from './server/support/limits.ts';
import { padUnknownLatency, recordKnownLatency, type LatencyRoute } from './server/support/latency.ts';
import {
  guestVisibleStatus,
  isInAppReportCategory,
  isPipelineStatus,
  isTicketPriority,
  isTicketSource,
  lecturerOwnsStudentThread,
  statusForNewThread,
  type PipelineStatus,
  type TicketPriority,
  type TicketSource,
} from './server/support/contracts.ts';
import {
  DRAFT_ASSIGNMENT_SCHEMA,
  generateTextWithAI,
  GRADING_DRAFT_SCHEMA,
  QUIZ_DRAFT_SCHEMA,
} from './server/aiService.ts';
import {
  executeLecturerAction,
  runLecturerAssistantAgent,
} from './server/ai/lecturerAgent.ts';
import type {
  LecturerActionProposal,
  LecturerActionType,
  LecturerActivePageContext,
  LecturerAssistantAttachmentInput,
  LecturerChatHistoryItem,
} from './src/shared/lecturerAssistant.ts';
import {
  extractPaperSubmissionText,
  matchExtractedTextToEnrolledStudents,
  MAX_PAPER_BASE64_CHARS,
  MAX_PAPER_BYTES,
} from './server/paperExtract.ts';
import {
  ALLOWED_SUBMISSION_MODES,
  computeLiveSessionMaxPoints,
  computeRubricHash,
  computeSubmissionContentHash,
  isAgentTaskTransitionAllowed,
  isPlainObject,
  isRecommendationTransitionAllowed,
  MAX_FEEDBACK_LENGTH,
  MAX_REASON_LENGTH,
  MAX_SUBMISSION_TEXT_LENGTH,
  validateAndSanitizeAiDraft,
  validateAnnotationInput,
  validateNumericScore,
  validateStringField,
} from './src/shared/gradingRules.ts';
import { MAX_REVISION_NOTE_LENGTH } from './src/shared/submissionRevisions.ts';
import {
  buildDeterministicCourseProposals,
  buildDeterministicOpsDigest,
  mergeAiCourseProposalsResponse,
  mergeAiOpsDigestResponse,
} from './src/shared/adminAi.ts';
import {
  classifyTicketDeterministic,
  maskEmailAddress,
  mergeAiTicketCopilotResponse,
} from './src/shared/adminTicketCopilot.ts';
import {
  interpretAdminCommandDeterministic,
  mergeAiAdminCommandResponse,
} from './src/shared/adminCommand.ts';
import type {
  AcademicCalendarEventCategory,
  AcademicExamKind,
  AcademicSemester,
  ActivityElement,
  ActivityMeta,
  AgentTask,
  AIRecommendation,
  AssignmentCategory,
  AttendanceCellChange,
  AttendanceStatus,
  CPLOutcome,
  CPMKOutcome,
  CourseFileKind,
  CourseSection,
  FileTagColor,
  LessonType,
  LiveClassSession,
  StudentAILimits,
} from './src/types/lms.ts';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { getDb } from './server/db/client.ts';
import { submissions as submissionRows } from './server/db/schema.ts';
import { courseAnalytics, researchCsv } from './server/analytics.ts';
import {
  checkPublishIssues,
  importDocumentText,
  mergeDraftElements,
  validateBuilderText,
  type ActivityMetaLike,
  type BuilderElementLike,
} from './src/shared/publishIssues.ts';
import {
  normalizeActivitiesMeta,
  normalizeElementActivityIds,
  validateActivities,
} from './src/shared/activities.ts';
import {
  computeRubricTotalPoints,
  validateRubricPayload,
} from './src/shared/assignmentBuilder.ts';

const guestLimiter = new MemoryLimiter();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const serverConfig = getServerConfig();
const app = express();
app.set('trust proxy', serverConfig.trustedProxyCount);
app.disable('x-powered-by');
// Filled at startup with the hashes of index.html's inline scripts (production CSP).
const cspInlineScriptHashes: string[] = [];
app.use(
  securityHeaders({
    isProduction: serverConfig.isProduction,
    supabaseUrl: serverConfig.supabaseUrl,
    inlineScriptHashes: cspInlineScriptHashes,
  })
);
// Set when SIGTERM/SIGINT arrives so /api/health answers 503 and the load balancer drains us.
let shuttingDown = false;
app.use('/api', requestIdMiddleware);
app.use('/api/telemetry/client-error', (req, res, next) => {
  const rawContentLength = req.headers['content-length'];
  if (typeof rawContentLength === 'string') {
    const parsed = Number.parseInt(rawContentLength, 10);
    if (Number.isFinite(parsed) && parsed > 8 * 1024) {
      return res.status(413).json({ error: 'Request body is too large.' });
    }
  }
  return next();
});
app.use('/api/telemetry/client-error', express.json({ limit: '8kb' }));
app.use('/api/support/guest', express.json({ limit: '32kb' }));
app.use(express.json({ limit: '15mb' }));

const SESSION_COOKIE = 'larasv2_session';
const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

interface ImpersonationContext {
  active: boolean;
  mode: 'view' | 'full';
  reason: string;
  ticketRef?: string | null;
  startedAt: Date;
  expiresAt: Date;
}

interface AuthedRequest extends Request {
  authActor?: usersRepo.ServerUser;
  authUser?: usersRepo.ServerUser;
  authToken?: string;
  authSession?: sessionsRepo.ServerSession;
  authMatchedGraceToken?: boolean;
  authDeactivated?: boolean;
  impersonation?: ImpersonationContext | null;
  impersonationExpired?: boolean;
  impersonationEnded?: boolean;
  stepUpVerifiedAt?: Date | null;
}

function disconnectSignal(res: Response): AbortSignal {
  const controller = new AbortController();
  res.on('close', () => controller.abort());
  return controller.signal;
}

function getTrustedClientIp(req: Request): string {
  return extractTrustedClientIp({
    forwardedFor: req.headers['x-forwarded-for'],
    remoteAddress: req.socket?.remoteAddress,
    trustedProxyCount: serverConfig.trustedProxyCount,
  });
}

function getPublicBaseUrl(req: Request): string {
  const configuredBaseUrl = getServerConfig().appBaseUrl;
  if (configuredBaseUrl) return configuredBaseUrl.replace(/\/+$/, '');
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || 'localhost:3000';
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
  return `${proto}://${host}`;
}

function isSecureRequest(req: Request): boolean {
  if (serverConfig.isProduction || req.secure) return true;
  const xfProto = req.headers['x-forwarded-proto'];
  if (typeof xfProto === 'string') {
    const first = xfProto.split(',')[0]?.trim().toLowerCase();
    if (first === 'https') return true;
  }
  return false;
}

function setSessionCookie(req: Request, res: Response, token: string) {
  const attrs = isSecureRequest(req)
    ? 'HttpOnly; Secure; SameSite=None; Partitioned'
    : 'HttpOnly; SameSite=Lax';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${ONE_YEAR_SECONDS}; ${attrs}`
  );
}

function clearSessionCookie(req: Request, res: Response) {
  const attrs = isSecureRequest(req)
    ? 'HttpOnly; Secure; SameSite=None; Partitioned'
    : 'HttpOnly; SameSite=Lax';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=; Path=/; Max-Age=0; ${attrs}`
  );
}

function extractCandidateTokens(req: Request): { bearer?: string; cookie?: string } {
  const authHeader = req.headers.authorization;
  const bearer =
    authHeader && authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim() || undefined
      : undefined;
  const cookies = parseCookies(req.headers.cookie);
  const cookie = cookies[SESSION_COOKIE] || undefined;
  return { bearer, cookie };
}

function extractToken(req: Request): string | undefined {
  const { bearer, cookie } = extractCandidateTokens(req);
  return bearer ?? cookie;
}

// CSRF guard for mutating cookie-authenticated endpoints
function verifyCsrfIfCookieAuth(req: Request, res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.headers.authorization?.startsWith('Bearer ')) return next();
  if (req.headers['x-requested-with'] === 'LarasApp') return next();
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
  if (origin && host) {
    try {
      if (new URL(origin).host === host) return next();
    } catch {
      // fall through
    }
  }
  return res.status(403).json({ error: 'Missing required request verification header.' });
}

// Attach authenticated user if present + silently rotate token on sliding renewal
async function attachSessionIfPresent(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const { bearer, cookie } = extractCandidateTokens(req);
    const primaryToken = bearer ?? cookie;
    if (primaryToken) {
      let deactivated = false;
      let usedCookieFallback = false;
      let found = await sessionsRepo.getAndRenewSession(primaryToken, {
        onDeactivated: () => {
          deactivated = true;
        },
      });
      // If a background tab sent a stale or grace-window in-memory Bearer token after another tab
      // rotated or renewed the shared HttpOnly cookie, fall back to the valid cookie and heal the header.
      if ((!found || found.matchedGraceToken) && !deactivated && bearer && cookie && cookie !== bearer) {
        const cookieFound = await sessionsRepo.getAndRenewSession(cookie, {
          onDeactivated: () => {
            deactivated = true;
          },
        });
        if (cookieFound && !cookieFound.matchedGraceToken) {
          found = cookieFound;
          usedCookieFallback = true;
        } else if (deactivated) {
          found = null;
        }
      }
      if (deactivated) {
        req.authDeactivated = true;
        clearSessionCookie(req, res);
      } else if (found) {
        req.authActor = found.actor;
        req.authUser = found.user;
        req.authToken = found.session.token;
        req.authSession = found.session;
        req.authMatchedGraceToken = found.matchedGraceToken;
        req.stepUpVerifiedAt = found.session.stepUpVerifiedAt ?? null;
        req.impersonationExpired = found.impersonationExpired;
        req.impersonationEnded = found.impersonationEnded;
        if (found.impersonation) {
          req.impersonation = {
            active: true,
            mode: found.impersonation.mode,
            reason: found.impersonation.reason,
            ticketRef: found.impersonation.ticketRef,
            startedAt: found.impersonation.startedAt,
            expiresAt: found.impersonation.expiresAt,
          };
        } else {
          req.impersonation = null;
        }
        if (found.rotated) {
          setSessionCookie(req, res, found.session.token);
          res.setHeader('X-Session-Token', found.session.token);
        } else if (usedCookieFallback) {
          res.setHeader('X-Session-Token', found.session.token);
        }
        return runWithRequestActorContext(
          {
            actorUser: found.actor,
            effectiveUser: found.user,
            impersonationMode: found.impersonation?.mode ?? null,
          },
          () => next()
        );
      }
    }
    next();
  } catch (err) {
    next(err);
  }
}

const IMPERSONATION_EXPIRY_BYPASS_PATHS = new Set([
  '/health',
  '/auth/session',
  '/auth/logout',
  '/admin/impersonation/stop',
]);

function impersonationGuard(req: AuthedRequest, res: Response, next: NextFunction) {
  const bypassExpiryCheck = IMPERSONATION_EXPIRY_BYPASS_PATHS.has(req.path);

  if (!bypassExpiryCheck) {
    const clientThoughtImpersonating = req.headers['x-impersonating'] === '1';
    if (
      req.impersonationExpired ||
      (clientThoughtImpersonating && req.authSession && !req.impersonation?.active)
    ) {
      return res.status(409).json({
        error: 'Sesi penyamaran telah berakhir.',
        code: 'IMPERSONATION_EXPIRED',
      });
    }
    if (req.impersonationEnded) {
      return res.status(409).json({
        error: 'Sesi penyamaran telah dihentikan karena akun target tidak lagi tersedia.',
        code: 'IMPERSONATION_ENDED',
      });
    }
  }

  if (req.impersonation?.active && req.impersonation.mode === 'view') {
    if (!isReadOnlyImpersonationAllowed(req.method, req.originalUrl)) {
      return res.status(403).json({
        error: 'Mode Lihat hanya-baca. Tingkatkan ke Kendali Penuh untuk mengubah data.',
        code: 'IMPERSONATION_READ_ONLY',
      });
    }
  }

  return next();
}

const MUST_CHANGE_PW_ALLOWED_PATHS = new Set([
  '/health',
  '/auth/session',
  '/auth/change-password',
  '/auth/logout',
  '/auth/reset-password',
  '/auth/verify-email',
  '/auth/revert-credential-change',
  '/auth/revert-credential-change/preview',
  '/admin/impersonation/stop',
  '/admin/impersonation/upgrade',
  '/admin/step-up',
]);

// Enforce mustChangePassword server-side: user cannot reach any other API route until password is changed
function blockIfMustChangePassword(req: AuthedRequest, res: Response, next: NextFunction) {
  if (req.authUser?.mustChangePassword && !MUST_CHANGE_PW_ALLOWED_PATHS.has(req.path)) {
    return res.status(403).json({
      error: 'You must change your password before accessing any other route.',
      code: 'MUST_CHANGE_PASSWORD',
    });
  }
  return next();
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.authUser) {
    if (req.authDeactivated) {
      return res.status(401).json({
        error: 'This account has been deactivated. Contact an administrator.',
        code: 'ACCOUNT_DEACTIVATED',
      });
    }
    return res.status(401).json({ error: 'Sign in required.' });
  }
  return next();
}

function requireDosen(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.authUser || req.authUser.role !== 'dosen') {
    return res.status(403).json({ error: 'Lecturer access required.' });
  }
  return next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.authUser || req.authUser.role !== 'admin') {
    return res.status(403).json({ error: 'Administrator access required.' });
  }
  return next();
}

function requireActorAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.authActor || req.authActor.role !== 'admin') {
    return res.status(403).json({ error: 'Administrator access required.' });
  }
  return next();
}

function requireRole(...roles: usersRepo.ServerUserRole[]) {
  const allowed = new Set(roles);
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.authUser || !allowed.has(req.authUser.role)) {
      return res.status(403).json({ error: 'Insufficient role permissions.' });
    }
    return next();
  };
}

async function assertLecturerOwnsCourse(
  user: usersRepo.ServerUser,
  courseId: string
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (user.role !== 'dosen') {
    return { ok: false, status: 403, error: 'Lecturer access required.' };
  }
  const course = await coursesRepo.findCourseRowById(courseId);
  if (!course) {
    return { ok: false, status: 404, error: 'Course not found.' };
  }
  if (course.lecturerId !== user.id) {
    return { ok: false, status: 403, error: 'You do not own this course.' };
  }
  return { ok: true };
}

async function assertCourseLecturerOrAdmin(
  user: usersRepo.ServerUser,
  courseId: string
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (user.role === 'admin') {
    const course = await coursesRepo.findCourseRowById(courseId);
    if (!course) {
      return { ok: false, status: 404, error: 'Course not found.' };
    }
    return { ok: true };
  }
  return assertLecturerOwnsCourse(user, courseId);
}

async function assertUserCanAccessCourse(
  user: usersRepo.ServerUser,
  courseId: string
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (user.role === 'admin') {
    return { ok: false, status: 403, error: 'Admin access requires user impersonation.' };
  }
  const course = await coursesRepo.findCourseRowById(courseId);
  if (!course) {
    return { ok: false, status: 404, error: 'Course not found.' };
  }
  if (user.role === 'dosen') {
    if (course.lecturerId !== user.id) {
      return { ok: false, status: 403, error: 'You do not own this course.' };
    }
    return { ok: true };
  }
  if (user.role === 'mahasiswa') {
    const enrolled = await enrollmentsRepo.isStudentEnrolledInCourse(user.id, courseId);
    if (!enrolled) {
      return { ok: false, status: 403, error: 'You are not enrolled in this course.' };
    }
    return { ok: true };
  }
  return { ok: false, status: 403, error: 'Course access denied.' };
}

app.use('/api', verifyCsrfIfCookieAuth);
app.use('/api', attachSessionIfPresent);
app.use('/api', impersonationGuard);
app.use('/api', blockIfMustChangePassword);
app.use('/api', idempotencyMiddleware);
// Imported v1 lesson media (videos): signed-in users only, files from LESSON_MEDIA_DIR (404 when unset). Registered here, before
// the SPA fallback, so it works in production and in dev.
app.use('/media/lessons', attachSessionIfPresent, requireAuth, createLessonMediaHandler());

// ==========================================
// 0. PLATFORM HEALTH (SELECT 1), ROBOTS, SITEMAP
// ==========================================
app.get('/api/health', async (_req, res) => {
  if (shuttingDown) {
    return res.status(503).json({
      status: 'shutting_down',
      service: 'larasv2',
      timestamp: new Date().toISOString(),
    });
  }
  try {
    await checkDatabaseHealth();
    res.json({
      status: 'ok',
      db: 'ok',
      service: 'larasv2',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      aiConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
  } catch (err) {
    console.error('Health check failed.');
    res.status(503).json({
      status: 'degraded',
      db: 'error',
      service: 'larasv2',
      timestamp: new Date().toISOString(),
    });
  }
});

app.get('/api/courses/:courseId/analytics', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const access = await assertLecturerOwnsCourse(req.authUser!, req.params.courseId);
    if (!access.ok) return res.status(access.status).json({ error: access.error });
    res.json(await courseAnalytics(req.params.courseId, req.authUser!.role));
  } catch (err) { next(err); }
});

app.get('/api/courses/:courseId/research-export.csv', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const access = await assertLecturerOwnsCourse(req.authUser!, req.params.courseId);
    if (!access.ok) return res.status(access.status).json({ error: access.error });
    const rows = await getDb().select({ studentId: submissionRows.studentId, assignmentId: submissionRows.assignmentId, status: submissionRows.status, score: submissionRows.score, isLate: submissionRows.isLate, feedbackActedOn: submissionRows.feedbackActedOn }).from(submissionRows).where(eq(submissionRows.courseId, req.params.courseId));
    const csv = researchCsv(rows);
    await auditRepo.appendAudit({ category: 'grades', actorId: req.authUser!.id, actorName: req.authUser!.name, actorRole: req.authUser!.role, action: 'research_export', target: 'course', targetId: req.params.courseId, courseId: req.params.courseId, details: `Exported ${rows.length} pseudonymous research rows.` });
    res.type('text/csv').attachment(`research-${req.params.courseId}.csv`).send(csv);
  } catch (err) { next(err); }
});

app.get('/robots.txt', (_req, res) => {
  res.type('text/plain').send(
    ['User-agent: *', 'Allow: /', 'Disallow: /api/', 'Sitemap: /sitemap.xml', ''].join('\n')
  );
});

app.get('/sitemap.xml', (req, res) => {
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || 'localhost:3000';
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
  const base = `${proto}://${host}`;
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${base}/</loc><priority>1.0</priority></url>
</urlset>`;
  res.type('application/xml').send(xml);
});

// ==========================================
// 1. ACCOUNTS & ACCESS (scrypt + bcrypt-with-rehash)
// ==========================================
app.get('/api/auth/session', async (req: AuthedRequest, res, next) => {
  try {
    const claimed = await usersRepo.isWorkspaceClaimed();
    if (!req.authUser || !req.authSession) {
      return res.json({
        authenticated: false,
        workspaceClaimed: claimed,
        user: null,
        actor: null,
        impersonation: null,
        stepUpActiveUntil: null,
      });
    }
    const impersonationPayload =
      req.impersonation?.active && req.authActor
        ? {
            active: true,
            mode: req.impersonation.mode,
            expiresAt: req.impersonation.expiresAt.toISOString(),
            reason: req.impersonation.reason,
            ticketRef: req.impersonation.ticketRef ?? null,
            actor: { id: req.authActor.id, name: req.authActor.name },
          }
        : null;
    const stepUpActiveUntil =
      req.authActor?.role === 'admin' &&
      req.stepUpVerifiedAt &&
      Date.now() - req.stepUpVerifiedAt.getTime() <= STEP_UP_MAX_AGE_MS
        ? new Date(req.stepUpVerifiedAt.getTime() + STEP_UP_MAX_AGE_MS).toISOString()
        : null;
    if (!res.getHeader('Set-Cookie') && !req.authMatchedGraceToken) {
      setSessionCookie(req, res, req.authSession.token);
    }
    return res.json({
      authenticated: true,
      workspaceClaimed: claimed,
      token: req.authSession.token,
      sessionExpiresAt: req.authSession.expiresAt.toISOString(),
      user: usersRepo.sanitizeUser(req.authUser),
      actor: req.impersonation?.active && req.authActor ? usersRepo.sanitizeUser(req.authActor) : null,
      impersonation: impersonationPayload,
      stepUpActiveUntil,
      ...(req.impersonationExpired ? { impersonationExpired: true } : {}),
      ...(req.impersonationEnded ? { impersonationEnded: true } : {}),
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/bootstrap', async (req, res, next) => {
  try {
    const { password, role = 'dosen' } = req.body as {
      password?: string;
      role?: string;
    };
    if (role === 'admin') {
      return res.status(400).json({ error: 'Admin accounts cannot be created via public bootstrap.' });
    }
    if (role !== 'dosen' && role !== 'mahasiswa') {
      return res.status(400).json({ error: 'Invalid role.' });
    }
    if (await usersRepo.isWorkspaceClaimed()) {
      return res.status(409).json({ error: 'Workspace password is already configured.' });
    }
    if (!password || password.length < 8) {
      return res.status(400).json({ error: 'Choose a password with at least 8 characters.' });
    }
    const claimed = await usersRepo.claimInitialWorkspacePassword(password);
    if (!claimed) {
      return res.status(409).json({ error: 'Workspace password is already configured.' });
    }

    const userId = role === 'mahasiswa' ? 'stu-maya' : 'dos-rostova';
    const user =
      (await usersRepo.findUserById(userId)) ??
      (await usersRepo.listUsersByRole(role))[0] ??
      (await usersRepo.listUsersByRole('admin'))[0];
    if (!user) {
      return res.status(404).json({ error: 'No seeded accounts found. Run db:seed on an empty database first.' });
    }

    const session = await sessionsRepo.createSession(user.id);
    setSessionCookie(req, res, session.token);

    return res.json({
      authenticated: true,
      workspaceClaimed: true,
      token: session.token,
      sessionExpiresAt: session.expiresAt.toISOString(),
      user: usersRepo.sanitizeUser(user),
    });
  } catch (err) {
    next(err);
  }
});

/** At most 5 verification emails per account every 15 minutes, whichever screen asks for them. */
function rejectIfTooManyVerificationEmails(userId: string, res: Response): boolean {
  const rl = checkRateLimit(`verify-email:${userId}`, 5, 15 * 60 * 1000);
  if (rl.allowed) return false;
  res.setHeader('Retry-After', String(rl.retryAfterSeconds));
  res.status(429).json({ error: `Too many verification emails. Try again in ${rl.retryAfterSeconds}s.` });
  return true;
}

app.post('/api/auth/login', async (req, res, next) => {
  try {
    const { identifier, password } = req.body as {
      identifier?: string;
      password?: string;
    };
    if (!identifier || !password) {
      return res.status(400).json({ error: 'Email/NIM and password are required.' });
    }
    if (!(await usersRepo.isWorkspaceClaimed())) {
      return res.status(400).json({
        error: 'Complete the initial workspace password setup first.',
        needsBootstrap: true,
      });
    }

    const clientIp = getTrustedClientIp(req);
    const normalizedId = identifier.trim().toLowerCase();
    // Per address, per account from one address, and per account from anywhere (see security.ts)
    const rl = checkLoginRateLimit(clientIp, normalizedId);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSeconds));
      return res.status(429).json({
        error: `Too many sign-in attempts. Try again in ${rl.retryAfterSeconds}s.`,
        retryAfterSeconds: rl.retryAfterSeconds,
      });
    }

    // Supports scrypt & bcrypt; re-hashes bcrypt to scrypt automatically
    const user = await usersRepo.verifyUserCredentials(identifier, password);
    if (!user) {
      // Generic error for wrong user or wrong password
      return res.status(401).json({ error: 'Invalid email/NIM or password.' });
    }
    if (user.status === 'deactivated') {
      return res.status(403).json({
        error: 'This account has been deactivated. Contact an administrator.',
        code: 'ACCOUNT_DEACTIVATED',
      });
    }

    clearLoginRateLimit(clientIp, normalizedId);
    const loginTime = new Date();
    await usersRepo.recordLastLogin(user.id, loginTime);
    user.lastLoginAt = loginTime.toISOString();

    const session = await sessionsRepo.createSession(user.id);
    setSessionCookie(req, res, session.token);

    await auditRepo.appendAudit({
      category: 'auth',
      actorId: user.id,
      actorName: user.name,
      actorRole: user.role,
      action: 'Signed In',
      target: user.email,
      targetId: user.id,
      details: 'Long-lived 1-year session issued.',
    });

    return res.json({
      authenticated: true,
      token: session.token,
      sessionExpiresAt: session.expiresAt.toISOString(),
      user: usersRepo.sanitizeUser(user),
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/logout', async (req: AuthedRequest, res, next) => {
  try {
    const { bearer, cookie } = extractCandidateTokens(req);
    if (bearer) await sessionsRepo.deleteSession(bearer);
    if (cookie && cookie !== bearer) await sessionsRepo.deleteSession(cookie);
    clearSessionCookie(req, res);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/forgot-password', async (req, res, next) => {
  try {
    const { email } = req.body as { email?: string };
    const cleanEmail = (email ?? '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return res.status(400).json({ error: 'A valid email address is required.' });
    }

    const clientIp = getTrustedClientIp(req);
    const rlIp = checkRateLimit(`forgot:ip:${clientIp}`, 30, 15 * 60 * 1000);
    const rlEmail = checkRateLimit(`forgot:email:${cleanEmail}`, 10, 15 * 60 * 1000);
    if (!rlIp.allowed || !rlEmail.allowed) {
      const retry = Math.max(rlIp.retryAfterSeconds, rlEmail.retryAfterSeconds);
      res.setHeader('Retry-After', String(retry));
      return res.status(429).json({
        error: `Too many reset requests. Please wait ${retry}s.`,
      });
    }

    // Only matches verified primary email OR verified recovery email
    const found = await usersRepo.findUserForVerifiedEmailReset(cleanEmail);
    if (found) {
      const rec = await sessionsRepo.createResetToken(found.user.id);
      const resetUrl = `${getPublicBaseUrl(req)}/?reset=${encodeURIComponent(rec.token)}`;
      const sent = await trySendMail(sendPasswordResetEmail({
        to: found.deliveryEmail,
        recipientName: found.user.name,
        resetUrl,
        validMinutes: 30,
      }));
      await auditRepo.appendAudit({
        category: 'auth',
        actorId: found.user.id,
        actorName: found.user.name,
        actorRole: found.user.role,
        action: 'Password Reset Requested',
        target: found.deliveryEmail,
        targetId: found.user.id,
        details: sent
          ? 'Issued 30-minute single-use password reset link via email.'
          : 'Password reset link could not be emailed.',
      });
    }

    // Generic response whether or not the email exists or is verified (never exposes token)
    return res.json({
      message:
        'If an account with that verified email exists, a password reset link valid for 30 minutes has been sent.',
      validMinutes: 30,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/reset-password', async (req, res, next) => {
  try {
    const { token, newPassword } = req.body as { token?: string; newPassword?: string };
    if (!token || !newPassword || newPassword.length < 8) {
      return res
        .status(400)
        .json({ error: 'Valid reset token and a new password (min 8 chars) are required.' });
    }

    const result = await sessionsRepo.consumeResetTokenAndSetPassword(token, newPassword);
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }

    await auditRepo.appendAudit({
      category: 'auth',
      actorId: result.user.id,
      actorName: result.user.name,
      actorRole: result.user.role,
      action: 'Password Reset Completed',
      target: result.user.email,
      targetId: result.user.id,
      details: result.oneTimeByLecturer
        ? 'Completed faculty-issued single-use password reset; revoked all active sessions.'
        : 'Completed email password reset; revoked all active sessions.',
    });

    clearSessionCookie(req, res);
    return res.json({ ok: true, message: 'Password updated. You can sign in now.' });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/recovery-email', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    if (req.impersonation?.active && req.authSession) {
      await requireRecentStepUp(req.authSession.id);
    }
    const user = req.authUser!;
    const { email, recoveryEmail } = (req.body ?? {}) as { email?: unknown; recoveryEmail?: unknown };
    const rawEmail = typeof email === 'string' ? email : typeof recoveryEmail === 'string' ? recoveryEmail : '';
    const clean = rawEmail.trim().toLowerCase();
    if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }

    if (rejectIfTooManyVerificationEmails(user.id, res)) return;

    const prevRecoveryEmail = user.recoveryEmail ?? null;
    const prevRecoveryEmailVerified = user.recoveryEmailVerified ?? false;
    const updated = await usersRepo.setPendingRecoveryEmail(user.id, clean);
    if (!updated) return res.status(404).json({ error: 'Account not found.' });

    const ver = await sessionsRepo.createEmailVerificationToken(user.id, clean, 'recovery_email');
    const verifyUrl = `${getPublicBaseUrl(req)}/?verifyEmail=${encodeURIComponent(ver.token)}`;
    const mailed = await trySendMail(sendEmailVerificationEmail({
      to: clean,
      recipientName: updated.name,
      verifyUrl,
      validMinutes: 30,
      purpose: 'recovery_email',
    }));

    if (req.impersonation?.active && req.authActor) {
      const { rawRevertToken } = await credentialNoticesRepo.recordImpersonatedCredentialNotice({
        targetUserId: updated.id,
        admin: req.authActor,
        changeKind: 'recovery_email',
        previousRecoveryEmail: prevRecoveryEmail,
        previousRecoveryEmailVerified: prevRecoveryEmailVerified,
        reason: req.impersonation.reason,
        revokeTargetSessions: true,
      });
      const revertUrl = `${getPublicBaseUrl(req)}/?revertCredential=${encodeURIComponent(rawRevertToken)}`;
      await trySendMail(sendCredentialChangeNoticeEmail({
        to: updated.email,
        recipientName: updated.name,
        changeKind: 'recovery_email',
        adminDisplayName: req.authActor.name,
        changedAtIso: new Date().toISOString(),
        reason: req.impersonation.reason,
        revertUrl,
      }));
    }

    await auditRepo.appendAudit({
      category: 'auth',
      actorId: updated.id,
      actorName: updated.name,
      actorRole: updated.role,
      action: 'Recovery Email Verification Sent',
      target: maskEmail(clean),
      targetId: updated.id,
      details: mailed
        ? 'Dispatched single-use verification link for recovery email.'
        : 'Verification link for recovery email could not be sent.',
    });

    return res.json({
      user: usersRepo.sanitizeUser(updated),
      verificationSent: mailed,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/send-email-verification', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    const { purpose } = (req.body ?? {}) as { purpose?: 'recovery_email' | 'primary_email' };
    const resolvedPurpose: 'recovery_email' | 'primary_email' =
      purpose === 'recovery_email' ? 'recovery_email' : 'primary_email';
    const targetEmail =
      resolvedPurpose === 'recovery_email' ? user.recoveryEmail : user.email;

    if (!targetEmail) {
      return res.status(400).json({ error: 'No email address configured to verify.' });
    }
    if (rejectIfTooManyVerificationEmails(user.id, res)) return;

    const ver = await sessionsRepo.createEmailVerificationToken(
      user.id,
      targetEmail,
      resolvedPurpose
    );
    const verifyUrl = `${getPublicBaseUrl(req)}/?verifyEmail=${encodeURIComponent(ver.token)}`;
    await sendEmailVerificationEmail({
      to: targetEmail,
      recipientName: user.name,
      verifyUrl,
      validMinutes: 30,
      purpose: resolvedPurpose,
    });

    return res.json({ verificationSent: true, email: targetEmail, purpose: resolvedPurpose });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/verify-email', async (req, res, next) => {
  try {
    const { token } = (req.body ?? {}) as { token?: string };
    if (!token || typeof token !== 'string') {
      return res.status(400).json({ error: 'Verification token is required.' });
    }

    const result = await sessionsRepo.consumeEmailVerificationToken(token);
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }

    await auditRepo.appendAudit({
      category: 'auth',
      actorId: result.user.id,
      actorName: result.user.name,
      actorRole: result.user.role,
      action:
        result.purpose === 'recovery_email' ? 'Recovery Email Verified' : 'Primary Email Verified',
      target: result.email,
      targetId: result.user.id,
      details: 'Completed link-based email verification.',
    });

    return res.json({
      ok: true,
      email: result.email,
      purpose: result.purpose,
      user: usersRepo.sanitizeUser(result.user),
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/change-password', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    if (req.impersonation?.active && req.authSession) {
      await requireRecentStepUp(req.authSession.id);
    }
    const user = req.authUser!;
    const { currentPassword, newPassword } = (req.body ?? {}) as {
      currentPassword?: string;
      newPassword?: string;
    };
    const isFullImpersonation = Boolean(
      req.impersonation?.active && req.impersonation.mode === 'full' && req.authActor
    );
    if (!newPassword || newPassword.length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters.' });
    }
    if (!user.mustChangePassword && !isFullImpersonation) {
      if (
        !currentPassword ||
        !user.passwordHash ||
        !verifyPassword(currentPassword, user.passwordHash, user.passwordHashAlgo)
      ) {
        return res.status(400).json({ error: 'Current password is incorrect.' });
      }
    }

    const prevHash = user.passwordHash ?? null;
    const prevAlgo = user.passwordHashAlgo ?? null;
    const noticeEmail =
      user.recoveryEmail && user.recoveryEmailVerified ? user.recoveryEmail : user.email;

    const updated = await usersRepo.updateUserPassword(user.id, newPassword, false);
    if (!updated) return res.status(404).json({ error: 'Account not found.' });

    // Whoever knew the old password is signed out everywhere except on this device.
    const signedOut = isFullImpersonation
      ? 0
      : await sessionsRepo.revokeOtherSessionsForUser(user.id, req.authSession?.id ?? null);

    if (isFullImpersonation && req.authActor) {
      const { rawRevertToken } = await credentialNoticesRepo.recordImpersonatedCredentialNotice({
        targetUserId: updated.id,
        admin: req.authActor,
        changeKind: 'password',
        previousPasswordHash: prevHash,
        previousPasswordHashAlgo: prevAlgo,
        reason: req.impersonation?.reason ?? null,
        revokeTargetSessions: true,
      });
      const revertUrl = `${getPublicBaseUrl(req)}/?revertCredential=${encodeURIComponent(rawRevertToken)}`;
      await trySendMail(sendCredentialChangeNoticeEmail({
        to: noticeEmail,
        recipientName: updated.name,
        changeKind: 'password',
        adminDisplayName: req.authActor.name,
        changedAtIso: new Date().toISOString(),
        reason: req.impersonation?.reason ?? null,
        revertUrl,
      }));
    }

    await auditRepo.appendAudit({
      category: 'auth',
      actorId: updated.id,
      actorName: updated.name,
      actorRole: updated.role,
      action: 'Password Changed',
      target: updated.email,
      targetId: updated.id,
      details: `Updated account password (scrypt). Signed out ${signedOut} other session(s).`,
    });

    return res.json({ user: usersRepo.sanitizeUser(updated) });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/auth/settings', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    const {
      name,
      preferredName,
      avatarTint,
      privacyNoticeVersion,
      language,
      recoveryEmail,
      recoveryPromptDismissed,
      welcomeTourSeen,
    } = (req.body ?? {}) as {
      name?: string;
      preferredName?: string | null;
      avatarTint?: string | null;
      privacyNoticeVersion?: string;
      language?: 'id' | 'en' | 'de';
      recoveryEmail?: string;
      recoveryPromptDismissed?: boolean;
      welcomeTourSeen?: boolean;
    };
    const allowedName = user.role === 'mahasiswa' ? undefined : name;

    if (
      typeof recoveryEmail === 'string' &&
      req.impersonation?.active &&
      req.authSession
    ) {
      await requireRecentStepUp(req.authSession.id);
    }

    if (
      typeof recoveryEmail === 'string' &&
      recoveryEmail.trim() &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recoveryEmail.trim())
    ) {
      return res.status(400).json({ error: 'Enter a valid recovery email address.' });
    }

    const nextRecoveryEmail = typeof recoveryEmail === 'string' ? recoveryEmail.trim().toLowerCase() : '';
    if (
      nextRecoveryEmail &&
      nextRecoveryEmail !== (user.recoveryEmail ?? '').toLowerCase() &&
      rejectIfTooManyVerificationEmails(user.id, res)
    ) {
      return;
    }

    const prevRecoveryEmail = user.recoveryEmail ?? null;
    const prevRecoveryEmailVerified = user.recoveryEmailVerified ?? false;

    const result = await usersRepo.updateUserSettings(user.id, {
      name: allowedName,
      preferredName,
      avatarTint,
      privacyNoticeVersion,
      language,
      recoveryEmail: typeof recoveryEmail === 'string' ? recoveryEmail : undefined,
      recoveryPromptDismissed,
      welcomeTourSeen,
    });
    if (!result) return res.status(404).json({ error: 'Account not found.' });

    let verificationSent = false;
    let verificationFailed = false;
    if (result.recoveryEmailChanged && result.user.recoveryEmail) {
      const ver = await sessionsRepo.createEmailVerificationToken(
        result.user.id,
        result.user.recoveryEmail,
        'recovery_email'
      );
      const verifyUrl = `${getPublicBaseUrl(req)}/?verifyEmail=${encodeURIComponent(ver.token)}`;
      const mailed = await trySendMail(sendEmailVerificationEmail({
        to: result.user.recoveryEmail,
        recipientName: result.user.name,
        verifyUrl,
        validMinutes: 30,
        purpose: 'recovery_email',
      }));
      verificationSent = mailed;
      verificationFailed = !mailed;
    }

    if (
      typeof recoveryEmail === 'string' &&
      result.recoveryEmailChanged &&
      req.impersonation?.active &&
      req.authActor
    ) {
      const { rawRevertToken } = await credentialNoticesRepo.recordImpersonatedCredentialNotice({
        targetUserId: result.user.id,
        admin: req.authActor,
        changeKind: 'recovery_email',
        previousRecoveryEmail: prevRecoveryEmail,
        previousRecoveryEmailVerified: prevRecoveryEmailVerified,
        reason: req.impersonation.reason,
        revokeTargetSessions: true,
      });
      const revertUrl = `${getPublicBaseUrl(req)}/?revertCredential=${encodeURIComponent(rawRevertToken)}`;
      await trySendMail(sendCredentialChangeNoticeEmail({
        to: result.user.email,
        recipientName: result.user.name,
        changeKind: 'recovery_email',
        adminDisplayName: req.authActor.name,
        changedAtIso: new Date().toISOString(),
        reason: req.impersonation.reason,
        revertUrl,
      }));
    }

    if (result.changedFields.length > 0) {
      await auditRepo.appendAudit({
        category: 'auth',
        actorId: result.user.id,
        actorName: result.user.name,
        actorRole: result.user.role,
        action: 'Updated Profile Settings',
        target: result.user.email,
        targetId: result.user.id,
        details: `Updated profile settings fields: ${result.changedFields.join(', ')}.`,
      });
    }

    return res.json({ user: usersRepo.sanitizeUser(result.user), verificationSent, verificationFailed });
  } catch (err) {
    next(err);
  }
});

const MAX_PROFILE_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MB

app.put('/api/auth/avatar', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const body = req.body as { contentBase64?: unknown; mimeType?: unknown };
    if (typeof body.contentBase64 !== 'string' || !body.contentBase64.trim()) {
      return res.status(400).json({ error: 'contentBase64 is required.' });
    }

    const rawBase64 = body.contentBase64.replace(/^data:[^;]+;base64,/, '').trim();
    if (!/^[A-Za-z0-9+/=]+$/.test(rawBase64)) {
      return res.status(400).json({ error: 'Invalid base64 image payload.' });
    }
    const buffer = Buffer.from(rawBase64, 'base64');
    if (buffer.byteLength === 0 || buffer.byteLength > MAX_PROFILE_AVATAR_BYTES) {
      return res.status(400).json({ error: 'Profile photo must be non-empty and at most 2 MB.' });
    }

    const detected = detectSafeImageFormat(buffer);
    if (!detected) {
      return res.status(400).json({ error: 'Only valid PNG, JPEG, or WebP images are allowed.' });
    }

    if (typeof body.mimeType === 'string' && body.mimeType.trim()) {
      const declared = body.mimeType.trim().toLowerCase();
      const allowedDeclared =
        declared === detected.mimeType ||
        (declared === 'image/jpg' && detected.mimeType === 'image/jpeg');
      if (!allowedDeclared) {
        return res.status(400).json({ error: 'Image content does not match declared MIME type.' });
      }
    }

    const existing = await usersRepo.findUserById(user.id);
    if (!existing) return res.status(404).json({ error: 'Account not found.' });

    const uploaded = await uploadPrivateAvatarObject({
      userId: user.id,
      fileId: `avatar-${Date.now().toString(36)}`,
      ext: detected.ext,
      buffer,
      mimeType: detected.mimeType,
    });

    const avatarUrl = `/api/users/${encodeURIComponent(user.id)}/avatar?v=${Date.now()}`;
    const updated = await usersRepo.updateUserAvatar(user.id, avatarUrl, uploaded.storagePath);
    if (!updated) return res.status(404).json({ error: 'Account not found.' });

    if (existing.avatarStoragePath && existing.avatarStoragePath !== uploaded.storagePath) {
      await deletePrivateFileObject(existing.avatarStoragePath).catch(() => {});
    }

    await auditRepo.appendAudit({
      category: 'auth',
      actorId: updated.id,
      actorName: updated.name,
      actorRole: updated.role,
      action: existing.avatarStoragePath ? 'Replaced Profile Photo' : 'Uploaded Profile Photo',
      target: updated.email,
      targetId: updated.id,
      details: `mimeType=${detected.mimeType}, bytes=${uploaded.sizeBytes}.`,
    });

    return res.json({ user: usersRepo.sanitizeUser(updated) });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/auth/avatar', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    const existing = await usersRepo.findUserById(user.id);
    if (!existing) return res.status(404).json({ error: 'Account not found.' });

    if (existing.avatarStoragePath) {
      await deletePrivateFileObject(existing.avatarStoragePath).catch(() => {});
    }

    const updated = await usersRepo.updateUserAvatar(user.id, null, null);
    if (!updated) return res.status(404).json({ error: 'Account not found.' });

    await auditRepo.appendAudit({
      category: 'auth',
      actorId: updated.id,
      actorName: updated.name,
      actorRole: updated.role,
      action: 'Removed Profile Photo',
      target: updated.email,
      targetId: updated.id,
      details: 'Cleared custom profile photo.',
    });

    return res.json({ user: usersRepo.sanitizeUser(updated) });
  } catch (err) {
    next(err);
  }
});

app.get('/api/users/:userId/avatar', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const viewer = req.authUser!;
    const targetUserId = String(req.params.userId);
    const targetUser = await usersRepo.findUserById(targetUserId);
    if (!targetUser || !targetUser.avatarStoragePath) {
      return res.status(404).json({ error: 'Profile photo not found.' });
    }
    if (
      targetUser.status === 'deactivated' &&
      viewer.role !== 'admin' &&
      viewer.id !== targetUser.id
    ) {
      return res.status(404).json({ error: 'Profile photo not found.' });
    }

    const buffer = await readPrivateFileObject(targetUser.avatarStoragePath);
    if (!buffer) {
      return res.status(404).json({ error: 'Profile photo not found.' });
    }
    const detected = detectSafeImageFormat(buffer);
    if (!detected) {
      return res.status(415).json({ error: 'Stored profile photo format is invalid.' });
    }

    res.setHeader('Content-Type', detected.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(buffer);
  } catch (err) {
    next(err);
  }
});

app.get('/api/auth/admin-access', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const entries = await credentialNoticesRepo.listUserAdminAccessHistory(req.authUser!.id);
    return res.json({ entries });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/revert-credential-change/preview', async (req, res, next) => {
  try {
    const clientIp = getTrustedClientIp(req);
    const rlIp = checkRateLimit(`revert-preview:ip:${clientIp}`, 30, 15 * 60 * 1000);
    if (!rlIp.allowed) {
      res.setHeader('Retry-After', String(rlIp.retryAfterSeconds));
      return res.status(429).json({
        error: `Terlalu banyak percobaan. Coba lagi dalam ${rlIp.retryAfterSeconds} detik.`,
        code: 'REVERT_RATE_LIMITED',
        retryAfterSeconds: rlIp.retryAfterSeconds,
      });
    }
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Isi permintaan tidak valid.', code: 'INVALID_BODY' });
    }
    const token = credentialNoticesRepo.validateRevertTokenFormat(req.body.token);
    const preview = await credentialNoticesRepo.previewCredentialRevertToken(token);
    if (!preview.ok) {
      return res.status(preview.status).json({
        valid: false,
        code: preview.code,
        error: preview.error,
      });
    }
    return res.json({
      valid: true,
      changeKind: preview.changeKind,
      maskedEmail: preview.maskedEmail,
      createdAt: preview.createdAt,
      expiresAt: preview.expiresAt,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/revert-credential-change', async (req, res, next) => {
  try {
    const clientIp = getTrustedClientIp(req);
    const rlIp = checkRateLimit(`revert:ip:${clientIp}`, 20, 15 * 60 * 1000);
    if (!rlIp.allowed) {
      res.setHeader('Retry-After', String(rlIp.retryAfterSeconds));
      return res.status(429).json({
        error: `Terlalu banyak percobaan pemulihan. Coba lagi dalam ${rlIp.retryAfterSeconds} detik.`,
        code: 'REVERT_RATE_LIMITED',
        retryAfterSeconds: rlIp.retryAfterSeconds,
      });
    }
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Isi permintaan tidak valid.', code: 'INVALID_BODY' });
    }
    const token = credentialNoticesRepo.validateRevertTokenFormat(req.body.token);
    const rlTok = checkRateLimit(`revert:tok:${sha256Hex(token)}`, 10, 15 * 60 * 1000);
    if (!rlTok.allowed) {
      res.setHeader('Retry-After', String(rlTok.retryAfterSeconds));
      return res.status(429).json({
        error: `Terlalu banyak percobaan untuk tautan ini. Coba lagi dalam ${rlTok.retryAfterSeconds} detik.`,
        code: 'REVERT_TOKEN_RATE_LIMITED',
        retryAfterSeconds: rlTok.retryAfterSeconds,
      });
    }

    const outcome = await credentialNoticesRepo.consumeCredentialRevertToken(token);
    if (!outcome.ok) {
      return res.status(outcome.status).json({
        ok: false,
        code: outcome.code,
        error: outcome.error,
      });
    }

    clearSessionCookie(req, res);
    return res.json({
      ok: true,
      changeKind: outcome.changeKind,
      maskedEmail: outcome.maskedEmail,
      sessionsRevoked: outcome.sessionsRevoked,
      impersonationsCleared: outcome.impersonationsCleared,
    });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// 2. WORKSPACE HYDRATION & PUBLIC TOKEN VIEW
// ==========================================
app.get('/api/workspace', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;

    if (user.role === 'admin') {
      const [academicTerms, academicCalendarEvents] = await Promise.all([
        academicCalendarRepo.listAcademicTerms(),
        academicCalendarRepo.listAcademicCalendarEvents(),
      ]);
      return res.json({
        courses: [],
        lessons: [],
        assignments: [],
        submissions: [],
        releaseHistory: [],
        liveSessions: [],
        attendance: [],
        files: [],
        folders: [],
        recommendations: [],
        agentTasks: [],
        announcements: [],
        qaPosts: [],
        exams: [],
        personalEvents: [],
        academicTerms,
        academicCalendarEvents,
        gradebookColumns: [],
        gradebookEntries: [],
        classGradebooks: [],
        students: [],
        remindedKeys: {},
      });
    }

    if (user.role !== 'dosen' && user.role !== 'mahasiswa') {
      return res.status(403).json({ error: 'Access denied.' });
    }

    let courses =
      user.role === 'dosen'
        ? await coursesRepo.listCoursesForLecturer(user.id)
        : await coursesRepo.listCoursesByIds(
            await enrollmentsRepo.listEnrolledCourseIds(user.id)
          );

    if (user.role === 'mahasiswa') {
      courses = await Promise.all(courses.map(async (course) => ({
        ...course,
        studentAILimits: { ...course.studentAILimits, usedToday: await aiSettingsRepo.getStudentAiUsageToday(user.id, course.id) },
      })));
    }

    const courseIds = courses.map((c) => c.id);

    const [
      lessons,
      allAssignments,
      allSubmissions,
      releaseHistory,
      liveSessions,
      attendance,
      files,
      folders,
      recommendations,
      agentTasks,
      announcements,
      qaPosts,
      exams,
      personalEvents,
      academicTerms,
      academicCalendarEvents,
      allGradebookColumns,
      enrolledStudents,
      allClassGradebooks,
    ] = await Promise.all([
      coursesRepo.listLessonsForCourses(courseIds, user.id, user.role === 'dosen'),
      assignmentsRepo.listAssignmentsForCourses(courseIds, {
        includeLecturerInsights: user.role === 'dosen',
        publishedOnly: user.role === 'mahasiswa',
      }),
      submissionsRepo.listSubmissionsForCourses(
        courseIds,
        user.role === 'mahasiswa' ? { studentId: user.id } : undefined
      ),
      user.role === 'dosen' ? gradesRepo.listGradeReleasesForCourses(courseIds) : Promise.resolve([]),
      liveSessionsRepo.listLiveSessionsForCourses(
        courseIds,
        user.role === 'mahasiswa' ? { studentId: user.id } : undefined
      ),
      enrollmentsRepo.listAttendanceForCourses(
        courseIds,
        user.role === 'mahasiswa' ? { forStudentId: user.id } : undefined
      ),
      filesRepo.listFilesForCourses(
        courseIds,
        user.role === 'dosen' ? { includeTrashed: true } : undefined
      ),
      filesRepo.listFoldersForCourses(courseIds),
      user.role === 'dosen'
        ? coursesRepo.listRecommendationsForCourses(courseIds)
        : Promise.resolve([]),
      user.role === 'dosen'
        ? coursesRepo.listAgentTasksForCourses(courseIds)
        : Promise.resolve([]),
      coursesRepo.listAnnouncementsForCourses(courseIds, user.id),
      coursesRepo.listQaPostsForCourses(courseIds),
      coursesRepo.listExamsForCourses(courseIds),
      calendarEventsRepo.listPersonalEventsForUser(user.id),
      academicCalendarRepo.listAcademicTerms(),
      academicCalendarRepo.listAcademicCalendarEvents(),
      gradebookRepo.listGradebookColumnsForCourses(
        courseIds,
        user.role === 'mahasiswa' ? { publishedOnly: true } : undefined
      ),
      user.role === 'dosen'
        ? enrollmentsRepo.listStudentsForCourses(courseIds)
        : Promise.resolve([user]),
      classGradebooksRepo.listClassGradebooks(courseIds),
    ]);

    // Students only ever receive their own class per course (never a peer's).
    const studentSectionIdsByCourse: Record<string, string> =
      user.role === 'mahasiswa'
        ? await courseSectionsRepo.listStudentSectionIdsByCourse(user.id)
        : {};
    // A task for another class is not there for this student, and neither is anything tied to it.
    const otherClassTasks = new Set(
      user.role === 'mahasiswa'
        ? allAssignments
            .filter((a) => !isTaskForClass(a, studentSectionIdsByCourse[a.courseId]))
            .map((a) => a.id)
        : []
    );
    const assignments = allAssignments.filter((a) => !otherClassTasks.has(a.id));
    const submissions = allSubmissions.filter((s) => !otherClassTasks.has(s.assignmentId));
    // Each class has its own grade book; a student only gets the one they are graded in.
    const classGradebooks =
      user.role === 'mahasiswa'
        ? allClassGradebooks.filter((b) => studentSectionIdsByCourse[b.courseId] === b.sectionId)
        : allClassGradebooks;
    const ownBooks = new Set(classGradebooks.map((b) => b.sectionId));
    const coursesWithOwnBook = new Set(classGradebooks.map((b) => b.courseId));
    const gradebookColumns =
      user.role === 'mahasiswa'
        ? allGradebookColumns.filter(
            (c) =>
              (c.sectionId ? ownBooks.has(c.sectionId) : !coursesWithOwnBook.has(c.courseId)) &&
              !(c.sourceType === 'assignment' && otherClassTasks.has(c.sourceId ?? ''))
          )
        : allGradebookColumns;

    const gradebookEntries = await gradebookRepo.listGradebookEntriesForCourses(
      courseIds,
      user.role === 'mahasiswa'
        ? {
            studentId: user.id,
            columnIds: gradebookColumns.map((c) => c.id),
          }
        : undefined
    );

    const remindedKeys =
      user.role === 'dosen'
        ? await assignmentsRepo.listRemindersForAssignments(assignments.map((a) => a.id))
        : {};
    // A student only gets their own reminders, and only for tasks they can see.
    const taskReminders =
      user.role === 'mahasiswa'
        ? await assignmentsRepo.listRemindersForStudent(user.id, assignments.map((a) => a.id))
        : null;

    // Lecturer-only class data (never sent to students).
    const [courseSectionsByCourse, studentSectionsByCourse] =
      user.role === 'dosen'
        ? await Promise.all([
            courseSectionsRepo.listSectionsForCourses(courseIds),
            courseSectionsRepo.listSectionAssignmentsForCourses(courseIds),
          ])
        : [null, null];

    const ownSectionsByCourse: Record<string, Record<string, unknown>> | null =
      user.role === 'mahasiswa'
        ? Object.fromEntries(
            Object.entries(await courseSectionsRepo.listSectionAssignmentsForCourses(courseIds))
              .filter(([, byStudent]) => (byStudent as Record<string, unknown>)[user.id] !== undefined)
              .map(([courseId, byStudent]) => [courseId, { [user.id]: (byStudent as Record<string, unknown>)[user.id] }])
          )
        : null;

    const students = enrolledStudents
      .filter((u) => u.role === 'mahasiswa')
      .map((u) => ({
        id: u.id,
        name: u.name,
        nim: u.nim ?? '',
        email: u.email,
        major: u.major ?? 'General Studies',
        year: u.year ?? 'Semester 1',
        initials: u.initials,
        avatarUrl: u.avatarUrl ?? null,
        language: u.language,
        mustChangePassword: u.mustChangePassword,
        activatedBy: u.activatedBy,
        activatedAt: u.activatedAt,
        practiceSessionsCount: u.practiceSessionsCount,
        feedbackUptakeRate: u.feedbackUptakeRate,
      }));

    const isStudent = user.role === 'mahasiswa';
    const releasedAssignmentIds = isStudent
      ? new Set(submissions.filter((s) => s.released).map((s) => s.assignmentId))
      : null;

    const sanitizedAssignments = isStudent
      ? assignments.map((asg) => {
          // Old versions can hold answers and drafts the lecturer removed; students never need them.
          if (releasedAssignmentIds?.has(asg.id)) return { ...asg, versions: undefined };
          return {
            ...asg,
            elements: asg.elements?.map(sanitizeActivityElementForStudent),
            versions: undefined,
          };
        })
      : assignments;

    const visibleFiles = isStudent
      ? files
          .filter((f) => canStudentSeeFile(user, studentSectionIdsByCourse[f.courseId] ?? null, f))
          .map(filesRepo.mapFileForStudent)
      : files;

    res.json({
      courses,
      lessons,
      assignments: sanitizedAssignments,
      submissions,
      releaseHistory,
      liveSessions,
      attendance,
      files: visibleFiles,
      folders: isStudent ? foldersLeadingToFiles(folders, visibleFiles) : folders,
      recommendations,
      agentTasks,
      announcements,
      qaPosts,
      exams,
      personalEvents,
      academicTerms,
      academicCalendarEvents,
      gradebookColumns,
      gradebookEntries,
      classGradebooks,
      students,
      remindedKeys,
      ...(taskReminders ? { taskReminders } : {}),
      ...(courseSectionsByCourse && studentSectionsByCourse
        ? {
            // courseId -> [{ id, name, sortOrder, meeting }]; courseId -> studentId -> { sectionId, sectionName, meeting }
            courseSections: courseSectionsByCourse,
            studentSections: studentSectionsByCourse,
          }
        : {}),
      ...(ownSectionsByCourse ? { studentSections: ownSectionsByCourse } : {}),
    });
  } catch (err) {
    next(err);
  }
});

// Public read-only assignment preview by publicToken (?tugas=...)
app.get('/api/public/assignments/:token', async (req: AuthedRequest, res, next) => {
  try {
    const asg = await assignmentsRepo.findAssignmentByPublicToken(String(req.params.token), {
      includeLecturerInsights: false,
      sanitizeElementsForStudent: true,
    });
    if (!asg || !asg.published) {
      return res.status(404).json({ error: 'Assignment link not found.' });
    }
    // The link of a task for one class only opens for that class and its lecturer.
    if (asg.sectionId) {
      if (!req.authUser) {
        return res
          .status(403)
          .json({ error: 'Sign in to open this task.', code: 'task_sign_in_required' });
      }
      const access = await assertUserCanAccessCourse(req.authUser, asg.courseId);
      if (!access.ok || !(await isTaskOpenToUser(req.authUser, asg))) {
        return res.status(404).json({ error: 'Assignment link not found.' });
      }
    }
    const courseRow = await coursesRepo.findCourseRowById(asg.courseId);
    const course = courseRow ? coursesRepo.mapCourseRow(courseRow, 0) : null;
    res.json({ assignment: asg, course });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// 3. COURSES, RPS, AI LIMITS, ANNOUNCEMENTS, Q&A
// ==========================================
app.get('/api/courses/catalog', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    const termId =
      typeof req.query.termId === 'string' && req.query.termId.trim()
        ? req.query.termId.trim()
        : null;
    const coursesCatalog = await selfEnrollRepo.listCourseCatalogForStudent(user.id, termId);
    return res.json({ courses: coursesCatalog });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/courses/:courseId/self-enroll', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role !== 'mahasiswa') {
      return res.status(403).json({ error: 'Only student accounts can self-enroll.' });
    }
    const courseId = String(req.params.courseId);
    const body = (req.body ?? {}) as { sectionId?: unknown; enrollCode?: unknown };
    // Join codes are short: limit guesses per student (10 attempts per 15 minutes).
    const limit = checkRateLimit(`self-enroll:${user.id}`, 10, 15 * 60 * 1000);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      return res.status(429).json({ error: 'Too many enrollment attempts. Try again later.', code: 'rate_limited' });
    }
    const outcome = await selfEnrollRepo.selfEnrollStudentInCourse({
      studentId: user.id,
      courseId,
      sectionId: typeof body.sectionId === 'string' ? body.sectionId : null,
      enrollCode: typeof body.enrollCode === 'string' ? body.enrollCode : null,
    });
    if (!outcome.ok) {
      return res.status(outcome.status).json({ error: outcome.error, code: outcome.code });
    }
    if (outcome.status !== 'already_enrolled') {
      await auditRepo.appendAudit({
        category: 'roster',
        actorId: user.id,
        actorName: user.name,
        actorRole: 'mahasiswa',
        action: 'student_self_enrolled',
        target: `${user.name}${user.nim ? ` (${user.nim})` : ''}`,
        targetId: user.id,
        courseId,
        details: outcome.sectionName
          ? `Student self-enrolled into class "${outcome.sectionName}".`
          : 'Student self-enrolled into course.',
      });
    }
    return res.status(outcome.status === 'already_enrolled' ? 200 : 201).json(outcome);
  } catch (err) {
    return next(err);
  }
});

app.get('/api/courses/:courseId/enrollment-settings', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    const courseId = String(req.params.courseId);
    const check = await assertLecturerOwnsCourse(user, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });
    const settings = await selfEnrollRepo.getCourseEnrollmentSettings(courseId);
    if (!settings) return res.status(404).json({ error: 'Course not found.' });
    return res.json(settings);
  } catch (err) {
    return next(err);
  }
});

app.patch('/api/courses/:courseId/enrollment-settings', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    const courseId = String(req.params.courseId);
    const check = await assertLecturerOwnsCourse(user, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });
    const body = (req.body ?? {}) as {
      selfEnrollMode?: 'closed' | 'open' | 'code_required';
      enrollCode?: string | null;
      enrollClosesAt?: string | null;
      studentsChooseClass?: unknown;
      sectionCapacities?: Array<{ sectionId: string; capacity: number | null; scheduleNote?: string | null }>;
    };
    try {
      await selfEnrollRepo.updateCourseEnrollmentSettings(courseId, body);
    } catch (settingsErr) {
      if (settingsErr instanceof selfEnrollRepo.EnrollmentSettingsError) {
        return res.status(400).json({ error: settingsErr.message });
      }
      throw settingsErr;
    }
    const auditParts = [`Updated self-enrollment mode to "${body.selfEnrollMode ?? 'unchanged'}".`];
    if (typeof body.studentsChooseClass === 'boolean') {
      auditParts.push(
        body.studentsChooseClass
          ? 'Students may choose their class.'
          : 'Lecturer assigns student classes.'
      );
    }
    await auditRepo.appendAudit({
      category: 'roster',
      actorId: user.id,
      actorName: user.name,
      actorRole: user.role,
      action: 'course_enrollment_settings_updated',
      target: courseId,
      targetId: courseId,
      courseId,
      details: auditParts.join(' '),
    });
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/courses', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lecturer = req.authUser!;
    const {
      code,
      title,
      semester: rawSemester,
      termId: rawTermId,
      curriculumSemester: rawCurriculumSemester,
      scheduleLabel,
      room,
      accentColor,
      coverImage,
    } = req.body as {
      code?: string;
      title?: string;
      semester?: unknown;
      termId?: unknown;
      curriculumSemester?: unknown;
      scheduleLabel?: string;
      room?: string;
      accentColor?: string;
      coverImage?: string;
    };
    if (!code?.trim() || !title?.trim()) {
      return res.status(400).json({ error: 'Course code and title are required.' });
    }

    const termId = typeof rawTermId === 'string' ? rawTermId.trim() : '';
    const fallbackSemester = typeof rawSemester === 'string' ? rawSemester.trim() : '';
    let linkedTerm: Awaited<ReturnType<typeof academicCalendarRepo.findAcademicTermById>> = null;
    if (termId) {
      linkedTerm = await academicCalendarRepo.findAcademicTermById(termId);
      if (!linkedTerm) {
        return res.status(404).json({ error: 'Selected academic term was not found.' });
      }
    } else if (!fallbackSemester) {
      const terms = await academicCalendarRepo.listAcademicTerms();
      linkedTerm = terms.find((t) => t.isCurrent) ?? terms[0] ?? null;
    }

    let curriculumSemester: number | null = null;
    if (rawCurriculumSemester !== undefined && rawCurriculumSemester !== null && rawCurriculumSemester !== '') {
      const parsed = typeof rawCurriculumSemester === 'number' ? rawCurriculumSemester : Number(rawCurriculumSemester);
      if (!isValidCurriculumSemester(parsed)) {
        return res.status(400).json({ error: 'curriculumSemester must be an integer between 1 and 8.' });
      }
      curriculumSemester = parsed;
    }

    const semesterLabel = linkedTerm
      ? linkedTerm.name.trim() ||
        `${linkedTerm.semester === 'genap' ? 'Genap' : 'Ganjil'} ${linkedTerm.academicYear}`
      : fallbackSemester || 'Ganjil 2026/2027';

    const course = await coursesRepo.createCourseRecord({
      lecturerId: lecturer.id,
      instructorName: lecturer.name,
      code,
      title,
      semester: semesterLabel,
      termId: linkedTerm?.id ?? null,
      academicYear: linkedTerm?.academicYear,
      curriculumSemester,
      scheduleLabel,
      room,
      accentColor,
      coverImage,
    });

    const allUsers = await usersRepo.listAllUsers();
    const thread = await supportRepo.createCourseChatThread({
      courseId: course.id,
      courseCode: course.code,
      courseTitle: course.title,
      participantIds: allUsers.map((u) => u.id),
    });
    await broadcastThreadCreated(thread);

    await auditRepo.appendAudit({
      category: 'roster',
      actorId: lecturer.id,
      actorName: lecturer.name,
      actorRole: 'dosen',
      action: 'Created Course',
      target: `${course.code} · ${course.title}`,
      targetId: course.id,
      details: `Semester: ${course.semester}. Enrolled ${course.enrolledCount} active students.`,
    });

    res.status(201).json({ course });
  } catch (err) {
    next(err);
  }
});

app.get('/api/courses/:courseId/students', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertLecturerOwnsCourse(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const [enrolledStudents, sectionByStudent] = await Promise.all([
      enrollmentsRepo.listStudentsForCourses([courseId]),
      courseSectionsRepo.listSectionAssignmentsForCourse(courseId),
    ]);
    res.json({
      students: enrolledStudents
        .filter((u) => u.role === 'mahasiswa')
        .map((u) => ({
          ...usersRepo.sanitizeUser(u),
          sectionId: sectionByStudent.get(u.id)?.sectionId ?? null,
          sectionName: sectionByStudent.get(u.id)?.sectionName ?? null,
        })),
    });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// 3b. CLASS SECTIONS (A/B) AND ROSTER MEMBERSHIP
// Access: admin, or the lecturer who owns the course. Students are always rejected.
// Class names are lecturer/admin data and are never part of any student-facing response.
// ==========================================
async function resolveOptionalCourseSectionId(
  courseId: string,
  raw: unknown
): Promise<{ ok: true; sectionId: string | null } | { ok: false; status: number; error: string }> {
  if (raw === undefined || raw === null || raw === '') return { ok: true, sectionId: null };
  if (typeof raw !== 'string' || raw.length > 128) {
    return { ok: false, status: 400, error: 'sectionId must be a string or null.' };
  }
  const section = await courseSectionsRepo.findSectionById(raw);
  if (!section || section.courseId !== courseId) {
    return { ok: false, status: 400, error: 'sectionId does not belong to this course.' };
  }
  return { ok: true, sectionId: section.id };
}

/** False when this student is in another class than the one the task is for. Not a course access check. */
async function isTaskOpenToUser(
  user: { id: string; role: string },
  asg: { courseId: string; sectionId?: string | null }
): Promise<boolean> {
  if (user.role !== 'mahasiswa' || !asg.sectionId) return true;
  return isTaskForClass(
    asg,
    await courseSectionsRepo.getActiveStudentSectionId(asg.courseId, user.id)
  );
}

/** Enrolled students a task is for. */
async function listTaskStudents(asg: { courseId: string; sectionId?: string | null }) {
  const [enrolled, classes] = await Promise.all([
    enrollmentsRepo.listStudentsForCourses([asg.courseId]),
    courseSectionsRepo.listSectionAssignmentsForCourse(asg.courseId),
  ]);
  return enrolled.filter((s) => isTaskForClass(asg, classes.get(s.id)?.sectionId));
}

function sectionAuditActorRole(user: usersRepo.ServerUser): 'admin' | 'dosen' {
  return user.role === 'admin' ? 'admin' : 'dosen';
}

const SECTION_NAME_RULES_MESSAGE = `Class name must be 1-${SECTION_NAME_MAX} characters: letters, digits, spaces, dashes or underscores.`;

app.get('/api/courses/:courseId/sections', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertCourseLecturerOrAdmin(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });
    res.json(await courseSectionsRepo.listSectionsWithCounts(courseId));
  } catch (err) {
    next(err);
  }
});

app.post('/api/courses/:courseId/sections', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    const courseId = String(req.params.courseId);
    const check = await assertCourseLecturerOrAdmin(user, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const name = normalizeSectionName(req.body.name);
    if (!name) return res.status(400).json({ error: SECTION_NAME_RULES_MESSAGE, code: 'invalid_name' });

    const result = await courseSectionsRepo.createSection(courseId, name);
    if (!result.ok) {
      if (result.code === 'duplicate') {
        return res.status(409).json({ error: 'A class with this name already exists.', code: 'duplicate_name' });
      }
      if (result.code === 'cap_reached') {
        return res.status(409).json({
          error: `A course can have at most ${SECTIONS_PER_COURSE_MAX} classes.`,
          code: 'section_limit',
        });
      }
      return res.status(400).json({ error: SECTION_NAME_RULES_MESSAGE, code: 'invalid_name' });
    }
    await auditRepo.appendAudit({
      category: 'roster',
      actorId: user.id,
      actorName: user.name,
      actorRole: sectionAuditActorRole(user),
      action: 'Created Class Section',
      target: result.section.name,
      targetId: result.section.id,
      courseId,
      details: `Created class "${result.section.name}".`,
    });
    const listing = await courseSectionsRepo.listSectionsWithCounts(courseId);
    res.status(201).json({
      section: listing.sections.find((x) => x.id === result.section.id) ?? {
        id: result.section.id,
        name: result.section.name,
        sortOrder: result.section.sortOrder,
        studentCount: 0,
        scheduleNote: result.section.scheduleNote,
        meeting: result.section.meeting,
      },
      ...listing,
    });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/courses/:courseId/sections/:sectionId', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    const courseId = String(req.params.courseId);
    const sectionId = String(req.params.sectionId);
    const check = await assertCourseLecturerOrAdmin(user, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const name = normalizeSectionName(req.body.name);
    if (!name) return res.status(400).json({ error: SECTION_NAME_RULES_MESSAGE, code: 'invalid_name' });

    const result = await courseSectionsRepo.renameSection(courseId, sectionId, name);
    if (!result.ok) {
      if (result.code === 'not_found') return res.status(404).json({ error: 'Class not found.' });
      if (result.code === 'duplicate') {
        return res.status(409).json({ error: 'A class with this name already exists.', code: 'duplicate_name' });
      }
      return res.status(400).json({ error: SECTION_NAME_RULES_MESSAGE, code: 'invalid_name' });
    }
    await auditRepo.appendAudit({
      category: 'roster',
      actorId: user.id,
      actorName: user.name,
      actorRole: sectionAuditActorRole(user),
      action: 'Renamed Class Section',
      target: result.section.name,
      targetId: result.section.id,
      courseId,
      details: `Renamed class "${result.previousName}" to "${result.section.name}".`,
    });
    const listing = await courseSectionsRepo.listSectionsWithCounts(courseId);
    res.json({
      section: listing.sections.find((x) => x.id === result.section.id),
      ...listing,
    });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/courses/:courseId/sections/:sectionId/meeting', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const sectionId = String(req.params.sectionId);
    const check = await assertLecturerOwnsCourse(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    if ('credits' in req.body && req.body.credits !== undefined) {
      return res.status(400).json({ error: 'Credits (SKS) can only be updated on the course schedule.' });
    }

    let nextMeeting: Parameters<typeof courseSectionsRepo.setSectionMeeting>[2];
    if ('meeting' in req.body && req.body.meeting === null) {
      nextMeeting = null;
    } else {
      const rawMeeting =
        'meeting' in req.body && isPlainObject(req.body.meeting)
          ? req.body.meeting
          : req.body;
      if ('credits' in rawMeeting && rawMeeting.credits !== undefined) {
        return res.status(400).json({ error: 'Credits (SKS) can only be updated on the course schedule.' });
      }
      const validated = validateCourseMeetingInput(rawMeeting);
      if (!validated.ok) {
        return res.status(400).json({ error: validated.error });
      }
      nextMeeting = validated.data.meeting;
    }

    const result = await courseSectionsRepo.setSectionMeeting(courseId, sectionId, nextMeeting, {
      id: req.authUser!.id,
      name: req.authUser!.name,
      role: 'dosen',
    });
    if (!result.ok) {
      return res.status(404).json({ error: 'Class not found.' });
    }

    const listing = await courseSectionsRepo.listSectionsWithCounts(courseId);
    return res.json({
      section: listing.sections.find((x) => x.id === result.section.id) ?? {
        ...result.section,
        studentCount: 0,
      },
      ...listing,
    });
  } catch (err) {
    return next(err);
  }
});

app.delete('/api/courses/:courseId/sections/:sectionId', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    const courseId = String(req.params.courseId);
    const sectionId = String(req.params.sectionId);
    const check = await assertCourseLecturerOrAdmin(user, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const result = await courseSectionsRepo.deleteSectionIfEmpty(courseId, sectionId);
    if (!result.ok) {
      if (result.code === 'not_found') return res.status(404).json({ error: 'Class not found.' });
      if (result.code === 'not_empty') {
        return res.status(409).json({
          error: 'Move the students out of this class before removing it.',
          code: 'section_not_empty',
          studentCount: result.studentCount,
        });
      }
      return res.status(409).json({
        error: 'Attendance, live sessions, tasks or scores are tied to this class, so it cannot be removed.',
        code: 'section_in_use',
      });
    }
    await auditRepo.appendAudit({
      category: 'roster',
      actorId: user.id,
      actorName: user.name,
      actorRole: sectionAuditActorRole(user),
      action: 'Deleted Class Section',
      target: result.section.name,
      targetId: result.section.id,
      courseId,
      details: `Deleted empty class "${result.section.name}".`,
    });
    res.json({ ok: true, ...(await courseSectionsRepo.listSectionsWithCounts(courseId)) });
  } catch (err) {
    next(err);
  }
});

app.put('/api/courses/:courseId/students/section', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    const courseId = String(req.params.courseId);
    const check = await assertCourseLecturerOrAdmin(user, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const { studentIds, sectionId } = req.body as { studentIds?: unknown; sectionId?: unknown };
    if (
      !Array.isArray(studentIds) ||
      studentIds.length === 0 ||
      studentIds.length > 200 ||
      studentIds.some((id) => typeof id !== 'string' || id.trim().length === 0 || id.length > 128)
    ) {
      return res.status(400).json({ error: 'studentIds must be an array of 1 to 200 student ids.' });
    }
    if (sectionId !== null && (typeof sectionId !== 'string' || sectionId.trim().length === 0 || sectionId.length > 128)) {
      return res.status(400).json({ error: 'sectionId must be a class id or null (Unassigned).' });
    }

    const result = await courseSectionsRepo.assignStudentsToSection(
      courseId,
      (studentIds as string[]).map((id) => id.trim()),
      sectionId as string | null
    );
    if (!result.ok) {
      if (result.code === 'section_not_found') {
        return res.status(404).json({ error: 'Class not found in this course.' });
      }
      return res.status(400).json({
        code: 'not_enrolled',
        error: 'Only students actively enrolled in this course can be moved.',
        invalidStudentIds: result.invalidStudentIds,
      });
    }
    await auditRepo.appendAudit({
      category: 'roster',
      actorId: user.id,
      actorName: user.name,
      actorRole: sectionAuditActorRole(user),
      action: 'Assigned Students To Class',
      target: result.section ? result.section.name : 'Unassigned',
      targetId: result.section ? result.section.id : null,
      courseId,
      details: `Moved ${result.updated} student(s) to ${result.section ? `class "${result.section.name}"` : 'Unassigned'}.`,
    });
    res.json({
      updated: result.updated,
      sectionId: result.section ? result.section.id : null,
      heldScores: result.heldScores,
      ...(await courseSectionsRepo.listSectionsWithCounts(courseId)),
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/courses/:courseId/students', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    const courseId = String(req.params.courseId);
    const check = await assertCourseLecturerOrAdmin(user, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const { nim: rawNim, sectionId: rawSectionId } = req.body as { nim?: unknown; sectionId?: unknown };
    const nim = typeof rawNim === 'string' ? rawNim.trim() : '';
    if (!nim || !NIM_REGEX.test(nim)) {
      return res.status(400).json({ error: 'A valid NIM is required.', code: 'invalid_nim' });
    }
    const sectionCheck = await resolveOptionalCourseSectionId(courseId, rawSectionId);
    if (!sectionCheck.ok) return res.status(sectionCheck.status).json({ error: sectionCheck.error });

    const result = await courseSectionsRepo.enrollStudentByNim({
      courseId,
      nim,
      sectionId: sectionCheck.sectionId,
    });
    if (!result.ok) {
      if (result.code === 'no_account') {
        return res.status(404).json({
          error: 'No student account exists for this NIM. Ask an administrator to activate it first.',
          code: 'no_account',
        });
      }
      return res.status(400).json({ error: 'sectionId does not belong to this course.' });
    }

    const [studentUser, assignments] = await Promise.all([
      usersRepo.findUserById(result.studentId),
      courseSectionsRepo.listSectionAssignmentsForCourse(courseId),
    ]);
    if (result.status !== 'already_enrolled' || sectionCheck.sectionId) {
      await auditRepo.appendAudit({
        category: 'roster',
        actorId: user.id,
        actorName: user.name,
        actorRole: sectionAuditActorRole(user),
        action: result.status === 'reactivated' ? 'Re-added Student To Course' : 'Added Student To Course',
        target: `${result.studentName} (${nim})`,
        targetId: result.studentId,
        courseId,
        details: `Enrolled existing student by NIM${assignments.get(result.studentId) ? ` in class "${assignments.get(result.studentId)!.sectionName}"` : ''}.`,
      });
    }
    res.status(result.status === 'already_enrolled' ? 200 : 201).json({
      status: result.status,
      student: studentUser
        ? {
            ...usersRepo.sanitizeUser(studentUser),
            sectionId: assignments.get(result.studentId)?.sectionId ?? null,
            sectionName: assignments.get(result.studentId)?.sectionName ?? null,
          }
        : null,
      heldScores: result.heldScores ?? [],
    });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/courses/:courseId/students/:studentId', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    const courseId = String(req.params.courseId);
    const studentId = String(req.params.studentId);
    const check = await assertCourseLecturerOrAdmin(user, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const result = await courseSectionsRepo.dropStudentFromCourse(courseId, studentId);
    if (!result.ok) {
      return res.status(404).json({ error: 'Student is not actively enrolled in this course.' });
    }
    await auditRepo.appendAudit({
      category: 'roster',
      actorId: user.id,
      actorName: user.name,
      actorRole: sectionAuditActorRole(user),
      action: 'Dropped Student From Course',
      target: result.studentName,
      targetId: studentId,
      courseId,
      details: 'Enrollment set to dropped; the student can be added again by NIM.',
    });
    res.json({ ok: true, studentId, status: 'dropped' });
  } catch (err) {
    next(err);
  }
});

app.get('/api/courses/:courseId/audit', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertLecturerOwnsCourse(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const logs = await auditRepo.listAuditLogsForCourse(courseId, 250);
    res.json({ logs });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/courses/:courseId/rps', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertLecturerOwnsCourse(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const { sections } = req.body as { sections?: CourseSection[] };
    if (!Array.isArray(sections)) {
      return res.status(400).json({ error: 'Sections array is required.' });
    }
    await coursesRepo.updateCourseRpsSections(courseId, sections);
    res.json({ courseId, sections });
  } catch (err) {
    next(err);
  }
});

app.put('/api/courses/:courseId/rps/plan', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertLecturerOwnsCourse(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const plan = normalizeRpsPlanPayload(req.body, (sections) =>
      validateRpsSections(sections, { allowEmptyTitle: true })
    );
    if (!plan.ok) return res.status(400).json({ error: plan.error });
    const row = await coursesRepo.updateCoursePlan(courseId, plan.value);
    if (!row) return res.status(404).json({ error: 'Course not found.' });
    res.json({ courseId, plan: plan.value });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/courses/:courseId/term', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertCourseLecturerOrAdmin(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const body = req.body as { termId?: unknown; curriculumSemester?: unknown };
    const existingCourse = await coursesRepo.findCourseRowById(courseId);
    if (!existingCourse) return res.status(404).json({ error: 'Course not found.' });

    let nextTermId: string | null = existingCourse.termId ?? null;
    let termAcademicYear: string | undefined;
    let semesterLabel: string | undefined;

    if ('termId' in body) {
      const rawTermId = body.termId;
      if (rawTermId === null || rawTermId === undefined || rawTermId === '') {
        nextTermId = null;
      } else if (typeof rawTermId === 'string' && rawTermId.trim().length <= 100) {
        nextTermId = rawTermId.trim();
      } else {
        return res.status(400).json({ error: 'termId must be a valid string or null.' });
      }

      if (nextTermId) {
        const term = await academicCalendarRepo.findAcademicTermById(nextTermId);
        if (!term) {
          return res.status(404).json({ error: 'Academic term not found.' });
        }
        termAcademicYear = term.academicYear;
        semesterLabel =
          term.name.trim() ||
          `${term.semester === 'genap' ? 'Genap' : 'Ganjil'} ${term.academicYear}`;
      }
    }

    let curriculumSemester: number | null | undefined;
    if ('curriculumSemester' in body) {
      const rawCs = body.curriculumSemester;
      if (rawCs === null || rawCs === undefined || rawCs === '') {
        curriculumSemester = null;
      } else {
        const parsed = typeof rawCs === 'number' ? rawCs : Number(rawCs);
        if (!isValidCurriculumSemester(parsed)) {
          return res.status(400).json({ error: 'curriculumSemester must be an integer between 1 and 8.' });
        }
        curriculumSemester = parsed;
      }
    }

    const updated = await coursesRepo.updateCourseTerm(courseId, nextTermId, {
      ...(termAcademicYear !== undefined ? { academicYear: termAcademicYear } : {}),
      ...(semesterLabel !== undefined ? { semesterLabel } : {}),
      ...(curriculumSemester !== undefined ? { curriculumSemester } : {}),
    });
    if (!updated) return res.status(404).json({ error: 'Course not found.' });
    if (req.authUser!.role === 'admin') {
      await auditRepo.appendAudit({
        category: 'admin',
        actorId: req.authUser!.id,
        actorName: req.authUser!.name,
        actorRole: 'admin',
        action: 'Assigned Course Term',
        target: `${updated.code} · ${updated.title}`,
        targetId: updated.id,
        courseId: updated.id,
        details: `Set termId=${nextTermId ?? 'unlinked'}${curriculumSemester !== undefined ? `, curriculumSemester=${curriculumSemester ?? 'none'}` : ''}.`,
      });
    }
    res.json({ course: updated });
  } catch (err) {
    next(err);
  }
});

const MAX_COURSE_THUMBNAIL_BYTES = 3 * 1024 * 1024; // 3 MB

app.get(
  '/api/courses/:courseId/thumbnail',
  requireAuth,
  async (req: AuthedRequest, res, next) => {
    try {
      const courseId = String(req.params.courseId);
      const check = await assertUserCanAccessCourse(req.authUser!, courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });

      const course = await coursesRepo.findCourseRowById(courseId);
      if (!course || !course.coverImageStoragePath) {
        return res.status(404).json({ error: 'Course thumbnail not found.' });
      }
      const buffer = await readPrivateFileObject(course.coverImageStoragePath);
      if (!buffer) {
        return res.status(404).json({ error: 'Course thumbnail not found.' });
      }
      const detected = detectSafeImageFormat(buffer);
      if (!detected) {
        return res.status(415).json({ error: 'Stored thumbnail format is invalid.' });
      }

      res.setHeader('Content-Type', detected.mimeType);
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.send(buffer);
    } catch (err) {
      next(err);
    }
  }
);

app.put(
  '/api/courses/:courseId/thumbnail',
  requireAuth,
  requireDosen,
  async (req: AuthedRequest, res, next) => {
    try {
      const lecturer = req.authUser!;
      const courseId = String(req.params.courseId);
      const check = await assertLecturerOwnsCourse(lecturer, courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });

      if (!isPlainObject(req.body)) {
        return res.status(400).json({ error: 'Request body must be a JSON object.' });
      }
      const body = req.body as { contentBase64?: unknown; mimeType?: unknown };
      if (typeof body.contentBase64 !== 'string' || !body.contentBase64.trim()) {
        return res.status(400).json({ error: 'contentBase64 is required.' });
      }

      const rawBase64 = body.contentBase64.replace(/^data:[^;]+;base64,/, '').trim();
      const buffer = Buffer.from(rawBase64, 'base64');
      if (buffer.byteLength === 0 || buffer.byteLength > MAX_COURSE_THUMBNAIL_BYTES) {
        return res.status(400).json({ error: 'Thumbnail image must be non-empty and at most 3 MB.' });
      }

      const detected = detectSafeImageFormat(buffer);
      if (!detected) {
        return res.status(400).json({ error: 'Only valid PNG, JPEG, or WebP images are allowed.' });
      }

      if (typeof body.mimeType === 'string' && body.mimeType.trim()) {
        const declared = body.mimeType.trim().toLowerCase();
        const allowedDeclared =
          declared === detected.mimeType ||
          (declared === 'image/jpg' && detected.mimeType === 'image/jpeg');
        if (!allowedDeclared) {
          return res.status(400).json({ error: 'Image content does not match declared MIME type.' });
        }
      }

      const existing = await coursesRepo.findCourseRowById(courseId);
      if (!existing) return res.status(404).json({ error: 'Course not found.' });

      const uploaded = await uploadPrivateFileObject({
        courseId,
        fileId: `thumb-${Date.now().toString(36)}`,
        fileName: `cover.${detected.ext}`,
        buffer,
        mimeType: detected.mimeType,
      });

      const coverUrl = `/api/courses/${encodeURIComponent(courseId)}/thumbnail?v=${Date.now()}`;
      const updated = await coursesRepo.updateCourseCoverImage(
        courseId,
        coverUrl,
        uploaded.storagePath
      );
      if (!updated) return res.status(404).json({ error: 'Course not found.' });

      if (existing.coverImageStoragePath && existing.coverImageStoragePath !== uploaded.storagePath) {
        await deletePrivateFileObject(existing.coverImageStoragePath).catch(() => {});
      }

      await auditRepo.appendAudit({
        category: 'roster',
        actorId: lecturer.id,
        actorName: lecturer.name,
        actorRole: 'dosen',
        courseId,
        action: existing.coverImageStoragePath ? 'Replaced Course Thumbnail' : 'Uploaded Course Thumbnail',
        target: updated.code,
        targetId: courseId,
        details: `mimeType=${detected.mimeType}, bytes=${uploaded.sizeBytes}.`,
      });

      return res.json({ course: updated });
    } catch (err) {
      next(err);
    }
  }
);

app.delete(
  '/api/courses/:courseId/thumbnail',
  requireAuth,
  requireDosen,
  async (req: AuthedRequest, res, next) => {
    try {
      const lecturer = req.authUser!;
      const courseId = String(req.params.courseId);
      const check = await assertLecturerOwnsCourse(lecturer, courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });

      const existing = await coursesRepo.findCourseRowById(courseId);
      if (!existing) return res.status(404).json({ error: 'Course not found.' });

      if (existing.coverImageStoragePath) {
        await deletePrivateFileObject(existing.coverImageStoragePath).catch(() => {});
      }

      const updated = await coursesRepo.updateCourseCoverImage(courseId, '', null);
      if (!updated) return res.status(404).json({ error: 'Course not found.' });

      await auditRepo.appendAudit({
        category: 'roster',
        actorId: lecturer.id,
        actorName: lecturer.name,
        actorRole: 'dosen',
        courseId,
        action: 'Removed Course Thumbnail',
        target: updated.code,
        targetId: courseId,
        details: 'Cleared course thumbnail image.',
      });

      return res.json({ course: updated });
    } catch (err) {
      next(err);
    }
  }
);

app.post('/api/courses/:courseId/rps/diff', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertLecturerOwnsCourse(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });
    const course = await coursesRepo.findCourseRowById(courseId);
    const proposed = req.body?.sections ?? req.body?.proposed;
    if (!course || !Array.isArray(proposed)) return res.status(400).json({ error: 'Sections array is required.' });
    res.json({ changes: diffRpsSections(course.sections as CourseSection[], proposed as CourseSection[]) });
  } catch (err) { next(err); }
});

app.post('/api/courses/:courseId/rps/diff/resolve', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertLecturerOwnsCourse(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });
    const { proposed, decisions } = req.body as {
      proposed?: CourseSection[];
      decisions?: Record<string, 'accept' | 'reject'>;
    };
    if (!Array.isArray(proposed) || !decisions || typeof decisions !== 'object' || Array.isArray(decisions)) {
      return res.status(400).json({ error: 'Proposed sections and decisions are required.' });
    }
    const outcome = await coursesRepo.resolveCourseRpsSectionsAtomic({
      courseId,
      proposed,
      decisions,
    });
    if (outcome.status !== 200) {
      return res.status(outcome.status).json({ error: outcome.error });
    }
    res.json({ courseId, sections: outcome.sections, changes: outcome.changes });
  } catch (err) { next(err); }
});

app.get('/api/courses/:courseId/rps/coverage', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertLecturerOwnsCourse(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });
    const course = await coursesRepo.findCourseRowById(courseId);
    if (!course) return res.status(404).json({ error: 'Course not found.' });
    const result = computeOutcomeCoverage(
      course.cplOutcomes as CPLOutcome[],
      course.cpmkOutcomes as CPMKOutcome[],
      course.sections as CourseSection[]
    );
    res.json(result);
  } catch (err) { next(err); }
});

app.patch('/api/courses/:courseId/ai-limits', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertLecturerOwnsCourse(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const { limits } = req.body as { limits?: StudentAILimits };
    if (!limits) return res.status(400).json({ error: 'AI limits are required.' });
    if (!Number.isInteger(limits.dailyMessageLimit) || limits.dailyMessageLimit < 1 || limits.dailyMessageLimit > 50) {
      return res.status(400).json({ error: 'Daily message limit must be between 1 and 50.' });
    }
    if (limits.allowedFeatures && limits.allowedFeatures.some((feature) => !['assistant', 'practice'].includes(feature))) {
      return res.status(400).json({ error: 'Allowed AI features are invalid.' });
    }
    const savedLimits = await coursesRepo.updateCourseAiLimits(courseId, {
      ...limits,
      allowedFeatures: limits.allowedFeatures ?? ['assistant', 'practice'],
    });
    await auditRepo.appendAudit({
      category: 'ai',
      actorId: req.authUser!.id,
      actorName: req.authUser!.name,
      actorRole: 'dosen',
      action: 'Updated Course AI Limits',
      target: courseId,
      targetId: courseId,
      details: `Enabled: ${limits.enabled}, Limit: ${limits.dailyMessageLimit}/day, Hints-only: ${limits.hintsOnly}.`,
    });
    res.json({ courseId, limits: savedLimits?.studentAILimits ?? limits });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/courses/:courseId/archive', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertCourseLecturerOrAdmin(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const archived = isPlainObject(req.body) ? (req.body as { archived?: unknown }).archived : undefined;
    if (typeof archived !== 'boolean') {
      return res.status(400).json({ error: 'archived must be a boolean.' });
    }
    const updated = await coursesRepo.setCourseArchived(courseId, archived, {
      id: req.authUser!.id,
      name: req.authUser!.name,
      role: req.authUser!.role === 'admin' ? 'admin' : 'dosen',
    });
    if (!updated) return res.status(404).json({ error: 'Course not found.' });
    return res.json({ course: updated });
  } catch (err) {
    return next(err);
  }
});

app.patch('/api/courses/:courseId/meeting', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertLecturerOwnsCourse(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const validated = validateCourseMeetingInput(req.body);
    if (!validated.ok) {
      return res.status(400).json({ error: validated.error });
    }
    const updated = await coursesRepo.setCourseMeeting(
      courseId,
      {
        meeting: validated.data.meeting,
        ...(validated.data.creditsProvided ? { credits: validated.data.credits } : {}),
      },
      {
        id: req.authUser!.id,
        name: req.authUser!.name,
        role: 'dosen',
      }
    );
    if (!updated) return res.status(404).json({ error: 'Course not found.' });
    return res.json({ course: updated });
  } catch (err) {
    return next(err);
  }
});

// ==========================================
// LESSON PLANS PER MEETING (VERSIONED)
// ==========================================
app.get('/api/courses/:courseId/lesson-plans', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertUserCanAccessCourse(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const plans = await lessonPlansRepo.listLessonPlansByCourse(courseId);
    return res.json({ plans });
  } catch (err) {
    return next(err);
  }
});

app.get('/api/courses/:courseId/lesson-plans/:sectionId/revisions', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const sectionId = String(req.params.sectionId).trim();
    if (!sectionId) return res.status(400).json({ error: 'Section ID is required.' });
    const check = await assertLecturerOwnsCourse(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const result = await lessonPlansRepo.listLessonPlanRevisions(courseId, sectionId);
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

app.put('/api/courses/:courseId/lesson-plans/:sectionId', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const sectionId = String(req.params.sectionId).trim();
    if (!sectionId || sectionId.length > 100) {
      return res.status(400).json({ error: 'Valid section ID is required.' });
    }
    const check = await assertLecturerOwnsCourse(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const body = (req.body ?? {}) as Record<string, unknown>;
    const saved = await lessonPlansRepo.upsertLessonPlan({
      id: typeof body.id === 'string' ? body.id : undefined,
      courseId,
      sectionId,
      snapshot: {
        title: typeof body.title === 'string' ? body.title : '',
        week: typeof body.week === 'number' ? body.week : Number(body.week) || 1,
        objectives: Array.isArray(body.objectives) ? (body.objectives as string[]) : [],
        activities: Array.isArray(body.activities) ? (body.activities as any[]) : [],
        materials: Array.isArray(body.materials) ? (body.materials as string[]) : [],
        durationMinutes:
          typeof body.durationMinutes === 'number'
            ? body.durationMinutes
            : Number(body.durationMinutes) || 90,
        outcomeCodes: Array.isArray(body.outcomeCodes) ? (body.outcomeCodes as string[]) : [],
      },
      changeNote: typeof body.changeNote === 'string' ? body.changeNote : '',
      actorId: req.authUser!.id,
      actorName: req.authUser!.name,
    });

    await auditRepo.appendAudit({
      category: 'roster',
      actorId: req.authUser!.id,
      actorName: req.authUser!.name,
      actorRole: req.authUser!.role,
      action: 'lesson_plan.saved',
      target: `Meeting W${saved.plan.week}`,
      targetId: saved.plan.id,
      courseId,
      details: `Saved lesson plan revision #${saved.revision.revisionNumber} for section ${sectionId}.`,
    });

    return res.json(saved);
  } catch (err) {
    return next(err);
  }
});

app.post(
  '/api/courses/:courseId/lesson-plans/:sectionId/revisions/:revisionId/restore',
  requireAuth,
  requireDosen,
  async (req: AuthedRequest, res, next) => {
    try {
      const courseId = String(req.params.courseId);
      const sectionId = String(req.params.sectionId).trim();
      const revisionId = String(req.params.revisionId).trim();
      if (!sectionId || !revisionId) {
        return res.status(400).json({ error: 'Section ID and revision ID are required.' });
      }
      const check = await assertLecturerOwnsCourse(req.authUser!, courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });

      const restored = await lessonPlansRepo.restoreLessonPlanRevision({
        courseId,
        sectionId,
        revisionId,
        actorId: req.authUser!.id,
        actorName: req.authUser!.name,
      });
      if (!restored) {
        return res.status(404).json({ error: 'Lesson plan revision not found.' });
      }

      await auditRepo.appendAudit({
        category: 'roster',
        actorId: req.authUser!.id,
        actorName: req.authUser!.name,
        actorRole: req.authUser!.role,
        action: 'lesson_plan.restored',
        target: `Meeting W${restored.plan.week}`,
        targetId: restored.plan.id,
        courseId,
        details: `Restored revision #${restored.revision.restoredFromRevision ?? '?'} as revision #${restored.revision.revisionNumber}.`,
      });

      return res.json(restored);
    } catch (err) {
      return next(err);
    }
  }
);

// ==========================================
// STUDENT LEARNING PROFILES (PRIVACY-GATED)
// ==========================================
app.get('/api/me/learning-profile', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    if (req.authUser!.role !== 'mahasiswa') {
      return res.status(403).json({ error: 'Student account required.' });
    }
    const profile = await learningProfilesRepo.getLearningProfileForStudent(req.authUser!.id);
    return res.json({ profile });
  } catch (err) {
    return next(err);
  }
});

app.put('/api/me/learning-profile', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    if (req.authUser!.role !== 'mahasiswa') {
      return res.status(403).json({ error: 'Student account required.' });
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const profile = await learningProfilesRepo.upsertLearningProfileForStudent(req.authUser!.id, {
      id: typeof body.id === 'string' ? body.id : undefined,
      goals: typeof body.goals === 'string' ? body.goals : undefined,
      priorExperience: typeof body.priorExperience === 'string' ? body.priorExperience : undefined,
      confidence: typeof body.confidence === 'number' ? body.confidence : undefined,
      preferredExplanationLanguage:
        body.preferredExplanationLanguage === 'id' ||
        body.preferredExplanationLanguage === 'en' ||
        body.preferredExplanationLanguage === 'bilingual'
          ? body.preferredExplanationLanguage
          : undefined,
      supportStyle:
        body.supportStyle === 'step_by_step' ||
        body.supportStyle === 'examples_first' ||
        body.supportStyle === 'practice_heavy' ||
        body.supportStyle === 'concise_summary'
          ? body.supportStyle
          : undefined,
      entryCefrLevel:
        body.entryCefrLevel === 'none' ||
        body.entryCefrLevel === 'A1' ||
        body.entryCefrLevel === 'A2' ||
        body.entryCefrLevel === 'B1' ||
        body.entryCefrLevel === 'B2'
          ? body.entryCefrLevel
          : undefined,
      markOnboardingPrompted: body.markOnboardingPrompted === true,
      sharedWithLecturer:
        typeof body.sharedWithLecturer === 'boolean' ? body.sharedWithLecturer : undefined,
    });

    await auditRepo.appendAudit({
      category: 'roster',
      actorId: req.authUser!.id,
      actorName: req.authUser!.name,
      actorRole: req.authUser!.role,
      action: 'learning_profile.updated',
      target: 'Learning profile',
      targetId: profile.id,
      details: profile.sharedWithLecturer
        ? 'Updated learning profile (shared with lecturers).'
        : 'Updated learning profile (private).',
    });

    return res.json({ profile });
  } catch (err) {
    return next(err);
  }
});

app.get('/api/courses/:courseId/learning-profiles', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertLecturerOwnsCourse(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const studentIds = await enrollmentsRepo.listActiveEnrolledStudentIdsForCourse(courseId);
    const sharedByStudentId = await learningProfilesRepo.listSharedLearningProfileStatuses(studentIds);
    return res.json({ sharedByStudentId });
  } catch (err) {
    return next(err);
  }
});

app.get(
  '/api/courses/:courseId/students/:studentId/learning-profile',
  requireAuth,
  requireDosen,
  async (req: AuthedRequest, res, next) => {
    try {
      const courseId = String(req.params.courseId);
      const studentId = String(req.params.studentId);
      const check = await assertLecturerOwnsCourse(req.authUser!, courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });

      const enrolled = await enrollmentsRepo.isStudentEnrolledInCourse(studentId, courseId);
      if (!enrolled) {
        return res.status(404).json({ error: 'Student is not enrolled in this course.' });
      }

      // Privacy gate: server never returns private profile fields if student has not shared it
      const result = await learningProfilesRepo.getSharedLearningProfileForLecturer(studentId);
      return res.json(result);
    } catch (err) {
      return next(err);
    }
  }
);

app.post('/api/courses/:courseId/announcements', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertLecturerOwnsCourse(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const { title, body } = req.body as { title?: string; body?: string };
    if (!title?.trim() || !body?.trim()) {
      return res.status(400).json({ error: 'Title and body are required.' });
    }
    const announcement = await coursesRepo.createAnnouncementRecord({
      courseId,
      authorId: req.authUser!.id,
      authorName: req.authUser!.name,
      title,
      body,
    });
    res.status(201).json({ announcement });
  } catch (err) {
    next(err);
  }
});

app.post('/api/courses/:courseId/announcements/read', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertUserCanAccessCourse(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    await coursesRepo.markCourseAnnouncementsReadForUser(courseId, req.authUser!.id);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.post('/api/courses/:courseId/qa', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertUserCanAccessCourse(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const { title, body, lessonId } = req.body as {
      title?: string;
      body?: string;
      lessonId?: string;
    };
    if (!title?.trim() || !body?.trim()) {
      return res.status(400).json({ error: 'Question title and details are required.' });
    }
    const post = await coursesRepo.createQaPostRecord({
      courseId,
      lessonId,
      authorId: req.authUser!.id,
      authorName: req.authUser!.name,
      title,
      body,
    });
    res.status(201).json({ post });
  } catch (err) {
    next(err);
  }
});

app.post('/api/qa/:postId/replies', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const postId = String(req.params.postId);
    const post = await coursesRepo.findQaPostById(postId);
    if (!post) return res.status(404).json({ error: 'Question not found.' });

    const check = await assertUserCanAccessCourse(req.authUser!, post.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const { body } = req.body as { body?: string };
    if (!body?.trim()) return res.status(400).json({ error: 'Reply body is required.' });

    const reply = await coursesRepo.createQaReplyRecord({
      postId,
      authorId: req.authUser!.id,
      authorName: req.authUser!.name,
      authorRole: req.authUser!.role,
      body,
    });
    res.status(201).json({ postId, reply });
  } catch (err) {
    next(err);
  }
});

app.post('/api/qa/:postId/replies/:replyId/verify', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const post = await coursesRepo.findQaPostById(String(req.params.postId));
    if (!post) return res.status(404).json({ error: 'Question not found.' });

    const check = await assertLecturerOwnsCourse(req.authUser!, post.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const updated = await coursesRepo.toggleQaReplyVerified(String(req.params.replyId), post.id);
    if (!updated) return res.status(404).json({ error: 'Reply not found.' });
    res.json({ postId: post.id, replyId: updated.id, verifiedByInstructor: updated.verifiedByInstructor });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/recommendations/:recId', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const { status } = req.body as { status?: AIRecommendation['status'] };
    if (status !== 'pending' && status !== 'approved' && status !== 'dismissed') {
      return res.status(400).json({ error: 'Invalid status.' });
    }
    const recId = String(req.params.recId);
    const existing = await coursesRepo.findRecommendationById(recId);
    if (!existing) return res.status(404).json({ error: 'Recommendation not found.' });

    const check = await assertLecturerOwnsCourse(req.authUser!, existing.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const currentStatus = existing.status as AIRecommendation['status'];
    if (!isRecommendationTransitionAllowed(currentStatus, status)) {
      return res.status(409).json({
        error: `Cannot transition recommendation from "${currentStatus}" to "${status}".`,
      });
    }

    const updated = await coursesRepo.updateRecommendationStatusRecord(recId, status);
    if (!updated) return res.status(404).json({ error: 'Recommendation not found.' });

    await auditRepo.appendAudit({
      category: 'ai',
      actorId: req.authUser!.id,
      actorName: req.authUser!.name,
      actorRole: 'dosen',
      action: `AI Recommendation ${status}`,
      target: updated.title,
      targetId: updated.id,
      courseId: existing.courseId,
      details: `Marked recommendation as ${status}.`,
    });
    res.json({ id: updated.id, status: updated.status });
  } catch (err) {
    next(err);
  }
});

app.post('/api/courses/:courseId/agent-tasks', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertLecturerOwnsCourse(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const { title, summary } = req.body as { title?: string; summary?: string };
    if (!title?.trim()) return res.status(400).json({ error: 'Task title is required.' });
    const task = await coursesRepo.createAgentTaskRecord({
      courseId,
      title: title.trim(),
      summary: summary?.trim() || '',
    });
    await auditRepo.appendAudit({
      category: 'ai',
      actorId: req.authUser!.id,
      actorName: req.authUser!.name,
      actorRole: 'dosen',
      action: 'Launched AI Agent Task',
      target: task.title,
      targetId: task.id,
      courseId,
      details: `Course: ${courseId}. Awaiting lecturer approval.`,
    });
    res.status(201).json({ task });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/agent-tasks/:taskId', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const { status } = req.body as { status?: AgentTask['status'] };
    if (
      status !== 'running' &&
      status !== 'awaiting_approval' &&
      status !== 'approved' &&
      status !== 'discarded'
    ) {
      return res.status(400).json({ error: 'Invalid status.' });
    }
    const taskId = String(req.params.taskId);
    const existing = await coursesRepo.findAgentTaskById(taskId);
    if (!existing) return res.status(404).json({ error: 'Task not found.' });

    const check = await assertLecturerOwnsCourse(req.authUser!, existing.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const currentStatus = existing.status as AgentTask['status'];
    if (!isAgentTaskTransitionAllowed(currentStatus, status)) {
      return res.status(409).json({
        error: `Cannot transition agent task from "${currentStatus}" to "${status}".`,
      });
    }

    const updated = await coursesRepo.updateAgentTaskStatusRecord(taskId, status);
    if (!updated) return res.status(404).json({ error: 'Task not found.' });

    await auditRepo.appendAudit({
      category: 'ai',
      actorId: req.authUser!.id,
      actorName: req.authUser!.name,
      actorRole: 'dosen',
      action: `AI Agent Task ${status}`,
      target: updated.title,
      targetId: updated.id,
      courseId: existing.courseId,
      details: `Updated agent task status to ${status}.`,
    });
    res.json({ id: updated.id, status: updated.status });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// 4. LESSONS & ATTENDANCE
// ==========================================
app.post('/api/courses/:courseId/lessons', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertLecturerOwnsCourse(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const { title, topic, week, type, duration, summary, content, attachmentName } = req.body as {
      title?: string;
      topic?: string;
      week?: number;
      type?: LessonType;
      duration?: string;
      summary?: string;
      content?: string;
      attachmentName?: string;
    };
    if (!title?.trim()) return res.status(400).json({ error: 'Lesson title is required.' });

    const lesson = await coursesRepo.createLessonRecord({
      courseId,
      title,
      topic: topic || 'New Topic',
      week: Number(week) || 1,
      type: type || 'reading',
      duration: duration || '15 min read',
      summary: summary || '',
      content: content || '',
      attachmentName,
    });
    res.status(201).json({ lesson });
  } catch (err) {
    next(err);
  }
});

app.post('/api/lessons/:lessonId/toggle-complete', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const lessonId = String(req.params.lessonId);
    const lesson = await coursesRepo.findLessonById(lessonId);
    if (!lesson) return res.status(404).json({ error: 'Lesson not found.' });

    const check = await assertUserCanAccessCourse(req.authUser!, lesson.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const result = await coursesRepo.toggleLessonCompletionForStudent(lessonId, req.authUser!.id);
    res.json({ lessonId, completed: result.completed });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/lessons/:lessonId/elements', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lessonId = String(req.params.lessonId);
    const lesson = await coursesRepo.findLessonById(lessonId);
    if (!lesson) return res.status(404).json({ error: 'Lesson not found.' });

    const check = await assertLecturerOwnsCourse(req.authUser!, lesson.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const { elements, activities, meta } = req.body as {
      elements?: ActivityElement[];
      activities?: ActivityMeta[] | null;
      meta?: {
        title?: string;
        topic?: string;
        duration?: string;
        week?: number;
        saveVersionLabel?: string;
        activities?: ActivityMeta[] | null;
      };
    };
    if (!Array.isArray(elements)) {
      return res.status(400).json({ error: 'Elements array is required.' });
    }
    const textError = validateBuilderText(elements);
    if (textError) return res.status(400).json({ error: textError });

    const incomingActivities = activities !== undefined ? activities : meta?.activities;
    const activitiesToValidate =
      incomingActivities !== undefined
        ? incomingActivities
        : ((lesson.activities as ActivityMeta[] | null | undefined) ?? undefined);
    const actCheck = validateActivities(elements, activitiesToValidate);
    if (!actCheck.ok) {
      return res.status(400).json({ error: actCheck.error ?? 'Invalid activities.' });
    }

    const normalizedElements = normalizeElementActivityIds(elements);
    const normalizedActivities: ActivityMeta[] | null | undefined =
      incomingActivities === undefined
        ? undefined
        : incomingActivities === null
          ? null
          : (normalizeActivitiesMeta(incomingActivities) ?? null);

    const updated = await coursesRepo.updateLessonBuilderElements(lessonId, normalizedElements, {
      ...meta,
      ...(normalizedActivities !== undefined ? { activities: normalizedActivities } : {}),
    });
    res.json({
      lessonId,
      title: updated?.title,
      topic: updated?.topic,
      duration: updated?.duration,
      week: updated?.week,
      summary: updated?.summary,
      elements: updated?.elements,
      ...(updated?.activities ? { activities: updated.activities } : {}),
      versions: updated?.versions,
    });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/lessons/:lessonId/plan-meta', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lessonId = String(req.params.lessonId).trim();
    if (!lessonId) return res.status(400).json({ error: 'Lesson ID is required.' });
    const existing = await coursesRepo.findLessonById(lessonId);
    if (!existing) return res.status(404).json({ error: 'Lesson not found.' });

    const check = await assertLecturerOwnsCourse(req.authUser!, existing.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const body = (req.body ?? {}) as {
      objectives?: unknown;
      lecturerNotes?: unknown;
      outcomeCodes?: unknown;
    };
    if (!isPlainObject(body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }

    const cleanObjectives = Array.isArray(body.objectives)
      ? body.objectives
          .map((item) => (typeof item === 'string' ? item.trim() : ''))
          .filter(Boolean)
          .slice(0, 20)
      : undefined;
    const cleanLecturerNotes =
      typeof body.lecturerNotes === 'string' ? body.lecturerNotes.trim().slice(0, 4000) : undefined;
    const cleanOutcomeCodes = Array.isArray(body.outcomeCodes)
      ? body.outcomeCodes
          .map((item) => (typeof item === 'string' ? item.trim().slice(0, 40) : ''))
          .filter(Boolean)
          .slice(0, 20)
      : undefined;

    const updated = await coursesRepo.updateLessonPlanMetaRecord(lessonId, {
      objectives: cleanObjectives,
      lecturerNotes: cleanLecturerNotes,
      outcomeCodes: cleanOutcomeCodes,
    });
    if (!updated) return res.status(404).json({ error: 'Lesson not found.' });

    await auditRepo.appendAudit({
      category: 'roster',
      actorId: req.authUser!.id,
      actorName: req.authUser!.name,
      actorRole: req.authUser!.role,
      action: 'lesson.plan_meta_updated',
      target: existing.title,
      targetId: lessonId,
      courseId: existing.courseId,
      details: 'Updated lesson objectives, private lecturer notes, or RPS outcome codes.',
    });

    return res.json({ lesson: updated });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/lessons/:lessonId/restore-version', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lessonId = String(req.params.lessonId);
    const lesson = await coursesRepo.findLessonById(lessonId);
    if (!lesson) return res.status(404).json({ error: 'Lesson not found.' });

    const check = await assertLecturerOwnsCourse(req.authUser!, lesson.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const { versionId } = req.body as { versionId?: string };
    if (!versionId) return res.status(400).json({ error: 'versionId is required.' });

    const updated = await coursesRepo.restoreLessonBuilderVersion(lessonId, versionId);
    if (!updated) return res.status(404).json({ error: 'Version not found.' });
    res.json({
      lessonId,
      elements: updated.elements,
      ...(updated.activities ? { activities: updated.activities } : {}),
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/courses/:courseId/attendance', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertLecturerOwnsCourse(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const { title, date, sectionId: rawSectionId, prefill: rawPrefill } = (req.body ?? {}) as {
      title?: string;
      date?: string;
      sectionId?: unknown;
      prefill?: unknown;
    };
    if (!title?.trim() || !date?.trim()) {
      return res.status(400).json({ error: 'Attendance title and date are required.' });
    }
    if (rawPrefill !== undefined && rawPrefill !== 'present' && rawPrefill !== 'none') {
      return res.status(400).json({ error: "prefill must be 'present' or 'none'." });
    }
    const sectionCheck = await resolveOptionalCourseSectionId(courseId, rawSectionId);
    if (!sectionCheck.ok) return res.status(sectionCheck.status).json({ error: sectionCheck.error });
    const session = await enrollmentsRepo.createAttendanceSessionRecord({
      courseId,
      title: title.trim(),
      date: date.trim(),
      sectionId: sectionCheck.sectionId,
      prefill: rawPrefill === 'none' ? 'none' : 'present',
    });
    res.status(201).json({ session });
  } catch (err) {
    next(err);
  }
});

const ATTENDANCE_CELL_CHANGES_MAX = 500;
const ATTENDANCE_BATCH_SESSIONS_MAX = 40;
const ATTENDANCE_TITLE_MAX = 160;
const ATTENDANCE_ID_MAX = 128;
const ATTENDANCE_STATUS_VALUES: readonly string[] = ['present', 'late', 'absent', 'excused'];

function parseAttendanceCellChanges(
  raw: unknown
): { ok: true; changes: AttendanceCellChange[] } | { ok: false; error: string } {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > ATTENDANCE_CELL_CHANGES_MAX) {
    return { ok: false, error: `changes must be an array of 1 to ${ATTENDANCE_CELL_CHANGES_MAX} cell edits.` };
  }
  const changes: AttendanceCellChange[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item: unknown = raw[i];
    if (!isPlainObject(item)) return { ok: false, error: `changes[${i}] must be an object.` };
    const { sessionId, studentId, status, note } = item;
    if (typeof sessionId !== 'string' || sessionId.length < 1 || sessionId.length > ATTENDANCE_ID_MAX) {
      return { ok: false, error: `changes[${i}].sessionId must be a string of 1 to ${ATTENDANCE_ID_MAX} characters.` };
    }
    if (typeof studentId !== 'string' || studentId.length < 1 || studentId.length > ATTENDANCE_ID_MAX) {
      return { ok: false, error: `changes[${i}].studentId must be a string of 1 to ${ATTENDANCE_ID_MAX} characters.` };
    }
    if (status !== null && (typeof status !== 'string' || !ATTENDANCE_STATUS_VALUES.includes(status))) {
      return { ok: false, error: `changes[${i}].status must be present, late, absent, excused or null.` };
    }
    if (note !== undefined && note !== null) {
      if (typeof note !== 'string' || note.trim().length > enrollmentsRepo.ATTENDANCE_NOTE_MAX) {
        return { ok: false, error: `changes[${i}].note must be text of ${enrollmentsRepo.ATTENDANCE_NOTE_MAX} characters or fewer, or null.` };
      }
    }
    changes.push({
      sessionId,
      studentId,
      status: status as AttendanceStatus | null,
      ...(note !== undefined ? { note: note as string | null } : {}),
    });
  }
  return { ok: true, changes };
}

app.patch('/api/courses/:courseId/attendance/cells', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertLecturerOwnsCourse(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const parsed = parseAttendanceCellChanges(isPlainObject(req.body) ? req.body.changes : undefined);
    if (!parsed.ok) return res.status(400).json({ error: parsed.error });

    const sessions = await enrollmentsRepo.applyAttendanceChanges(courseId, parsed.changes, {
      id: req.authUser!.id,
      name: req.authUser!.name,
      role: 'dosen',
    });
    res.json({ sessions });
  } catch (err) {
    if (err instanceof enrollmentsRepo.AttendanceChangeError) {
      return res.status(400).json({ error: err.message });
    }
    next(err);
  }
});

app.post('/api/courses/:courseId/attendance/batch', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertLecturerOwnsCourse(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const body = isPlainObject(req.body) ? req.body : {};
    const sectionCheck = await resolveOptionalCourseSectionId(courseId, body.sectionId);
    if (!sectionCheck.ok) return res.status(sectionCheck.status).json({ error: sectionCheck.error });

    const prefillRaw = body.prefill;
    if (prefillRaw !== undefined && prefillRaw !== 'present' && prefillRaw !== 'none') {
      return res.status(400).json({ error: "prefill must be 'present' or 'none'." });
    }

    const rawSessions: unknown = body.sessions;
    if (!Array.isArray(rawSessions) || rawSessions.length < 1 || rawSessions.length > ATTENDANCE_BATCH_SESSIONS_MAX) {
      return res.status(400).json({ error: `sessions must be an array of 1 to ${ATTENDANCE_BATCH_SESSIONS_MAX} items.` });
    }
    const sessions: { title: string; date: string }[] = [];
    for (let i = 0; i < rawSessions.length; i++) {
      const item: unknown = rawSessions[i];
      const title = isPlainObject(item) ? item.title : undefined;
      const date = isPlainObject(item) ? item.date : undefined;
      if (typeof title !== 'string' || title.trim().length < 1 || title.trim().length > ATTENDANCE_TITLE_MAX) {
        return res.status(400).json({ error: `sessions[${i}].title must be 1 to ${ATTENDANCE_TITLE_MAX} characters.` });
      }
      if (typeof date !== 'string' || !isValidIsoDate(date.trim())) {
        return res.status(400).json({ error: `sessions[${i}].date must be a valid YYYY-MM-DD date.` });
      }
      sessions.push({ title: title.trim(), date: date.trim() });
    }

    const result = await enrollmentsRepo.createAttendanceSessionsBatch({
      courseId,
      sectionId: sectionCheck.sectionId,
      sessions,
      prefill: prefillRaw === 'none' ? 'none' : 'present',
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

app.patch('/api/attendance/:sessionId/status', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const sessionId = String(req.params.sessionId);
    const sess = await enrollmentsRepo.findAttendanceSessionById(sessionId);
    if (!sess) return res.status(404).json({ error: 'Attendance session not found.' });

    const check = await assertLecturerOwnsCourse(req.authUser!, sess.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const { studentId, status } = (isPlainObject(req.body) ? req.body : {}) as { studentId?: unknown; status?: unknown };
    if (!studentId || !status) {
      return res.status(400).json({ error: 'studentId and status are required.' });
    }
    // Same enrolment check and audit entry as the attendance grid.
    const parsed = parseAttendanceCellChanges([{ sessionId, studentId, status }]);
    if (!parsed.ok) return res.status(400).json({ error: parsed.error });
    await enrollmentsRepo.applyAttendanceChanges(sess.courseId, parsed.changes, {
      id: req.authUser!.id,
      name: req.authUser!.name,
      role: 'dosen',
    });
    res.json({ sessionId, studentId, status });
  } catch (err) {
    if (err instanceof enrollmentsRepo.AttendanceChangeError) {
      return res.status(400).json({ error: err.message });
    }
    next(err);
  }
});

// ==========================================
// 5. LIVE CLASS SESSIONS
// ==========================================
app.post('/api/courses/:courseId/live-sessions', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertLecturerOwnsCourse(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const body = req.body ?? {};
    if (!isPlainObject(body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const { title, scheduledDate, startTime, rpsWeek, durationMinutes, sectionId: rawSectionId } = body as {
      title?: unknown;
      scheduledDate?: unknown;
      startTime?: unknown;
      rpsWeek?: unknown;
      durationMinutes?: unknown;
      sectionId?: unknown;
    };
    const titleCheck = validateStringField(title, 'title', { required: false, maxLen: 200 });
    if (!titleCheck.ok) return res.status(400).json({ error: titleCheck.error });
    const liveSectionCheck = await resolveOptionalCourseSectionId(courseId, rawSectionId);
    if (!liveSectionCheck.ok) return res.status(liveSectionCheck.status).json({ error: liveSectionCheck.error });
    const dateCheck = validateStringField(scheduledDate, 'scheduledDate', { required: true, maxLen: 40 });
    if (!dateCheck.ok) return res.status(400).json({ error: 'scheduledDate is required and must be a valid YYYY-MM-DD date.' });
    const timeCheck = validateStringField(startTime, 'startTime', { required: false, maxLen: 40 });
    if (!timeCheck.ok) return res.status(400).json({ error: timeCheck.error });

    const finalDate = dateCheck.value!;
    if (!isValidIsoDate(finalDate)) {
      return res.status(400).json({ error: 'scheduledDate must be a valid YYYY-MM-DD date.' });
    }
    const finalTime = timeCheck.value || '10:00 AM';
    if (parseTimeToMinutes(finalTime) === null) {
      return res.status(400).json({ error: 'startTime must be a valid time (e.g. 10:00 or 10:00 AM).' });
    }

    let parsedRpsWeek: number | null = null;
    if (rpsWeek !== undefined && rpsWeek !== null && rpsWeek !== '') {
      if (typeof rpsWeek !== 'number' || !Number.isInteger(rpsWeek) || rpsWeek < 1 || rpsWeek > 100) {
        return res.status(400).json({ error: 'rpsWeek must be an integer between 1 and 100.' });
      }
      parsedRpsWeek = rpsWeek;
    }

    let parsedDuration = 60;
    if (durationMinutes !== undefined && durationMinutes !== null && durationMinutes !== '') {
      if (
        typeof durationMinutes !== 'number' ||
        !Number.isInteger(durationMinutes) ||
        durationMinutes < 15 ||
        durationMinutes > 240
      ) {
        return res.status(400).json({ error: 'durationMinutes must be an integer between 15 and 240.' });
      }
      parsedDuration = durationMinutes;
    }

    const session = await liveSessionsRepo.createLiveSessionRecord({
      courseId,
      title: titleCheck.value || 'New Live Session',
      scheduledDate: finalDate,
      startTime: finalTime,
      rpsWeek: parsedRpsWeek,
      durationMinutes: parsedDuration,
      sectionId: liveSectionCheck.sectionId,
    });
    res.status(201).json({ session });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/live-sessions/:sessionId/meta', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const sessionId = String(req.params.sessionId);
    const sess = await liveSessionsRepo.findLiveSessionById(sessionId);
    if (!sess) return res.status(404).json({ error: 'Live session not found.' });

    const check = await assertLecturerOwnsCourse(req.authUser!, sess.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const { title, scheduledDate, startTime, rpsWeek, durationMinutes } = req.body as {
      title?: unknown;
      scheduledDate?: unknown;
      startTime?: unknown;
      rpsWeek?: unknown;
      durationMinutes?: unknown;
    };
    const titleCheck = validateStringField(title, 'title', { required: false, minLen: 1, maxLen: 200 });
    if (!titleCheck.ok) return res.status(400).json({ error: titleCheck.error });
    const dateCheck = validateStringField(scheduledDate, 'scheduledDate', { required: false, maxLen: 40 });
    if (!dateCheck.ok) return res.status(400).json({ error: dateCheck.error });
    const timeCheck = validateStringField(startTime, 'startTime', { required: false, maxLen: 40 });
    if (!timeCheck.ok) return res.status(400).json({ error: timeCheck.error });

    if (dateCheck.value !== undefined && !isValidIsoDate(dateCheck.value)) {
      return res.status(400).json({ error: 'scheduledDate must be a valid YYYY-MM-DD date.' });
    }
    if (timeCheck.value !== undefined && parseTimeToMinutes(timeCheck.value) === null) {
      return res.status(400).json({ error: 'startTime must be a valid time (e.g. 10:00 or 10:00 AM).' });
    }

    let parsedRpsWeek: number | null | undefined;
    if (rpsWeek !== undefined) {
      if (rpsWeek === null || rpsWeek === '') {
        parsedRpsWeek = null;
      } else if (typeof rpsWeek === 'number' && Number.isInteger(rpsWeek) && rpsWeek >= 1 && rpsWeek <= 100) {
        parsedRpsWeek = rpsWeek;
      } else {
        return res.status(400).json({ error: 'rpsWeek must be an integer between 1 and 100, or null.' });
      }
    }

    let parsedDuration: number | undefined;
    if (durationMinutes !== undefined) {
      if (
        typeof durationMinutes !== 'number' ||
        !Number.isInteger(durationMinutes) ||
        durationMinutes < 15 ||
        durationMinutes > 240
      ) {
        return res.status(400).json({ error: 'durationMinutes must be an integer between 15 and 240.' });
      }
      parsedDuration = durationMinutes;
    }

    const updated = await liveSessionsRepo.updateLiveSessionMetaRecord(sessionId, {
      title: titleCheck.value,
      scheduledDate: dateCheck.value,
      startTime: timeCheck.value,
      rpsWeek: parsedRpsWeek,
      durationMinutes: parsedDuration,
    });
    res.json({
      sessionId,
      title: updated?.title,
      scheduledDate: updated?.scheduledDate,
      startTime: updated?.startTime,
      rpsWeek: updated?.rpsWeek ?? null,
      durationMinutes: updated?.durationMinutes ?? 60,
      joinWindowLabel: updated?.joinWindowLabel,
      joinUntil: updated?.joinUntil ? updated.joinUntil.toISOString() : undefined,
      endsAt: updated?.endsAt ? updated.endsAt.toISOString() : undefined,
      revision: updated?.updatedAt ? new Date(updated.updatedAt).getTime() : undefined,
    });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/live-sessions/:sessionId', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const sessionId = String(req.params.sessionId);
    const sess = await liveSessionsRepo.findLiveSessionById(sessionId);
    if (!sess) return res.status(404).json({ error: 'Live session not found.' });

    const check = await assertLecturerOwnsCourse(req.authUser!, sess.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    await liveSessionsRepo.deleteLiveSessionRecord(sessionId);
    res.json({ deleted: true, sessionId });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// 5B. COURSE EXAMS & PERSONAL CALENDAR EVENTS (JADWAL)
// ==========================================
app.post('/api/courses/:courseId/exams', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertLecturerOwnsCourse(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const { title, date, time, room } = req.body as {
      title?: unknown;
      date?: unknown;
      time?: unknown;
      room?: unknown;
    };
    const validated = validateExamInput({ title, date, time, room });
    if (!validated.ok) return res.status(400).json({ error: validated.error });

    const exam = await coursesRepo.createExamRecord({
      courseId,
      ...validated.data,
    });
    res.status(201).json({ exam });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/exams/:examId', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const examId = String(req.params.examId);
    const existing = await coursesRepo.findExamById(examId);
    if (!existing) return res.status(404).json({ error: 'Exam not found.' });

    const check = await assertLecturerOwnsCourse(req.authUser!, existing.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const body = req.body as { title?: unknown; date?: unknown; time?: unknown; room?: unknown };
    const validated = validateExamInput({
      title: body.title !== undefined ? body.title : existing.title,
      date: body.date !== undefined ? body.date : existing.date,
      time: body.time !== undefined ? body.time : existing.time,
      room: body.room !== undefined ? body.room : existing.room,
    });
    if (!validated.ok) return res.status(400).json({ error: validated.error });

    const updated = await coursesRepo.updateExamRecord(examId, validated.data);
    res.json({ exam: updated });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/exams/:examId', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const examId = String(req.params.examId);
    const existing = await coursesRepo.findExamById(examId);
    if (!existing) return res.status(404).json({ error: 'Exam not found.' });

    const check = await assertLecturerOwnsCourse(req.authUser!, existing.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    await coursesRepo.deleteExamRecord(examId);
    res.json({ deleted: true, examId });
  } catch (err) {
    next(err);
  }
});

app.get('/api/calendar/events', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role !== 'dosen' && user.role !== 'mahasiswa') {
      return res.status(403).json({ error: 'Calendar events are only available for lecturers and students.' });
    }
    const events = await calendarEventsRepo.listPersonalEventsForUser(user.id);
    res.json({ events });
  } catch (err) {
    next(err);
  }
});

app.post('/api/calendar/events', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role !== 'dosen' && user.role !== 'mahasiswa') {
      return res.status(403).json({ error: 'Calendar events are only available for lecturers and students.' });
    }
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const validated = validatePersonalEventInput(req.body);
    if (!validated.ok) return res.status(400).json({ error: validated.error });

    if (validated.data.courseId) {
      const courseAccess = await assertUserCanAccessCourse(user, validated.data.courseId);
      if (!courseAccess.ok) {
        return res.status(courseAccess.status).json({ error: courseAccess.error });
      }
    }

    const event = await calendarEventsRepo.createPersonalEventRecord({
      ownerUserId: user.id,
      ...validated.data,
    });
    res.status(201).json({ event });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/calendar/events/:eventId', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role !== 'dosen' && user.role !== 'mahasiswa') {
      return res.status(403).json({ error: 'Calendar events are only available for lecturers and students.' });
    }
    const eventId = String(req.params.eventId);
    const existing = await calendarEventsRepo.findPersonalEventById(eventId);
    if (!existing) return res.status(404).json({ error: 'Calendar event not found.' });
    if (existing.ownerUserId !== user.id) {
      return res.status(403).json({ error: 'You do not have permission to edit this calendar event.' });
    }

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const body = req.body as Record<string, unknown>;
    const mergedInput = {
      title: body.title !== undefined ? body.title : existing.title,
      category: body.category !== undefined ? body.category : existing.category,
      eventDate: body.eventDate !== undefined ? body.eventDate : existing.eventDate,
      startTime: body.startTime !== undefined ? body.startTime : existing.startTime,
      endTime: body.endTime !== undefined ? body.endTime : existing.endTime,
      allDay: body.allDay !== undefined ? body.allDay : existing.allDay,
      courseId: body.courseId !== undefined ? body.courseId : existing.courseId,
      location: body.location !== undefined ? body.location : existing.location,
      notes: body.notes !== undefined ? body.notes : existing.notes,
      completed: body.completed !== undefined ? body.completed : existing.completed,
    };

    const validated = validatePersonalEventInput(mergedInput);
    if (!validated.ok) return res.status(400).json({ error: validated.error });

    if (validated.data.courseId) {
      const courseAccess = await assertUserCanAccessCourse(user, validated.data.courseId);
      if (!courseAccess.ok) {
        return res.status(courseAccess.status).json({ error: courseAccess.error });
      }
    }

    const updated = await calendarEventsRepo.updatePersonalEventRecord(eventId, validated.data);
    res.json({ event: updated });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/calendar/events/:eventId', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role !== 'dosen' && user.role !== 'mahasiswa') {
      return res.status(403).json({ error: 'Calendar events are only available for lecturers and students.' });
    }
    const eventId = String(req.params.eventId);
    const existing = await calendarEventsRepo.findPersonalEventById(eventId);
    if (!existing) return res.status(404).json({ error: 'Calendar event not found.' });
    if (existing.ownerUserId !== user.id) {
      return res.status(403).json({ error: 'You do not have permission to delete this calendar event.' });
    }

    await calendarEventsRepo.deletePersonalEventRecord(eventId);
    res.json({ deleted: true, eventId });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/live-sessions/:sessionId/elements', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const sessionId = String(req.params.sessionId);
    const sess = await liveSessionsRepo.findLiveSessionById(sessionId);
    if (!sess) return res.status(404).json({ error: 'Live session not found.' });

    const check = await assertLecturerOwnsCourse(req.authUser!, sess.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const { elements, activities, saveVersionLabel, baseRevision, baseElements } = req.body as {
      elements?: ActivityElement[];
      activities?: ActivityMeta[] | null;
      saveVersionLabel?: unknown;
      baseRevision?: number;
      baseElements?: ActivityElement[];
    };
    if (!Array.isArray(elements)) {
      return res.status(400).json({ error: 'Elements array is required.' });
    }
    const labelCheck = validateStringField(saveVersionLabel, 'saveVersionLabel', { required: false, maxLen: 120 });
    if (!labelCheck.ok) return res.status(400).json({ error: labelCheck.error });
    const textError = validateBuilderText(elements);
    if (textError) return res.status(400).json({ error: textError });

    const activitiesToValidate =
      activities !== undefined
        ? activities
        : ((sess.activities as ActivityMeta[] | null | undefined) ?? undefined);
    const actCheck = validateActivities(elements, activitiesToValidate);
    if (!actCheck.ok) {
      return res.status(400).json({ error: actCheck.error ?? 'Invalid activities.' });
    }

    const revision = new Date(sess.updatedAt).getTime();
    if (baseRevision !== undefined && baseRevision !== revision) {
      if (!Array.isArray(baseElements)) return res.status(400).json({ error: 'baseElements are required for conflict resolution.' });
      const merge = mergeDraftElements(baseElements as (ActivityElement & { id: string })[], (sess.elements ?? []) as (ActivityElement & { id: string })[], elements as (ActivityElement & { id: string })[]);
      return res.status(409).json({
        serverVersion: {
          revision,
          elements: sess.elements ?? [],
          ...(sess.activities ? { activities: sess.activities } : {}),
        },
        clientVersion: { revision: baseRevision, elements },
        merged: merge.conflicts.length ? null : merge.elements,
        conflicts: merge.conflicts,
      });
    }

    const normalizedElements = normalizeElementActivityIds(elements);
    const normalizedActivities: ActivityMeta[] | null | undefined =
      activities === undefined
        ? undefined
        : activities === null
          ? null
          : (normalizeActivitiesMeta(activities) ?? null);

    const updated = await liveSessionsRepo.updateLiveSessionElementsRecord(
      sessionId,
      normalizedElements,
      labelCheck.value,
      normalizedActivities
    );
    res.json({
      sessionId,
      elements: updated?.elements,
      ...(updated?.activities ? { activities: updated.activities } : {}),
      versions: updated?.versions,
      revision: updated?.updatedAt ? new Date(updated.updatedAt).getTime() : Date.now(),
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/live-sessions/:sessionId/restore-version', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const sessionId = String(req.params.sessionId);
    const sess = await liveSessionsRepo.findLiveSessionById(sessionId);
    if (!sess) return res.status(404).json({ error: 'Live session not found.' });

    const check = await assertLecturerOwnsCourse(req.authUser!, sess.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const { versionId } = req.body as { versionId?: unknown };
    const versionCheck = validateStringField(versionId, 'versionId', { required: true, minLen: 1, maxLen: 120 });
    if (!versionCheck.ok) return res.status(400).json({ error: versionCheck.error });
    const updated = await liveSessionsRepo.restoreLiveSessionVersionRecord(sessionId, versionCheck.value!);
    if (!updated) return res.status(404).json({ error: 'Version not found.' });
    res.json({
      sessionId,
      elements: updated.elements,
      ...(updated.activities ? { activities: updated.activities } : {}),
      versions: updated.versions,
      revision: updated.updatedAt ? new Date(updated.updatedAt).getTime() : Date.now(),
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/live-sessions/:sessionId', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const sessionId = String(req.params.sessionId);
    const rawSess = await liveSessionsRepo.findLiveSessionById(sessionId);
    if (!rawSess) return res.status(404).json({ error: 'Live session not found.' });

    const isStudent = req.authUser!.role === 'mahasiswa';
    const isAdmin = req.authUser!.role === 'admin';
    const check = isStudent || isAdmin
      ? await assertUserCanAccessCourse(req.authUser!, rawSess.courseId)
      : await assertLecturerOwnsCourse(req.authUser!, rawSess.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (isStudent && rawSess.sectionId) {
      const ownSectionId = await courseSectionsRepo.getActiveStudentSectionId(
        rawSess.courseId,
        req.authUser!.id
      );
      if (ownSectionId !== rawSess.sectionId) {
        return res.status(403).json({
          code: 'wrong_section',
          error: 'Sesi ini hanya untuk kelas lain.',
        });
      }
    }

    const session = await liveSessionsRepo.getLiveSessionByIdFormatted(
      sessionId,
      isStudent ? { studentId: req.authUser!.id } : undefined
    );
    if (!session) return res.status(404).json({ error: 'Live session not found.' });

    const rawAttendance = await enrollmentsRepo.findAttendanceSessionForCourseDate(
      rawSess.courseId,
      rawSess.scheduledDate,
      rawSess.sectionId ?? null
    );
    const attendance =
      rawAttendance && isStudent
        ? {
            ...rawAttendance,
            records: rawAttendance.records[req.authUser!.id]
              ? { [req.authUser!.id]: rawAttendance.records[req.authUser!.id] }
              : {},
          }
        : rawAttendance;

    res.json({ session, attendance });
  } catch (err) {
    next(err);
  }
});

app.post('/api/live-sessions/:sessionId/publish', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const sessionId = String(req.params.sessionId);
    const sess = await liveSessionsRepo.findLiveSessionById(sessionId);
    if (!sess) return res.status(404).json({ error: 'Live session not found.' });

    const check = await assertLecturerOwnsCourse(req.authUser!, sess.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const { status } = req.body as { status?: unknown };
    if (
      status !== 'draft' &&
      status !== 'live' &&
      status !== 'scheduled' &&
      status !== 'completed' &&
      status !== 'cancelled'
    ) {
      return res.status(400).json({ error: 'Valid live session status is required.' });
    }
    if (status === 'cancelled' && sess.status === 'completed') {
      return res.status(409).json({
        code: 'already_completed',
        error: 'Completed live classes cannot be cancelled.',
      });
    }
    const issues = checkPublishIssues(
      (sess.elements ?? []) as unknown as BuilderElementLike[],
      (sess.activities ?? undefined) as ActivityMetaLike[] | undefined
    );
    if (status !== 'draft' && status !== 'cancelled' && issues.mustFix.length) {
      return res.status(422).json({
        error: 'Activity has issues that must be fixed before publishing.',
        issues: issues.mustFix,
      });
    }
    const updated = await liveSessionsRepo.publishLiveSessionRecord(sessionId, status);
    if (status === 'cancelled') {
      await auditRepo.appendAudit({
        category: 'live_class',
        actorId: req.authUser!.id,
        actorName: req.authUser!.name,
        actorRole: req.authUser!.role,
        action: 'Cancelled Live Session',
        target: sess.title,
        targetId: sessionId,
        courseId: sess.courseId,
        details: `Live session status changed from ${sess.status} to cancelled.`,
      });
    }
    res.json({
      sessionId,
      status: updated?.status,
      joinWindowOpen: updated?.joinWindowOpen,
      resultsReleasedAt: updated?.resultsReleasedAt
        ? new Date(updated.resultsReleasedAt).toISOString()
        : null,
      revision: updated?.updatedAt ? new Date(updated.updatedAt).getTime() : undefined,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/live-sessions/:sessionId/release-results', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const sessionId = String(req.params.sessionId);
    const sess = await liveSessionsRepo.findLiveSessionById(sessionId);
    if (!sess) return res.status(404).json({ error: 'Live session not found.' });

    const check = await assertLecturerOwnsCourse(req.authUser!, sess.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const result = await liveSessionsRepo.releaseLiveSessionResultsRecord(sessionId, {
      actorId: req.authUser!.id,
      actorName: req.authUser!.name,
      actorRole: req.authUser!.role,
      courseId: sess.courseId,
      sessionTitle: sess.title,
    });
    if (!result) return res.status(404).json({ error: 'Live session not found.' });
    if ('error' in result) {
      return res.status(409).json({
        code: result.error,
        error: 'End the live class before releasing results.',
      });
    }
    res.json({
      sessionId,
      resultsReleasedAt: result.resultsReleasedAt,
      alreadyReleased: result.alreadyReleased,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/live-sessions/:sessionId/attendance', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const sessionId = String(req.params.sessionId);
    const sess = await liveSessionsRepo.findLiveSessionById(sessionId);
    if (!sess) return res.status(404).json({ error: 'Live session not found.' });

    const check = await assertLecturerOwnsCourse(req.authUser!, sess.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const { studentId, studentIds, status } = req.body as {
      studentId?: unknown;
      studentIds?: unknown;
      status?: unknown;
    };
    const validStatuses = new Set(['present', 'late', 'absent', 'excused']);
    if (typeof status !== 'string' || !validStatuses.has(status)) {
      return res.status(400).json({ error: 'Valid attendance status (present|late|absent|excused) is required.' });
    }

    let targets: string[] = [];
    if (Array.isArray(studentIds)) {
      targets = studentIds
        .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        .map((id) => id.trim());
    } else if (typeof studentId === 'string' && studentId.trim().length > 0) {
      targets = [studentId.trim()];
    }

    if (targets.length === 0) {
      return res.status(400).json({ error: 'At least one studentId is required.' });
    }

    const enrolledIds = new Set(
      await enrollmentsRepo.listActiveEnrolledStudentIdsForCourse(sess.courseId, sess.sectionId ?? null)
    );
    const invalidStudentIds = targets.filter((id) => !enrolledIds.has(id));
    if (invalidStudentIds.length > 0) {
      return res.status(400).json({
        code: 'not_enrolled',
        error: sess.sectionId
          ? 'Only students actively enrolled in this session\'s class can be marked for attendance.'
          : 'Only students actively enrolled in this course can be marked for attendance.',
        invalidStudentIds,
      });
    }

    const attendance = await enrollmentsRepo.upsertLiveSessionAttendance({
      courseId: sess.courseId,
      title: sess.title,
      date: sess.scheduledDate,
      studentIds: targets,
      status: status as AttendanceStatus,
      overwriteExisting: true,
      sectionId: sess.sectionId ?? null,
    });
    res.json({ sessionId, attendance });
  } catch (err) {
    next(err);
  }
});

app.post('/api/builder/import-document', requireAuth, requireDosen, (req: AuthedRequest, res, next) => {
  try {
    const MAX_IMPORT_BYTES = 1024 * 1024;
    const { text, fileName, mimeType, contentBase64 } = req.body as {
      text?: unknown;
      fileName?: unknown;
      mimeType?: unknown;
      contentBase64?: unknown;
    };

    let rawText = '';
    if (text !== undefined) {
      if (typeof text !== 'string') {
        return res.status(400).json({ error: 'Document text must be a string.' });
      }
      if (Buffer.byteLength(text, 'utf8') > MAX_IMPORT_BYTES) {
        return res.status(413).json({ error: 'Document exceeds the 1 MiB limit.' });
      }
      rawText = text;
    } else if (contentBase64 !== undefined) {
      if (typeof contentBase64 !== 'string') {
        return res.status(400).json({ error: 'Document base64 content must be a string.' });
      }
      const maxRawBase64Length = Math.ceil((MAX_IMPORT_BYTES * 4) / 3) + 65536;
      if (contentBase64.length > maxRawBase64Length) {
        return res.status(413).json({ error: 'Document exceeds the 1 MiB limit.' });
      }
      const dataUrlMatch = /^data:([^;]+);base64,(.*)$/is.exec(contentBase64.trim());
      const cleanBase64 = (dataUrlMatch ? dataUrlMatch[2] : contentBase64).replace(/\s+/g, '');
      const effectiveMime = String(mimeType ?? (dataUrlMatch ? dataUrlMatch[1] : '')).toLowerCase().split(';')[0].trim();
      const ext = typeof fileName === 'string' ? path.extname(fileName).toLowerCase() : '';

      if (ext === '.docx' || effectiveMime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
        return res.status(415).json({ error: 'DOCX import is not available; only plain text (.txt/.md) or pasted text is supported.' });
      }
      const allowedExts = new Set(['', '.txt', '.md', '.markdown']);
      const allowedMimes = new Set(['', 'text/plain', 'text/markdown', 'text/x-markdown']);
      if (!allowedExts.has(ext) || !allowedMimes.has(effectiveMime)) {
        return res.status(415).json({ error: 'Unsupported document type. Only plain text (.txt/.md) or pasted text is supported.' });
      }
      if (cleanBase64.length > Math.ceil((MAX_IMPORT_BYTES * 4) / 3) + 4) {
        return res.status(413).json({ error: 'Document exceeds the 1 MiB limit.' });
      }
      if (!cleanBase64 || cleanBase64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(cleanBase64)) {
        return res.status(400).json({ error: 'Invalid base64 document payload.' });
      }
      const buf = Buffer.from(cleanBase64, 'base64');
      if (buf.byteLength > MAX_IMPORT_BYTES) {
        return res.status(413).json({ error: 'Document exceeds the 1 MiB limit.' });
      }
      if (buf.includes(0)) {
        return res.status(400).json({ error: 'Document must be valid plain text.' });
      }
      rawText = buf.toString('utf8');
    } else {
      return res.status(400).json({ error: 'Provide text or contentBase64 to import.' });
    }

    if (!rawText.trim()) {
      return res.status(400).json({ error: 'Document text is empty.' });
    }

    const elements = importDocumentText(rawText);
    if (elements.length === 0) {
      return res.status(400).json({ error: 'No headings or paragraphs found to import.' });
    }
    const issues = checkPublishIssues(elements as BuilderElementLike[]);
    res.json({ elements, issues });
  } catch (err) {
    next(err);
  }
});

app.post('/api/live-sessions/:sessionId/check-in', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    if (req.authUser!.role !== 'mahasiswa') {
      return res.status(403).json({ error: 'Only enrolled students can check in to live sessions.' });
    }
    const sessionId = String(req.params.sessionId);
    const sess = await liveSessionsRepo.findLiveSessionById(sessionId);
    if (!sess) return res.status(404).json({ error: 'Live session not found.' });

    const check = await assertUserCanAccessCourse(req.authUser!, sess.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (sess.sectionId) {
      const ownSectionId = await courseSectionsRepo.getActiveStudentSectionId(
        sess.courseId,
        req.authUser!.id
      );
      if (ownSectionId !== sess.sectionId) {
        return res.status(403).json({
          code: 'wrong_section',
          error: 'Sesi ini hanya untuk kelas lain. Anda tidak dapat check-in.',
        });
      }
    }

    if (sess.status === 'cancelled') {
      return res.status(409).json({ code: 'cancelled', error: 'Kelas ini telah dibatalkan.' });
    }

    const existingAttempt = await liveSessionsRepo.findLiveAttemptRecord(sessionId, req.authUser!.id);
    if (!existingAttempt && liveSessionsRepo.liveCheckInClosed(sess)) {
      return res.status(403).json({ code: 'closed', error: 'Waktu check-in sudah ditutup. Hubungi dosen jika Anda belum sempat masuk.' });
    }
    if (existingAttempt && (sess.status === 'completed' || liveSessionsRepo.liveSessionEnded(sess))) {
      return res.status(403).json({ code: 'closed', error: 'Kelas sudah berakhir.' });
    }
    const attempt = await liveSessionsRepo.checkInLiveAttemptRecord(sessionId, req.authUser!.id);

    // Auto-record attendance (present, or late if checked in after scheduled start time)
    const startsAt = parseLiveStart(sess.scheduledDate, sess.startTime);
    const checkedMs = Date.parse(attempt.checkedInAt);
    const autoStatus: AttendanceStatus =
      startsAt && Number.isFinite(checkedMs) && checkedMs > startsAt.getTime() ? 'late' : 'present';
    const attendance = await enrollmentsRepo.upsertLiveSessionAttendance({
      courseId: sess.courseId,
      title: sess.title,
      date: sess.scheduledDate,
      studentIds: [req.authUser!.id],
      status: autoStatus,
      overwriteExisting: false,
      sectionId: sess.sectionId ?? null,
    });

    const released =
      sess.status === 'completed' && Boolean(sess.resultsReleasedAt) && Boolean(attempt.submittedAt);
    res.json({
      sessionId,
      attempt: liveSessionsRepo.sanitizeLiveAttemptForStudent(attempt, released),
      attendanceStatus: attendance.records[req.authUser!.id] ?? autoStatus,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/live-sessions/:sessionId/answer', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    if (req.authUser!.role !== 'mahasiswa') {
      return res.status(403).json({ error: 'Only enrolled students can save live session answers.' });
    }
    const sessionId = String(req.params.sessionId);
    const sess = await liveSessionsRepo.findLiveSessionById(sessionId);
    if (!sess) return res.status(404).json({ error: 'Live session not found.' });

    const check = await assertUserCanAccessCourse(req.authUser!, sess.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (sess.status === 'cancelled') {
      return res.status(409).json({ code: 'cancelled', error: 'Kelas ini telah dibatalkan.' });
    }

    const currentAttempt = await liveSessionsRepo.findLiveAttemptRecord(sessionId, req.authUser!.id);
    if (!currentAttempt) return res.status(403).json({ code: 'not_joined', error: 'Check in before saving answers.' });
    if (currentAttempt.submittedAt) return res.status(409).json({ code: 'final', error: 'Jawaban sudah dikumpulkan.' });
    if (sess.status === 'completed' || liveSessionsRepo.liveSessionEnded(sess)) {
      return res.status(403).json({ code: 'closed', error: 'Kelas sudah berakhir.' });
    }
    const body = req.body as { elementId?: string; value?: unknown; answers?: Record<string, unknown>; baseRevision?: number };
    const patch = body.answers && typeof body.answers === 'object' && !Array.isArray(body.answers) ? body.answers : body.elementId ? { [body.elementId]: body.value } : null;
    if (!patch || !Object.keys(patch).length) return res.status(400).json({ error: 'An answer is required.' });
    if (!Number.isInteger(body.baseRevision) || (body.baseRevision ?? -1) < 0) return res.status(400).json({ code: 'invalid_request', error: 'A valid baseRevision is required.' });
    if (liveAnswerIssue((sess.elements as ActivityElement[]) ?? [], { ...currentAttempt.answers, ...patch }) === 'too_long') return res.status(400).json({ code: 'too_long', error: 'Jawaban terlalu panjang. Maksimal 20.000 karakter.' });

    const result = await liveSessionsRepo.saveLiveAnswerRecord(
      sessionId,
      req.authUser!.id,
      patch,
      body.baseRevision!
    );
    if (result.final) return res.status(409).json({ code: 'final', error: 'Jawaban sudah dikumpulkan.' });
    if (result.conflict) return res.status(409).json({ code: 'conflict', error: 'Jawaban berubah di tab lain. Periksa kedua versi.', currentAnswers: result.conflict.current, currentRevision: result.conflict.revision, submittedAnswers: patch, submittedRevision: body.baseRevision });
    res.json({
      sessionId,
      attempt: liveSessionsRepo.sanitizeLiveAttemptForStudent(result.attempt, false),
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/live-sessions/:sessionId/submit', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    if (req.authUser!.role !== 'mahasiswa') {
      return res.status(403).json({ error: 'Only enrolled students can submit live session answers.' });
    }
    const sessionId = String(req.params.sessionId);
    const sess = await liveSessionsRepo.findLiveSessionById(sessionId);
    if (!sess) return res.status(404).json({ error: 'Live session not found.' });

    const check = await assertUserCanAccessCourse(req.authUser!, sess.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (sess.status === 'cancelled') {
      return res.status(409).json({ code: 'cancelled', error: 'Kelas ini telah dibatalkan.' });
    }

    const currentAttempt = await liveSessionsRepo.findLiveAttemptRecord(sessionId, req.authUser!.id);
    if (!currentAttempt) return res.status(400).json({ code: 'not_joined', error: 'Check in before submitting.' });
    if (sess.status === 'completed' || liveSessionsRepo.liveSessionEnded(sess)) {
      return res.status(403).json({ code: 'closed', error: 'Kelas sudah berakhir.' });
    }
    const issue = liveAnswerIssue((sess.elements as ActivityElement[]) ?? [], currentAttempt.answers);
    if (issue === 'too_long') return res.status(400).json({ code: 'too_long', error: 'Jawaban terlalu panjang. Maksimal 20.000 karakter.' });
    if (issue === 'incomplete') return res.status(400).json({ code: 'incomplete', error: 'Lengkapi semua jawaban wajib sebelum mengumpulkan.' });
    const attempt = await liveSessionsRepo.submitLiveAttemptRecord(sessionId, req.authUser!.id);
    if (!attempt) return res.status(400).json({ error: 'Check in before submitting.' });
    if ('issue' in attempt) return res.status(400).json({ code: attempt.issue, error: attempt.issue === 'incomplete' ? 'Lengkapi semua jawaban wajib sebelum mengumpulkan.' : 'Jawaban terlalu panjang. Maksimal 20.000 karakter.' });
    const released = sess.status === 'completed' && Boolean(sess.resultsReleasedAt);
    res.json({
      sessionId,
      attempt: liveSessionsRepo.sanitizeLiveAttemptForStudent(attempt, released),
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/live-sessions/:sessionId/view-as/:studentId', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const sessionId = String(req.params.sessionId);
    const session = await liveSessionsRepo.findLiveSessionById(sessionId);
    if (!session) return res.status(404).json({ error: 'Live session not found.' });
    const check = await assertLecturerOwnsCourse(req.authUser!, session.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });
    const studentId = String(req.params.studentId);
    const attempt = await liveSessionsRepo.findLiveAttemptRecord(sessionId, studentId);
    if (!attempt) return res.status(404).json({ error: 'Student has not checked in.' });
    await auditRepo.appendAudit({ category: 'live_class', actorId: req.authUser!.id, actorName: req.authUser!.name, actorRole: req.authUser!.role, action: 'view_student_attempt', target: 'live_session', targetId: sessionId, courseId: session.courseId, details: `Read-only student view opened for ${studentId}.` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

app.post('/api/live-sessions/:sessionId/grade', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const sessionId = String(req.params.sessionId);
    const sess = await liveSessionsRepo.findLiveSessionById(sessionId);
    if (!sess) return res.status(404).json({ error: 'Live session not found.' });

    const check = await assertLecturerOwnsCourse(req.authUser!, sess.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (sess.resultsReleasedAt) {
      return res.status(409).json({
        code: 'already_released',
        error: 'Results for this live session have already been released and grading is locked.',
      });
    }

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }

    const { studentId, score, feedback, answerOverrides, baseRevision } = req.body as {
      studentId?: unknown;
      score?: unknown;
      feedback?: unknown;
      answerOverrides?: unknown;
      baseRevision?: unknown;
    };
    const stuCheck = validateStringField(studentId, 'studentId', { required: true, maxLen: 200 });
    if (!stuCheck.ok) {
      return res.status(400).json({ error: stuCheck.error });
    }
    if (typeof score !== 'number' || !Number.isFinite(score)) {
      return res.status(400).json({ error: 'studentId and numeric score are required.' });
    }
    const feedbackCheck = validateStringField(feedback, 'feedback', {
      required: false,
      maxLen: MAX_FEEDBACK_LENGTH,
      trim: false,
    });
    if (!feedbackCheck.ok) {
      return res.status(400).json({ error: feedbackCheck.error });
    }
    const maxLivePoints = 100;
    const scoreCheck = validateNumericScore(score, maxLivePoints, 'Live score');
    if (!scoreCheck.ok) {
      return res.status(400).json({ error: scoreCheck.error });
    }

    let validatedOverrides: Record<string, 'correct' | 'wrong'> | null | undefined = undefined;
    if (answerOverrides !== undefined) {
      if (answerOverrides === null) {
        validatedOverrides = null;
      } else if (!isPlainObject(answerOverrides)) {
        return res.status(400).json({ error: 'answerOverrides must be a JSON object or null.' });
      } else {
        const entries = Object.entries(answerOverrides);
        if (entries.length > 500) {
          return res.status(400).json({ error: 'Too many answerOverrides entries.' });
        }
        const elementIds = new Set(
          ((sess.elements as ActivityElement[] | undefined) ?? []).map((el) => el.id)
        );
        const clean: Record<string, 'correct' | 'wrong'> = {};
        for (const [key, val] of entries) {
          if (typeof key !== 'string' || !key.trim() || key.length > 200) {
            return res.status(400).json({ error: 'Invalid element id in answerOverrides.' });
          }
          if (elementIds.size > 0 && !elementIds.has(key)) {
            return res.status(400).json({ error: `Unknown element id "${key}" in answerOverrides.` });
          }
          if (val !== 'correct' && val !== 'wrong') {
            return res.status(400).json({ error: 'answerOverrides values must be "correct" or "wrong".' });
          }
          clean[key] = val;
        }
        validatedOverrides = Object.keys(clean).length > 0 ? clean : null;
      }
    }

    let parsedBaseRevision: number | undefined = undefined;
    if (baseRevision !== undefined) {
      if (typeof baseRevision !== 'number' || !Number.isInteger(baseRevision) || baseRevision < 0) {
        return res.status(400).json({ error: 'baseRevision must be a non-negative integer.' });
      }
      parsedBaseRevision = baseRevision;
    }

    const result = await liveSessionsRepo.gradeLiveAttemptRecord(
      sessionId,
      stuCheck.value!,
      Math.round(score),
      feedbackCheck.value ?? '',
      {
        actorId: req.authUser!.id,
        actorName: req.authUser!.name,
        actorRole: 'dosen',
        sessionTitle: sess.title,
        courseId: sess.courseId,
        maxLivePoints,
      },
      {
        ...(validatedOverrides !== undefined ? { answerOverrides: validatedOverrides } : {}),
        ...(parsedBaseRevision !== undefined ? { baseRevision: parsedBaseRevision } : {}),
      }
    );
    if (!result) return res.status(404).json({ error: 'Attempt not found.' });
    if ('error' in result) {
      if (result.error === 'already_released') {
        return res.status(409).json({
          code: 'already_released',
          error: 'Results for this live session have already been released and grading is locked.',
        });
      }
      return res.status(409).json({
        code: 'revision_conflict',
        error: 'This attempt was updated elsewhere. Refresh and try again.',
        attempt: result.attempt,
      });
    }

    res.json({ sessionId, attempt: result });
  } catch (err) {
    next(err);
  }
});

function parseOptionalBaseRevision(raw: unknown): { ok: true; value?: number } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: undefined };
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0) {
    return { ok: false, error: 'baseRevision must be a non-negative integer.' };
  }
  return { ok: true, value: raw };
}

function sendLiveAttemptMutationResponse(
  res: express.Response,
  sessionId: string,
  result: liveSessionsRepo.LiveAttemptMutationResult
) {
  if (!result) return res.status(404).json({ error: 'Attempt not found.' });
  if ('error' in result) {
    if (result.error === 'already_released') {
      return res.status(409).json({
        code: 'already_released',
        error: 'Results for this live session have already been released and grading is locked.',
      });
    }
    if (result.error === 'revision_conflict') {
      return res.status(409).json({
        code: 'revision_conflict',
        error: 'This attempt was updated elsewhere. Refresh and try again.',
        attempt: result.attempt,
      });
    }
    if (result.error === 'not_found') {
      return res.status(404).json({ error: 'Annotation not found.' });
    }
    if (result.error === 'no_draft') {
      return res.status(404).json({ error: 'No AI draft exists for this live answer.' });
    }
    if (result.error === 'finding_not_found') {
      return res.status(404).json({ error: 'AI finding not found.' });
    }
  }
  return res.json({ sessionId, attempt: result });
}

// Inline lecturer annotations on written live answers (POST / PATCH / DELETE)
app.post(
  '/api/live-sessions/:sessionId/attempts/:studentId/annotations',
  requireAuth,
  requireDosen,
  async (req: AuthedRequest, res, next) => {
    try {
      const lecturer = req.authUser!;
      const sessionId = String(req.params.sessionId);
      const studentId = String(req.params.studentId);
      const sess = await liveSessionsRepo.getLiveSessionByIdFormatted(sessionId);
      if (!sess) return res.status(404).json({ error: 'Live session not found.' });

      const check = await assertLecturerOwnsCourse(lecturer, sess.courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });

      if (sess.resultsReleasedAt) {
        return res.status(409).json({
          code: 'already_released',
          error: 'Results for this live session have already been released and grading is locked.',
        });
      }

      if (!isPlainObject(req.body)) {
        return res.status(400).json({ error: 'Request body must be a JSON object.' });
      }
      const { elementId, quote, comment, severity, baseRevision } = req.body as {
        elementId?: unknown;
        quote?: unknown;
        comment?: unknown;
        severity?: unknown;
        baseRevision?: unknown;
      };

      const elCheck = validateStringField(elementId, 'elementId', { required: true, maxLen: 200 });
      if (!elCheck.ok) return res.status(400).json({ error: elCheck.error });

      const revCheck = parseOptionalBaseRevision(baseRevision);
      if (!revCheck.ok) return res.status(400).json({ error: revCheck.error });

      const targetElement = sess.elements.find((el) => el.id === elCheck.value);
      if (!targetElement || !isWrittenLiveElement(targetElement)) {
        return res.status(400).json({ error: 'Inline annotations are only supported on written live questions.' });
      }

      const attempt = sess.attempts[studentId];
      if (!attempt) return res.status(404).json({ error: 'Attempt not found.' });

      const writtenText = extractWrittenLiveAnswerText(
        targetElement,
        attempt.answers ?? {},
        sess.elements
      );
      const validated = validateAnnotationInput({
        quote,
        comment,
        severity,
        requireQuoteAndComment: true,
        textResponse: writtenText,
      });
      if (!validated.ok) return res.status(400).json({ error: validated.error });

      const result = await liveSessionsRepo.addAnnotationToLiveAttempt({
        sessionId,
        studentId,
        elementId: targetElement.id,
        quote: validated.quote!,
        comment: validated.comment!,
        severity: validated.severity ?? 'minor',
        author: lecturer.name,
        baseRevision: revCheck.value,
      });
      return sendLiveAttemptMutationResponse(res, sessionId, result);
    } catch (err) {
      next(err);
    }
  }
);

app.patch(
  '/api/live-sessions/:sessionId/attempts/:studentId/annotations/:annotationId',
  requireAuth,
  requireDosen,
  async (req: AuthedRequest, res, next) => {
    try {
      const lecturer = req.authUser!;
      const sessionId = String(req.params.sessionId);
      const studentId = String(req.params.studentId);
      const annotationId = String(req.params.annotationId);
      const sess = await liveSessionsRepo.getLiveSessionByIdFormatted(sessionId);
      if (!sess) return res.status(404).json({ error: 'Live session not found.' });

      const check = await assertLecturerOwnsCourse(lecturer, sess.courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });

      if (sess.resultsReleasedAt) {
        return res.status(409).json({
          code: 'already_released',
          error: 'Results for this live session have already been released and grading is locked.',
        });
      }

      if (!isPlainObject(req.body)) {
        return res.status(400).json({ error: 'Request body must be a JSON object.' });
      }
      const { elementId, quote, comment, severity, baseRevision } = req.body as {
        elementId?: unknown;
        quote?: unknown;
        comment?: unknown;
        severity?: unknown;
        baseRevision?: unknown;
      };

      const elCheck = validateStringField(elementId, 'elementId', { required: true, maxLen: 200 });
      if (!elCheck.ok) return res.status(400).json({ error: elCheck.error });

      const revCheck = parseOptionalBaseRevision(baseRevision);
      if (!revCheck.ok) return res.status(400).json({ error: revCheck.error });

      const targetElement = sess.elements.find((el) => el.id === elCheck.value);
      if (!targetElement || !isWrittenLiveElement(targetElement)) {
        return res.status(400).json({ error: 'Inline annotations are only supported on written live questions.' });
      }

      const attempt = sess.attempts[studentId];
      if (!attempt) return res.status(404).json({ error: 'Attempt not found.' });

      const writtenText = extractWrittenLiveAnswerText(
        targetElement,
        attempt.answers ?? {},
        sess.elements
      );
      const validated = validateAnnotationInput({
        quote,
        comment,
        severity,
        requireQuoteAndComment: false,
        textResponse: writtenText,
      });
      if (!validated.ok) return res.status(400).json({ error: validated.error });

      const result = await liveSessionsRepo.updateAnnotationOnLiveAttempt({
        sessionId,
        studentId,
        elementId: targetElement.id,
        annotationId,
        ...(validated.quote !== undefined ? { quote: validated.quote } : {}),
        ...(validated.comment !== undefined ? { comment: validated.comment } : {}),
        ...(validated.severity !== undefined ? { severity: validated.severity } : {}),
        author: lecturer.name,
        baseRevision: revCheck.value,
      });
      return sendLiveAttemptMutationResponse(res, sessionId, result);
    } catch (err) {
      next(err);
    }
  }
);

app.delete(
  '/api/live-sessions/:sessionId/attempts/:studentId/annotations/:annotationId',
  requireAuth,
  requireDosen,
  async (req: AuthedRequest, res, next) => {
    try {
      const lecturer = req.authUser!;
      const sessionId = String(req.params.sessionId);
      const studentId = String(req.params.studentId);
      const annotationId = String(req.params.annotationId);
      const sess = await liveSessionsRepo.findLiveSessionById(sessionId);
      if (!sess) return res.status(404).json({ error: 'Live session not found.' });

      const check = await assertLecturerOwnsCourse(lecturer, sess.courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });

      if (sess.resultsReleasedAt) {
        return res.status(409).json({
          code: 'already_released',
          error: 'Results for this live session have already been released and grading is locked.',
        });
      }

      const elementIdRaw =
        typeof req.query.elementId === 'string'
          ? req.query.elementId
          : isPlainObject(req.body)
          ? (req.body as { elementId?: unknown }).elementId
          : undefined;
      const elCheck = validateStringField(elementIdRaw, 'elementId', { required: true, maxLen: 200 });
      if (!elCheck.ok) return res.status(400).json({ error: elCheck.error });

      const baseRevisionRaw =
        typeof req.query.baseRevision === 'string' && req.query.baseRevision !== ''
          ? Number(req.query.baseRevision)
          : isPlainObject(req.body)
          ? (req.body as { baseRevision?: unknown }).baseRevision
          : undefined;
      const revCheck = parseOptionalBaseRevision(baseRevisionRaw);
      if (!revCheck.ok) return res.status(400).json({ error: revCheck.error });

      const result = await liveSessionsRepo.deleteAnnotationOnLiveAttempt({
        sessionId,
        studentId,
        elementId: elCheck.value!,
        annotationId,
        baseRevision: revCheck.value,
      });
      return sendLiveAttemptMutationResponse(res, sessionId, result);
    } catch (err) {
      next(err);
    }
  }
);

// Single-element or whole-attempt AI draft generation for written live answers
app.post(
  '/api/live-sessions/:sessionId/attempts/:studentId/ai-draft',
  requireAuth,
  requireDosen,
  async (req: AuthedRequest, res, next) => {
    try {
      const lecturer = req.authUser!;
      const sessionId = String(req.params.sessionId);
      const studentId = String(req.params.studentId);
      const sess = await liveSessionsRepo.findLiveSessionById(sessionId);
      if (!sess) return res.status(404).json({ error: 'Live session not found.' });

      const check = await assertLecturerOwnsCourse(lecturer, sess.courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });

      if (sess.resultsReleasedAt) {
        return res.status(409).json({
          code: 'already_released',
          error: 'Results for this live session have already been released and grading is locked.',
        });
      }

      const body = isPlainObject(req.body) ? req.body : {};
      const { elementId, elementIds, baseRevision } = body as {
        elementId?: unknown;
        elementIds?: unknown;
        baseRevision?: unknown;
      };

      const revCheck = parseOptionalBaseRevision(baseRevision);
      if (!revCheck.ok) return res.status(400).json({ error: revCheck.error });

      let parsedElementIds: string[] | undefined;
      if (elementId !== undefined) {
        const elCheck = validateStringField(elementId, 'elementId', { required: true, maxLen: 200 });
        if (!elCheck.ok) return res.status(400).json({ error: elCheck.error });
        parsedElementIds = [elCheck.value!];
      } else if (elementIds !== undefined) {
        if (!Array.isArray(elementIds) || elementIds.length > 50) {
          return res.status(400).json({ error: 'elementIds must be an array of at most 50 element IDs.' });
        }
        const ids: string[] = [];
        for (const item of elementIds) {
          const checkId = validateStringField(item, 'elementId', { required: true, maxLen: 200 });
          if (!checkId.ok) return res.status(400).json({ error: checkId.error });
          ids.push(checkId.value!);
        }
        parsedElementIds = ids;
      }

      const result = await liveAiGradingService.generateLiveAttemptAiDraft({
        sessionId,
        courseId: sess.courseId,
        studentId,
        elementIds: parsedElementIds,
        lecturer: { id: lecturer.id, name: lecturer.name },
        baseRevision: revCheck.value,
      });

      if ('error' in result) {
        if (result.error === 'already_released') {
          return res.status(409).json({
            code: 'already_released',
            error: 'Results for this live session have already been released and grading is locked.',
          });
        }
        if (result.error === 'revision_conflict') {
          return res.status(409).json({
            code: 'revision_conflict',
            error: 'This attempt was updated elsewhere. Refresh and try again.',
            attempt: result.attempt,
          });
        }
        if (result.error === 'not_found') {
          return res.status(404).json({ error: 'Attempt not found.' });
        }
        if (result.error === 'invalid_element') {
          return res.status(400).json({ error: 'AI suggestions only apply to written live questions.' });
        }
        return res.status(400).json({ error: 'No written answer text found to evaluate.' });
      }

      res.json({
        sessionId,
        attempt: result.attempt,
        generatedElementIds: result.generatedElementIds,
      });
    } catch (err) {
      next(err);
    }
  }
);

// Approve / edit / reject an AI finding on a live attempt (approve & edit promote into lecturer annotations)
app.patch(
  '/api/live-sessions/:sessionId/attempts/:studentId/ai-draft/review',
  requireAuth,
  requireDosen,
  async (req: AuthedRequest, res, next) => {
    try {
      const lecturer = req.authUser!;
      const sessionId = String(req.params.sessionId);
      const studentId = String(req.params.studentId);
      const sess = await liveSessionsRepo.findLiveSessionById(sessionId);
      if (!sess) return res.status(404).json({ error: 'Live session not found.' });

      const check = await assertLecturerOwnsCourse(lecturer, sess.courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });

      if (sess.resultsReleasedAt) {
        return res.status(409).json({
          code: 'already_released',
          error: 'Results for this live session have already been released and grading is locked.',
        });
      }

      if (!isPlainObject(req.body)) {
        return res.status(400).json({ error: 'Request body must be a JSON object.' });
      }
      const { elementId, action, findingId, editedComment, baseRevision } = req.body as {
        elementId?: unknown;
        action?: unknown;
        findingId?: unknown;
        editedComment?: unknown;
        baseRevision?: unknown;
      };

      if (
        action !== 'approve' &&
        action !== 'edit' &&
        action !== 'reject' &&
        action !== 'approve_all'
      ) {
        return res.status(400).json({ error: 'Valid review action is required.' });
      }

      const elCheck = validateStringField(elementId, 'elementId', {
        required: action !== 'approve_all',
        minLen: action !== 'approve_all' ? 1 : 0,
        maxLen: 200,
      });
      if (!elCheck.ok) return res.status(400).json({ error: elCheck.error });

      const findingIdCheck = validateStringField(findingId, 'findingId', {
        required: action !== 'approve_all',
        minLen: action !== 'approve_all' ? 1 : 0,
        maxLen: 100,
      });
      if (!findingIdCheck.ok) return res.status(400).json({ error: findingIdCheck.error });

      const editedCommentCheck = validateStringField(editedComment, 'editedComment', {
        required: action === 'edit',
        minLen: action === 'edit' ? 1 : 0,
        maxLen: 2000,
      });
      if (!editedCommentCheck.ok) return res.status(400).json({ error: editedCommentCheck.error });

      const revCheck = parseOptionalBaseRevision(baseRevision);
      if (!revCheck.ok) return res.status(400).json({ error: revCheck.error });

      const result = await liveSessionsRepo.reviewAiDraftFindingOnLiveAttempt({
        sessionId,
        studentId,
        elementId: elCheck.value || undefined,
        action,
        findingId: findingIdCheck.value || undefined,
        editedComment: editedCommentCheck.value || undefined,
        lecturerName: lecturer.name,
        lecturerId: lecturer.id,
        baseRevision: revCheck.value,
      });
      return sendLiveAttemptMutationResponse(res, sessionId, result);
    } catch (err) {
      next(err);
    }
  }
);

// Session-level bulk AI routes (mirroring assignment batch-pregrade)
app.get(
  '/api/live-sessions/:sessionId/batch-ai/preview',
  requireAuth,
  requireDosen,
  async (req: AuthedRequest, res, next) => {
    try {
      const lecturer = req.authUser!;
      const sessionId = String(req.params.sessionId);
      const sess = await liveSessionsRepo.findLiveSessionById(sessionId);
      if (!sess) return res.status(404).json({ error: 'Live session not found.' });

      const check = await assertLecturerOwnsCourse(lecturer, sess.courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });

      const sectionId =
        typeof req.query.sectionId === 'string' && req.query.sectionId.trim()
          ? req.query.sectionId.trim().slice(0, 120)
          : null;

      const preview = await liveAiGradingService.previewLiveBatchAi({
        courseId: sess.courseId,
        sessionId,
        actor: { id: lecturer.id, name: lecturer.name, role: lecturer.role },
        sectionId,
      });
      res.json(preview);
    } catch (err) {
      const status = (err as { status?: number })?.status;
      const code = (err as { code?: string })?.code;
      if (status && status >= 400 && status < 600) {
        return res.status(status).json({
          ...(code ? { code } : {}),
          error: (err as Error).message,
        });
      }
      next(err);
    }
  }
);

app.post(
  '/api/live-sessions/:sessionId/batch-ai',
  requireAuth,
  requireDosen,
  async (req: AuthedRequest, res, next) => {
    try {
      const lecturer = req.authUser!;
      const sessionId = String(req.params.sessionId);
      const sess = await liveSessionsRepo.findLiveSessionById(sessionId);
      if (!sess) return res.status(404).json({ error: 'Live session not found.' });

      const check = await assertLecturerOwnsCourse(lecturer, sess.courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });

      const body = isPlainObject(req.body) ? req.body : {};
      const idempotencyKey =
        typeof (body as { idempotencyKey?: unknown }).idempotencyKey === 'string'
          ? (body as { idempotencyKey: string }).idempotencyKey.trim().slice(0, 120)
          : undefined;
      const sectionId =
        typeof (body as { sectionId?: unknown }).sectionId === 'string' &&
        (body as { sectionId: string }).sectionId.trim()
          ? (body as { sectionId: string }).sectionId.trim().slice(0, 120)
          : null;

      const started = await liveAiGradingService.startLiveBatchAi({
        courseId: sess.courseId,
        sessionId,
        actor: { id: lecturer.id, name: lecturer.name, role: lecturer.role },
        idempotencyKey,
        sectionId,
      });
      res.json(started);
    } catch (err) {
      const status = (err as { status?: number })?.status;
      const code = (err as { code?: string })?.code;
      if (status && status >= 400 && status < 600) {
        return res.status(status).json({
          ...(code ? { code } : {}),
          error: (err as Error).message,
        });
      }
      next(err);
    }
  }
);

app.get(
  '/api/live-sessions/:sessionId/batch-ai/batches',
  requireAuth,
  requireDosen,
  async (req: AuthedRequest, res, next) => {
    try {
      const lecturer = req.authUser!;
      const sessionId = String(req.params.sessionId);
      const sess = await liveSessionsRepo.findLiveSessionById(sessionId);
      if (!sess) return res.status(404).json({ error: 'Live session not found.' });

      const check = await assertLecturerOwnsCourse(lecturer, sess.courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });

      const batches = await liveAiGradingService.listLiveBatchesForSession(sess.courseId, sessionId);
      res.json({ batches });
    } catch (err) {
      next(err);
    }
  }
);

app.get(
  '/api/live-sessions/batch-ai/batches/:batchId',
  requireAuth,
  requireDosen,
  async (req: AuthedRequest, res, next) => {
    try {
      const lecturer = req.authUser!;
      const batchId = String(req.params.batchId);
      const batch = await liveAiGradingService.getLiveBatchById(batchId);
      if (!batch) return res.status(404).json({ error: 'Batch not found.' });

      const check = await assertLecturerOwnsCourse(lecturer, batch.courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });

      res.json({ batch });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/live-sessions/batch-ai/batches/:batchId/cancel',
  requireAuth,
  requireDosen,
  async (req: AuthedRequest, res, next) => {
    try {
      const lecturer = req.authUser!;
      const batchId = String(req.params.batchId);
      const existing = await liveAiGradingService.getLiveBatchById(batchId);
      if (!existing) return res.status(404).json({ error: 'Batch not found.' });

      const check = await assertLecturerOwnsCourse(lecturer, existing.courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });

      const batch = await liveAiGradingService.cancelLiveBatch({
        batchId,
        actor: { id: lecturer.id, name: lecturer.name, role: lecturer.role },
      });
      res.json({ batch });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/live-sessions/batch-ai/batches/:batchId/retry',
  requireAuth,
  requireDosen,
  async (req: AuthedRequest, res, next) => {
    try {
      const lecturer = req.authUser!;
      const batchId = String(req.params.batchId);
      const existing = await liveAiGradingService.getLiveBatchById(batchId);
      if (!existing) return res.status(404).json({ error: 'Batch not found.' });

      const check = await assertLecturerOwnsCourse(lecturer, existing.courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });

      const body = isPlainObject(req.body) ? req.body : {};
      const rawIds = (body as { itemIds?: unknown }).itemIds;
      let itemIds: string[] | undefined;
      if (rawIds !== undefined) {
        if (!Array.isArray(rawIds) || rawIds.length > 500) {
          return res.status(400).json({ error: 'itemIds must be an array of at most 500 IDs.' });
        }
        itemIds = rawIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
      }

      const batch = await liveAiGradingService.retryLiveBatchFailedItems({
        batchId,
        itemIds,
        actor: { id: lecturer.id, name: lecturer.name, role: lecturer.role },
      });
      res.json({ batch });
    } catch (err) {
      const status = (err as { status?: number })?.status;
      const code = (err as { code?: string })?.code;
      if (status && status >= 400 && status < 600) {
        return res.status(status).json({
          ...(code ? { code } : {}),
          error: (err as Error).message,
        });
      }
      next(err);
    }
  }
);

app.post(
  '/api/live-sessions/:sessionId/ai-suggestions/accept-high-confidence',
  requireAuth,
  requireDosen,
  async (req: AuthedRequest, res, next) => {
    try {
      const lecturer = req.authUser!;
      const sessionId = String(req.params.sessionId);
      const sess = await liveSessionsRepo.findLiveSessionById(sessionId);
      if (!sess) return res.status(404).json({ error: 'Live session not found.' });

      const check = await assertLecturerOwnsCourse(lecturer, sess.courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });

      const body = isPlainObject(req.body) ? req.body : {};
      const sectionId =
        typeof (body as { sectionId?: unknown }).sectionId === 'string' &&
        (body as { sectionId: string }).sectionId.trim()
          ? (body as { sectionId: string }).sectionId.trim().slice(0, 120)
          : null;

      const result = await liveSessionsRepo.acceptHighConfidenceLiveAttempts({
        sessionId,
        courseId: sess.courseId,
        sectionId,
        actor: { id: lecturer.id, name: lecturer.name, role: lecturer.role },
      });
      if ('error' in result) {
        if (result.error === 'already_released') {
          return res.status(409).json({
            code: 'already_released',
            error: 'Results for this live session have already been released and grading is locked.',
          });
        }
        return res.status(404).json({ error: 'Live session not found.' });
      }
      res.json({
        sessionId,
        acceptedCount: result.acceptedCount,
        attempts: result.attempts,
      });
    } catch (err) {
      next(err);
    }
  }
);

// ==========================================
// 6. ASSIGNMENTS, SUBMISSIONS & GRADES
// ==========================================
const ALLOWED_ASSIGNMENT_CATEGORIES = new Set<AssignmentCategory>([
  'Assignments',
  'Quizzes',
  'Midterm',
  'Final',
  'Labs',
  'Essays',
]);

app.post('/api/courses/:courseId/assignments', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertLecturerOwnsCourse(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }

    const {
      title,
      category,
      dueDate,
      dueTime,
      points,
      allowedAttempts,
      published,
      brief,
      instructions,
      criteria,
      elements,
      activities,
      sectionId,
    } = req.body as {
      sectionId?: unknown;
      title?: unknown;
      category?: unknown;
      dueDate?: unknown;
      dueTime?: unknown;
      points?: unknown;
      allowedAttempts?: unknown;
      published?: unknown;
      brief?: unknown;
      instructions?: unknown;
      criteria?: unknown;
      elements?: unknown;
      activities?: unknown;
    };

    const titleCheck = validateStringField(title, 'title', {
      required: true,
      minLen: 1,
      maxLen: 200,
    });
    if (!titleCheck.ok) return res.status(400).json({ error: titleCheck.error });

    const briefCheck = validateStringField(brief, 'brief', {
      required: false,
      maxLen: 10_000,
    });
    if (!briefCheck.ok) return res.status(400).json({ error: briefCheck.error });

    let cleanCategory: AssignmentCategory = 'Assignments';
    if (category !== undefined) {
      if (
        typeof category !== 'string' ||
        !ALLOWED_ASSIGNMENT_CATEGORIES.has(category as AssignmentCategory)
      ) {
        return res.status(400).json({ error: 'Invalid assignment category.' });
      }
      cleanCategory = category as AssignmentCategory;
    }

    const dueDateCheck = validateStringField(dueDate, 'dueDate', { required: false, maxLen: 40 });
    if (!dueDateCheck.ok) return res.status(400).json({ error: dueDateCheck.error });

    const dueTimeCheck = validateStringField(dueTime, 'dueTime', { required: false, maxLen: 40 });
    if (!dueTimeCheck.ok) return res.status(400).json({ error: dueTimeCheck.error });

    let cleanPoints = 100;
    if (points !== undefined) {
      if (typeof points !== 'number' || !Number.isFinite(points) || points <= 0 || points > 10_000) {
        return res.status(400).json({ error: 'points must be a finite positive number (<= 10000).' });
      }
      cleanPoints = points;
    }

    let cleanAllowedAttempts: number | undefined;
    if (allowedAttempts !== undefined) {
      if (
        typeof allowedAttempts !== 'number' ||
        !Number.isInteger(allowedAttempts) ||
        allowedAttempts < 0 ||
        allowedAttempts > 100
      ) {
        return res
          .status(400)
          .json({ error: 'allowedAttempts must be a whole number between 0 and 100.' });
      }
      cleanAllowedAttempts = allowedAttempts;
    }

    let cleanInstructions: string[] | undefined;
    if (instructions !== undefined) {
      if (
        !Array.isArray(instructions) ||
        instructions.length > 50 ||
        instructions.some((item) => typeof item !== 'string' || item.trim().length > 1000)
      ) {
        return res.status(400).json({ error: 'instructions must be an array of strings.' });
      }
      cleanInstructions = instructions.map((item) => item.trim()).filter(Boolean);
    }

    let cleanCriteria:
      | {
          title: string;
          maxPoints: number;
          exemplary?: string;
          proficient?: string;
          developing?: string;
        }[]
      | undefined;
    if (criteria !== undefined) {
      if (!Array.isArray(criteria) || criteria.length > 50) {
        return res.status(400).json({ error: 'criteria must be an array of rubric items.' });
      }
      cleanCriteria = [];
      for (const item of criteria) {
        if (!isPlainObject(item)) {
          return res.status(400).json({ error: 'Each rubric criterion must be an object.' });
        }
        const cTitle = validateStringField(item.title, 'criteria[].title', {
          required: true,
          minLen: 1,
          maxLen: 200,
        });
        if (!cTitle.ok) return res.status(400).json({ error: cTitle.error });
        if (
          typeof item.maxPoints !== 'number' ||
          !Number.isFinite(item.maxPoints) ||
          item.maxPoints < 0 ||
          item.maxPoints > 10_000
        ) {
          return res
            .status(400)
            .json({ error: 'criteria[].maxPoints must be a finite non-negative number.' });
        }
        const ex = validateStringField(item.exemplary, 'criteria[].exemplary', {
          required: false,
          maxLen: 500,
        });
        if (!ex.ok) return res.status(400).json({ error: ex.error });
        const pr = validateStringField(item.proficient, 'criteria[].proficient', {
          required: false,
          maxLen: 500,
        });
        if (!pr.ok) return res.status(400).json({ error: pr.error });
        const dv = validateStringField(item.developing, 'criteria[].developing', {
          required: false,
          maxLen: 500,
        });
        if (!dv.ok) return res.status(400).json({ error: dv.error });
        cleanCriteria.push({
          title: cTitle.value!,
          maxPoints: item.maxPoints,
          exemplary: ex.value,
          proficient: pr.value,
          developing: dv.value,
        });
      }
    }

    let cleanPublished: boolean | undefined;
    if (published !== undefined) {
      if (typeof published !== 'boolean') {
        return res.status(400).json({ error: 'published must be a boolean.' });
      }
      cleanPublished = published;
    }

    let cleanElements: ActivityElement[] | undefined;
    if (elements !== undefined) {
      if (!Array.isArray(elements)) {
        return res.status(400).json({ error: 'elements must be an array.' });
      }
      const textErr = validateBuilderText(elements);
      if (textErr) return res.status(400).json({ error: textErr });
      cleanElements = normalizeElementActivityIds(elements as ActivityElement[]);
    }

    let cleanActivities: ActivityMeta[] | null | undefined;
    if (activities !== undefined) {
      const actCheck = validateActivities(cleanElements ?? [], activities);
      if (!actCheck.ok) {
        return res.status(400).json({ error: actCheck.error ?? 'Invalid activities.' });
      }
      cleanActivities =
        activities === null ? null : (normalizeActivitiesMeta(activities as ActivityMeta[]) ?? null);
    } else if (cleanElements) {
      const actCheck = validateActivities(cleanElements, undefined);
      if (!actCheck.ok) {
        return res.status(400).json({ error: actCheck.error ?? 'Invalid activities.' });
      }
    }

    const taskClass = await resolveOptionalCourseSectionId(courseId, sectionId);
    if (!taskClass.ok) return res.status(taskClass.status).json({ error: taskClass.error });

    const assignment = await assignmentsRepo.createAssignmentRecord({
      courseId,
      sectionId: taskClass.sectionId,
      title: titleCheck.value!,
      category: cleanCategory,
      dueDate: dueDateCheck.value || '2026-12-05',
      dueTime: dueTimeCheck.value || '11:59 PM',
      points: cleanPoints,
      allowedAttempts: cleanAllowedAttempts,
      published: cleanPublished,
      brief: briefCheck.value || '',
      instructions: cleanInstructions,
      criteria: cleanCriteria,
      elements: cleanElements,
      activities: cleanActivities,
    });
    res.status(201).json({ assignment });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/assignments/:assignmentId/elements', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const assignmentId = String(req.params.assignmentId);
    const asg = await assignmentsRepo.findAssignmentById(assignmentId);
    if (!asg) return res.status(404).json({ error: 'Assignment not found.' });

    const check = await assertLecturerOwnsCourse(req.authUser!, asg.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const { elements, activities, meta } = req.body as {
      elements?: ActivityElement[];
      activities?: ActivityMeta[] | null;
      meta?: unknown;
    };
    if (!Array.isArray(elements)) {
      return res.status(400).json({ error: 'Elements array is required.' });
    }

    const textError = validateBuilderText(elements);
    if (textError) return res.status(400).json({ error: textError });

    let incomingActivities: ActivityMeta[] | null | undefined = activities;
    let cleanMeta: Parameters<typeof assignmentsRepo.updateAssignmentBuilderElements>[2] | undefined;

    if (meta !== undefined) {
      if (!isPlainObject(meta)) {
        return res.status(400).json({ error: 'meta must be a JSON object.' });
      }
      if (incomingActivities === undefined && meta.activities !== undefined) {
        incomingActivities = meta.activities as ActivityMeta[] | null;
      }
      const mTitle = validateStringField(meta.title, 'meta.title', { required: false, minLen: 1, maxLen: 200 });
      if (!mTitle.ok) return res.status(400).json({ error: mTitle.error });
      const mDate = validateStringField(meta.dueDate, 'meta.dueDate', { required: false, maxLen: 40 });
      if (!mDate.ok) return res.status(400).json({ error: mDate.error });
      const mTime = validateStringField(meta.dueTime, 'meta.dueTime', { required: false, maxLen: 40 });
      if (!mTime.ok) return res.status(400).json({ error: mTime.error });
      const mLabel = validateStringField(meta.saveVersionLabel, 'meta.saveVersionLabel', { required: false, maxLen: 120 });
      if (!mLabel.ok) return res.status(400).json({ error: mLabel.error });
      const mBrief = validateStringField(meta.brief, 'meta.brief', { required: false, maxLen: 10_000 });
      if (!mBrief.ok) return res.status(400).json({ error: mBrief.error });

      let mCategory: AssignmentCategory | undefined;
      if (meta.category !== undefined) {
        if (
          typeof meta.category !== 'string' ||
          !ALLOWED_ASSIGNMENT_CATEGORIES.has(meta.category as AssignmentCategory)
        ) {
          return res.status(400).json({ error: 'Invalid assignment category.' });
        }
        mCategory = meta.category as AssignmentCategory;
      }

      let mPoints: number | undefined;
      if (meta.points !== undefined) {
        if (typeof meta.points !== 'number' || !Number.isFinite(meta.points) || meta.points < 0 || meta.points > 10_000) {
          return res.status(400).json({ error: 'meta.points must be a finite non-negative number.' });
        }
        mPoints = Math.round(meta.points);
      }

      let mAllowedAttempts: number | undefined;
      if (meta.allowedAttempts !== undefined) {
        if (
          typeof meta.allowedAttempts !== 'number' ||
          !Number.isInteger(meta.allowedAttempts) ||
          meta.allowedAttempts < 1 ||
          meta.allowedAttempts > 100
        ) {
          return res.status(400).json({ error: 'meta.allowedAttempts must be an integer between 1 and 100.' });
        }
        mAllowedAttempts = meta.allowedAttempts;
      }

      let mInstructions: string[] | undefined;
      if (meta.instructions !== undefined) {
        if (
          !Array.isArray(meta.instructions) ||
          meta.instructions.length > 50 ||
          meta.instructions.some((item) => typeof item !== 'string' || item.trim().length > 1000)
        ) {
          return res.status(400).json({ error: 'meta.instructions must be an array of strings.' });
        }
        mInstructions = meta.instructions.map((item) => item.trim()).filter(Boolean);
      }

      let mRubric: RubricCriterion[] | undefined;
      if (meta.rubric !== undefined) {
        const rubricCheck = validateRubricPayload(meta.rubric);
        if (!rubricCheck.ok) {
          return res.status(400).json({ error: rubricCheck.error });
        }
        mRubric = rubricCheck.rubric;
      }

      let mPublished: boolean | undefined;
      if (meta.published !== undefined) {
        if (typeof meta.published !== 'boolean') {
          return res.status(400).json({ error: 'meta.published must be a boolean.' });
        }
        mPublished = meta.published;
      }

      cleanMeta = {
        ...(mTitle.value !== undefined ? { title: mTitle.value } : {}),
        ...(mCategory !== undefined ? { category: mCategory } : {}),
        ...(mDate.value !== undefined ? { dueDate: mDate.value } : {}),
        ...(mTime.value !== undefined ? { dueTime: mTime.value } : {}),
        ...(mPoints !== undefined ? { points: mPoints } : {}),
        ...(mAllowedAttempts !== undefined ? { allowedAttempts: mAllowedAttempts } : {}),
        ...(mBrief.value !== undefined ? { brief: mBrief.value } : {}),
        ...(mInstructions !== undefined ? { instructions: mInstructions } : {}),
        ...(mRubric !== undefined ? { rubric: mRubric } : {}),
        ...(mPublished !== undefined ? { published: mPublished } : {}),
        ...(mLabel.value !== undefined ? { saveVersionLabel: mLabel.value } : {}),
      };
    }

    const activitiesToValidate =
      incomingActivities !== undefined
        ? incomingActivities
        : ((asg.activities as ActivityMeta[] | null | undefined) ?? undefined);
    const actCheck = validateActivities(elements, activitiesToValidate);
    if (!actCheck.ok) {
      return res.status(400).json({ error: actCheck.error ?? 'Invalid activities.' });
    }

    const normalizedElements = normalizeElementActivityIds(elements);
    const normalizedActivities: ActivityMeta[] | null | undefined =
      incomingActivities === undefined
        ? undefined
        : incomingActivities === null
          ? null
          : (normalizeActivitiesMeta(incomingActivities) ?? null);

    if (normalizedActivities !== undefined) {
      cleanMeta = { ...(cleanMeta ?? {}), activities: normalizedActivities };
    }

    // Pre-publish server validation
    if (cleanMeta?.published === true) {
      const effectiveTitle = (cleanMeta.title ?? asg.title ?? '').trim();
      const effectivePoints = cleanMeta.points ?? asg.points;
      const effectiveRubric = cleanMeta.rubric ?? asg.rubric ?? [];
      if (!effectiveTitle) {
        return res.status(400).json({ error: 'Assignment title is required before publishing.' });
      }
      if (!Number.isFinite(effectivePoints) || effectivePoints <= 0) {
        return res.status(400).json({ error: 'Assignment points must be greater than 0 before publishing.' });
      }
      if (effectiveRubric.length > 0) {
        const rubricSum = computeRubricTotalPoints(effectiveRubric);
        if (rubricSum !== effectivePoints) {
          return res.status(400).json({
            error: `Rubric criteria total (${rubricSum}) must equal assignment points (${effectivePoints}) before publishing.`,
          });
        }
      }
    }

    // Guard against unpublishing an assignment with existing student submissions
    if (cleanMeta?.published === false && asg.published === true) {
      const subCount = await assignmentsRepo.countSubmissionsForAssignment(assignmentId);
      if (subCount > 0) {
        return res.status(409).json({
          error: 'Cannot unpublish an assignment that already has student submissions.',
        });
      }
    }

    if (isPlainObject(meta) && meta.sectionId !== undefined) {
      const taskClass = await resolveOptionalCourseSectionId(asg.courseId, meta.sectionId);
      if (!taskClass.ok) return res.status(taskClass.status).json({ error: taskClass.error });
      const changed = await assignmentsRepo.setTaskClass(assignmentId, taskClass.sectionId);
      if (!changed.ok) {
        return res.status(409).json({
          error: 'Students outside this class already have work or a score on this task.',
          code: 'task_class_in_use',
          studentCount: changed.studentCount,
        });
      }
    }

    const updated = await assignmentsRepo.updateAssignmentBuilderElements(
      assignmentId,
      normalizedElements,
      cleanMeta
    );
    res.json({ assignment: updated });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/assignments/:assignmentId', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const assignmentId = String(req.params.assignmentId);
    const asg = await assignmentsRepo.findAssignmentById(assignmentId);
    if (!asg) return res.status(404).json({ error: 'Assignment not found.' });

    const check = await assertLecturerOwnsCourse(req.authUser!, asg.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const subCount = await assignmentsRepo.countSubmissionsForAssignment(assignmentId);
    if (subCount > 0) {
      return res.status(409).json({
        error: 'Cannot delete an assignment that already has student submissions.',
      });
    }

    await assignmentsRepo.deleteAssignmentRecord(assignmentId);
    res.json({ deleted: true, assignmentId });
  } catch (err) {
    next(err);
  }
});

app.post('/api/assignments/:assignmentId/restore-version', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const assignmentId = String(req.params.assignmentId);
    const asg = await assignmentsRepo.findAssignmentById(assignmentId);
    if (!asg) return res.status(404).json({ error: 'Assignment not found.' });

    const check = await assertLecturerOwnsCourse(req.authUser!, asg.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const { versionId } = req.body as { versionId?: unknown };
    const versionCheck = validateStringField(versionId, 'versionId', {
      required: true,
      minLen: 1,
      maxLen: 120,
    });
    if (!versionCheck.ok) return res.status(400).json({ error: versionCheck.error });
    const updated = await assignmentsRepo.restoreAssignmentBuilderVersion(
      assignmentId,
      versionCheck.value!
    );
    if (!updated) return res.status(404).json({ error: 'Version not found.' });
    res.json({ assignment: updated });
  } catch (err) {
    next(err);
  }
});

app.post('/api/assignments/:assignmentId/remind', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const assignmentId = String(req.params.assignmentId);
    const asg = await assignmentsRepo.findAssignmentById(assignmentId);
    if (!asg) return res.status(404).json({ error: 'Assignment not found.' });

    const check = await assertLecturerOwnsCourse(req.authUser!, asg.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const { studentId } = req.body as { studentId?: unknown };
    const stuCheck = validateStringField(studentId, 'studentId', {
      required: true,
      minLen: 1,
      maxLen: 200,
    });
    if (!stuCheck.ok) return res.status(400).json({ error: stuCheck.error });
    if (!(await listTaskStudents(asg)).some((s) => s.id === stuCheck.value)) {
      return res.status(403).json({ error: 'This task is not for the selected student.' });
    }
    await assignmentsRepo.recordAssignmentReminder(assignmentId, stuCheck.value!, req.authUser!.id);
    res.json({ key: `${assignmentId}:${stuCheck.value!}` });
  } catch (err) {
    next(err);
  }
});

// G3: Full enrolled participant list per assignment (including non-submitters)
app.get('/api/assignments/:assignmentId/participants', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const assignmentId = String(req.params.assignmentId);
    const asg = await assignmentsRepo.findAssignmentById(assignmentId);
    if (!asg) return res.status(404).json({ error: 'Assignment not found.' });

    const ownCheck = await assertLecturerOwnsCourse(req.authUser!, asg.courseId);
    if (!ownCheck.ok) return res.status(ownCheck.status).json({ error: ownCheck.error });

    const [enrolledStudents, asgSubmissions, participantSections] = await Promise.all([
      enrollmentsRepo.listStudentsForCourses([asg.courseId]),
      submissionsRepo.listSubmissionsForAssignment(assignmentId),
      courseSectionsRepo.listSectionAssignmentsForCourse(asg.courseId),
    ]);
    const subByStudent = new Map(asgSubmissions.map((s) => [s.studentId, s]));

    // Someone who handed in and then changed class stays listed, so their work can still be graded.
    const taskStudents = enrolledStudents.filter(
      (stu) => isTaskForClass(asg, participantSections.get(stu.id)?.sectionId) || subByStudent.has(stu.id)
    );
    const participants = taskStudents.map((stu) => ({
      student: {
        id: stu.id,
        name: stu.name,
        nim: stu.nim ?? '',
        email: stu.email,
        major: stu.major ?? 'General Studies',
        year: stu.year ?? 'Semester 1',
        initials: stu.initials,
        avatarUrl: stu.avatarUrl ?? null,
        language: stu.language,
        practiceSessionsCount: stu.practiceSessionsCount,
        feedbackUptakeRate: stu.feedbackUptakeRate,
        sectionId: participantSections.get(stu.id)?.sectionId ?? null,
        sectionName: participantSections.get(stu.id)?.sectionName ?? null,
      },
      submission: subByStudent.get(stu.id) ?? null,
    }));

    res.json({ assignment: asg, participants });
  } catch (err) {
    next(err);
  }
});

// G4: Real paper extraction + server-side enrolled-student matching (skips ambiguous matches)
app.post('/api/assignments/:assignmentId/paper-extract', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lecturer = req.authUser!;
    const assignmentId = String(req.params.assignmentId);
    const asg = await assignmentsRepo.findAssignmentById(assignmentId);
    if (!asg) return res.status(404).json({ error: 'Assignment not found.' });

    const ownCheck = await assertLecturerOwnsCourse(lecturer, asg.courseId);
    if (!ownCheck.ok) return res.status(ownCheck.status).json({ error: ownCheck.error });

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }

    const { fileName, mimeType, contentBase64, rawText } = req.body as {
      fileName?: unknown;
      mimeType?: unknown;
      contentBase64?: unknown;
      rawText?: unknown;
    };
    const fileNameCheck = validateStringField(fileName, 'fileName', { required: false, maxLen: 255 });
    if (!fileNameCheck.ok) return res.status(400).json({ error: fileNameCheck.error });
    const mimeTypeCheck = validateStringField(mimeType, 'mimeType', { required: false, maxLen: 200 });
    if (!mimeTypeCheck.ok) return res.status(400).json({ error: mimeTypeCheck.error });
    const contentB64Check = validateStringField(contentBase64, 'contentBase64', {
      required: false,
      maxLen: MAX_PAPER_BASE64_CHARS,
      trim: false,
    });
    if (!contentB64Check.ok) return res.status(400).json({ error: contentB64Check.error });
    const rawTextCheck = validateStringField(rawText, 'rawText', {
      required: false,
      maxLen: MAX_PAPER_BYTES,
      trim: false,
    });
    if (!rawTextCheck.ok) return res.status(400).json({ error: rawTextCheck.error });

    const extracted = await extractPaperSubmissionText({
      lecturerId: lecturer.id,
      fileName: fileNameCheck.value || 'paper-scan.txt',
      mimeType: mimeTypeCheck.value,
      contentBase64: contentB64Check.value,
      rawText: rawTextCheck.value,
      signal: disconnectSignal(res),
    });

    const enrolledStudents = await listTaskStudents(asg);
    const match = matchExtractedTextToEnrolledStudents(
      extracted.extractedText,
      enrolledStudents.map((s) => ({ id: s.id, name: s.name, nim: s.nim ?? '' }))
    );

    res.json({
      extractedText: extracted.extractedText,
      method: extracted.method,
      ...match,
    });
  } catch (err) {
    next(err);
  }
});

const ARCHIVED_ASSIGNMENT_ERROR = 'This assignment is archived and no longer accepts work.';

app.put('/api/assignments/:assignmentId/draft', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role !== 'mahasiswa') {
      return res.status(403).json({ error: 'Only enrolled students can save assignment drafts.' });
    }
    const assignmentId = String(req.params.assignmentId);
    const asg = await assignmentsRepo.findAssignmentById(assignmentId);
    if (!asg) return res.status(404).json({ error: 'Assignment not found.' });

    const accessCheck = await assertUserCanAccessCourse(user, asg.courseId);
    if (!accessCheck.ok) return res.status(accessCheck.status).json({ error: accessCheck.error });
    if (!(await isTaskOpenToUser(user, asg))) return res.status(404).json({ error: 'Assignment not found.' });

    if (!asg.published) {
      return res.status(403).json({ error: 'This assignment is not published yet.' });
    }

    if (await assignmentsRepo.isAssignmentArchived(assignmentId)) {
      return res.status(403).json({ error: ARCHIVED_ASSIGNMENT_ERROR });
    }

    if (!isInteractiveAssignment(asg)) {
      return res.status(400).json({ error: 'This assignment does not have interactive blocks.' });
    }
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }

    const rawAnswers = (req.body as { elementAnswers?: unknown }).elementAnswers;
    const validation = validateElementAnswersPayload(asg.elements!, rawAnswers, {
      requireAllRequired: false,
    });
    if (!validation.ok) {
      return res.status(400).json({
        error: validation.error,
        code: validation.code,
        elementId: validation.elementId,
      });
    }

    const saved = await submissionsRepo.upsertStudentSubmissionDraft({
      assignmentId,
      courseId: asg.courseId,
      studentId: user.id,
      draftAnswers: validation.answers,
      maskForStudent: true,
    });
    res.json({
      submission: saved.submission,
      draftAnswers: validation.answers,
      draftSavedAt: saved.draftSavedAt,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/assignments/:assignmentId/submit', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role !== 'dosen' && user.role !== 'mahasiswa') {
      return res.status(403).json({ error: 'Only lecturers and enrolled students can submit assignments.' });
    }
    const assignmentId = String(req.params.assignmentId);
    const asg = await assignmentsRepo.findAssignmentById(assignmentId);
    if (!asg) return res.status(404).json({ error: 'Assignment not found.' });

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }

    const {
      mode,
      textResponse,
      attachmentName,
      attachmentText,
      attachmentContentBase64,
      attachmentMimeType,
      linkUrl,
      audioDurationSec,
      onBehalfOfStudentId,
      elementAnswers,
    } = req.body as {
      mode?: unknown;
      textResponse?: unknown;
      attachmentName?: unknown;
      attachmentText?: unknown;
      attachmentContentBase64?: unknown;
      attachmentMimeType?: unknown;
      linkUrl?: unknown;
      audioDurationSec?: unknown;
      onBehalfOfStudentId?: unknown;
      elementAnswers?: unknown;
    };

    let cleanMode: (typeof ALLOWED_SUBMISSION_MODES)[number] = 'typed';
    if (mode !== undefined) {
      if (
        typeof mode !== 'string' ||
        !(ALLOWED_SUBMISSION_MODES as readonly string[]).includes(mode)
      ) {
        return res.status(400).json({
          error: `mode must be one of: ${ALLOWED_SUBMISSION_MODES.join(', ')}.`,
        });
      }
      cleanMode = mode as (typeof ALLOWED_SUBMISSION_MODES)[number];
    }

    const textCheck = validateStringField(textResponse, 'textResponse', {
      required: false,
      maxLen: MAX_SUBMISSION_TEXT_LENGTH,
      trim: false,
    });
    if (!textCheck.ok) return res.status(400).json({ error: textCheck.error });

    const attNameCheck = validateStringField(attachmentName, 'attachmentName', {
      required: false,
      maxLen: 500,
    });
    if (!attNameCheck.ok) return res.status(400).json({ error: attNameCheck.error });

    const attTextCheck = validateStringField(attachmentText, 'attachmentText', {
      required: false,
      maxLen: MAX_SUBMISSION_TEXT_LENGTH,
      trim: false,
    });
    if (!attTextCheck.ok) return res.status(400).json({ error: attTextCheck.error });

    const attB64Check = validateStringField(attachmentContentBase64, 'attachmentContentBase64', {
      required: false,
      maxLen: MAX_PAPER_BASE64_CHARS,
      trim: false,
    });
    if (!attB64Check.ok) return res.status(400).json({ error: attB64Check.error });

    const attMimeCheck = validateStringField(attachmentMimeType, 'attachmentMimeType', {
      required: false,
      maxLen: 200,
    });
    if (!attMimeCheck.ok) return res.status(400).json({ error: attMimeCheck.error });

    const linkCheck = validateStringField(linkUrl, 'linkUrl', {
      required: false,
      maxLen: 2000,
    });
    if (!linkCheck.ok) return res.status(400).json({ error: linkCheck.error });

    const behalfCheck = validateStringField(onBehalfOfStudentId, 'onBehalfOfStudentId', {
      required: false,
      maxLen: 200,
    });
    if (!behalfCheck.ok) return res.status(400).json({ error: behalfCheck.error });

    let cleanAudioDuration: number | undefined;
    if (audioDurationSec !== undefined) {
      if (
        typeof audioDurationSec !== 'number' ||
        !Number.isFinite(audioDurationSec) ||
        audioDurationSec < 0 ||
        audioDurationSec > 2_147_483_647
      ) {
        return res
          .status(400)
          .json({ error: 'audioDurationSec must be a finite non-negative number.' });
      }
      cleanAudioDuration = Math.round(audioDurationSec);
    }

    const cleanLinkUrl = linkCheck.value;
    if (cleanLinkUrl) {
      try {
        const parsed = new URL(cleanLinkUrl);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          return res.status(400).json({ error: 'Link submission must use http or https.' });
        }
      } catch {
        return res.status(400).json({ error: 'Link submission URL is invalid.' });
      }
    }

    let targetStudentId = user.id;
    if (user.role === 'dosen') {
      const ownCheck = await assertLecturerOwnsCourse(user, asg.courseId);
      if (!ownCheck.ok) return res.status(ownCheck.status).json({ error: ownCheck.error });
      if (!behalfCheck.value) {
        return res.status(400).json({ error: 'Select a student when uploading a paper scan.' });
      }
      // G4: Verify target student is actively enrolled in this assignment's course
      const enrolled = await enrollmentsRepo.isStudentEnrolledInCourse(
        behalfCheck.value,
        asg.courseId
      );
      if (!enrolled) {
        return res.status(403).json({
          error: 'Selected student is not enrolled in this course.',
        });
      }
      if (!(await isTaskOpenToUser({ id: behalfCheck.value, role: 'mahasiswa' }, asg))) {
        return res.status(403).json({ error: 'This task is not for the selected student.' });
      }
      targetStudentId = behalfCheck.value;
    } else if (user.role === 'mahasiswa') {
      const accessCheck = await assertUserCanAccessCourse(user, asg.courseId);
      if (!accessCheck.ok) return res.status(accessCheck.status).json({ error: accessCheck.error });
      if (!(await isTaskOpenToUser(user, asg))) return res.status(404).json({ error: 'Assignment not found.' });
      if (!asg.published) {
        return res.status(403).json({ error: 'This assignment is not published yet.' });
      }
      // Students can ONLY submit for themselves
      targetStudentId = user.id;
    } else {
      return res.status(403).json({ error: 'Access denied.' });
    }

    if (await assignmentsRepo.isAssignmentArchived(assignmentId)) {
      return res.status(403).json({ error: ARCHIVED_ASSIGNMENT_ERROR });
    }

    const interactive = isInteractiveAssignment(asg);
    const isPaperScanOnBehalf = user.role === 'dosen' && cleanMode === 'paper_scan';
    let validatedElementAnswers: Record<string, unknown> | undefined;
    let interactiveScore = null;

    if (interactive && !isPaperScanOnBehalf) {
      const validation = validateElementAnswersPayload(asg.elements!, elementAnswers, {
        requireAllRequired: true,
      });
      if (!validation.ok) {
        return res.status(400).json({
          error: validation.error,
          code: validation.code,
          elementId: validation.elementId,
          questionNumber: validation.questionNumber,
        });
      }
      validatedElementAnswers = validation.answers;
      interactiveScore = scoreInteractiveAssignment(
        asg.elements!,
        validatedElementAnswers,
        asg.points
      );
    } else if (!interactive && elementAnswers !== undefined) {
      return res.status(400).json({
        error: 'elementAnswers is only accepted for interactive assignments.',
        code: 'unknown_element',
      });
    }

    let attachmentStoragePath: string | undefined;
    let resolvedAttachmentText = attTextCheck.value?.trim() || undefined;
    const cleanAttName = attNameCheck.value;
    if (cleanMode === 'audio' && attB64Check.value === undefined) {
      return res.status(400).json({ error: 'No recording was received. Refresh the page and record again.' });
    }
    if (cleanMode === 'audio' && attB64Check.value !== undefined) {
      if (!cleanAttName) {
        return res.status(400).json({ error: 'attachmentName is required when uploading audio.' });
      }
      const cleanB64 = attB64Check.value.replace(/^data:[^;]+;base64,/, '').trim();
      if (!cleanB64) {
        return res.status(400).json({ error: 'Audio attachment is empty.' });
      }
      const buffer = Buffer.from(cleanB64, 'base64');
      if (buffer.byteLength === 0) {
        return res.status(400).json({ error: 'Audio attachment is empty.' });
      }
      if (buffer.byteLength > MAX_PAPER_BYTES) {
        return res.status(400).json({ error: 'Submission attachment exceeds 10 MiB limit.' });
      }
      const normalizedAudioMime = normalizeAudioMimeType(attMimeCheck.value);
      if (!isAllowedAudioMimeType(normalizedAudioMime)) {
        return res.status(415).json({ error: 'Unsupported audio format.' });
      }
      const uploaded = await uploadPrivateFileObject({
        courseId: asg.courseId,
        fileId: `sub-${assignmentId}-${targetStudentId}-${Date.now()}`,
        fileName: cleanAttName,
        buffer,
        mimeType: normalizedAudioMime,
      });
      attachmentStoragePath = uploaded.storagePath;
    } else if (attB64Check.value && cleanAttName) {
      const cleanB64 = attB64Check.value.replace(/^data:[^;]+;base64,/, '').trim();
      const buffer = Buffer.from(cleanB64, 'base64');
      if (buffer.byteLength > MAX_PAPER_BYTES) {
        return res.status(400).json({ error: 'Submission attachment exceeds 10 MiB limit.' });
      }
      const mime = attMimeCheck.value || 'application/octet-stream';
      const uploaded = await uploadPrivateFileObject({
        courseId: asg.courseId,
        fileId: `sub-${assignmentId}-${targetStudentId}-${Date.now()}`,
        fileName: cleanAttName,
        buffer,
        mimeType: mime,
      });
      attachmentStoragePath = uploaded.storagePath;
      if (
        !resolvedAttachmentText &&
        (mime.startsWith('text/') || /\.(txt|md|csv|json)$/i.test(cleanAttName))
      ) {
        resolvedAttachmentText = buffer.toString('utf8').slice(0, 20_000);
      }
    }

    const resolvedTextResponse = textCheck.value?.trim()
      ? textCheck.value
      : interactive && !isPaperScanOnBehalf && validatedElementAnswers
      ? buildInteractiveSubmissionPlainText(
          asg.elements,
          validatedElementAnswers,
          asg.activities
        ) || undefined
      : textCheck.value;

    const submission = await submissionsRepo.upsertStudentSubmission({
      assignmentId,
      courseId: asg.courseId,
      studentId: targetStudentId,
      mode: cleanMode,
      textResponse: resolvedTextResponse,
      attachmentName: cleanAttName,
      attachmentStoragePath,
      attachmentText: resolvedAttachmentText,
      linkUrl: cleanLinkUrl || undefined,
      audioDurationSec: cleanAudioDuration,
      elementAnswers: validatedElementAnswers,
      interactiveScore,
      maskForStudent: user.role === 'mahasiswa',
      actor: { id: user.id, name: user.name, role: user.role },
    });
    res.json({ submission });
  } catch (err) {
    next(err);
  }
});

function sanitizeInlineHeaderFileName(fileName: string): string {
  const cleaned = path.basename(fileName).replace(/[\r\n"\\]/g, '_').trim();
  return (cleaned || 'file').slice(0, 180);
}

// Header values must be latin1-safe: ASCII fallback plus RFC 5987 filename* for the real (UTF-8) name.
function buildContentDisposition(disposition: 'inline' | 'attachment', fileName: string): string {
  const clean = sanitizeInlineHeaderFileName(fileName);
  const ascii = clean.replace(/[^\x20-\x7e]/g, '_').replace(/%/g, '_');
  const encoded = encodeURIComponent(clean).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${disposition}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

function sendInlinePreviewBuffer(
  req: Request,
  res: Response,
  params: {
    buffer: Buffer;
    mimeType: string;
    fileName: string;
    previewSource?: 'binary' | 'extracted-text';
  }
): void {
  const totalLength = params.buffer.byteLength;
  const contentType =
    params.mimeType.startsWith('text/') || params.mimeType === 'application/json'
      ? `${params.mimeType}; charset=utf-8`
      : params.mimeType;

  res.setHeader('Content-Type', contentType);
  res.setHeader(
    'Content-Disposition',
    buildContentDisposition('inline', params.fileName)
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Accept-Ranges', 'bytes');
  if (params.previewSource) {
    res.setHeader('X-Laras-Preview-Source', params.previewSource);
  }

  const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
  if (rangeHeader && rangeHeader.startsWith('bytes=') && totalLength > 0) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
    if (match) {
      const startStr = match[1];
      const endStr = match[2];
      let start = startStr ? Number.parseInt(startStr, 10) : 0;
      let end = endStr ? Number.parseInt(endStr, 10) : totalLength - 1;
      if (!startStr && endStr) {
        const suffixLen = Number.parseInt(endStr, 10);
        start = Math.max(0, totalLength - suffixLen);
        end = totalLength - 1;
      }
      if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        start < 0 ||
        start >= totalLength ||
        end < start
      ) {
        res.setHeader('Content-Range', `bytes */${totalLength}`);
        res.status(416).end();
        return;
      }
      end = Math.min(end, totalLength - 1);
      const chunk = params.buffer.subarray(start, end + 1);
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${totalLength}`);
      res.setHeader('Content-Length', String(chunk.byteLength));
      res.send(chunk);
      return;
    }
  }

  res.setHeader('Content-Length', String(totalLength));
  res.send(params.buffer);
}

function parseOptionalVersionQuery(raw: unknown): { ok: true; version?: number } | { ok: false } {
  if (raw === undefined || raw === null || raw === '') return { ok: true, version: undefined };
  const str = Array.isArray(raw) ? String(raw[0] ?? '') : String(raw);
  if (!/^\d+$/.test(str)) return { ok: false };
  const parsed = Number.parseInt(str, 10);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 10_000) return { ok: false };
  return { ok: true, version: parsed };
}

function resolveSubmissionAttachmentTarget(
  existing: NonNullable<Awaited<ReturnType<typeof submissionsRepo.findSubmissionById>>>,
  version?: number
): {
  fileName: string | undefined;
  storagePath: string | undefined;
  fallbackText: string | undefined;
} | null {
  if (version !== undefined) {
    const revisions = Array.isArray(existing.revisions)
      ? (existing.revisions as SubmissionRevision[])
      : [];
    const rev = revisions.find((r) => r.version === version);
    if (!rev) return null;
    return {
      fileName: rev.attachmentName ?? undefined,
      storagePath: rev.attachmentStoragePath ?? undefined,
      fallbackText: rev.attachmentText || rev.textResponse || undefined,
    };
  }
  return {
    fileName: existing.attachmentName ?? undefined,
    storagePath: existing.attachmentStoragePath ?? undefined,
    fallbackText: existing.attachmentText || existing.textResponse || undefined,
  };
}

// G3: Download submission attachment file via short-lived signed URL or inline extracted text
app.get('/api/submissions/:submissionId/attachment-download', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role !== 'dosen' && user.role !== 'mahasiswa') {
      return res.status(403).json({ error: 'Admin access requires user impersonation.' });
    }
    const versionParsed = parseOptionalVersionQuery(req.query.version);
    if (!versionParsed.ok) {
      return res.status(400).json({ error: 'Invalid revision version parameter.' });
    }

    const submissionId = String(req.params.submissionId);
    const existing = await submissionsRepo.findSubmissionById(submissionId);
    if (!existing) return res.status(404).json({ error: 'Submission not found.' });

    if (user.role === 'dosen') {
      const check = await assertLecturerOwnsCourse(user, existing.courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });
    } else if (user.role === 'mahasiswa') {
      if (existing.studentId !== user.id) {
        return res.status(403).json({ error: 'You can only download your own submission files.' });
      }
    } else {
      return res.status(403).json({ error: 'Access denied.' });
    }

    if (user.role === 'mahasiswa' && submissionsRepo.isScanHiddenFromStudent(existing, versionParsed.version)) {
      return res.status(403).json({ error: 'You can open this scan once your grade is shared.' });
    }

    const target = resolveSubmissionAttachmentTarget(existing, versionParsed.version);
    if (!target) {
      return res.status(404).json({ error: 'Requested submission revision not found.' });
    }

    const fileName = target.fileName || `submission-${submissionId}.txt`;
    if (target.storagePath) {
      const signed = await createSignedDownloadUrl({
        storagePath: target.storagePath,
        fileName,
        mimeType: 'application/octet-stream',
        expiresInSeconds: 120,
      });
      return res.json({ signedUrl: signed.signedUrl, expiresAt: signed.expiresAt, fileName });
    }

    if (target.fileName && target.fallbackText) {
      return res.json({ inlineContent: target.fallbackText, fileName });
    }
    return res.status(404).json({ error: 'No downloadable attachment found for this submission.' });
  } catch (err) {
    next(err);
  }
});

// Authenticated same-origin inline preview stream for submission attachments (current or archived revision)
app.get('/api/submissions/:submissionId/attachment-content', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role !== 'dosen' && user.role !== 'mahasiswa') {
      return res.status(403).json({ error: 'Admin access requires user impersonation.' });
    }
    const versionParsed = parseOptionalVersionQuery(req.query.version);
    if (!versionParsed.ok) {
      return res.status(400).json({ error: 'Invalid revision version parameter.' });
    }

    const submissionId = String(req.params.submissionId);
    const existing = await submissionsRepo.findSubmissionById(submissionId);
    if (!existing) return res.status(404).json({ error: 'Submission not found.' });

    if (user.role === 'dosen') {
      const check = await assertLecturerOwnsCourse(user, existing.courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });
    } else if (user.role === 'mahasiswa') {
      if (existing.studentId !== user.id) {
        return res.status(403).json({ error: 'You can only preview your own submission files.' });
      }
    } else {
      return res.status(403).json({ error: 'Access denied.' });
    }

    if (user.role === 'mahasiswa' && submissionsRepo.isScanHiddenFromStudent(existing, versionParsed.version)) {
      return res.status(403).json({ error: 'You can open this scan once your grade is shared.' });
    }

    const target = resolveSubmissionAttachmentTarget(existing, versionParsed.version);
    if (!target) {
      return res.status(404).json({ error: 'Requested submission revision not found.' });
    }

    const fileName = target.fileName || `submission-${submissionId}.txt`;
    if (target.storagePath) {
      const buffer = await readPrivateFileObject(target.storagePath);
      if (!buffer) {
        return res.status(404).json({ error: 'Stored attachment file could not be found.' });
      }
      const safeMime = resolveSafeInlineMimeType({
        fileName,
        headerBytes: buffer.subarray(0, 512),
      });
      if (!safeMime) {
        return res.status(415).json({
          error: 'This file format cannot be previewed inline. Please download it instead.',
          code: 'PREVIEW_UNSUPPORTED',
        });
      }
      sendInlinePreviewBuffer(req, res, {
        buffer,
        mimeType: safeMime,
        fileName,
        previewSource: 'binary',
      });
      return;
    }

    if (target.fileName && target.fallbackText) {
      const textBuffer = Buffer.from(target.fallbackText, 'utf8');
      sendInlinePreviewBuffer(req, res, {
        buffer: textBuffer,
        mimeType: 'text/plain',
        fileName,
        previewSource: 'extracted-text',
      });
      return;
    }

    return res.status(404).json({ error: 'No previewable attachment found for this submission.' });
  } catch (err) {
    next(err);
  }
});

const MAX_ACTIVITY_MEDIA_BYTES = 15 * 1024 * 1024; // 15 MiB hard ceiling
const ALLOWED_ACTIVITY_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/wav',
  'audio/x-wav',
  'audio/x-m4a',
  'audio/aac',
]);
const ALLOWED_ACTIVITY_DOC_MIMES: ReadonlyMap<string, string> = new Map([
  ['application/pdf', 'application/pdf'],
  ['text/plain', 'text/plain'],
  ['text/markdown', 'text/markdown'],
  ['text/csv', 'text/csv'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ['application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ['application/msword', 'application/msword'],
]);
const ALLOWED_ACTIVITY_DOC_EXTS = /\.(pdf|txt|md|csv|docx|pptx|xlsx|doc)$/i;

app.post('/api/courses/:courseId/activity-media', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role !== 'mahasiswa' && user.role !== 'dosen') {
      return res.status(403).json({ error: 'Admin access requires user impersonation.' });
    }
    const courseId = String(req.params.courseId ?? '').trim();
    if (!courseId || !/^[a-zA-Z0-9_-]{1,120}$/.test(courseId)) {
      return res.status(400).json({ error: 'Invalid courseId.' });
    }
    const accessCheck =
      user.role === 'dosen'
        ? await assertLecturerOwnsCourse(user, courseId)
        : await assertUserCanAccessCourse(user, courseId);
    if (!accessCheck.ok) {
      return res.status(accessCheck.status).json({ error: accessCheck.error });
    }
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }

    const body = req.body as Record<string, unknown>;
    const rawFileName = typeof body.fileName === 'string' ? path.basename(body.fileName).trim() : '';
    const rawMime = typeof body.mimeType === 'string' ? body.mimeType.split(';')[0].trim().toLowerCase() : '';
    const rawBase64 = typeof body.contentBase64 === 'string' ? body.contentBase64 : '';
    const rawKind = body.kind;
    const rawDuration = body.durationSec;

    if (!rawFileName || rawFileName.length > 200) {
      return res.status(400).json({ error: 'Valid fileName is required.' });
    }
    if (rawKind !== 'document' && rawKind !== 'image' && rawKind !== 'audio') {
      return res.status(400).json({ error: 'kind must be document, image, or audio.' });
    }
    if (!rawBase64) {
      return res.status(400).json({ error: 'File payload is required.' });
    }

    const cleanB64 = rawBase64.replace(/^data:[^;]+;base64,/, '').trim();
    const buffer = Buffer.from(cleanB64, 'base64');
    if (buffer.byteLength === 0) {
      return res.status(400).json({ error: 'Uploaded file is empty.' });
    }
    if (buffer.byteLength > MAX_ACTIVITY_MEDIA_BYTES) {
      return res.status(400).json({ error: 'File exceeds the 15 MB upload limit.' });
    }

    let verifiedMime: string;
    if (rawKind === 'image') {
      const detected = detectSafeImageFormat(buffer);
      if (!detected) {
        return res.status(415).json({ error: 'Only PNG, JPEG, and WebP images are allowed.' });
      }
      verifiedMime = detected.mimeType;
    } else if (rawKind === 'audio') {
      if (!ALLOWED_ACTIVITY_AUDIO_MIMES.has(rawMime)) {
        return res.status(415).json({ error: 'Unsupported audio format.' });
      }
      verifiedMime = rawMime === 'audio/mp3' ? 'audio/mpeg' : rawMime;
    } else {
      const mapped = ALLOWED_ACTIVITY_DOC_MIMES.get(rawMime);
      if (!mapped && !ALLOWED_ACTIVITY_DOC_EXTS.test(rawFileName)) {
        return res.status(415).json({ error: 'Unsupported document format. Use PDF, DOCX, PPTX, XLSX, TXT, or CSV.' });
      }
      if (rawMime === 'text/html' || rawMime === 'image/svg+xml' || /\.(html?|svg|js|mjs|exe|sh)$/i.test(rawFileName)) {
        return res.status(415).json({ error: 'Active script or HTML files are not permitted.' });
      }
      verifiedMime = mapped || 'application/octet-stream';
    }

    const durationSec =
      typeof rawDuration === 'number' && Number.isFinite(rawDuration) && rawDuration >= 0 && rawDuration <= 7200
        ? Math.round(rawDuration)
        : undefined;

    const mediaId = `am_${crypto.randomUUID().replace(/-/g, '')}`;
    const safeFileName = rawFileName.replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 160) || `upload-${mediaId}`;

    const uploaded = await uploadPrivateFileObject({
      courseId,
      fileId: mediaId,
      fileName: safeFileName,
      buffer,
      mimeType: verifiedMime,
    });

    const metaRecord = {
      mediaId,
      courseId,
      uploaderUserId: user.id,
      fileName: safeFileName,
      mimeType: verifiedMime,
      sizeBytes: buffer.byteLength,
      kind: rawKind,
      ...(durationSec !== undefined ? { durationSec } : {}),
      storagePath: uploaded.storagePath,
      createdAt: new Date().toISOString(),
    };

    await uploadPrivateFileObject({
      courseId,
      fileId: mediaId,
      fileName: '__meta.json',
      buffer: Buffer.from(JSON.stringify(metaRecord), 'utf8'),
      mimeType: 'application/json',
    });

    res.status(201).json({
      media: {
        mediaId,
        courseId,
        fileName: safeFileName,
        mimeType: verifiedMime,
        sizeBytes: buffer.byteLength,
        kind: rawKind,
        ...(durationSec !== undefined ? { durationSec } : {}),
      },
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/courses/:courseId/activity-media/:mediaId/content', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role !== 'mahasiswa' && user.role !== 'dosen') {
      return res.status(403).json({ error: 'Admin access requires user impersonation.' });
    }
    const courseId = String(req.params.courseId ?? '').trim();
    const mediaId = String(req.params.mediaId ?? '').trim();
    if (!/^[a-zA-Z0-9_-]{1,120}$/.test(courseId) || !/^am_[a-f0-9]{16,64}$/.test(mediaId)) {
      return res.status(400).json({ error: 'Invalid media identifier.' });
    }

    const metaPath = buildPrivateFileStoragePath({
      courseId,
      fileId: mediaId,
      fileName: '__meta.json',
    });
    const metaBuf = await readPrivateFileObject(metaPath);
    if (!metaBuf) {
      return res.status(404).json({ error: 'Media item not found.' });
    }

    let meta: {
      mediaId: string;
      courseId: string;
      uploaderUserId: string;
      fileName: string;
      mimeType: string;
      sizeBytes: number;
      kind: string;
      storagePath: string;
    };
    try {
      meta = JSON.parse(metaBuf.toString('utf8'));
    } catch {
      return res.status(404).json({ error: 'Media metadata corrupted.' });
    }

    if (meta.courseId !== courseId || meta.mediaId !== mediaId) {
      return res.status(404).json({ error: 'Media item not found.' });
    }

    if (user.role === 'dosen') {
      const ownCheck = await assertLecturerOwnsCourse(user, courseId);
      if (!ownCheck.ok) return res.status(ownCheck.status).json({ error: ownCheck.error });
    } else if (user.role === 'mahasiswa') {
      const accessCheck = await assertUserCanAccessCourse(user, courseId);
      if (!accessCheck.ok) return res.status(accessCheck.status).json({ error: accessCheck.error });
      if (meta.uploaderUserId !== user.id) {
        return res.status(403).json({ error: 'You can only access your own uploaded media.' });
      }
    }

    const buffer = await readPrivateFileObject(meta.storagePath);
    if (!buffer) {
      return res.status(404).json({ error: 'Stored media file not found.' });
    }

    if (req.query.download === '1') {
      res.setHeader('Content-Type', meta.mimeType || 'application/octet-stream');
      res.setHeader(
        'Content-Disposition',
        buildContentDisposition('attachment', meta.fileName)
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Content-Length', String(buffer.byteLength));
      res.send(buffer);
      return;
    }

    sendInlinePreviewBuffer(req, res, {
      buffer,
      mimeType: meta.mimeType || 'application/octet-stream',
      fileName: meta.fileName,
      previewSource: 'binary',
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/submissions/:submissionId/grade', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lecturer = req.authUser!;
    const submissionId = String(req.params.submissionId);
    const existing = await submissionsRepo.findSubmissionById(submissionId);
    if (!existing) return res.status(404).json({ error: 'Submission not found.' });

    const check = await assertLecturerOwnsCourse(lecturer, existing.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }

    const { score, rubricScores, feedback, releaseNow, gradedByAi } = req.body as {
      score?: unknown;
      rubricScores?: unknown;
      feedback?: unknown;
      releaseNow?: unknown;
      gradedByAi?: unknown;
    };
    if (typeof score !== 'number' || !Number.isFinite(score)) {
      return res.status(400).json({ error: 'Numeric score is required.' });
    }
    const feedbackCheck = validateStringField(feedback, 'feedback', {
      required: false,
      maxLen: MAX_FEEDBACK_LENGTH,
      trim: false,
    });
    if (!feedbackCheck.ok) {
      return res.status(400).json({ error: feedbackCheck.error });
    }
    if (rubricScores !== undefined && !isPlainObject(rubricScores)) {
      return res.status(400).json({ error: 'rubricScores must be an object mapping criterion IDs to numbers.' });
    }
    if (releaseNow !== undefined && typeof releaseNow !== 'boolean') {
      return res.status(400).json({ error: 'releaseNow must be a boolean.' });
    }
    if (gradedByAi !== undefined && typeof gradedByAi !== 'boolean') {
      return res.status(400).json({ error: 'gradedByAi must be a boolean.' });
    }

    const result = await gradesRepo.gradeSubmissionRecord({
      submissionId,
      score,
      rubricScores: rubricScores as Record<string, number> | undefined,
      feedback: feedbackCheck.value ?? '',
      releaseNow: Boolean(releaseNow),
      releasedById: lecturer.id,
      releasedByName: lecturer.name,
      gradedByAi: Boolean(gradedByAi),
    });
    if (!result) return res.status(404).json({ error: 'Submission not found.' });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.post('/api/submissions/:submissionId/release', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lecturer = req.authUser!;
    const submissionId = String(req.params.submissionId);
    const existing = await submissionsRepo.findSubmissionById(submissionId);
    if (!existing) return res.status(404).json({ error: 'Submission not found.' });

    const check = await assertLecturerOwnsCourse(lecturer, existing.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const result = await gradesRepo.releaseSingleSubmissionAtomic({
      submissionId,
      releasedById: lecturer.id,
      releasedByName: lecturer.name,
    });
    if (!result) return res.status(404).json({ error: 'Submission not found.' });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

// Revision rounds: a lecturer asks for a revision after a grade was released (one extra attempt each).
app.post('/api/submissions/:submissionId/request-revision', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lecturer = req.authUser!;
    const submissionId = String(req.params.submissionId);
    const existing = await submissionsRepo.findSubmissionById(submissionId);
    if (!existing) return res.status(404).json({ error: 'Submission not found.' });

    const check = await assertLecturerOwnsCourse(lecturer, existing.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const { note, dueAt } = req.body as { note?: unknown; dueAt?: unknown };
    const noteCheck = validateStringField(note, 'note', {
      required: true,
      minLen: 1,
      maxLen: MAX_REVISION_NOTE_LENGTH,
      trim: true,
    });
    if (!noteCheck.ok) return res.status(400).json({ error: noteCheck.error });
    let dueAtValue: string | undefined;
    if (dueAt !== undefined && dueAt !== null && dueAt !== '') {
      if (typeof dueAt !== 'string' || Number.isNaN(Date.parse(dueAt))) {
        return res.status(400).json({ error: 'dueAt must be a valid date.' });
      }
      dueAtValue = new Date(dueAt).toISOString();
    }

    const submission = await submissionsRepo.requestSubmissionRevision({
      submissionId,
      note: noteCheck.value ?? '',
      dueAt: dueAtValue,
      actor: { id: lecturer.id, name: lecturer.name, role: lecturer.role },
    });
    if (!submission) return res.status(404).json({ error: 'Submission not found.' });
    res.json({ submission });
  } catch (err) {
    next(err);
  }
});

app.post('/api/submissions/:submissionId/revision-requests/:requestId/cancel', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lecturer = req.authUser!;
    const submissionId = String(req.params.submissionId);
    const existing = await submissionsRepo.findSubmissionById(submissionId);
    if (!existing) return res.status(404).json({ error: 'Submission not found.' });

    const check = await assertLecturerOwnsCourse(lecturer, existing.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const submission = await submissionsRepo.cancelSubmissionRevisionRequest({
      submissionId,
      requestId: String(req.params.requestId),
      actor: { id: lecturer.id, name: lecturer.name, role: lecturer.role },
    });
    if (!submission) return res.status(404).json({ error: 'Submission not found.' });
    res.json({ submission });
  } catch (err) {
    next(err);
  }
});

// G5: Republish an edited released grade
app.post('/api/submissions/:submissionId/republish', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lecturer = req.authUser!;
    const submissionId = String(req.params.submissionId);
    const existing = await submissionsRepo.findSubmissionById(submissionId);
    if (!existing) return res.status(404).json({ error: 'Submission not found.' });

    const check = await assertLecturerOwnsCourse(lecturer, existing.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const result = await gradesRepo.releaseSingleSubmissionAtomic({
      submissionId,
      releasedById: lecturer.id,
      releasedByName: lecturer.name,
      republish: true,
    });
    if (!result) return res.status(404).json({ error: 'Submission not found.' });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

// G5: Unrelease a previously published grade
app.post('/api/submissions/:submissionId/unrelease', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lecturer = req.authUser!;
    const submissionId = String(req.params.submissionId);
    const existing = await submissionsRepo.findSubmissionById(submissionId);
    if (!existing) return res.status(404).json({ error: 'Submission not found.' });

    const check = await assertLecturerOwnsCourse(lecturer, existing.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const body = req.body ?? {};
    if (!isPlainObject(body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const { reason } = body as { reason?: unknown };
    const reasonCheck = validateStringField(reason, 'reason', {
      required: false,
      minLen: 1,
      maxLen: MAX_REASON_LENGTH,
    });
    if (!reasonCheck.ok) {
      return res.status(400).json({ error: reasonCheck.error });
    }

    const result = await gradesRepo.unreleaseSingleSubmissionAtomic({
      submissionId,
      actorId: lecturer.id,
      actorName: lecturer.name,
      reason: reasonCheck.value,
    });
    if (!result) return res.status(404).json({ error: 'Submission not found.' });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.post('/api/grades/release-batch', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lecturer = req.authUser!;
    const body = req.body ?? {};
    if (!isPlainObject(body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const {
      courseId,
      assignmentId,
      submissionIds,
      approvePendingFindings,
      continueOnError,
    } = body as {
      courseId?: unknown;
      assignmentId?: unknown;
      submissionIds?: unknown;
      approvePendingFindings?: boolean;
      continueOnError?: boolean;
    };

    if (courseId !== undefined && (typeof courseId !== 'string' || !courseId.trim())) {
      return res.status(400).json({ error: 'courseId must be a non-empty string.' });
    }
    if (assignmentId !== undefined && (typeof assignmentId !== 'string' || !assignmentId.trim())) {
      return res.status(400).json({ error: 'assignmentId must be a non-empty string.' });
    }
    if (submissionIds !== undefined) {
      if (
        !Array.isArray(submissionIds) ||
        submissionIds.some((id) => typeof id !== 'string' || !id.trim())
      ) {
        return res
          .status(400)
          .json({ error: 'submissionIds must be an array of non-empty submission IDs.' });
      }
    }

    const cleanCourseId = typeof courseId === 'string' ? courseId.trim() : undefined;
    const cleanAssignmentId = typeof assignmentId === 'string' ? assignmentId.trim() : undefined;
    const cleanSubmissionIds = Array.isArray(submissionIds)
      ? submissionIds.map((id) => id.trim())
      : undefined;

    if (!cleanCourseId && !cleanAssignmentId && cleanSubmissionIds === undefined) {
      return res.status(400).json({
        error: 'Provide submissionIds, assignmentId, or courseId to release grades.',
      });
    }

    const ownedCourses = await coursesRepo.listCoursesForLecturer(lecturer.id);
    const allowedCourseIds = ownedCourses.map((c) => c.id);
    if (cleanCourseId && !allowedCourseIds.includes(cleanCourseId)) {
      return res.status(403).json({ error: 'You do not own this course.' });
    }

    const result = await gradesRepo.releaseBatchGradesAtomic({
      allowedCourseIds,
      courseId: cleanCourseId,
      assignmentId: cleanAssignmentId,
      submissionIds: cleanSubmissionIds,
      approvePendingFindings: Boolean(approvePendingFindings),
      continueOnError: Boolean(continueOnError),
      releasedById: lecturer.id,
      releasedByName: lecturer.name,
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.post('/api/submissions/:submissionId/override', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lecturer = req.authUser!;
    const submissionId = String(req.params.submissionId);
    const existing = await submissionsRepo.findSubmissionById(submissionId);
    if (!existing) return res.status(404).json({ error: 'Submission not found.' });

    const check = await assertLecturerOwnsCourse(lecturer, existing.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }

    const { overrideScore, reason } = req.body as { overrideScore?: unknown; reason?: unknown };
    if (typeof overrideScore !== 'number' || !Number.isFinite(overrideScore)) {
      return res.status(400).json({ error: 'Override score and reason are required.' });
    }
    const reasonCheck = validateStringField(reason, 'reason', {
      required: true,
      minLen: 1,
      maxLen: MAX_REASON_LENGTH,
    });
    if (!reasonCheck.ok) {
      return res.status(400).json({ error: reasonCheck.error });
    }
    const result = await gradesRepo.overrideSubmissionGradeRecord({
      submissionId,
      overrideScore,
      reason: reasonCheck.value!,
      actorId: lecturer.id,
      actorName: lecturer.name,
    });
    if (!result) return res.status(404).json({ error: 'Submission not found.' });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.get('/api/submissions/:submissionId/grade-history', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const submissionId = String(req.params.submissionId);
    const submission = await submissionsRepo.findSubmissionById(submissionId);
    if (!submission) return res.status(404).json({ error: 'Submission not found.' });
    const check = await assertLecturerOwnsCourse(req.authUser!, submission.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });
    res.json({ history: await auditRepo.listAuditLogsForTarget(submissionId) });
  } catch (err) { next(err); }
});

// ==========================================
// UNIFIED COURSE GRADEBOOK (BUKU NILAI)
// ==========================================
const VALID_GB_SOURCE_TYPES: GradebookColumnSourceType[] = [
  'assignment',
  'live_session',
  'attendance',
  'manual',
];
const VALID_GB_COLUMN_KINDS: GradebookColumnKind[] = [
  'assignment',
  'quiz',
  'exam',
  'participation',
  'attendance',
  'bonus',
  'manual',
];
const VALID_GB_ENTRY_STATUSES: GradebookEntryStatus[] = ['normal', 'missing', 'excused'];
const VALID_GB_BULK_ACTIONS: GradebookBulkAction[] = [
  'set_missing_zero',
  'clear_zeros',
  'excuse_missing',
];

app.post('/api/courses/:courseId/gradebook/columns', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lecturer = req.authUser!;
    const courseId = String(req.params.courseId);
    const check = await assertLecturerOwnsCourse(lecturer, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const body = req.body as Record<string, unknown>;
    const sourceType = typeof body.sourceType === 'string' ? body.sourceType.trim() : 'manual';
    if (!VALID_GB_SOURCE_TYPES.includes(sourceType as GradebookColumnSourceType)) {
      return res.status(400).json({ error: 'Invalid sourceType.' });
    }
    const typedSource = sourceType as GradebookColumnSourceType;
    const book = await resolveGradebookClass(courseId, body.sectionId);
    if (!book.ok) return res.status(book.status).json({ error: book.error });

    const titleCheck = validateStringField(body.title, 'title', {
      required: true,
      minLen: 1,
      maxLen: 160,
    });
    if (!titleCheck.ok) return res.status(400).json({ error: titleCheck.error });

    let sourceId: string | null = null;
    if (typedSource === 'attendance') {
      sourceId = ATTENDANCE_SOURCE_ID;
    } else if (typedSource !== 'manual') {
      if (typeof body.sourceId !== 'string' || !body.sourceId.trim()) {
        return res.status(400).json({ error: 'sourceId is required for linked columns.' });
      }
      sourceId = body.sourceId.trim().slice(0, 120);
    }

    let maxPoints = 100;
    if (body.maxPoints !== undefined && body.maxPoints !== null && body.maxPoints !== '') {
      if (
        typeof body.maxPoints !== 'number' ||
        !Number.isFinite(body.maxPoints) ||
        body.maxPoints <= 0 ||
        body.maxPoints > 10_000
      ) {
        return res.status(400).json({ error: 'maxPoints must be a positive number up to 10000.' });
      }
      maxPoints = Math.round(body.maxPoints * 100) / 100;
    }

    let componentCode: string | null = null;
    if (body.componentCode !== undefined && body.componentCode !== null && body.componentCode !== '') {
      if (typeof body.componentCode !== 'string' || body.componentCode.trim().length > 60) {
        return res.status(400).json({ error: 'componentCode must be a valid string or null.' });
      }
      componentCode = body.componentCode.trim();
    }

    let dueDate: string | null = null;
    if (body.dueDate !== undefined && body.dueDate !== null && body.dueDate !== '') {
      if (typeof body.dueDate !== 'string' || !isValidIsoDate(body.dueDate.trim())) {
        return res.status(400).json({ error: 'dueDate must be a valid YYYY-MM-DD date or null.' });
      }
      dueDate = body.dueDate.trim();
    }

    const published = typeof body.published === 'boolean' ? body.published : false;
    const locked = typeof body.locked === 'boolean' ? body.locked : false;
    const includeInTotal = typeof body.includeInTotal === 'boolean' ? body.includeInTotal : true;
    const sortOrder =
      typeof body.sortOrder === 'number' && Number.isInteger(body.sortOrder)
        ? body.sortOrder
        : undefined;

    let kind: GradebookColumnKind | undefined = undefined;
    if (body.kind !== undefined && body.kind !== null && body.kind !== '') {
      const rawKind = typeof body.kind === 'string' ? body.kind.trim() : '';
      if (!VALID_GB_COLUMN_KINDS.includes(rawKind as GradebookColumnKind)) {
        return res.status(400).json({ error: 'Invalid gradebook column kind.' });
      }
      kind = rawKind as GradebookColumnKind;
    }

    let weight: number | null = null;
    if (body.weight !== undefined && body.weight !== null && body.weight !== '') {
      if (typeof body.weight !== 'number' || !Number.isFinite(body.weight) || body.weight < 0 || body.weight > 100) {
        return res.status(400).json({ error: 'weight must be a number between 0 and 100 or null.' });
      }
      weight = Math.round(body.weight * 100) / 100;
    }

    let bonusMax: number | null = null;
    if (body.bonusMax !== undefined && body.bonusMax !== null && body.bonusMax !== '') {
      if (typeof body.bonusMax !== 'number' || !Number.isFinite(body.bonusMax) || body.bonusMax < 0 || body.bonusMax > 1000) {
        return res.status(400).json({ error: 'bonusMax must be a number between 0 and 1000 or null.' });
      }
      bonusMax = Math.round(body.bonusMax * 100) / 100;
    }

    let attendanceCredit: number | null = null;
    if (body.attendanceCredit !== undefined && body.attendanceCredit !== null && body.attendanceCredit !== '') {
      if (
        typeof body.attendanceCredit !== 'number' ||
        !Number.isFinite(body.attendanceCredit) ||
        body.attendanceCredit < 0 ||
        body.attendanceCredit > 100
      ) {
        return res.status(400).json({ error: 'attendanceCredit must be a number between 0 and 100 or null.' });
      }
      attendanceCredit = Math.round(body.attendanceCredit * 100) / 100;
    }

    const column = await gradebookRepo.createOrUpsertGradebookColumn({
      courseId,
      sectionId: book.sectionId,
      sourceType: typedSource,
      sourceId,
      kind,
      title: titleCheck.value!,
      componentCode,
      maxPoints,
      weight,
      bonusMax: bonusMax ?? undefined,
      attendanceCredit: attendanceCredit ?? undefined,
      sortOrder,
      published,
      locked,
      includeInTotal,
      dueDate,
    });

    await Promise.all([
      auditRepo.appendAudit({
        category: 'grades',
        actorId: lecturer.id,
        actorName: lecturer.name,
        actorRole: 'dosen',
        courseId,
        action: typedSource === 'manual' ? 'Created Manual Gradebook Column' : 'Configured Gradebook Column',
        target: column.title,
        targetId: column.id,
        details: `type=${column.sourceType}, kind=${column.kind ?? 'manual'}, maxPoints=${column.maxPoints}, component=${column.componentCode ?? 'unassigned'}, published=${column.published}.`,
      }),
      gradebookRepo.appendGradebookEvent({
        courseId,
        eventType: 'column.created',
        actorId: lecturer.id,
        actorName: lecturer.name,
        actorRole: 'dosen',
        summary: `Configured gradebook component "${column.title}" (kind: ${column.kind ?? column.sourceType}, max: ${column.maxPoints}).`,
        metadata: {
          columnId: column.id,
          sourceType: column.sourceType,
          kind: column.kind ?? column.sourceType,
          maxPoints: column.maxPoints,
          weight: column.weight ?? null,
          bonusMax: column.bonusMax ?? null,
          attendanceCredit: column.attendanceCredit ?? null,
        },
      }),
    ]);

    return res.status(201).json({ column });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/courses/:courseId/gradebook/columns/:columnId', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lecturer = req.authUser!;
    const courseId = String(req.params.courseId);
    const columnId = String(req.params.columnId);
    const check = await assertLecturerOwnsCourse(lecturer, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const existing = await gradebookRepo.findGradebookColumnById(columnId);
    if (!existing || existing.courseId !== courseId) {
      return res.status(404).json({ error: 'Gradebook column not found.' });
    }

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const body = req.body as Record<string, unknown>;
    const patch: Parameters<typeof gradebookRepo.updateGradebookColumn>[1] = {};

    if (body.title !== undefined) {
      const titleCheck = validateStringField(body.title, 'title', {
        required: true,
        minLen: 1,
        maxLen: 160,
      });
      if (!titleCheck.ok) return res.status(400).json({ error: titleCheck.error });
      patch.title = titleCheck.value!;
    }
    if (body.componentCode !== undefined) {
      if (body.componentCode === null || body.componentCode === '') {
        patch.componentCode = null;
      } else if (typeof body.componentCode === 'string' && body.componentCode.trim().length <= 60) {
        patch.componentCode = body.componentCode.trim();
      } else {
        return res.status(400).json({ error: 'componentCode must be a valid string or null.' });
      }
    }
    if (body.maxPoints !== undefined) {
      if (
        typeof body.maxPoints !== 'number' ||
        !Number.isFinite(body.maxPoints) ||
        body.maxPoints <= 0 ||
        body.maxPoints > 10_000
      ) {
        return res.status(400).json({ error: 'maxPoints must be a positive number up to 10000.' });
      }
      patch.maxPoints = Math.round(body.maxPoints * 100) / 100;
    }
    if (body.sortOrder !== undefined) {
      if (typeof body.sortOrder !== 'number' || !Number.isInteger(body.sortOrder)) {
        return res.status(400).json({ error: 'sortOrder must be an integer.' });
      }
      patch.sortOrder = body.sortOrder;
    }
    if (body.published !== undefined) {
      if (typeof body.published !== 'boolean') {
        return res.status(400).json({ error: 'published must be a boolean.' });
      }
      patch.published = body.published;
    }
    if (body.locked !== undefined) {
      if (typeof body.locked !== 'boolean') {
        return res.status(400).json({ error: 'locked must be a boolean.' });
      }
      patch.locked = body.locked;
    }
    if (body.includeInTotal !== undefined) {
      if (typeof body.includeInTotal !== 'boolean') {
        return res.status(400).json({ error: 'includeInTotal must be a boolean.' });
      }
      patch.includeInTotal = body.includeInTotal;
    }
    if (body.dueDate !== undefined) {
      if (body.dueDate === null || body.dueDate === '') {
        patch.dueDate = null;
      } else if (typeof body.dueDate === 'string' && isValidIsoDate(body.dueDate.trim())) {
        patch.dueDate = body.dueDate.trim();
      } else {
        return res.status(400).json({ error: 'dueDate must be a valid YYYY-MM-DD date or null.' });
      }
    }
    if (body.kind !== undefined) {
      const rawKind = typeof body.kind === 'string' ? body.kind.trim() : '';
      if (!VALID_GB_COLUMN_KINDS.includes(rawKind as GradebookColumnKind)) {
        return res.status(400).json({ error: 'Invalid gradebook column kind.' });
      }
      patch.kind = rawKind as GradebookColumnKind;
    }
    if (body.weight !== undefined) {
      if (body.weight === null || body.weight === '') {
        patch.weight = null;
      } else if (typeof body.weight === 'number' && Number.isFinite(body.weight) && body.weight >= 0 && body.weight <= 100) {
        patch.weight = Math.round(body.weight * 100) / 100;
      } else {
        return res.status(400).json({ error: 'weight must be a number between 0 and 100 or null.' });
      }
    }
    if (body.bonusMax !== undefined) {
      if (body.bonusMax === null || body.bonusMax === '') {
        patch.bonusMax = 0;
      } else if (typeof body.bonusMax === 'number' && Number.isFinite(body.bonusMax) && body.bonusMax >= 0 && body.bonusMax <= 1000) {
        patch.bonusMax = Math.round(body.bonusMax * 100) / 100;
      } else {
        return res.status(400).json({ error: 'bonusMax must be a number between 0 and 1000 or null.' });
      }
    }
    if (body.attendanceCredit !== undefined) {
      if (body.attendanceCredit === null || body.attendanceCredit === '') {
        patch.attendanceCredit = 0;
      } else if (
        typeof body.attendanceCredit === 'number' &&
        Number.isFinite(body.attendanceCredit) &&
        body.attendanceCredit >= 0 &&
        body.attendanceCredit <= 100
      ) {
        patch.attendanceCredit = Math.round(body.attendanceCredit * 100) / 100;
      } else {
        return res.status(400).json({ error: 'attendanceCredit must be a number between 0 and 100 or null.' });
      }
    }

    const publishChanged = patch.published !== undefined && patch.published !== existing.published;
    let updated: Awaited<ReturnType<typeof gradebookRepo.updateGradebookColumn>> = null;
    let publishResult: gradebookRepo.ColumnPublishSyncResult | null = null;

    if (publishChanged) {
      const atomic = await gradebookRepo.updateGradebookColumnWithPublishSync({
        columnId,
        patch,
        actorId: lecturer.id,
        actorName: lecturer.name,
      });
      if (!atomic) return res.status(404).json({ error: 'Gradebook column not found.' });
      updated = atomic.column;
      publishResult = atomic.publishResult;
    } else {
      updated = await gradebookRepo.updateGradebookColumn(columnId, patch);
      if (!updated) return res.status(404).json({ error: 'Gradebook column not found.' });
    }

    const releaseCount = publishResult?.affectedCount ?? 0;

    await Promise.all([
      auditRepo.appendAudit({
        category: 'grades',
        actorId: lecturer.id,
        actorName: lecturer.name,
        actorRole: 'dosen',
        courseId,
        action:
          publishChanged
            ? patch.published
              ? 'Published Gradebook Column'
              : 'Hidden Gradebook Column'
            : patch.locked !== undefined && patch.locked !== existing.locked
            ? patch.locked
              ? 'Locked Gradebook Column'
              : 'Unlocked Gradebook Column'
            : 'Updated Gradebook Column',
        target: updated.title,
        targetId: updated.id,
        details: `published=${updated.published}, locked=${updated.locked}, kind=${updated.kind ?? updated.sourceType}, component=${updated.componentCode ?? 'unassigned'}, includeInTotal=${updated.includeInTotal}.`,
      }),
      gradebookRepo.appendGradebookEvent({
        courseId,
        eventType:
          publishChanged
            ? patch.published
              ? 'column.published'
              : 'column.hidden'
            : 'column.updated',
        actorId: lecturer.id,
        actorName: lecturer.name,
        actorRole: 'dosen',
        summary:
          publishChanged
            ? `${patch.published ? 'Published' : 'Hidden'} column "${updated.title}".`
            : `Updated column "${updated.title}".`,
        metadata: { columnId: updated.id, published: updated.published, locked: updated.locked },
      }),
    ]);

    return res.json({
      column: updated,
      releaseCount,
      releasedCount: publishResult?.releasedCount ?? 0,
      skippedCount: publishResult?.skippedCount ?? 0,
      failedCount: publishResult?.failedCount ?? 0,
      skipped: publishResult?.skipped ?? [],
      results: publishResult?.results ?? [],
    });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/courses/:courseId/gradebook/columns/:columnId', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lecturer = req.authUser!;
    const courseId = String(req.params.courseId);
    const columnId = String(req.params.columnId);
    const check = await assertLecturerOwnsCourse(lecturer, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const existing = await gradebookRepo.findGradebookColumnById(columnId);
    if (!existing || existing.courseId !== courseId) {
      return res.status(404).json({ error: 'Gradebook column not found.' });
    }
    if (existing.sourceType !== 'manual') {
      return res.status(400).json({ error: 'Only manual gradebook columns can be deleted.' });
    }
    if (existing.locked) {
      return res.status(409).json({ error: 'Unlock this column before deleting it.' });
    }

    await gradebookRepo.deleteGradebookColumn(columnId);
    await auditRepo.appendAudit({
      category: 'grades',
      actorId: lecturer.id,
      actorName: lecturer.name,
      actorRole: 'dosen',
      courseId,
      action: 'Deleted Manual Gradebook Column',
      target: existing.title,
      targetId: existing.id,
      details: `Removed manual gradebook column "${existing.title}".`,
    });

    return res.json({ deleted: true, columnId });
  } catch (err) {
    next(err);
  }
});

app.put('/api/courses/:courseId/gradebook/columns/:columnId/entries/:studentId', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lecturer = req.authUser!;
    const courseId = String(req.params.courseId);
    const columnId = String(req.params.columnId);
    const studentId = String(req.params.studentId);
    const check = await assertLecturerOwnsCourse(lecturer, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const column = await gradebookRepo.findGradebookColumnById(columnId);
    if (!column || column.courseId !== courseId) {
      return res.status(404).json({ error: 'Gradebook column not found.' });
    }
    if (column.locked) {
      return res.status(409).json({ error: 'This column is locked. Unlock it before editing scores.' });
    }

    const enrolledStudents = await enrollmentsRepo.listStudentsForCourses([courseId]);
    if (!enrolledStudents.some((s) => s.id === studentId)) {
      return res.status(404).json({ error: 'Student is not enrolled in this course.' });
    }
    const bookStudentIds = await classGradebooksRepo.listBookStudentIds(getDb(), courseId, column.sectionId ?? null);
    if (!bookStudentIds.includes(studentId)) {
      return res.status(409).json({ error: 'This student is in another class. Reload the page and try again.' });
    }

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const body = req.body as Record<string, unknown>;

    const status = typeof body.status === 'string' ? body.status.trim() : 'normal';
    if (!VALID_GB_ENTRY_STATUSES.includes(status as GradebookEntryStatus)) {
      return res.status(400).json({ error: 'status must be normal, missing, or excused.' });
    }
    const typedStatus = status as GradebookEntryStatus;

    let score: number | null = null;
    if (typedStatus !== 'excused' && body.score !== undefined && body.score !== null && body.score !== '') {
      if (typeof body.score !== 'number' || !Number.isFinite(body.score)) {
        return res.status(400).json({ error: 'score must be a finite number or null.' });
      }
      const maxAllowed = column.maxPoints * 1.5;
      if (body.score < 0 || body.score > maxAllowed) {
        return res.status(400).json({
          error: `score must be between 0 and ${maxAllowed}.`,
        });
      }
      score = Math.round(body.score * 100) / 100;
    }

    let note: string | null | undefined = undefined;
    if (body.note !== undefined) {
      if (body.note === null || body.note === '') {
        note = null;
      } else {
        const noteCheck = validateStringField(body.note, 'note', { required: false, maxLen: 500 });
        if (!noteCheck.ok) return res.status(400).json({ error: noteCheck.error });
        note = noteCheck.value ?? null;
      }
    }

    const entry = await gradebookRepo.upsertGradebookEntry({
      courseId,
      columnId,
      studentId,
      score,
      status: typedStatus,
      note,
      updatedById: lecturer.id,
      updatedByName: lecturer.name,
    });

    const studentMatch = enrolledStudents.find((s) => s.id === studentId);
    await gradebookRepo.appendGradebookEvent({
      courseId,
      eventType: 'entry.updated',
      actorId: lecturer.id,
      actorName: lecturer.name,
      actorRole: 'dosen',
      summary: `Updated "${column.title}" for ${studentMatch?.name ?? 'student'} (${entry.status}, score: ${entry.score ?? '—'}).`,
      metadata: { columnId, studentId, status: entry.status, score: entry.score },
    });

    if (column.published) {
      await auditRepo.appendAudit({
        category: 'grades',
        actorId: lecturer.id,
        actorName: lecturer.name,
        actorRole: 'dosen',
        courseId,
        action: 'Updated Published Gradebook Entry',
        target: `${column.title} (${studentId})`,
        targetId: entry.id,
        details: `status=${entry.status}, score=${entry.score ?? 'null'}${entry.note ? `, note="${entry.note}"` : ''}.`,
      });
    }

    return res.json({ entry });
  } catch (err) {
    next(err);
  }
});

app.post('/api/courses/:courseId/gradebook/columns/:columnId/bulk', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lecturer = req.authUser!;
    const courseId = String(req.params.courseId);
    const columnId = String(req.params.columnId);
    const check = await assertLecturerOwnsCourse(lecturer, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const column = await gradebookRepo.findGradebookColumnById(columnId);
    if (!column || column.courseId !== courseId) {
      return res.status(404).json({ error: 'Gradebook column not found.' });
    }
    if (column.locked) {
      return res.status(409).json({ error: 'This column is locked. Unlock it before running bulk actions.' });
    }

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const action = typeof req.body.action === 'string' ? req.body.action.trim() : '';
    if (!VALID_GB_BULK_ACTIONS.includes(action as GradebookBulkAction)) {
      return res.status(400).json({ error: 'Invalid bulk action.' });
    }

    const built = await buildAuthoritativeCourseGradebook(courseId, column.sectionId ?? null);
    if (!built) return res.status(404).json({ error: 'Course not found.' });

    const studentIds = built.ledger.rows.map((r) => r.student.id);
    const existingScoredStudentIds = new Set<string>();
    for (const row of built.ledger.rows) {
      const cell = row.cellsByColumnId[column.id];
      if (cell && cell.sourceScore !== null) {
        existingScoredStudentIds.add(row.student.id);
      }
    }

    const result = await gradebookRepo.applyBulkColumnAction({
      courseId,
      columnId,
      action: action as GradebookBulkAction,
      studentIds,
      existingScoredStudentIds,
      actorId: lecturer.id,
      actorName: lecturer.name,
    });

    await Promise.all([
      auditRepo.appendAudit({
        category: 'grades',
        actorId: lecturer.id,
        actorName: lecturer.name,
        actorRole: 'dosen',
        courseId,
        action: 'Applied Bulk Gradebook Action',
        target: column.title,
        targetId: column.id,
        details: `action=${action}, affectedStudents=${result.affectedCount}.`,
      }),
      gradebookRepo.appendGradebookEvent({
        courseId,
        eventType: 'entry.bulk_updated',
        actorId: lecturer.id,
        actorName: lecturer.name,
        actorRole: 'dosen',
        summary: `Applied bulk action "${action}" on "${column.title}" (${result.affectedCount} student(s)).`,
        metadata: { columnId, action, affectedCount: result.affectedCount },
      }),
    ]);

    return res.json(result);
  } catch (err) {
    next(err);
  }
});

app.post('/api/courses/:courseId/gradebook/sync-rps', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lecturer = req.authUser!;
    const courseId = String(req.params.courseId);
    const check = await assertLecturerOwnsCourse(lecturer, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const book = await resolveGradebookClass(courseId, isPlainObject(req.body) ? req.body.sectionId : undefined);
    if (!book.ok) return res.status(book.status).json({ error: book.error });
    // Following the RPS again means dropping the class's own weights.
    if (book.sectionId) await classGradebooksRepo.clearClassWeights(courseId, book.sectionId);

    const built = await buildAuthoritativeCourseGradebook(courseId, book.sectionId);
    if (!built) return res.status(404).json({ error: 'Course not found.' });

    const weightedComponents = (built.course.assessmentComponents ?? []).filter(
      (c) => typeof c.weight === 'number' && c.weight > 0
    );
    const validCodes = new Set(weightedComponents.map((c) => c.code));

    const syncedColumns = [];
    for (const col of built.ledger.columns) {
      const needsRemap = !col.componentCode || !validCodes.has(col.componentCode);
      const inferred = needsRemap
        ? inferRpsComponentCode(weightedComponents, col.sourceType, col.title)
        : col.componentCode;

      if (col.persistedId) {
        if (inferred !== col.componentCode) {
          const updated = await gradebookRepo.updateGradebookColumn(col.persistedId, {
            componentCode: inferred,
          });
          if (updated) syncedColumns.push(updated);
        }
      } else if (inferred) {
        const created = await gradebookRepo.createOrUpsertGradebookColumn({
          courseId,
          sectionId: book.sectionId,
          sourceType: col.sourceType,
          sourceId: col.sourceId,
          title: col.title,
          componentCode: inferred,
          maxPoints: col.maxPoints,
          sortOrder: col.sortOrder,
          published: col.published,
          locked: col.locked,
          includeInTotal: col.includeInTotal,
          dueDate: col.dueDate,
        });
        syncedColumns.push(created);
      }
    }

    const columns = await gradebookRepo.listGradebookColumnsForCourses([courseId]);
    await auditRepo.appendAudit({
      category: 'grades',
      actorId: lecturer.id,
      actorName: lecturer.name,
      actorRole: 'dosen',
      courseId,
      action: 'Synced Gradebook with RPS Weights',
      target: built.course.code,
      targetId: courseId,
      details: `Synchronized ${syncedColumns.length} gradebook column mapping(s) with RPS assessment components.`,
    });

    return res.json({ columns, syncedCount: syncedColumns.length });
  } catch (err) {
    next(err);
  }
});

// After a class change: brings manual scores (UTS, UAS) that stayed in the old class along.
app.post('/api/courses/:courseId/gradebook/move-class-scores', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lecturer = req.authUser!;
    const courseId = String(req.params.courseId);
    const check = await assertLecturerOwnsCourse(lecturer, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });
    const studentIds = isPlainObject(req.body) ? (req.body as { studentIds?: unknown }).studentIds : undefined;
    if (
      !Array.isArray(studentIds) ||
      studentIds.length === 0 ||
      studentIds.length > 200 ||
      studentIds.some((id) => typeof id !== 'string' || !id || id.length > 128)
    ) {
      return res.status(400).json({ error: 'studentIds must be an array of 1 to 200 student ids.' });
    }
    const result = await classGradebooksRepo.moveHeldScores(courseId, studentIds as string[]);
    await auditRepo.appendAudit({
      category: 'grades',
      actorId: lecturer.id,
      actorName: lecturer.name,
      actorRole: 'dosen',
      courseId,
      action: 'Moved Scores To New Class',
      target: courseId,
      targetId: courseId,
      details: `Moved ${result.moved} score(s) for ${studentIds.length} student(s) after a class change.`,
    });
    return res.json({ moved: result.moved, heldScores: result.held });
  } catch (err) {
    next(err);
  }
});

// Atomic component reorder, weight update, and automatic RPS assessmentComponents sync (enforces hard 100% cap)
app.put('/api/courses/:courseId/gradebook/components/sync', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lecturer = req.authUser!;
    const courseId = String(req.params.courseId);
    const check = await assertLecturerOwnsCourse(lecturer, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const body = req.body as Record<string, unknown>;
    if (!Array.isArray(body.assessmentComponents) || !Array.isArray(body.columns)) {
      return res.status(400).json({ error: 'columns and assessmentComponents arrays are required.' });
    }
    if (body.assessmentComponents.length > 60 || body.columns.length > 250) {
      return res.status(400).json({ error: 'Too many components or columns in sync payload.' });
    }
    const book = await resolveGradebookClass(courseId, body.sectionId);
    if (!book.ok) return res.status(book.status).json({ error: book.error });

    const validatedComponents: AssessmentComponent[] = [];
    const seenCodes = new Set<string>();
    let totalWeight = 0;

    for (const raw of body.assessmentComponents) {
      if (!isPlainObject(raw)) {
        return res.status(400).json({ error: 'Invalid assessment component entry.' });
      }
      const rec = raw as Record<string, unknown>;
      const code = typeof rec.code === 'string' ? rec.code.trim().slice(0, 60) : '';
      const title = typeof rec.title === 'string' ? rec.title.trim().slice(0, 160) : '';
      const weight = typeof rec.weight === 'number' && Number.isFinite(rec.weight)
        ? Math.round(rec.weight * 10) / 10
        : NaN;
      if (!code || !title || !Number.isFinite(weight) || weight < 0 || weight > 100) {
        return res.status(400).json({ error: 'Each assessment component must have a valid code, title, and weight (0–100).' });
      }
      if (seenCodes.has(code)) {
        return res.status(400).json({ error: `Duplicate assessment component code: ${code}.` });
      }
      seenCodes.add(code);
      totalWeight = Math.round((totalWeight + weight) * 10) / 10;

      const kind: AssessmentComponent['kind'] =
        rec.kind === 'task' ? 'task' : 'component';
      const comp: AssessmentComponent = { code, title, weight, kind };
      if (typeof rec.componentType === 'string' && rec.componentType.trim()) {
        comp.componentType = rec.componentType.trim().slice(0, 80);
      }
      if (typeof rec.bonusMax === 'number' && Number.isFinite(rec.bonusMax) && rec.bonusMax >= 0) {
        comp.bonusMax = Math.round(rec.bonusMax * 10) / 10;
      }
      if (Array.isArray(rec.subCpmkCodes)) {
        const cleanedCodes = rec.subCpmkCodes
          .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
          .map((c) => c.trim().slice(0, 40))
          .slice(0, 20);
        if (cleanedCodes.length > 0) comp.subCpmkCodes = cleanedCodes;
      }
      if (isPlainObject(rec.details)) {
        comp.details = rec.details as AssessmentComponent['details'];
      }
      validatedComponents.push(comp);
    }

    if (totalWeight > 100.001) {
      return res.status(400).json({
        error: `Total bobot komponen utama (${totalWeight}%) tidak boleh melebihi 100%.`,
      });
    }

    const parsedColumns: gradebookRepo.SyncGradebookColumnInput[] = [];
    for (const raw of body.columns) {
      if (!isPlainObject(raw)) {
        return res.status(400).json({ error: 'Invalid column entry.' });
      }
      const rec = raw as Record<string, unknown>;
      const persistedId = typeof rec.persistedId === 'string' && rec.persistedId.trim()
        ? rec.persistedId.trim()
        : null;

      const sourceType = typeof rec.sourceType === 'string' ? rec.sourceType.trim() : 'manual';
      if (!VALID_GB_SOURCE_TYPES.includes(sourceType as GradebookColumnSourceType)) {
        return res.status(400).json({ error: 'Invalid sourceType.' });
      }
      const typedSource = sourceType as GradebookColumnSourceType;
      const sourceId =
        typedSource === 'attendance'
          ? ATTENDANCE_SOURCE_ID
          : typedSource === 'manual'
          ? null
          : typeof rec.sourceId === 'string' && rec.sourceId.trim()
          ? rec.sourceId.trim().slice(0, 120)
          : null;

      const title = typeof rec.title === 'string' ? rec.title.trim().slice(0, 160) : '';
      if (!title) {
        return res.status(400).json({ error: 'Column title is required.' });
      }

      const rawKind = typeof rec.kind === 'string' ? rec.kind.trim() : 'manual';
      if (!VALID_GB_COLUMN_KINDS.includes(rawKind as GradebookColumnKind)) {
        return res.status(400).json({ error: 'Invalid gradebook column kind.' });
      }

      const maxPoints =
        typeof rec.maxPoints === 'number' && Number.isFinite(rec.maxPoints) && rec.maxPoints > 0 && rec.maxPoints <= 10_000
          ? Math.round(rec.maxPoints * 100) / 100
          : NaN;
      if (!Number.isFinite(maxPoints)) {
        return res.status(400).json({ error: 'maxPoints must be a positive number up to 10000.' });
      }

      let weight: number | null = null;
      if (rec.weight !== undefined && rec.weight !== null && rec.weight !== '') {
        if (typeof rec.weight !== 'number' || !Number.isFinite(rec.weight) || rec.weight < 0 || rec.weight > 100) {
          return res.status(400).json({ error: 'weight must be between 0 and 100 or null.' });
        }
        weight = Math.round(rec.weight * 100) / 100;
      }

      let bonusMax: number | undefined = undefined;
      if (rec.bonusMax !== undefined && rec.bonusMax !== null && rec.bonusMax !== '') {
        if (typeof rec.bonusMax !== 'number' || !Number.isFinite(rec.bonusMax) || rec.bonusMax < 0 || rec.bonusMax > 1000) {
          return res.status(400).json({ error: 'bonusMax must be between 0 and 1000.' });
        }
        bonusMax = Math.round(rec.bonusMax * 100) / 100;
      }

      if (typeof rec.sortOrder !== 'number' || !Number.isInteger(rec.sortOrder)) {
        return res.status(400).json({ error: 'sortOrder must be an integer.' });
      }

      const componentCode =
        typeof rec.componentCode === 'string' && rec.componentCode.trim()
          ? rec.componentCode.trim().slice(0, 60)
          : null;

      parsedColumns.push({
        persistedId,
        sourceType: typedSource,
        sourceId,
        title,
        kind: rawKind as GradebookColumnKind,
        componentCode,
        weight,
        maxPoints,
        bonusMax,
        sortOrder: rec.sortOrder,
        published: typeof rec.published === 'boolean' ? rec.published : undefined,
        locked: typeof rec.locked === 'boolean' ? rec.locked : undefined,
        includeInTotal: typeof rec.includeInTotal === 'boolean' ? rec.includeInTotal : undefined,
        dueDate:
          rec.dueDate === null
            ? null
            : typeof rec.dueDate === 'string' && isValidIsoDate(rec.dueDate.trim())
            ? rec.dueDate.trim()
            : undefined,
      });
    }

    const syncResult = await gradebookRepo.syncGradebookComponentsAndRps({
      courseId,
      sectionId: book.sectionId,
      columns: parsedColumns,
      assessmentComponents: validatedComponents,
      totalWeightPct: totalWeight,
      actor: { id: lecturer.id, name: lecturer.name, role: 'dosen' },
    });
    if (!syncResult.ok) {
      return res.status(syncResult.status).json({ error: syncResult.error });
    }

    return res.json({
      columns: syncResult.columns,
      assessmentComponents: syncResult.assessmentComponents,
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/courses/:courseId/gradebook/export', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lecturer = req.authUser!;
    const courseId = String(req.params.courseId);
    const check = await assertLecturerOwnsCourse(lecturer, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const scopeParam = String(req.query.scope ?? 'summary').trim().toLowerCase();
    const scope: GradebookCsvScope = scopeParam === 'detailed' ? 'detailed' : 'summary';
    const delimiterParam = String(req.query.delimiter ?? 'comma').trim().toLowerCase();
    const delimiter: ',' | ';' = delimiterParam === 'semicolon' ? ';' : ',';

    const book = await resolveGradebookClass(courseId, req.query.section);
    if (!book.ok) return res.status(book.status).json({ error: book.error });

    const built = await buildAuthoritativeCourseGradebook(courseId, book.sectionId);
    if (!built) return res.status(404).json({ error: 'Course not found.' });

    const csv = formatGradebookCsv(built.ledger, {
      scope,
      delimiter,
      includeBom: true,
      section: book.sectionId ?? undefined,
    });
    const className = book.sectionId ? (await courseSectionsRepo.findSectionById(book.sectionId))?.name ?? '' : '';
    const safeCode = `${built.course.code} ${className}`.trim().replace(/[^a-zA-Z0-9_-]+/g, '-').toLowerCase();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="nilai-${safeCode}-${scope}.csv"`);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(csv);
  } catch (err) {
    next(err);
  }
});

// Gradebook Change Sets (staged approval + revert) & Event Log
app.get(
  '/api/courses/:courseId/gradebook/change-sets',
  requireAuth,
  requireRole('dosen', 'admin'),
  async (req: AuthedRequest, res, next) => {
    try {
      const courseId = String(req.params.courseId);
      const check = await assertCourseLecturerOrAdmin(req.authUser!, courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });
      const changeSets = await gradebookRepo.listGradebookChangeSets(courseId);
      return res.json({ changeSets });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/courses/:courseId/gradebook/change-sets',
  requireAuth,
  requireDosen,
  async (req: AuthedRequest, res, next) => {
    try {
      const lecturer = req.authUser!;
      const courseId = String(req.params.courseId);
      const check = await assertLecturerOwnsCourse(lecturer, courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });

      if (!isPlainObject(req.body)) {
        return res.status(400).json({ error: 'Request body must be a JSON object.' });
      }
      const body = req.body as Record<string, unknown>;
      const titleCheck = validateStringField(body.title, 'title', {
        required: true,
        minLen: 1,
        maxLen: 160,
      });
      if (!titleCheck.ok) return res.status(400).json({ error: titleCheck.error });

      const reasonCheck = validateStringField(body.reason ?? '', 'reason', {
        required: false,
        maxLen: 500,
      });
      if (!reasonCheck.ok) return res.status(400).json({ error: reasonCheck.error });

      if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 500) {
        return res.status(400).json({ error: 'items must be a non-empty array (max 500 changes).' });
      }

      const [courseCols, enrolledStudents] = await Promise.all([
        gradebookRepo.listGradebookColumnsForCourses([courseId]),
        enrollmentsRepo.listStudentsForCourses([courseId]),
      ]);
      const colMap = new Map(courseCols.map((c) => [c.id, c]));
      const studentMap = new Map(enrolledStudents.map((s) => [s.id, s]));
      const studentsByBook = new Map<string | null, Set<string>>();
      for (const sectionId of new Set(courseCols.map((c) => c.sectionId ?? null))) {
        studentsByBook.set(
          sectionId,
          new Set(await classGradebooksRepo.listBookStudentIds(getDb(), courseId, sectionId))
        );
      }

      const validatedItems: Array<{
        columnId: string;
        columnTitle: string;
        studentId: string;
        studentName: string;
        score: number | null;
        status: GradebookEntryStatus;
        note: string | null;
      }> = [];

      for (const raw of body.items) {
        if (!isPlainObject(raw)) {
          return res.status(400).json({ error: 'Each change set item must be an object.' });
        }
        const columnId = typeof raw.columnId === 'string' ? raw.columnId.trim() : '';
        const studentId = typeof raw.studentId === 'string' ? raw.studentId.trim() : '';
        const col = colMap.get(columnId);
        if (!col) {
          return res.status(404).json({ error: `Gradebook column ${columnId} not found in this course.` });
        }
        if (col.locked) {
          return res.status(409).json({ error: `Column "${col.title}" is locked.` });
        }
        const student = studentMap.get(studentId);
        if (!student) {
          return res.status(404).json({ error: 'One or more students are not enrolled in this course.' });
        }
        if (!studentsByBook.get(col.sectionId ?? null)?.has(studentId)) {
          return res.status(409).json({ error: `A student is not in the class of "${col.title}".` });
        }
        const status = typeof raw.status === 'string' ? raw.status.trim() : 'normal';
        if (!VALID_GB_ENTRY_STATUSES.includes(status as GradebookEntryStatus)) {
          return res.status(400).json({ error: 'Item status must be normal, missing, or excused.' });
        }
        const typedStatus = status as GradebookEntryStatus;
        let score: number | null = null;
        if (typedStatus !== 'excused' && raw.score !== undefined && raw.score !== null && raw.score !== '') {
          if (typeof raw.score !== 'number' || !Number.isFinite(raw.score)) {
            return res.status(400).json({ error: 'Item score must be a finite number or null.' });
          }
          const maxAllowed = col.maxPoints * 2;
          if (raw.score < 0 || raw.score > maxAllowed) {
            return res.status(400).json({ error: `Score for "${col.title}" must be between 0 and ${maxAllowed}.` });
          }
          score = Math.round(raw.score * 100) / 100;
        }
        let note: string | null = null;
        if (raw.note !== undefined && raw.note !== null && raw.note !== '') {
          const noteCheck = validateStringField(raw.note, 'note', { required: false, maxLen: 500 });
          if (!noteCheck.ok) return res.status(400).json({ error: noteCheck.error });
          note = noteCheck.value ?? null;
        }
        validatedItems.push({
          columnId: col.id,
          columnTitle: col.title,
          studentId: student.id,
          studentName: student.name,
          score,
          status: typedStatus,
          note,
        });
      }

      const submitForApproval = body.submitForApproval !== false;
      const changeSet = await gradebookRepo.createGradebookChangeSet({
        courseId,
        title: titleCheck.value!,
        reason: reasonCheck.value ?? '',
        submitForApproval,
        items: validatedItems,
        actorId: lecturer.id,
        actorName: lecturer.name,
        actorRole: lecturer.role,
      });

      await auditRepo.appendAudit({
        category: 'grades',
        actorId: lecturer.id,
        actorName: lecturer.name,
        actorRole: lecturer.role,
        courseId,
        action: 'Created Gradebook Change Set',
        target: changeSet.title,
        targetId: changeSet.id,
        details: `status=${changeSet.status}, itemCount=${changeSet.items.length}.`,
      });

      return res.status(201).json({ changeSet });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/courses/:courseId/gradebook/change-sets/:changeSetId/submit',
  requireAuth,
  requireDosen,
  async (req: AuthedRequest, res, next) => {
    try {
      const lecturer = req.authUser!;
      const courseId = String(req.params.courseId);
      const changeSetId = String(req.params.changeSetId);
      const check = await assertLecturerOwnsCourse(lecturer, courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });

      const result = await gradebookRepo.submitGradebookChangeSet({
        courseId,
        changeSetId,
        actorId: lecturer.id,
        actorName: lecturer.name,
        actorRole: lecturer.role,
      });
      if (!result.ok) return res.status(result.status).json({ error: result.error });
      return res.json({ changeSet: result.changeSet });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/courses/:courseId/gradebook/change-sets/:changeSetId/approve',
  requireAuth,
  requireRole('dosen', 'admin'),
  async (req: AuthedRequest, res, next) => {
    try {
      const actor = req.authUser!;
      const courseId = String(req.params.courseId);
      const changeSetId = String(req.params.changeSetId);
      const check = await assertCourseLecturerOrAdmin(actor, courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });

      const result = await gradebookRepo.approveAndApplyGradebookChangeSet({
        courseId,
        changeSetId,
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
      });
      if (!result.ok) return res.status(result.status).json({ error: result.error });

      await auditRepo.appendAudit({
        category: 'grades',
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        courseId,
        action: 'Approved and Applied Gradebook Change Set',
        target: result.changeSet.title,
        targetId: result.changeSet.id,
        details: `Applied ${result.changeSet.items.length} staged grade change(s).`,
      });

      return res.json({ changeSet: result.changeSet, entries: result.entries });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/courses/:courseId/gradebook/change-sets/:changeSetId/reject',
  requireAuth,
  requireRole('dosen', 'admin'),
  async (req: AuthedRequest, res, next) => {
    try {
      const actor = req.authUser!;
      const courseId = String(req.params.courseId);
      const changeSetId = String(req.params.changeSetId);
      const check = await assertCourseLecturerOrAdmin(actor, courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });

      const reason =
        isPlainObject(req.body) && typeof req.body.reason === 'string'
          ? req.body.reason.trim().slice(0, 300)
          : undefined;

      const result = await gradebookRepo.rejectGradebookChangeSet({
        courseId,
        changeSetId,
        reason,
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
      });
      if (!result.ok) return res.status(result.status).json({ error: result.error });

      await auditRepo.appendAudit({
        category: 'grades',
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        courseId,
        action: 'Rejected Gradebook Change Set',
        target: result.changeSet.title,
        targetId: result.changeSet.id,
        details: `Rejected change set (${result.changeSet.items.length} item(s)).`,
      });

      return res.json({ changeSet: result.changeSet });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/courses/:courseId/gradebook/change-sets/:changeSetId/revert',
  requireAuth,
  requireRole('dosen', 'admin'),
  async (req: AuthedRequest, res, next) => {
    try {
      const actor = req.authUser!;
      const courseId = String(req.params.courseId);
      const changeSetId = String(req.params.changeSetId);
      const check = await assertCourseLecturerOrAdmin(actor, courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });

      const result = await gradebookRepo.revertGradebookChangeSet({
        courseId,
        changeSetId,
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
      });
      if (!result.ok) return res.status(result.status).json({ error: result.error });

      await auditRepo.appendAudit({
        category: 'grades',
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        courseId,
        action: 'Reverted Gradebook Change Set',
        target: result.changeSet.title,
        targetId: result.changeSet.id,
        details: `Reverted ${result.changeSet.items.length - result.skipped.length} grade change(s) to prior values.`,
      });

      return res.json({ changeSet: result.changeSet, entries: result.entries, skipped: result.skipped });
    } catch (err) {
      next(err);
    }
  }
);

app.get(
  '/api/courses/:courseId/gradebook/events',
  requireAuth,
  requireRole('dosen', 'admin'),
  async (req: AuthedRequest, res, next) => {
    try {
      const courseId = String(req.params.courseId);
      const check = await assertCourseLecturerOrAdmin(req.authUser!, courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });
      const rawLimit = Number(req.query.limit ?? 100);
      const limit = Number.isFinite(rawLimit) ? rawLimit : 100;
      const events = await gradebookRepo.listGradebookEvents(courseId, limit);
      return res.json({ events });
    } catch (err) {
      next(err);
    }
  }
);

app.post('/api/submissions/:submissionId/annotations', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lecturer = req.authUser!;
    const submissionId = String(req.params.submissionId);
    const existing = await submissionsRepo.findSubmissionById(submissionId);
    if (!existing) return res.status(404).json({ error: 'Submission not found.' });

    const check = await assertLecturerOwnsCourse(lecturer, existing.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }

    const { quote, comment, severity, fromAi } = req.body as {
      quote?: unknown;
      comment?: unknown;
      severity?: unknown;
      fromAi?: unknown;
    };
    if (fromAi !== undefined && typeof fromAi !== 'boolean') {
      return res.status(400).json({ error: 'fromAi must be a boolean.' });
    }
    const validated = validateAnnotationInput({
      quote,
      comment,
      severity,
      requireQuoteAndComment: true,
      textResponse: existing.textResponse,
      attachmentText: existing.attachmentText,
    });
    if (!validated.ok) {
      return res.status(400).json({ error: validated.error });
    }
    const submission = await submissionsRepo.addAnnotationToSubmission(submissionId, {
      quote: validated.quote!,
      comment: validated.comment!,
      severity: validated.severity,
      author: fromAi ? 'LARAS AI' : lecturer.name,
    });
    res.json({ submission });
  } catch (err) {
    next(err);
  }
});

// G2: Edit a lecturer inline annotation (quote, comment, severity)
app.patch('/api/submissions/:submissionId/annotations/:annotationId', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lecturer = req.authUser!;
    const submissionId = String(req.params.submissionId);
    const annotationId = String(req.params.annotationId);
    const existing = await submissionsRepo.findSubmissionById(submissionId);
    if (!existing) return res.status(404).json({ error: 'Submission not found.' });

    const check = await assertLecturerOwnsCourse(lecturer, existing.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }

    const { quote, comment, severity } = req.body as {
      quote?: unknown;
      comment?: unknown;
      severity?: unknown;
    };
    const validated = validateAnnotationInput({
      quote,
      comment,
      severity,
      requireQuoteAndComment: false,
      textResponse: existing.textResponse,
      attachmentText: existing.attachmentText,
    });
    if (!validated.ok) {
      return res.status(400).json({ error: validated.error });
    }
    const result = await submissionsRepo.updateAnnotationOnSubmission(submissionId, annotationId, {
      ...(validated.quote !== undefined ? { quote: validated.quote } : {}),
      ...(validated.comment !== undefined ? { comment: validated.comment } : {}),
      ...(validated.severity !== undefined ? { severity: validated.severity } : {}),
      author: lecturer.name,
    });
    if (result === 'not_found') return res.status(404).json({ error: 'Annotation not found.' });
    if (!result) return res.status(404).json({ error: 'Submission not found.' });
    res.json({ submission: result });
  } catch (err) {
    next(err);
  }
});

// Which AI comments the student may see. Without ids or feedback it covers every AI note of the hand-in.
app.post('/api/submissions/:submissionId/ai-comments-shown', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lecturer = req.authUser!;
    const submissionId = String(req.params.submissionId);
    const existing = await submissionsRepo.findSubmissionById(submissionId);
    if (!existing) return res.status(404).json({ error: 'Submission not found.' });
    const check = await assertLecturerOwnsCourse(lecturer, existing.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const { show, noteIds, findingIds, feedback } = (isPlainObject(req.body) ? req.body : {}) as Record<string, unknown>;
    const isIds = (v: unknown): v is string[] | undefined =>
      v === undefined || (Array.isArray(v) && v.length <= 500 && v.every((id) => typeof id === 'string'));
    if (typeof show !== 'boolean' || !isIds(noteIds) || !isIds(findingIds) || (feedback !== undefined && typeof feedback !== 'boolean')) {
      return res.status(400).json({ error: 'show must be a boolean; noteIds and findingIds must be lists of ids.' });
    }
    const submission = await submissionsRepo.setAiCommentsShown({
      submissionId, show, noteIds, findingIds, feedback, actor: { id: lecturer.id, name: lecturer.name },
    });
    if (!submission) return res.status(404).json({ error: 'Submission not found.' });
    res.json({ submission });
  } catch (err) {
    next(err);
  }
});

// G2: Delete a lecturer inline annotation
app.delete('/api/submissions/:submissionId/annotations/:annotationId', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lecturer = req.authUser!;
    const submissionId = String(req.params.submissionId);
    const annotationId = String(req.params.annotationId);
    const existing = await submissionsRepo.findSubmissionById(submissionId);
    if (!existing) return res.status(404).json({ error: 'Submission not found.' });

    const check = await assertLecturerOwnsCourse(lecturer, existing.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const result = await submissionsRepo.deleteAnnotationOnSubmission(submissionId, annotationId);
    if (result === 'not_found') return res.status(404).json({ error: 'Annotation not found.' });
    if (!result) return res.status(404).json({ error: 'Submission not found.' });
    res.json({ submission: result });
  } catch (err) {
    next(err);
  }
});

app.post('/api/submissions/:submissionId/ai-draft', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lecturer = req.authUser!;
    const submissionId = String(req.params.submissionId);
    const existing = await submissionsRepo.findSubmissionById(submissionId);
    if (!existing) return res.status(404).json({ error: 'Submission not found.' });

    const check = await assertLecturerOwnsCourse(lecturer, existing.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const { draft } = req.body as { draft?: unknown };
    if (!isPlainObject(draft)) {
      return res.status(400).json({ error: 'AI draft payload must be an object.' });
    }
    const asg = await assignmentsRepo.findAssignmentById(existing.assignmentId);
    if (!asg) return res.status(404).json({ error: 'Assignment not found.' });

    const capturedRevision = Array.isArray(existing.revisions) ? existing.revisions.length : 0;
    const existingElementAnswers =
      (existing.elementAnswers as Record<string, unknown> | null) ?? undefined;
    const capturedContentHash = computeSubmissionContentHash({
      textResponse: existing.textResponse,
      attachmentText: existing.attachmentText,
      attachmentName: existing.attachmentName,
      linkUrl: existing.linkUrl,
      elementAnswers: existingElementAnswers,
    });
    const capturedRubricHash = computeRubricHash(asg.rubric ?? []);

    const sanitized = validateAndSanitizeAiDraft({
      raw: draft,
      maxPoints: asg.points,
      rubric: asg.rubric ?? [],
      textResponse: existing.textResponse,
      attachmentText: existing.attachmentText,
      elementAnswers: existingElementAnswers,
      preserveStatuses: true,
      capturedRevision,
      contentHash: capturedContentHash,
      rubricHash: capturedRubricHash,
    });
    if (!sanitized.ok) {
      return res.status(400).json({ error: sanitized.error });
    }

    const saved = await submissionsRepo.setAiDraftOnSubmission(submissionId, sanitized.draft, {
      preserveDecisions: true,
      capturedRevision,
      capturedContentHash,
      capturedRubricHash,
    });
    if (!saved) return res.status(404).json({ error: 'Submission not found.' });
    res.json({ submission: saved.submission, stale: saved.stale });
  } catch (err) {
    next(err);
  }
});

// G2: Per-finding AI draft review (approve, edit, reject, bulk approve) without mutating grade/status
app.patch('/api/submissions/:submissionId/ai-draft/review', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lecturer = req.authUser!;
    const submissionId = String(req.params.submissionId);
    const existing = await submissionsRepo.findSubmissionById(submissionId);
    if (!existing) return res.status(404).json({ error: 'Submission not found.' });

    const check = await assertLecturerOwnsCourse(lecturer, existing.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }

    const { action, findingId, editedComment } = req.body as {
      action?: unknown;
      findingId?: unknown;
      editedComment?: unknown;
    };
    if (
      action !== 'approve' &&
      action !== 'edit' &&
      action !== 'reject' &&
      action !== 'approve_all'
    ) {
      return res.status(400).json({ error: 'Valid review action is required.' });
    }
    const findingIdCheck = validateStringField(findingId, 'findingId', {
      required: action !== 'approve_all',
      minLen: action !== 'approve_all' ? 1 : 0,
      maxLen: 100,
    });
    if (!findingIdCheck.ok) {
      return res.status(400).json({ error: findingIdCheck.error });
    }
    const editedCommentCheck = validateStringField(editedComment, 'editedComment', {
      required: action === 'edit',
      minLen: action === 'edit' ? 1 : 0,
      maxLen: 2000,
    });
    if (!editedCommentCheck.ok) {
      return res.status(400).json({ error: editedCommentCheck.error });
    }

    const result = await submissionsRepo.reviewAiDraftFindingOnSubmission({
      submissionId,
      action,
      findingId: findingIdCheck.value,
      editedComment: editedCommentCheck.value,
    });
    if (result === 'no_draft') {
      return res.status(404).json({ error: 'No AI draft exists for this submission.' });
    }
    if (result === 'finding_not_found') {
      return res.status(404).json({ error: 'AI finding not found.' });
    }
    if (!result) return res.status(404).json({ error: 'Submission not found.' });
    res.json({ submission: result });
  } catch (err) {
    next(err);
  }
});

app.post('/api/submissions/:submissionId/ai-missed-error', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lecturer = req.authUser!;
    const submissionId = String(req.params.submissionId);
    const existing = await submissionsRepo.findSubmissionById(submissionId);
    if (!existing) return res.status(404).json({ error: 'Submission not found.' });

    const check = await assertLecturerOwnsCourse(lecturer, existing.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }

    const { errorNote } = req.body as { errorNote?: unknown };
    const noteCheck = validateStringField(errorNote, 'errorNote', {
      required: true,
      minLen: 1,
      maxLen: 2000,
    });
    if (!noteCheck.ok) {
      return res.status(400).json({ error: noteCheck.error });
    }
    const result = await submissionsRepo.flagAiMissedErrorOnSubmission(
      submissionId,
      noteCheck.value!,
      { id: lecturer.id, name: lecturer.name, role: lecturer.role }
    );
    if (!result) return res.status(404).json({ error: 'Submission not found.' });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.post('/api/submissions/:submissionId/feedback-read', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role !== 'dosen' && user.role !== 'mahasiswa') {
      return res.status(403).json({ error: 'Admin access requires user impersonation.' });
    }
    const submissionId = String(req.params.submissionId);
    const existing = await submissionsRepo.findSubmissionById(submissionId);
    if (!existing) return res.status(404).json({ error: 'Submission not found.' });

    if (user.role === 'mahasiswa' && existing.studentId !== user.id) {
      return res.status(403).json({ error: 'You can only update your own submission.' });
    }
    if (user.role === 'dosen') {
      const check = await assertLecturerOwnsCourse(user, existing.courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });
    }

    const isStudent = user.role === 'mahasiswa';
    if (isStudent && !existing.released) {
      return res.status(409).json({ error: 'Grade and feedback have not been released yet.' });
    }

    const body = req.body ?? {};
    if (!isPlainObject(body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const { actedOn } = body as { actedOn?: unknown };
    if (actedOn !== undefined && typeof actedOn !== 'boolean') {
      return res.status(400).json({ error: 'actedOn must be a boolean.' });
    }
    const submission = await submissionsRepo.markSubmissionFeedbackRead(submissionId, actedOn, {
      maskForStudent: isStudent,
      requireReleased: isStudent,
    });
    res.json({ submission });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// 7. FILES & FOLDERS (SUPABASE PRIVATE STORAGE + SIGNED URLS)
// ==========================================

/**
 * Single lecturer permission gate for course file & folder management.
 * Today this delegates to course ownership (`assertLecturerOwnsCourse`),
 * keeping one pluggable seam for future co-lecturer roles.
 */
async function assertCanManageCourseFile(
  user: NonNullable<AuthedRequest['authUser']>,
  courseIdOrFile: string | { courseId: string }
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const courseId = typeof courseIdOrFile === 'string' ? courseIdOrFile : courseIdOrFile.courseId;
  return assertLecturerOwnsCourse(user, courseId);
}

async function validateFileVisibilityPayload(
  courseId: string,
  rawVisibility: unknown,
  rawSectionIds: unknown
): Promise<
  | { ok: true; visibility: CourseFileVisibility; visibleSectionIds: string[] }
  | { ok: false; status: number; error: string }
> {
  if (!isValidCourseFileVisibility(rawVisibility)) {
    return {
      ok: false,
      status: 400,
      error: "visibility must be one of 'all', 'sections', or 'lecturer_only'.",
    };
  }
  if (rawVisibility !== 'sections') {
    return { ok: true, visibility: rawVisibility, visibleSectionIds: [] };
  }
  if (!Array.isArray(rawSectionIds)) {
    return { ok: false, status: 400, error: 'sectionIds must be a non-empty array when visibility is sections.' };
  }
  const normalized = Array.from(
    new Set(
      rawSectionIds
        .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        .map((id) => id.trim())
    )
  );
  if (normalized.length === 0) {
    return { ok: false, status: 400, error: 'Select at least one class section.' };
  }
  const sectionsByCourse = await courseSectionsRepo.listSectionsForCourses([courseId]);
  const validSectionIds = new Set((sectionsByCourse[courseId] ?? []).map((s) => s.id));
  const invalid = normalized.filter((id) => !validSectionIds.has(id));
  if (invalid.length > 0) {
    return { ok: false, status: 400, error: 'One or more selected class sections do not belong to this course.' };
  }
  return { ok: true, visibility: 'sections', visibleSectionIds: normalized };
}

/** A folder reference from a request must name a folder of that same course. Empty means the course root. */
async function resolveCourseFolderId(
  courseId: string,
  raw: unknown
): Promise<{ ok: true; folderId: string | null } | { ok: false; status: number; error: string }> {
  if (raw === undefined || raw === null || raw === '') return { ok: true, folderId: null };
  const folder = typeof raw === 'string' ? await filesRepo.findFolderById(raw) : null;
  if (!folder || folder.courseId !== courseId) {
    return { ok: false, status: 404, error: 'Folder not found in this course.' };
  }
  return { ok: true, folderId: folder.id };
}

app.post('/api/courses/:courseId/folders', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertCanManageCourseFile(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const { parentId, name } = req.body as { parentId?: string | null; name?: string };
    const parent = await resolveCourseFolderId(courseId, parentId);
    if (!parent.ok) return res.status(parent.status).json({ error: parent.error });
    const folder = await filesRepo.createFolderRecord({
      courseId,
      parentId: parent.folderId,
      name: name || 'Untitled Folder',
    });
    res.status(201).json({ folder });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/folders/:folderId', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const folderId = String(req.params.folderId);
    const existing = await filesRepo.findFolderById(folderId);
    if (!existing) return res.status(404).json({ error: 'Folder not found.' });

    const check = await assertCanManageCourseFile(req.authUser!, existing.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const { name } = req.body as { name?: string };
    if (!name?.trim()) return res.status(400).json({ error: 'Folder name is required.' });
    const folder = await filesRepo.renameFolderRecord(folderId, name);
    res.json({ folder });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/folders/:folderId', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const folderId = String(req.params.folderId);
    const existing = await filesRepo.findFolderById(folderId);
    if (!existing) return res.status(404).json({ error: 'Folder not found.' });

    const check = await assertCanManageCourseFile(req.authUser!, existing.courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    await filesRepo.deleteFolderRecord(folderId);
    res.json({ ok: true, folderId });
  } catch (err) {
    next(err);
  }
});

app.post('/api/courses/:courseId/files', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertCanManageCourseFile(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const {
      name,
      kind,
      size,
      extractedText,
      folderId,
      mimeType,
      contentBase64,
      visibility: rawVisibility,
      visibleSectionIds: rawVisibleSectionIds,
      sectionIds: rawSectionIds,
      autoFolder,
    } = req.body as {
      autoFolder?: unknown;
      name?: string;
      kind?: CourseFileKind;
      size?: string;
      extractedText?: string;
      folderId?: string | null;
      mimeType?: string;
      contentBase64?: string;
      visibility?: unknown;
      visibleSectionIds?: unknown;
      sectionIds?: unknown;
    };
    if (!name?.trim()) return res.status(400).json({ error: 'File name is required.' });
    if (kind !== undefined && !['pdf', 'doc', 'slides', 'dataset', 'image', 'audio'].includes(kind as string)) {
      return res.status(400).json({ error: 'Invalid file kind.' });
    }

    // New uploads default to Lecturer only (draft) unless an explicit visibility is provided.
    const requestedVisibility = rawVisibility === undefined ? 'lecturer_only' : rawVisibility;
    const requestedSectionIds = rawVisibleSectionIds ?? rawSectionIds ?? [];
    const visCheck = await validateFileVisibilityPayload(courseId, requestedVisibility, requestedSectionIds);
    if (!visCheck.ok) return res.status(visCheck.status).json({ error: visCheck.error });

    const folderCheck = await resolveCourseFolderId(courseId, folderId);
    if (!folderCheck.ok) return res.status(folderCheck.status).json({ error: folderCheck.error });

    const fileId = `fil-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const safeMime = (mimeType || 'text/plain').trim().toLowerCase().slice(0, 100);
    const buffer = contentBase64
      ? Buffer.from(contentBase64, 'base64')
      : Buffer.from(extractedText || name, 'utf8');

    if (buffer.byteLength > 10 * 1024 * 1024) {
      return res.status(400).json({ error: 'Uploaded file exceeds the 10 MB limit.' });
    }

    const uploaded = await uploadPrivateFileObject({
      courseId,
      fileId,
      fileName: name.trim(),
      buffer,
      mimeType: safeMime,
    });

    // A new upload in the course root goes to the folder it clearly belongs in, unless the lecturer switched that off.
    const placed =
      autoFolder === true && folderCheck.folderId === null
        ? await fileTidyRepo.placeNewUpload(courseId, name.trim(), buffer)
        : null;

    const computedSize =
      size ||
      (uploaded.sizeBytes < 1024
        ? `${uploaded.sizeBytes} B`
        : uploaded.sizeBytes < 1024 * 1024
        ? `${(uploaded.sizeBytes / 1024).toFixed(1)} KB`
        : `${(uploaded.sizeBytes / (1024 * 1024)).toFixed(1)} MB`);

    const file = await filesRepo.createFileRecord({
      id: fileId,
      courseId,
      folderId: placed?.folderId ?? folderCheck.folderId,
      name: placed?.name ?? name.trim(),
      kind: kind || 'doc',
      size: computedSize,
      sizeBytes: uploaded.sizeBytes,
      mimeType: uploaded.mimeType,
      storagePath: uploaded.storagePath,
      checksumSha256: uploaded.checksumSha256,
      extractedText: extractedText ?? '',
      uploadedById: req.authUser!.id,
      uploadedByName: req.authUser!.name,
      visibility: visCheck.visibility,
      visibleSectionIds: visCheck.visibleSectionIds,
    });

    await auditRepo.appendAudit({
      category: 'support',
      actorId: req.authUser!.id,
      actorName: req.authUser!.name,
      actorRole: req.authUser!.role,
      courseId,
      action: 'file_upload',
      target: file.name,
      targetId: file.id,
      details: `Uploaded file ${file.name} (visibility=${file.visibility}${
        file.visibility === 'sections' ? `, sections=[${file.visibleSectionIds.join(',')}]` : ''
      }).`,
    });

    res.status(201).json({
      file,
      ...(placed ? { folderPath: placed.path, folders: await filesRepo.listFoldersForCourses([courseId]) } : {}),
    });
  } catch (err) {
    next(err);
  }
});

// Tidy files: show the plan, apply exactly that plan, take it back.
app.get('/api/courses/:courseId/files/tidy', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertCanManageCourseFile(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });
    const [plan, undo] = await Promise.all([
      fileTidyRepo.buildTidyPlan(courseId),
      fileTidyRepo.findTidyUndo(courseId, req.authUser!.id),
    ]);
    res.json({ ...plan, undo });
  } catch (err) {
    if (err instanceof fileTidyRepo.TidyError) return res.status(409).json({ error: err.message });
    next(err);
  }
});

app.post('/api/courses/:courseId/files/tidy', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertCanManageCourseFile(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });
    const token = isPlainObject(req.body) ? (req.body as { token?: unknown }).token : undefined;
    if (typeof token !== 'string') return res.status(400).json({ error: 'Look at the plan first.' });
    const result = await fileTidyRepo.applyTidyPlan({ courseId, actorId: req.authUser!.id, token });
    if (!result) return res.status(409).json({ error: 'The files changed since you opened the plan. Look at it again.' });
    await auditRepo.appendAudit({
      category: 'support',
      actorId: req.authUser!.id,
      actorName: req.authUser!.name,
      actorRole: req.authUser!.role,
      courseId,
      action: 'files_tidy',
      target: `${result.moved} files`,
      targetId: courseId,
      details: `Tidied ${result.moved} file(s) into folders, ${result.folders} new; ${result.trashed} exact copies moved to the trash.`,
    });
    res.json(result);
  } catch (err) {
    if (err instanceof fileTidyRepo.TidyError) return res.status(409).json({ error: err.message });
    next(err);
  }
});

app.post('/api/courses/:courseId/files/tidy/undo', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertCanManageCourseFile(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });
    const undoId = isPlainObject(req.body) ? (req.body as { undoId?: unknown }).undoId : undefined;
    if (typeof undoId !== 'string') return res.status(400).json({ error: 'This can no longer be undone.' });
    const result = await fileTidyRepo.undoTidy({ courseId, actorId: req.authUser!.id, undoId });
    await auditRepo.appendAudit({
      category: 'support',
      actorId: req.authUser!.id,
      actorName: req.authUser!.name,
      actorRole: req.authUser!.role,
      courseId,
      action: 'files_tidy_undo',
      target: `${result.restored} files`,
      targetId: courseId,
      details: `Put ${result.restored} file(s) back; ${result.kept} changed since then stayed where they are.`,
    });
    res.json(result);
  } catch (err) {
    if (err instanceof fileTidyRepo.TidyError) return res.status(409).json({ error: err.message });
    next(err);
  }
});

app.patch('/api/files/:fileId', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const fileId = String(req.params.fileId);
    const existing = await filesRepo.findFileById(fileId);
    if (!existing) return res.status(404).json({ error: 'File not found.' });

    const check = await assertCanManageCourseFile(req.authUser!, existing);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const body = req.body as {
      action?:
        | 'rename'
        | 'move'
        | 'toggle_star'
        | 'toggle_tag'
        | 'trash'
        | 'restore'
        | 'toggle_ai_context'
        | 'set_ai_suggestions'
        | 'snapshot_version'
        | 'restore_version'
        | 'set_visibility';
      name?: string;
      folderId?: string | null;
      courseId?: string;
      tag?: FileTagColor;
      aiSuggestions?: string;
      label?: string;
      newText?: string;
      versionId?: string;
      visibility?: unknown;
      sectionIds?: unknown;
      visibleSectionIds?: unknown;
    };

    let patch: Parameters<typeof filesRepo.updateFileRecord>[1] = {};
    let visibilityAuditDetails: string | null = null;

    switch (body.action) {
      case 'rename':
        if (!body.name?.trim()) return res.status(400).json({ error: 'New file name required.' });
        patch = { name: body.name.trim() };
        break;
      case 'move': {
        const movingAcrossCourses = Boolean(body.courseId && body.courseId !== existing.courseId);
        if (movingAcrossCourses) {
          const targetCheck = await assertCanManageCourseFile(req.authUser!, body.courseId!);
          if (!targetCheck.ok) return res.status(targetCheck.status).json({ error: targetCheck.error });
        }
        const targetFolder = await resolveCourseFolderId(body.courseId || existing.courseId, body.folderId);
        if (!targetFolder.ok) return res.status(targetFolder.status).json({ error: targetFolder.error });
        patch = {
          folderId: targetFolder.folderId,
          courseId: body.courseId || existing.courseId,
        };
        // Reset section-restricted visibility to Lecturer only (safest) when moving to another course
        if (movingAcrossCourses && existing.visibility === 'sections') {
          patch.visibility = 'lecturer_only';
          patch.visibleSectionIds = [];
          visibilityAuditDetails = `Moved file across courses (${existing.courseId} -> ${body.courseId}); reset visibility from sections [${existing.visibleSectionIds.join(',')}] to lecturer_only.`;
        }
        break;
      }
      case 'set_visibility': {
        const visCheck = await validateFileVisibilityPayload(
          existing.courseId,
          body.visibility,
          body.sectionIds ?? body.visibleSectionIds ?? []
        );
        if (!visCheck.ok) return res.status(visCheck.status).json({ error: visCheck.error });
        patch = {
          visibility: visCheck.visibility,
          visibleSectionIds: visCheck.visibleSectionIds,
        };
        visibilityAuditDetails = `Visibility changed from ${existing.visibility}${
          existing.visibility === 'sections' ? ` [${existing.visibleSectionIds.join(',')}]` : ''
        } to ${visCheck.visibility}${
          visCheck.visibility === 'sections' ? ` [${visCheck.visibleSectionIds.join(',')}]` : ''
        }.`;
        break;
      }
      case 'toggle_star':
        patch = { starred: !existing.starred };
        break;
      case 'toggle_tag': {
        if (!body.tag) return res.status(400).json({ error: 'Tag color is required.' });
        const cur = existing.tags ?? [];
        patch = {
          tags: cur.includes(body.tag) ? cur.filter((t) => t !== body.tag) : [...cur, body.tag],
        };
        break;
      }
      case 'trash':
        patch = { trashed: true, deletedAt: new Date() };
        break;
      case 'restore':
        patch = { trashed: false, deletedAt: null };
        break;
      case 'toggle_ai_context':
        patch = { attachedToAI: !existing.attachedToAI };
        break;
      case 'set_ai_suggestions':
        patch = { aiSuggestions: body.aiSuggestions ?? '' };
        break;
      case 'snapshot_version': {
        const currentVersions = existing.versions ?? [];
        const nextText = body.newText !== undefined ? body.newText : existing.extractedText;
        const nextVer = {
          id: `fv-${Date.now()}`,
          label: body.label?.trim() || `v${currentVersions.length + 1}.0`,
          savedAt: 'Just now',
          size: existing.size,
          extractedText: nextText,
        };
        patch = {
          extractedText: nextText,
          versions: [nextVer, ...currentVersions],
        };
        break;
      }
      case 'restore_version': {
        const ver = (existing.versions ?? []).find((v) => v.id === body.versionId);
        if (!ver) return res.status(404).json({ error: 'File version not found.' });
        patch = { extractedText: ver.extractedText };
        break;
      }
      default:
        return res.status(400).json({ error: 'Unsupported file update action.' });
    }

    const file = await filesRepo.updateFileRecord(fileId, patch);
    if (file && visibilityAuditDetails) {
      await auditRepo.appendAudit({
        category: 'support',
        actorId: req.authUser!.id,
        actorName: req.authUser!.name,
        actorRole: req.authUser!.role,
        courseId: file.courseId,
        action: 'file_visibility_change',
        target: file.name,
        targetId: file.id,
        details: visibilityAuditDetails,
      });
    }
    res.json({ file });
  } catch (err) {
    next(err);
  }
});

// Bulk / folder-level visibility update (lecturer only)
app.post(
  '/api/courses/:courseId/files/visibility',
  requireAuth,
  requireDosen,
  async (req: AuthedRequest, res, next) => {
    try {
      const courseId = String(req.params.courseId);
      const check = await assertCanManageCourseFile(req.authUser!, courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });

      if (!isPlainObject(req.body)) {
        return res.status(400).json({ error: 'Request body must be a JSON object.' });
      }
      const body = req.body as {
        fileIds?: unknown;
        folderId?: string | null;
        includeSubfolders?: unknown;
        visibility?: unknown;
        sectionIds?: unknown;
        visibleSectionIds?: unknown;
      };

      const visCheck = await validateFileVisibilityPayload(
        courseId,
        body.visibility,
        body.sectionIds ?? body.visibleSectionIds ?? []
      );
      if (!visCheck.ok) return res.status(visCheck.status).json({ error: visCheck.error });

      let targetFileIds: string[] = [];
      let scopeLabel = '';
      if (Array.isArray(body.fileIds)) {
        targetFileIds = Array.from(
          new Set(
            body.fileIds
              .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
              .map((id) => id.trim())
          )
        );
        scopeLabel = `files(${targetFileIds.length})`;
      } else if (body.folderId !== undefined) {
        let folderId: string | null = null;
        if (body.folderId !== null && body.folderId !== '') {
          const fld = await filesRepo.findFolderById(String(body.folderId));
          if (!fld || fld.courseId !== courseId) {
            return res.status(404).json({ error: 'Folder not found in this course.' });
          }
          folderId = fld.id;
        }
        const includeSubfolders = Boolean(body.includeSubfolders);
        targetFileIds = await filesRepo.listFileIdsInFolder(courseId, folderId, includeSubfolders);
        scopeLabel = `folder=${folderId ?? 'root'}, includeSubfolders=${includeSubfolders}`;
      } else {
        return res.status(400).json({ error: 'Provide either fileIds or folderId.' });
      }

      const updatedFiles = await filesRepo.updateFilesVisibility(
        courseId,
        targetFileIds,
        visCheck.visibility,
        visCheck.visibleSectionIds
      );

      await auditRepo.appendAudit({
        category: 'support',
        actorId: req.authUser!.id,
        actorName: req.authUser!.name,
        actorRole: req.authUser!.role,
        courseId,
        action: 'file_visibility_bulk_change',
        target: scopeLabel,
        targetId: courseId,
        details: `Updated visibility for ${updatedFiles.length} file(s) (${scopeLabel}) to ${visCheck.visibility}${
          visCheck.visibility === 'sections' ? ` [${visCheck.visibleSectionIds.join(',')}]` : ''
        }.`,
      });

      res.json({ files: updatedFiles, updatedCount: updatedFiles.length });
    } catch (err) {
      next(err);
    }
  }
);

// Non-blocking activity usage lookup before restricting file visibility (lecturer only)
app.post(
  '/api/courses/:courseId/files/usage',
  requireAuth,
  requireDosen,
  async (req: AuthedRequest, res, next) => {
    try {
      const courseId = String(req.params.courseId);
      const check = await assertCanManageCourseFile(req.authUser!, courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });

      if (!isPlainObject(req.body)) {
        return res.status(400).json({ error: 'Request body must be a JSON object.' });
      }
      const body = req.body as {
        fileIds?: unknown;
        folderId?: string | null;
        includeSubfolders?: unknown;
      };

      let targetFileIds: string[] = [];
      if (Array.isArray(body.fileIds)) {
        targetFileIds = Array.from(
          new Set(
            body.fileIds
              .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
              .map((id) => id.trim())
          )
        );
      } else if (body.folderId !== undefined) {
        let folderId: string | null = null;
        if (body.folderId !== null && body.folderId !== '') {
          const fld = await filesRepo.findFolderById(String(body.folderId));
          if (!fld || fld.courseId !== courseId) {
            return res.status(404).json({ error: 'Folder not found in this course.' });
          }
          folderId = fld.id;
        }
        targetFileIds = await filesRepo.listFileIdsInFolder(
          courseId,
          folderId,
          Boolean(body.includeSubfolders)
        );
      }

      const references = await filesRepo.findCourseFileUsageReferences(courseId, targetFileIds);
      res.json({ references, checkedFileCount: targetFileIds.length });
    } catch (err) {
      next(err);
    }
  }
);

app.get('/api/courses/:courseId/files', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const check = await assertUserCanAccessCourse(req.authUser!, courseId);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const isOwnerLecturer = req.authUser!.role === 'dosen';
    const rawFiles = await filesRepo.listFilesForCourses(
      [courseId],
      isOwnerLecturer ? { includeTrashed: true } : undefined
    );
    if (isOwnerLecturer) {
      return res.json({ files: rawFiles });
    }
    const sectionId = await courseSectionsRepo.getActiveStudentSectionId(courseId, req.authUser!.id);
    const visibleFiles = rawFiles
      .filter((f) => canStudentSeeFile(req.authUser!, sectionId, f))
      .map(filesRepo.mapFileForStudent);
    res.json({ files: visibleFiles });
  } catch (err) {
    next(err);
  }
});

app.get(
  '/api/courses/:courseId/folders/snapshots',
  requireAuth,
  requireDosen,
  async (req: AuthedRequest, res, next) => {
    try {
      const courseId = String(req.params.courseId);
      const check = await assertCanManageCourseFile(req.authUser!, courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });

      let folderId: string | null | undefined = undefined;
      if (req.query.folderId !== undefined) {
        const raw = String(req.query.folderId).trim();
        folderId = raw === '' || raw === '__root__' || raw === 'null' ? null : raw;
      }

      const snapshots = await filesRepo.listFolderSnapshots(courseId, folderId);
      return res.json({ snapshots });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/courses/:courseId/folders/snapshots',
  requireAuth,
  requireDosen,
  async (req: AuthedRequest, res, next) => {
    try {
      const lecturer = req.authUser!;
      const courseId = String(req.params.courseId);
      const check = await assertCanManageCourseFile(lecturer, courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });

      if (!isPlainObject(req.body)) {
        return res.status(400).json({ error: 'Request body must be a JSON object.' });
      }
      const body = req.body as Record<string, unknown>;
      const labelCheck = validateStringField(body.label, 'label', {
        required: true,
        minLen: 1,
        maxLen: 160,
      });
      if (!labelCheck.ok) return res.status(400).json({ error: labelCheck.error });

      let folderId: string | null = null;
      if (body.folderId !== undefined && body.folderId !== null && body.folderId !== '') {
        if (typeof body.folderId !== 'string') {
          return res.status(400).json({ error: 'folderId must be a string or null.' });
        }
        const fld = await filesRepo.findFolderById(body.folderId.trim());
        if (!fld || fld.courseId !== courseId) {
          return res.status(404).json({ error: 'Folder not found in this course.' });
        }
        folderId = fld.id;
      }

      const snapshot = await filesRepo.createFolderSnapshot({
        courseId,
        folderId,
        label: labelCheck.value!,
        actorId: lecturer.id,
        actorName: lecturer.name,
      });

      await auditRepo.appendAudit({
        category: 'roster',
        actorId: lecturer.id,
        actorName: lecturer.name,
        actorRole: 'dosen',
        courseId,
        action: 'Created Folder Snapshot',
        target: snapshot.label,
        targetId: snapshot.id,
        details: `folderId=${snapshot.folderId ?? 'root'}, fileCount=${snapshot.fileCount}.`,
      });

      return res.status(201).json({ snapshot });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/courses/:courseId/folders/snapshots/:snapshotId/restore',
  requireAuth,
  requireDosen,
  async (req: AuthedRequest, res, next) => {
    try {
      const lecturer = req.authUser!;
      const courseId = String(req.params.courseId);
      const snapshotId = String(req.params.snapshotId);
      const check = await assertCanManageCourseFile(lecturer, courseId);
      if (!check.ok) return res.status(check.status).json({ error: check.error });

      const result = await filesRepo.restoreFolderSnapshot({
        courseId,
        snapshotId,
      });
      if (!result.ok) return res.status(result.status).json({ error: result.error });

      await auditRepo.appendAudit({
        category: 'roster',
        actorId: lecturer.id,
        actorName: lecturer.name,
        actorRole: 'dosen',
        courseId,
        action: 'Restored Folder Snapshot',
        target: result.snapshot.label,
        targetId: result.snapshot.id,
        details: `restoredFiles=${result.restoredCount}, movedNewerToTrash=${result.trashedNewerCount}.`,
      });

      return res.json({
        snapshot: result.snapshot,
        restoredCount: result.restoredCount,
        trashedNewerCount: result.trashedNewerCount,
        files: result.files,
      });
    } catch (err) {
      next(err);
    }
  }
);

app.delete('/api/files/:fileId', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const fileId = String(req.params.fileId);
    const existing = await filesRepo.findFileById(fileId);
    if (!existing) return res.status(404).json({ error: 'File not found.' });

    const check = await assertCanManageCourseFile(req.authUser!, existing);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const file = await filesRepo.softDeleteFileRecord(fileId);
    res.json({ ok: true, file });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/files/:fileId/permanent', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const fileId = String(req.params.fileId);
    const existing = await filesRepo.findFileById(fileId);
    if (!existing) return res.status(404).json({ error: 'File not found.' });

    const check = await assertCanManageCourseFile(req.authUser!, existing);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    if (!existing.trashed) {
      return res.status(409).json({ error: 'File must be in Trash before permanent deletion.' });
    }

    const deleted = await filesRepo.hardDeleteTrashedFileRecord(fileId);
    if (!deleted) {
      return res.status(409).json({ error: 'File must be in Trash before permanent deletion.' });
    }

    await deletePrivateFileObject(deleted.storagePath);
    await auditRepo.appendAudit({
      category: 'support',
      actorId: req.authUser!.id,
      actorName: req.authUser!.name,
      actorRole: req.authUser!.role,
      courseId: deleted.courseId,
      action: 'file_permanent_delete',
      target: deleted.name,
      targetId: deleted.id,
      details: `Permanently deleted trashed file ${deleted.name} from course ${deleted.courseId}.`,
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.post('/api/files/:fileId/restore', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const fileId = String(req.params.fileId);
    const existing = await filesRepo.findFileById(fileId);
    if (!existing) return res.status(404).json({ error: 'File not found.' });

    const check = await assertCanManageCourseFile(req.authUser!, existing);
    if (!check.ok) return res.status(check.status).json({ error: check.error });

    const file = await filesRepo.restoreFileRecord(fileId);
    res.json({ ok: true, file });
  } catch (err) {
    next(err);
  }
});

app.post('/api/files/empty-trash', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const { courseId } = req.body as { courseId?: string };
    const owned = await coursesRepo.listCoursesForLecturer(req.authUser!.id);
    const ownedIds = owned.map((c) => c.id);
    const targetIds = courseId
      ? ownedIds.includes(courseId)
        ? [courseId]
        : []
      : ownedIds;

    const deleted = await filesRepo.emptyTrashRecords(targetIds);
    for (const f of deleted) {
      await deletePrivateFileObject(f.storagePath);
    }
    res.json({ deletedIds: deleted.map((d) => d.id) });
  } catch (err) {
    next(err);
  }
});

// Authorized route returning short-lived signed download URL (private Supabase Storage bucket)
// One access rule and one signing path for both download routes below: the JSON one for the app and the redirect one that
// `<img src>` and `<a href>` can use (imported v1 content links to it).
async function resolveDownloadableFile(
  user: NonNullable<AuthedRequest['authUser']>,
  fileId: string
): Promise<
  | { ok: true; file: NonNullable<Awaited<ReturnType<typeof filesRepo.findFileById>>> }
  | { ok: false; status: number; error: string }
> {
  const file = await filesRepo.findFileById(fileId);
  if (!file) return { ok: false, status: 404, error: 'File not found.' };
  if (file.trashed || file.deletedAt) return { ok: false, status: 404, error: 'File not found.' };

  const check = await assertUserCanAccessCourse(user, file.courseId);
  if (!check.ok) return { ok: false, status: check.status, error: check.error };

  if (user.role === 'mahasiswa') {
    const sectionId = await courseSectionsRepo.getActiveStudentSectionId(file.courseId, user.id);
    if (!canStudentSeeFile(user, sectionId, file)) {
      const allowedViaActivity =
        file.visibility === 'activities_only' &&
        (await filesRepo.isFileReferencedInStudentAccessibleActivity(
          file.courseId,
          file.id,
          sectionId
        ));
      if (!allowedViaActivity) {
        return { ok: false, status: 404, error: 'File not found.' };
      }
    }
  }
  return { ok: true, file };
}

async function signFileDownload(
  file: NonNullable<Awaited<ReturnType<typeof filesRepo.findFileById>>>,
  user: NonNullable<AuthedRequest['authUser']>
) {
  let storagePath = file.storagePath;
  if (!storagePath) {
    // Lazily materialize seeded text files into private storage on first download
    const uploaded = await uploadPrivateFileObject({
      courseId: file.courseId,
      fileId: file.id,
      fileName: file.name,
      buffer: Buffer.from(file.extractedText || file.name, 'utf8'),
      mimeType: file.mimeType || 'text/plain',
    });
    storagePath = uploaded.storagePath;
  }
  return createSignedDownloadUrl({
    storagePath,
    fileName: file.name,
    mimeType: file.mimeType || 'application/octet-stream',
    expiresInSeconds: 120,
    fileId: file.id,
    studentUserId: user.role === 'mahasiswa' ? user.id : undefined,
  });
}

app.get('/api/files/:fileId/download-url', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const found = await resolveDownloadableFile(req.authUser!, String(req.params.fileId));
    if (!found.ok) return res.status(found.status).json({ error: found.error });
    const file = found.file;
    const signed = await signFileDownload(file, req.authUser!);
    const isStudent = req.authUser!.role === 'mahasiswa';
    res.json({
      signedUrl: signed.signedUrl,
      expiresAt: signed.expiresAt,
      fileName: file.name,
      mimeType: file.mimeType,
      ...(isStudent ? {} : { checksumSha256: file.checksumSha256 }),
    });
  } catch (err) {
    next(err);
  }
});

// Same checks as download-url, answered as a redirect to the short-lived signed URL, so a plain link or an <img> works.
// Never cached; the signed URL is only in the Location header (not logged).
app.get('/api/files/:fileId/download', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const found = await resolveDownloadableFile(req.authUser!, String(req.params.fileId));
    if (!found.ok) return res.status(found.status).json({ error: found.error });
    const signed = await signFileDownload(found.file, req.authUser!);
    res.setHeader('Cache-Control', 'private, no-store');
    res.redirect(302, signed.signedUrl);
  } catch (err) {
    next(err);
  }
});

// Authenticated same-origin inline preview stream for course library files
app.get('/api/files/:fileId/content', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const found = await resolveDownloadableFile(req.authUser!, String(req.params.fileId));
    if (!found.ok) return res.status(found.status).json({ error: found.error });
    const file = found.file;

    if (file.storagePath) {
      const buffer = await readPrivateFileObject(file.storagePath);
      if (buffer) {
        const safeMime = resolveSafeInlineMimeType({
          fileName: file.name,
          declaredMimeType: file.mimeType,
          headerBytes: buffer.subarray(0, 512),
        });
        if (!safeMime) {
          return res.status(415).json({
            error: 'This file format cannot be previewed inline. Please download it instead.',
            code: 'PREVIEW_UNSUPPORTED',
          });
        }
        sendInlinePreviewBuffer(req, res, {
          buffer,
          mimeType: safeMime,
          fileName: file.name,
          previewSource: 'binary',
        });
        return;
      }
    }

    if (file.extractedText) {
      sendInlinePreviewBuffer(req, res, {
        buffer: Buffer.from(file.extractedText, 'utf8'),
        mimeType: 'text/plain',
        fileName: file.name,
        previewSource: 'extracted-text',
      });
      return;
    }

    return res.status(404).json({ error: 'No previewable content found for this file.' });
  } catch (err) {
    next(err);
  }
});

// Dev-only signed download handler (production uses Supabase Storage signed URLs directly)
app.get('/api/files/signed/:token', async (req, res, next) => {
  try {
    const verified = verifyAndReadDevSignedFile(String(req.params.token));
    if (!verified) {
      return res.status(403).json({ error: 'Download link is invalid or expired.' });
    }
    if (verified.fileId) {
      const file = await filesRepo.findFileById(verified.fileId);
      if (!file || file.trashed || file.deletedAt) {
        return res.status(404).json({ error: 'File not found.' });
      }
      if (verified.studentUserId) {
        const sectionId = await courseSectionsRepo.getActiveStudentSectionId(
          file.courseId,
          verified.studentUserId
        );
        if (!canStudentSeeFile({ id: verified.studentUserId }, sectionId, file)) {
          const allowedViaActivity =
            file.visibility === 'activities_only' &&
            (await filesRepo.isFileReferencedInStudentAccessibleActivity(
              file.courseId,
              file.id,
              sectionId
            ));
          if (!allowedViaActivity) {
            return res.status(404).json({ error: 'File not found.' });
          }
        }
      }
    }
    res.setHeader('Content-Type', verified.mimeType);
    res.setHeader(
      'Content-Disposition',
      buildContentDisposition('attachment', verified.fileName)
    );
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(verified.buffer);
  } catch (err) {
    next(err);
  }
});

// ==========================================
// 8. ROSTER & NIM ACTIVATION (PER-NIM LOCKS, ONE-TIME PASSWORDS, PAGINATED STATUS)
// ==========================================
app.get('/api/roster/users', requireAuth, requireAdmin, async (_req: AuthedRequest, res, next) => {
  try {
    const [students, lecturers] = await Promise.all([
      usersRepo.listUsersByRole('mahasiswa'),
      usersRepo.listUsersByRole('dosen'),
    ]);
    res.json({
      students: students.map(usersRepo.sanitizeUser),
      lecturers: lecturers.map(usersRepo.sanitizeUser),
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/roster/status', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = typeof req.query.courseId === 'string' && req.query.courseId.trim()
      ? req.query.courseId.trim()
      : undefined;
    const page = Number.parseInt(String(req.query.page ?? '1'), 10);
    const pageSize = Number.parseInt(String(req.query.pageSize ?? '25'), 10);
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;

    if (courseId) {
      const course = await coursesRepo.findCourseRowById(courseId);
      if (!course) return res.status(404).json({ error: 'Course not found.' });
    }

    const result = await enrollmentsRepo.listRosterStatusPaginated({
      courseId,
      page: Number.isFinite(page) ? page : 1,
      pageSize: Number.isFinite(pageSize) ? pageSize : 25,
      search,
    });
    return res.json(result);
  } catch (err) {
    next(err);
  }
});

app.post('/api/roster/bulk-activate', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    const { rows, courseId, courseIds, cursor, totalRows } = req.body as {
      courseId?: string;
      courseIds?: string[];
      cursor?: string | null;
      totalRows?: number;
      rows?: {
        rowIndex?: number;
        nim: string;
        name: string;
        email?: string;
        major?: string;
        language?: 'id' | 'en' | 'de';
        /** Optional class name; only honored when a single courseId is given. */
        section?: string;
      }[];
    };

    if (!Array.isArray(rows) || rows.length === 0) {
      return res.status(400).json({ error: 'Provide at least 1 roster row.' });
    }
    if (rows.length > 200) {
      return res.status(400).json({ error: 'Bulk upload limit is 200 rows per batch.' });
    }
    if (courseId) {
      const course = await coursesRepo.findCourseRowById(courseId);
      if (!course) return res.status(404).json({ error: 'Course not found.' });
    }
    if (Array.isArray(courseIds)) {
      for (const cid of courseIds) {
        const course = await coursesRepo.findCourseRowById(String(cid));
        if (!course) return res.status(404).json({ error: 'Course not found.' });
      }
    }

    const batch = await enrollmentsRepo.processRosterActivationBatch({
      rows,
      actor: admin,
      courseId,
      courseIds,
      cursor,
      totalRows,
    });

    await auditRepo.appendAudit({
      category: 'roster',
      actorId: admin.id,
      actorName: admin.name,
      actorRole: 'admin',
      action: 'Bulk NIM Activation Batch',
      target: `${batch.summary.created} created, ${batch.summary.alreadyActive} already active, ${batch.summary.invalid} invalid, ${batch.summary.failed} failed`,
      targetId: courseId ?? null,
      details: `Processed ${batch.summary.total} roster row(s) with per-NIM locks.`,
    });

    // One-time passwords are shown ONCE and must never be cached by browser or proxies
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json(batch);
  } catch (err) {
    next(err);
  }
});

app.post('/api/roster/verify-status', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const { nims, courseId } = req.body as { nims?: unknown; courseId?: string };

    if (!Array.isArray(nims) || nims.length === 0) {
      return res.status(400).json({ error: 'Provide at least 1 NIM to verify.' });
    }
    if (nims.length > 200) {
      return res.status(400).json({ error: 'Verification limit is 200 NIMs per request.' });
    }
    if (courseId) {
      const course = await coursesRepo.findCourseRowById(courseId);
      if (!course) return res.status(404).json({ error: 'Course not found.' });
    }

    const statuses = await enrollmentsRepo.verifyRosterNimsStatus({
      nims: nims.map((n) => String(n ?? '')),
      courseId,
    });
    return res.json({ statuses });
  } catch (err) {
    next(err);
  }
});

app.post(
  '/api/roster/student/:studentId/reissue-password',
  requireAuth,
  requireAdmin,
  async (req: AuthedRequest, res, next) => {
    try {
      const admin = req.authUser!;
      const studentId = String(req.params.studentId);
      const result = await enrollmentsRepo.reissueStrandedOneTimePassword({
        studentId,
        actor: admin,
      });
      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json({
        studentId: result.student.id,
        nim: result.student.nim ?? '',
        name: result.student.name,
        email: result.student.email,
        oneTimePassword: result.oneTimePassword,
      });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/roster/reissue-passwords',
  requireAuth,
  requireAdmin,
  async (req: AuthedRequest, res, next) => {
    try {
      const admin = req.authUser!;
      const { studentIds } = req.body as { studentIds?: unknown };
      if (!Array.isArray(studentIds) || studentIds.length === 0) {
        return res.status(400).json({ error: 'Provide at least 1 studentId.' });
      }
      if (studentIds.length > 200) {
        return res.status(400).json({ error: 'Maximum 200 students per reissue request.' });
      }

      const reissued: {
        studentId: string;
        nim: string;
        name: string;
        email: string;
        oneTimePassword: string;
      }[] = [];
      const skipped: { studentId: string; status: number; reason: string }[] = [];

      for (const rawId of studentIds) {
        const sid = String(rawId ?? '').trim();
        if (!sid) continue;
        const outcome = await enrollmentsRepo.reissueStrandedOneTimePassword({
          studentId: sid,
          actor: admin,
        });
        if (outcome.ok) {
          reissued.push({
            studentId: outcome.student.id,
            nim: outcome.student.nim ?? '',
            name: outcome.student.name,
            email: outcome.student.email,
            oneTimePassword: outcome.oneTimePassword,
          });
        } else {
          skipped.push({ studentId: sid, status: outcome.status, reason: outcome.error });
        }
      }

      res.setHeader('Cache-Control', 'private, no-store');
      return res.json({ reissued, skipped });
    } catch (err) {
      next(err);
    }
  }
);

app.post('/api/roster/student/:studentId/reset-link', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    const student = await usersRepo.findUserById(String(req.params.studentId));
    if (!student || student.role !== 'mahasiswa') {
      return res.status(404).json({ error: 'Student not found.' });
    }

    const rec = await sessionsRepo.createResetToken(student.id, {
      oneTimeByLecturer: true,
      issuedBy: admin.name,
    });
    await usersRepo.setMustChangePassword(student.id, true);

    // Audit row deliberately omits both the reset token and any optional free-text note
    await auditRepo.appendAudit({
      category: 'roster',
      actorId: admin.id,
      actorName: admin.name,
      actorRole: 'admin',
      action: 'Issued Faculty Reset Link',
      target: `${student.name} (${student.nim ?? student.id})`,
      targetId: student.id,
      details: 'Issued 30-minute single-use password reset link for student account.',
    });

    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({
      token: rec.token,
      expiresAt: rec.expiresAt.toISOString(),
      studentName: student.name,
      nim: student.nim,
    });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/roster/student/:studentId/language', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    const student = await usersRepo.findUserById(String(req.params.studentId));
    const { language } = req.body as { language?: 'id' | 'en' | 'de' };
    if (!student || student.role !== 'mahasiswa') {
      return res.status(404).json({ error: 'Student not found.' });
    }
    if (language !== 'id' && language !== 'en' && language !== 'de') {
      return res.status(400).json({ error: 'Invalid language code.' });
    }
    const updated = await usersRepo.updateUserSettings(student.id, { language });
    if (!updated) {
      return res.status(404).json({ error: 'Student not found.' });
    }
    await auditRepo.appendAudit({
      category: 'roster',
      actorId: admin.id,
      actorName: admin.name,
      actorRole: 'admin',
      action: 'Updated Student Language',
      target: `${student.name} (${student.nim})`,
      targetId: student.id,
      details: `Set instruction language to ${language.toUpperCase()}.`,
    });
    return res.json({ student: usersRepo.sanitizeUser(updated.user) });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// 9. REAL-TIME LIVE CHAT & GUEST SUPPORT (POSTGRES + WEBSOCKET)
// ==========================================
interface ChatSocketClient {
  ws?: WebSocket;
  user?: usersRepo.ServerUser;
  impersonationMode?: 'view' | 'full' | null;
  impersonationExpiresAt?: Date | null;
  lastTypingEmitAt?: number;
  /** People this user shares a class or a conversation with; only their presence is sent. */
  contactIds?: ReadonlySet<string>;
  send?: (payload: unknown) => void;
}

const chatClients = new Set<ChatSocketClient>();

function getOnlineUserIds(): string[] {
  const ids = new Set<string>();
  for (const c of chatClients) {
    if (c.user && c.ws?.readyState === WebSocket.OPEN) {
      ids.add(c.user.id);
    }
  }
  return Array.from(ids);
}

function getOnlineContactIds(userId: string, contactIds: ReadonlySet<string> | undefined): string[] {
  return getOnlineUserIds().filter((id) => id === userId || contactIds?.has(id));
}

function safeSendWs(ws: WebSocket | undefined, payload: unknown) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // ignore transient socket errors
    }
  }
}

function sendToChatClient(client: ChatSocketClient, payload: unknown) {
  if (client.send) {
    client.send(payload);
  } else {
    safeSendWs(client.ws, payload);
  }
}

export type ChatWsAuthResult =
  | {
      ok: true;
      user: usersRepo.ServerUser;
      contactIds: ReadonlySet<string>;
      actor: usersRepo.ServerUser;
      impersonationMode: 'view' | 'full' | null;
      expiresAt: Date | null;
    }
  | {
      ok: false;
      code: string;
    };

export async function resolveChatWsAuth(token: string | undefined): Promise<ChatWsAuthResult> {
  if (!token) return { ok: false, code: 'UNAUTHORIZED' };
  // Never rotate tokens over WebSocket: WS frames cannot set HttpOnly cookies or X-Session-Token headers,
  // so rotating here would silently invalidate the browser's active HTTP session after the 30s grace window.
  const found = await sessionsRepo.getAndRenewSession(token, { rotate: false }).catch(() => null);
  if (!found) {
    return { ok: false, code: 'UNAUTHORIZED' };
  }
  if (found.impersonationExpired) {
    return { ok: false, code: 'IMPERSONATION_EXPIRED' };
  }
  if (found.impersonationEnded) {
    return { ok: false, code: 'IMPERSONATION_ENDED' };
  }
  if (
    !found.user ||
    found.user.mustChangePassword ||
    (found.user.role !== 'dosen' && found.user.role !== 'mahasiswa')
  ) {
    return { ok: false, code: 'FORBIDDEN' };
  }
  return {
    ok: true,
    user: found.user,
    contactIds: await supportRepo.listChatContactIds(found.user),
    actor: found.actor,
    impersonationMode: found.impersonation?.mode ?? null,
    expiresAt: found.impersonation?.expiresAt ?? null,
  };
}

export async function processChatWsMessage(
  client: ChatSocketClient,
  raw: string | Buffer
): Promise<{ blocked: boolean; code?: string }> {
  try {
    const data = JSON.parse(String(raw)) as {
      type?: string;
      token?: string;
      threadId?: string;
      isTyping?: boolean;
    };

    if (data.type === 'auth' && data.token) {
      const authRes = await resolveChatWsAuth(data.token);
      if (authRes.ok) {
        client.user = authRes.user;
        client.contactIds = authRes.contactIds;
        client.impersonationMode = authRes.impersonationMode;
        client.impersonationExpiresAt = authRes.expiresAt;
        sendToChatClient(client, {
          type: 'chat:ready',
          userId: authRes.user.id,
          onlineUserIds: getOnlineContactIds(authRes.user.id, authRes.contactIds),
        });
        broadcastPresence();
        return { blocked: false };
      }
      sendToChatClient(client, { type: 'chat:auth_error', code: authRes.code });
      return { blocked: true, code: authRes.code };
    }

    if (
      client.impersonationExpiresAt &&
      client.impersonationExpiresAt.getTime() <= Date.now()
    ) {
      client.impersonationMode = null;
      client.impersonationExpiresAt = null;
      sendToChatClient(client, {
        type: 'chat:error',
        code: 'IMPERSONATION_EXPIRED',
        error: 'Sesi penyamaran telah berakhir.',
      });
      return { blocked: true, code: 'IMPERSONATION_EXPIRED' };
    }

    if (data.type === 'ping') {
      sendToChatClient(client, { type: 'pong' });
      return { blocked: false };
    }

    if (data.type === 'typing' || data.type === 'message') {
      if (client.impersonationMode === 'view') {
        sendToChatClient(client, {
          type: 'chat:error',
          code: 'IMPERSONATION_READ_ONLY',
          error: 'Mode Lihat hanya-baca.',
        });
        return { blocked: true, code: 'IMPERSONATION_READ_ONLY' };
      }
    }

    if (data.type === 'typing' && client.user && typeof data.threadId === 'string') {
      const nowMs = Date.now();
      const isTyping = Boolean(data.isTyping);
      if (isTyping && client.lastTypingEmitAt && nowMs - client.lastTypingEmitAt < 400) {
        return { blocked: false };
      }
      client.lastTypingEmitAt = nowMs;
      const threadId = data.threadId.trim().slice(0, 128);
      if (!threadId) return { blocked: false };
      const thread = await supportRepo.findChatThreadById(threadId);
      if (thread && (await supportRepo.canUserAccessThread(client.user, thread))) {
        await broadcastChatTyping(thread, client.user, isTyping);
      }
      return { blocked: false };
    }

    return { blocked: false };
  } catch {
    return { blocked: false };
  }
}

function broadcastPresence() {
  for (const c of chatClients) {
    if (c.user) {
      safeSendWs(c.ws, { type: 'chat:presence', onlineUserIds: getOnlineContactIds(c.user.id, c.contactIds) });
    }
  }
}

async function broadcastChatMessage(thread: supportRepo.ChatThread, message: supportRepo.ChatMessage) {
  const [allUsers, audience] = await Promise.all([usersRepo.listAllUsers(), supportRepo.resolveThreadAudience(thread)]);
  const usersById = new Map(allUsers.map((u) => [u.id, u]));

  for (const c of chatClients) {
    if (c.user && supportRepo.isInThreadAudience(c.user, audience)) {
      safeSendWs(c.ws, {
        type: 'chat:message',
        threadId: thread.id,
        message,
        thread: supportRepo.serializeThreadForUser(thread, c.user, usersById),
      });
    }
  }
}

async function broadcastThreadCreated(thread: supportRepo.ChatThread) {
  const [allUsers, audience] = await Promise.all([usersRepo.listAllUsers(), supportRepo.resolveThreadAudience(thread)]);
  const usersById = new Map(allUsers.map((u) => [u.id, u]));

  for (const c of chatClients) {
    if (c.user && supportRepo.isInThreadAudience(c.user, audience)) {
      safeSendWs(c.ws, {
        type: 'chat:thread',
        thread: supportRepo.serializeThreadForUser(thread, c.user, usersById),
      });
    }
  }
}

async function broadcastChatRead(thread: supportRepo.ChatThread, readerUserId: string, lastReadAtMs: number) {
  const audience = await supportRepo.resolveThreadAudience(thread);
  for (const c of chatClients) {
    if (c.user && supportRepo.isInThreadAudience(c.user, audience)) {
      safeSendWs(c.ws, {
        type: 'chat:read',
        threadId: thread.id,
        userId: readerUserId,
        lastReadAtMs,
      });
    }
  }
}

async function broadcastChatReaction(
  thread: supportRepo.ChatThread,
  messageId: string,
  reactions: Record<string, string[]>
) {
  const audience = await supportRepo.resolveThreadAudience(thread);
  for (const c of chatClients) {
    if (c.user && supportRepo.isInThreadAudience(c.user, audience)) {
      safeSendWs(c.ws, {
        type: 'chat:reaction',
        threadId: thread.id,
        messageId,
        reactions,
      });
    }
  }
}

async function broadcastChatTyping(
  thread: supportRepo.ChatThread,
  typer: usersRepo.ServerUser,
  isTyping: boolean
) {
  const audience = await supportRepo.resolveThreadAudience(thread);
  for (const c of chatClients) {
    if (
      c.user &&
      c.user.id !== typer.id &&
      supportRepo.isInThreadAudience(c.user, audience)
    ) {
      safeSendWs(c.ws, {
        type: 'chat:typing',
        threadId: thread.id,
        userId: typer.id,
        userName: typer.name,
        isTyping,
      });
    }
  }
}

app.get('/api/chat/threads', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role === 'admin') {
      return res.json({
        threads: [],
        contacts: [],
        onlineUserIds: [],
      });
    }
    if (user.role !== 'dosen' && user.role !== 'mahasiswa') {
      return res.status(403).json({ error: 'Access denied.' });
    }

    const [threads, allUsers, contactIds] = await Promise.all([
      supportRepo.listAccessibleThreadsForUser(user),
      usersRepo.listAllUsers(),
      supportRepo.listChatContactIds(user),
    ]);
    // Enrolments may have changed since the socket opened.
    for (const c of chatClients) if (c.user?.id === user.id) c.contactIds = contactIds;
    const usersById = new Map(allUsers.map((u) => [u.id, u]));

    const contacts = allUsers
      .filter((u) => contactIds.has(u.id) && u.role === (user.role === 'dosen' ? 'mahasiswa' : 'dosen'))
      .map((u) => ({
        id: u.id,
        name: u.name,
        role: u.role,
        nim: u.nim,
        initials: u.initials,
        avatarUrl: u.avatarUrl ?? null,
        major: u.major,
        year: u.year,
      }));

    res.json({
      threads: threads.filter((t) => t.kind !== 'guest').map((t) => supportRepo.serializeThreadForUser(t, user, usersById)),
      contacts,
      onlineUserIds: getOnlineContactIds(user.id, contactIds),
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/chat/dm', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role !== 'dosen' && user.role !== 'mahasiswa') {
      return res.status(403).json({ error: 'Direct messages are between lecturers and students.' });
    }
    const { targetUserId, courseId, courseCode } = req.body as {
      targetUserId?: string;
      courseId?: string;
      courseCode?: string;
    };
    const target = targetUserId ? await usersRepo.findUserById(targetUserId) : null;
    if (!target) {
      return res.status(404).json({ error: 'Recipient not found.' });
    }
    if (target.role !== 'dosen' && target.role !== 'mahasiswa') {
      return res.status(403).json({ error: 'Direct messages are between lecturers and students.' });
    }
    if (user.role === target.role) {
      return res.status(400).json({ error: 'Direct messages are between lecturers and students.' });
    }
    if (!(await supportRepo.listChatContactIds(user)).has(target.id)) {
      return res.status(403).json({ error: 'You can only message people in your courses.' });
    }

    const { thread, created } = await supportRepo.getOrCreateDmThread(
      user,
      target,
      courseId,
      courseCode
    );
    if (created) await broadcastThreadCreated(thread);

    const allUsers = await usersRepo.listAllUsers();
    const usersById = new Map(allUsers.map((u) => [u.id, u]));
    res.json({ thread: supportRepo.serializeThreadForUser(thread, user, usersById) });
  } catch (err) {
    next(err);
  }
});

app.post('/api/chat/threads/:id/messages', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role !== 'dosen' && user.role !== 'mahasiswa') {
      return res.status(403).json({ error: 'Direct messages are between lecturers and students.' });
    }
    const thread = await supportRepo.findChatThreadById(String(req.params.id));
    if (!thread || !(await supportRepo.canUserAccessThread(user, thread))) {
      return res.status(404).json({ error: 'Conversation not found.' });
    }

    const { body, attachment: rawAttachment } = req.body as {
      body?: string;
      attachment?: unknown;
    };
    const cleanBody = String(body ?? '').trim().slice(0, 4000);

    let attachment;
    try {
      attachment = supportRepo.validateChatAttachment(rawAttachment);
    } catch (err) {
      return res
        .status(400)
        .json({ error: err instanceof Error ? err.message : 'Invalid attachment.' });
    }

    if (!cleanBody && !attachment) {
      return res.status(400).json({ error: 'Message text or attachment is required.' });
    }

    const { message, thread: updatedThread } = await supportRepo.appendChatMessage(thread, {
      senderId: user.id,
      senderName: user.name,
      senderRole: user.role,
      body: cleanBody,
      attachment,
    });

    await broadcastChatMessage(updatedThread, message);

    const allUsers = await usersRepo.listAllUsers();
    const usersById = new Map(allUsers.map((u) => [u.id, u]));
    res.json({
      message,
      thread: supportRepo.serializeThreadForUser(updatedThread, user, usersById),
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/chat/threads/:id/read', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role !== 'dosen' && user.role !== 'mahasiswa') {
      return res.status(403).json({ error: 'Direct messages are between lecturers and students.' });
    }
    const thread = await supportRepo.findChatThreadById(String(req.params.id));
    if (!thread || !(await supportRepo.canUserAccessThread(user, thread))) {
      return res.status(404).json({ error: 'Conversation not found.' });
    }
    const lastReadAtMs = await supportRepo.markChatThreadReadForUser(thread.id, user.id);
    await broadcastChatRead(thread, user.id, lastReadAtMs);
    res.json({ ok: true, lastReadAtMs });
  } catch (err) {
    next(err);
  }
});

app.post(
  '/api/chat/threads/:id/messages/:messageId/reactions',
  requireAuth,
  async (req: AuthedRequest, res, next) => {
    try {
      const user = req.authUser!;
      if (user.role !== 'dosen' && user.role !== 'mahasiswa') {
        return res.status(403).json({ error: 'Direct messages are between lecturers and students.' });
      }
      const thread = await supportRepo.findChatThreadById(String(req.params.id));
      if (!thread || !(await supportRepo.canUserAccessThread(user, thread))) {
        return res.status(404).json({ error: 'Percakapan tidak ditemukan.' });
      }
      const emoji = typeof req.body?.emoji === 'string' ? req.body.emoji.trim() : '';
      let updated: { messageId: string; reactions: Record<string, string[]> } | null;
      try {
        updated = await supportRepo.toggleMessageReaction(
          thread.id,
          String(req.params.messageId),
          user.id,
          emoji
        );
      } catch (err) {
        return res
          .status(400)
          .json({ error: err instanceof Error ? err.message : 'Emoji reaksi tidak valid.' });
      }
      if (!updated) {
        return res.status(404).json({ error: 'Pesan tidak ditemukan.' });
      }
      await broadcastChatReaction(thread, updated.messageId, updated.reactions);
      res.json(updated);
    } catch (err) {
      next(err);
    }
  }
);

app.post('/api/chat/threads/:id/reset-link', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    const thread = await supportRepo.findChatThreadById(String(req.params.id));
    if (!thread || !thread.studentId || thread.kind === 'guest') {
      return res
        .status(400)
        .json({ error: 'Password reset links can only be issued inside a student or guest chat.' });
    }
    const student = await usersRepo.findUserById(thread.studentId);
    if (!student || student.role !== 'mahasiswa') {
      return res.status(404).json({ error: 'Student account not found.' });
    }

    const record = await sessionsRepo.createResetToken(student.id, {
      oneTimeByLecturer: true,
      issuedBy: admin.name,
    });
    await usersRepo.setMustChangePassword(student.id, true);

    // Audit row deliberately omits both the reset token and any optional free-text note
    await auditRepo.appendAudit({
      category: 'roster',
      actorId: admin.id,
      actorName: admin.name,
      actorRole: 'admin',
      action: 'Issued Faculty Reset Link',
      target: student.id,
      targetId: student.id,
      details: 'Issued 30-minute single-use password reset link for student account.',
    });

    res.setHeader('Cache-Control', 'private, no-store');
    res.json({
      token: record.token,
      expiresInMinutes: 30,
      studentName: student.name,
      studentNim: student.nim ?? '',
      thread: null,
    });
  } catch (err) {
    next(err);
  }
});

// Guest support uses opaque references and tokens. NIM is accepted during verification and start.
function guestIp(req: Request) { return getTrustedClientIp(req); }
function guestResponse(res: Response) { res.setHeader('Cache-Control', 'no-store'); }
async function padGuestUnknown(route: LatencyRoute, started: number) { await padUnknownLatency(route, started); }

const guestChallengeAttempts = new Map<string, { attempts: number; exp: number }>();
const MAX_CHALLENGE_TRACKED = 10_000;

function pruneGuestChallengeAttempts(now: number) {
  for (const [key, entry] of guestChallengeAttempts) {
    if (entry.exp <= now) guestChallengeAttempts.delete(key);
  }
  while (guestChallengeAttempts.size > MAX_CHALLENGE_TRACKED) {
    const oldest = guestChallengeAttempts.keys().next().value;
    if (typeof oldest === 'string') guestChallengeAttempts.delete(oldest);
    else break;
  }
}

app.post('/api/support/guest/check-nim', async (req, res, next) => {
  try {
    if (!process.env.SUPPORT_HASH_KEY?.trim()) return res.status(503).json({ error: 'Guest support is unavailable.' });
    const nimInput = typeof req.body?.nim === 'string' ? req.body.nim : '';
    const nim = normalizeNim(nimInput);
    if (!nim || nim.length > 80) return res.status(400).json({ error: 'Please enter a valid NIM.' });
    const ip = guestIp(req);
    if (!guestLimiter.consumeAll([
      { key: `check-nim:${ip}`, max: 20, windowMs: 15 * 60_000 },
      { key: 'check-nim:global', max: 400, windowMs: 15 * 60_000 },
    ])) {
      return res.status(429).json({ error: 'Too many verification attempts. Please wait and try again.' });
    }
    const nimHash = hashNim(nim);
    const student = await usersRepo.findStudentByNim(nim);
    guestResponse(res);
    if (!student) {
      await guestSupportRepo.logUnknown(nimHash);
      return res.json({ found: false });
    }
    const challengeToken = createGuestChallengeToken({ studentId: student.id, nimHash });
    return res.json({
      found: true,
      maskedName: maskStudentName(student.name),
      challengeToken,
      maxAttempts: GUEST_NAME_VERIFY_MAX_ATTEMPTS,
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('unavailable')) return res.status(503).json({ error: 'Guest support is unavailable.' });
    next(err);
  }
});

app.post('/api/support/guest/verify-name', async (req, res, next) => {
  try {
    if (!process.env.SUPPORT_HASH_KEY?.trim()) return res.status(503).json({ error: 'Guest support is unavailable.' });
    const challengeToken = typeof req.body?.challengeToken === 'string' ? req.body.challengeToken.trim() : '';
    const fullNameInput = typeof req.body?.fullName === 'string' ? req.body.fullName : '';
    if (!challengeToken || !fullNameInput.trim()) {
      return res.status(400).json({ error: 'Verification token and full name are required.' });
    }
    if ([...fullNameInput].length > 200) {
      return res.status(400).json({ error: 'Name must be 200 characters or fewer.' });
    }
    const ip = guestIp(req);
    if (!guestLimiter.consumeAll([
      { key: `verify-name:${ip}`, max: 30, windowMs: 15 * 60_000 },
      { key: 'verify-name:global', max: 500, windowMs: 15 * 60_000 },
    ])) {
      return res.status(429).json({ error: 'Too many verification attempts. Please wait and try again.' });
    }
    const challenge = verifyGuestChallengeToken(challengeToken);
    if (!challenge) {
      return res.status(400).json({ error: 'Verification session expired. Please check your NIM again.' });
    }
    const now = Date.now();
    pruneGuestChallengeAttempts(now);
    const current = guestChallengeAttempts.get(challenge.nonce) ?? { attempts: 0, exp: challenge.exp };
    if (current.attempts >= GUEST_NAME_VERIFY_MAX_ATTEMPTS) {
      return res.status(429).json({ error: 'Too many incorrect name attempts. Please check your NIM again.' });
    }
    const student = await usersRepo.findUserById(challenge.studentId);
    if (!student || student.role !== 'mahasiswa') {
      return res.status(400).json({ error: 'Verification session expired. Please check your NIM again.' });
    }
    const submittedNormalized = normalizeGuestFullName(fullNameInput);
    const expectedNormalized = normalizeGuestFullName(student.name);
    guestResponse(res);
    if (!submittedNormalized || !safeNormalizedNameEqual(submittedNormalized, expectedNormalized)) {
      const nextAttempts = current.attempts + 1;
      guestChallengeAttempts.set(challenge.nonce, { attempts: nextAttempts, exp: challenge.exp });
      const remainingAttempts = Math.max(0, GUEST_NAME_VERIFY_MAX_ATTEMPTS - nextAttempts);
      return res.json({ verified: false, remainingAttempts });
    }
    guestChallengeAttempts.delete(challenge.nonce);
    const verificationToken = createGuestVerificationToken({
      studentId: student.id,
      nimHash: challenge.nimHash,
    });
    return res.json({
      verified: true,
      verificationToken,
      displayName: student.name,
      nim: student.nim ?? '',
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('unavailable')) return res.status(503).json({ error: 'Guest support is unavailable.' });
    next(err);
  }
});

app.post('/api/support/guest/start', async (req, res, next) => {
  try {
    if (!process.env.SUPPORT_HASH_KEY?.trim()) return res.status(503).json({ error: 'Guest support is unavailable.' });
    const nimInput = typeof req.body?.nim === 'string' ? req.body.nim : '';
    const rawFirstMessage = typeof req.body?.message === 'string' ? req.body.message : '';
    const verificationTokenInput = typeof req.body?.verificationToken === 'string' ? req.body.verificationToken.trim() : '';
    const rawCategory = req.body?.category;
    const rawSubject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
    if ([...rawFirstMessage].length > 4000) return res.status(400).json({ error: 'Message must be 4000 characters or fewer.' });
    if ([...rawSubject].length > 160) return res.status(400).json({ error: 'Subject must be 160 characters or fewer.' });
    const firstMessage = rawFirstMessage.trim();
    const nim = normalizeNim(nimInput);
    if (!nim || nim.length > 80 || !firstMessage) return res.status(400).json({ error: 'NIM and message are required.' });
    const ip = guestIp(req);
    if (!guestLimiter.consumeAll([{ key: `start:${ip}`, max: 60, windowMs: 60 * 60_000 }, { key: 'start:global', max: 500, windowMs: 60 * 60_000 }])) return res.status(429).json({ error: 'Too many requests. Please wait and try again.' });
    const cleanBody = redactSecrets(firstMessage);
    if (!cleanBody) return res.status(400).json({ error: 'Message is required.' });
    const nimHash = hashNim(nim);
    const student = await usersRepo.findStudentByNim(nim);
    // Same answer for an unknown NIM and a missing name check, so this route reveals nothing about who exists.
    const verified = verificationTokenInput ? verifyGuestVerificationToken(verificationTokenInput) : null;
    if (!verified || verified.nimHash !== nimHash || !student || student.id !== verified.studentId) {
      return res.status(403).json({ error: 'Identity verification expired or invalid. Please verify your NIM and name again.' });
    }
    const token = createGuestToken();
    const live = await guestSupportRepo.countOpenThreads(nimHash);
    const ipHash = hashSupportIp(ip);
    const recentIpThreads = await guestSupportRepo.countRecentIpThreads(ipHash, new Date(Date.now() - 24 * 60 * 60_000));
    const status = live.length >= 3 || recentIpThreads >= 20 ? 'held' : statusForNewThread(live.length);
    const ref = `gs-${randomUUID()}`;
    const cleanCategory = isInAppReportCategory(rawCategory) ? rawCategory : null;
    const cleanSubject = rawSubject ? redactSecrets(rawSubject, 160) : null;
    const thread = await guestSupportRepo.createThread({
      ref,
      token,
      nimHash,
      ipHash,
      studentId: student.id,
      status,
      category: cleanCategory,
      subject: cleanSubject,
    });
    await guestSupportRepo.appendMessage(thread.id, { senderId: null, senderName: 'Guest', senderRole: 'guest', body: cleanBody });
    guestResponse(res);
    return res.json({ ref, token });
  } catch (err) {
    if (err instanceof Error && err.message.includes('unavailable')) return res.status(503).json({ error: 'Guest support is unavailable.' });
    next(err);
  }
});

app.get('/api/support/guest/poll', async (req, res, next) => {
  const started = performance.now();
  try {
    if (!process.env.SUPPORT_HASH_KEY?.trim()) return res.status(503).json({ error: 'Guest support is unavailable.' });
    const ref = req.query.ref;
    const token = req.headers['x-support-token'];
    if (typeof ref !== 'string' || !ref.trim() || typeof token !== 'string' || !token.trim()) return res.status(400).json({ error: 'Invalid support session.' });
    const ip = guestIp(req);
    if (!guestLimiter.consumeAll([{ key: `poll-ip:${ip}`, max: 60, windowMs: 5 * 60_000 }, { key: `poll-token:${hashGuestToken(token)}`, max: 60, windowMs: 5 * 60_000 }])) return res.status(429).json({ error: 'Too many requests. Please wait and try again.' });
    const thread = await guestSupportRepo.authenticateThread(ref, token);
    if (!thread) {
      const validPhantom = verifyPhantomToken(token);
      await padGuestUnknown('poll', started);
      guestResponse(res);
      if (!validPhantom) return res.status(404).json({ error: 'Support session not found.' });
      return res.json({ status: 'open', messages: [] });
    }
    const rows = await guestSupportRepo.listMessages(thread.id);
    const messages = rows
      .filter((m) => guestSupportRepo.isStaffSenderRole(m.senderRole))
      .map((m) => ({
        id: m.id,
        sender: 'lecturer',
        senderName: m.senderName,
        body: m.body,
        createdAt: m.createdAt.toISOString(),
      }));
    recordKnownLatency('poll', performance.now() - started);
    guestResponse(res);
    return res.json({
      status: guestVisibleStatus(
        thread.status as 'open' | 'held' | 'resolved',
        thread.pipelineStatus as PipelineStatus
      ),
      messages,
    });
  } catch (err) { next(err); }
});

app.post('/api/support/guest/message', async (req, res, next) => {
  const started = performance.now();
  try {
    if (!process.env.SUPPORT_HASH_KEY?.trim()) return res.status(503).json({ error: 'Guest support is unavailable.' });
    const { ref, token, message } = req.body ?? {};
    if (typeof ref !== 'string' || typeof token !== 'string' || typeof message !== 'string' || !message.trim()) return res.status(400).json({ error: 'Support session and message are required.' });
    if ([...message].length > 4000) return res.status(400).json({ error: 'Message must be 4000 characters or fewer.' });
    const ip = guestIp(req);
    if (!guestLimiter.consumeAll([{ key: `message-ip:${ip}`, max: 60, windowMs: 5 * 60_000 }, { key: `message-token:${hashGuestToken(token)}`, max: 60, windowMs: 5 * 60_000 }])) return res.status(429).json({ error: 'Too many requests. Please wait and try again.' });
    const body = redactSecrets(message.trim());
    const thread = await guestSupportRepo.authenticateThread(ref, token);
    if (!thread) {
      const validPhantom = verifyPhantomToken(token);
      await padGuestUnknown('message', started);
      guestResponse(res);
      if (!validPhantom) return res.status(404).json({ error: 'Support session not found.' });
      return res.json({ message: { id: `gsm-${randomUUID()}`, sender: 'guest', senderName: 'Guest', body, createdAt: new Date().toISOString() }, statusNotice: 'Message received. A lecturer will reply here if the account is registered.' });
    }
    if (thread.status === 'resolved' || thread.pipelineStatus === 'selesai') return res.status(409).json({ error: 'This conversation is resolved.' });
    const messageRow = await guestSupportRepo.appendMessage(thread.id, { senderName: 'Guest', senderRole: 'guest', body });
    recordKnownLatency('message', performance.now() - started);
    guestResponse(res);
    return res.json({ message: { id: messageRow.id, sender: 'guest', senderName: 'Guest', body: messageRow.body, createdAt: messageRow.createdAt.toISOString() }, statusNotice: 'Message received. A lecturer will reply here if the account is registered.' });
  } catch (err) { next(err); }
});

app.get('/api/support/inbox', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    const [allUsers, threads] = await Promise.all([
      usersRepo.listAllUsers(),
      guestSupportRepo.listAllThreads(),
    ]);
    const userById = new Map(allUsers.map((u) => [u.id, u]));
    const conversations = await Promise.all(threads.map(async (thread) => {
      const readAt = await guestSupportRepo.getReadAt(thread.id, admin.id);
      const messages = await guestSupportRepo.listMessages(thread.id);
      const unread = messages.filter((message) => !guestSupportRepo.isStaffSenderRole(message.senderRole) && message.createdAt > readAt).length;
      const targetUserId = thread.linkedUserId ?? thread.studentId ?? '';
      return { id: thread.ref, nim: userById.get(targetUserId)?.nim ?? '', studentId: targetUserId, studentName: userById.get(targetUserId)?.name ?? 'Student', status: thread.status === 'open' ? 'active' : thread.status, verifiedBy: thread.verifiedBy, assignedLecturerId: null, assignedLecturerName: null, unreadByLecturer: unread, unreadByGuest: 0, updatedAt: thread.updatedAt.toISOString(), messages: messages.map((m) => ({ id: m.id, sender: guestSupportRepo.isStaffSenderRole(m.senderRole) ? 'lecturer' : 'guest', senderName: m.senderName, body: m.body, createdAt: m.createdAtLabel })) };
    }));
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ conversations, maxActiveLimit: 3 });
  } catch (err) { next(err); }
});
app.post('/api/support/inbox/:ref/action', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    const thread = await guestSupportRepo.findThreadByRef(String(req.params.ref));
    if (!thread) return res.status(404).json({ error: 'Conversation not found.' });
    const action = req.body?.action;
    if (action === 'mark_read') await guestSupportRepo.markRead(thread.id, admin.id);
    else if (action === 'resolve') await guestSupportRepo.updateStatus(thread.id, 'resolved');
    else if (action === 'release') await guestSupportRepo.updateStatus(thread.id, 'held');
    else if (action === 'claim') await guestSupportRepo.updateStatus(thread.id, 'open');
    else if (action === 'verify') await guestSupportRepo.updateStatus(thread.id, thread.status as 'open' | 'held' | 'resolved', admin.id);
    else return res.status(400).json({ error: 'Invalid action.' });
    return res.json({ ok: true });
  } catch (err) { next(err); }
});
app.post('/api/support/inbox/:ref/reply', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    const thread = await guestSupportRepo.findThreadByRef(String(req.params.ref));
    if (!thread) return res.status(404).json({ error: 'Conversation not found.' });
    const body = typeof req.body?.body === 'string' ? redactSecrets(req.body.body.trim(), 4000) : '';
    if (!body) return res.status(400).json({ error: 'Reply text is required.' });
    await guestSupportRepo.appendMessage(thread.id, { senderId: admin.id, senderName: admin.name, senderRole: 'admin', body });
    await guestSupportRepo.markRead(thread.id, admin.id);
    return res.json({ ok: true });
  } catch (err) { next(err); }
});
app.post('/api/support/inbox/:ref/reset-link', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    const thread = await guestSupportRepo.findThreadByRef(String(req.params.ref));
    if (!thread || !thread.studentId || !thread.verifiedBy) return res.status(404).json({ error: 'Conversation not found.' });
    const student = await usersRepo.findUserById(thread.studentId);
    if (!student || student.role !== 'mahasiswa') return res.status(404).json({ error: 'Student not found.' });
    const record = await sessionsRepo.createResetToken(student.id, { oneTimeByLecturer: true, issuedBy: admin.name });
    await usersRepo.setMustChangePassword(student.id, true);
    await auditRepo.appendAudit({ category: 'roster', actorId: admin.id, actorName: admin.name, actorRole: 'admin', action: 'Issued Faculty Reset Link', target: student.id, targetId: student.id, details: 'Issued 30-minute single-use password reset link after guest verification.' });
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ token: record.token, expiresAt: record.expiresAt.toISOString(), studentName: student.name, nim: student.nim });
  } catch (err) { next(err); }
});

app.post('/api/support/report', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role !== 'dosen' && user.role !== 'mahasiswa') {
      return res.status(403).json({ error: 'Hanya dosen dan mahasiswa yang dapat membuat laporan dukungan.' });
    }
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Isi permintaan harus berupa objek JSON.' });
    }
    const rawCategory = req.body.category;
    const rawSubject = typeof req.body.subject === 'string' ? req.body.subject.trim() : '';
    const rawMessage =
      typeof req.body.message === 'string'
        ? req.body.message
        : typeof req.body.body === 'string'
          ? req.body.body
          : '';
    if (!isInAppReportCategory(rawCategory)) {
      return res.status(400).json({ error: 'Kategori laporan tidak valid.' });
    }
    if (!rawSubject || [...rawSubject].length > 200) {
      return res.status(400).json({ error: 'Subjek wajib diisi (maksimal 200 karakter).' });
    }
    if (!rawMessage.trim() || [...rawMessage].length > 4000) {
      return res.status(400).json({ error: 'Pesan wajib diisi (maksimal 4000 karakter).' });
    }

    const cleanBody = redactSecrets(rawMessage.trim(), 4000);
    if (!cleanBody) {
      return res.status(400).json({ error: 'Pesan wajib diisi.' });
    }

    const rl = checkRateLimit(`support-report:${user.id}`, 5, 15 * 60 * 1000);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSeconds));
      return res.status(429).json({
        error: `Terlalu banyak laporan dalam waktu singkat. Coba lagi dalam ${rl.retryAfterSeconds} detik.`,
        retryAfterSeconds: rl.retryAfterSeconds,
      });
    }

    const ticket = await guestSupportRepo.createInAppTicket({
      authorId: user.id,
      authorName: user.name,
      authorRole: user.role,
      category: rawCategory,
      subject: rawSubject,
      body: cleanBody,
    });

    await auditRepo.appendAudit({
      category: 'support',
      actorId: user.id,
      actorName: user.name,
      actorRole: user.role,
      action: 'Created Support Report',
      target: ticket.ref,
      targetId: ticket.id,
      details: `Created in-app support report (${rawCategory}): ${rawSubject.slice(0, 120)}`,
    });

    res.setHeader('Cache-Control', 'private, no-store');
    return res.status(201).json({ ticket });
  } catch (err) {
    next(err);
  }
});

app.get('/api/support/my-tickets', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role !== 'dosen' && user.role !== 'mahasiswa') {
      return res.status(403).json({ error: 'Hanya dosen dan mahasiswa yang memiliki daftar tiket pribadi.' });
    }
    const tickets = await guestSupportRepo.listMyTickets(user.id);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ tickets });
  } catch (err) {
    next(err);
  }
});

app.get('/api/support/my-tickets/:ref', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role !== 'dosen' && user.role !== 'mahasiswa') {
      return res.status(403).json({ error: 'Hanya dosen dan mahasiswa yang dapat mengakses detail tiket pribadi.' });
    }
    const outcome = await guestSupportRepo.getMyTicketDetail(String(req.params.ref), user.id);
    if (outcome.status !== 'ok') {
      return res.status(outcome.status === 'not_found' ? 404 : 403).json({
        error:
          outcome.status === 'not_found'
            ? 'Tiket tidak ditemukan.'
            : 'Anda tidak memiliki akses ke tiket ini.',
      });
    }
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ ticket: outcome.ticket });
  } catch (err) {
    next(err);
  }
});

app.post('/api/support/my-tickets/:ref/messages', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role !== 'dosen' && user.role !== 'mahasiswa') {
      return res.status(403).json({ error: 'Hanya dosen dan mahasiswa yang dapat membalas tiket pribadi.' });
    }
    const rl = checkRateLimit(`support-my-msg:${user.id}`, 30, 15 * 60 * 1000);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSeconds));
      return res.status(429).json({
        error: `Terlalu banyak pesan. Coba lagi dalam ${rl.retryAfterSeconds} detik.`,
        retryAfterSeconds: rl.retryAfterSeconds,
      });
    }
    const ref = String(req.params.ref);
    const thread = await guestSupportRepo.findThreadByRef(ref);
    if (!thread) {
      return res.status(404).json({ error: 'Tiket tidak ditemukan.' });
    }
    if (thread.source !== 'in_app' || thread.linkedUserId !== user.id) {
      return res.status(403).json({ error: 'Anda tidak memiliki akses ke tiket ini.' });
    }
    if (thread.status === 'resolved' || thread.pipelineStatus === 'selesai') {
      return res.status(409).json({ error: 'Tiket ini sudah selesai.' });
    }
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Isi permintaan harus berupa objek JSON.' });
    }
    const rawMessage =
      typeof req.body.message === 'string'
        ? req.body.message
        : typeof req.body.body === 'string'
          ? req.body.body
          : '';
    if (!rawMessage.trim() || [...rawMessage].length > 4000) {
      return res.status(400).json({ error: 'Pesan wajib diisi (maksimal 4000 karakter).' });
    }
    const cleanBody = redactSecrets(rawMessage.trim(), 4000);
    if (!cleanBody) {
      return res.status(400).json({ error: 'Pesan wajib diisi.' });
    }

    await guestSupportRepo.appendMessage(thread.id, {
      senderId: user.id,
      senderName: user.name,
      senderRole: user.role,
      body: cleanBody,
    });

    const outcome = await guestSupportRepo.getMyTicketDetail(ref, user.id);
    if (outcome.status !== 'ok') {
      return res.status(404).json({ error: 'Tiket tidak ditemukan.' });
    }
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ ticket: outcome.ticket });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// 10. AI SETTINGS & ENDPOINTS
// ==========================================
app.get('/api/ai/status', requireAuth, requireRole('dosen', 'admin'), async (_req: AuthedRequest, res, next) => {
  try {
    const status = await aiSettingsRepo.getRedactedAiStatus();
    res.json(status);
  } catch (err) {
    next(err);
  }
});

app.get('/api/ai/lecturer-usage', requireAuth, requireDosen, async (req: AuthedRequest, res, next) => {
  try {
    const lecturer = req.authUser!;
    const summary = await aiSettingsRepo.getLecturerMonthlyUsageSummary(lecturer.id);
    res.json(summary);
  } catch (err) {
    next(err);
  }
});

app.get('/api/admin/ai-usage', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const range = parseAiUsageRange(req.query.range);
    const analytics = await aiSettingsRepo.getAdminAiUsageAnalytics(range);
    res.json(analytics);
  } catch (err) {
    next(err);
  }
});

app.patch('/api/admin/ai-quotas/defaults', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    const check = validateQuotaDefaultsInput(req.body);
    if (!check.ok) {
      return res.status(400).json({ error: check.error });
    }
    const quotaDefaults = await aiSettingsRepo.updateAiQuotaDefaults(check.value);
    await auditRepo.appendAudit({
      category: 'ai',
      actorId: admin.id,
      actorName: admin.name,
      actorRole: 'admin',
      action: 'Updated AI Monthly Quota Defaults',
      target: 'Institutional AI Quotas',
      details: `Tokens/mo: ${quotaDefaults.monthlyTokenLimit.toLocaleString()}, Generations/mo: ${quotaDefaults.monthlyGenerationLimit}, Warning: ${quotaDefaults.warningThresholdPct}%.`,
    });
    return res.json({ quotaDefaults });
  } catch (err) {
    next(err);
  }
});

app.put('/api/admin/ai-quotas/lecturers/:lecturerId', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    const lecturerId = String(req.params.lecturerId ?? '').trim();
    if (!lecturerId) {
      return res.status(400).json({ error: 'lecturerId is required.' });
    }
    const targetUser = await usersRepo.findUserById(lecturerId);
    if (!targetUser || targetUser.role !== 'dosen') {
      return res.status(404).json({ error: 'Lecturer account not found.' });
    }
    const check = validateLecturerOverrideInput(req.body);
    if (!check.ok) {
      return res.status(400).json({ error: check.error });
    }
    const override = await aiSettingsRepo.upsertLecturerQuotaOverride({
      lecturerId,
      monthlyTokenLimit: check.value.monthlyTokenLimit,
      monthlyGenerationLimit: check.value.monthlyGenerationLimit,
      note: check.value.note,
      updatedBy: admin.id,
    });
    await auditRepo.appendAudit({
      category: 'ai',
      actorId: admin.id,
      actorName: admin.name,
      actorRole: 'admin',
      action: 'Updated Lecturer AI Quota Override',
      target: targetUser.name,
      targetId: targetUser.id,
      details: `Tokens/mo: ${override.monthlyTokenLimit?.toLocaleString() ?? 'Default'}, Generations/mo: ${override.monthlyGenerationLimit ?? 'Default'}${override.note ? ` (${override.note})` : ''}.`,
    });
    return res.json({ override });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/admin/ai-quotas/lecturers/:lecturerId', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    const lecturerId = String(req.params.lecturerId ?? '').trim();
    if (!lecturerId) {
      return res.status(400).json({ error: 'lecturerId is required.' });
    }
    const targetUser = await usersRepo.findUserById(lecturerId);
    await aiSettingsRepo.deleteLecturerQuotaOverride(lecturerId);
    await auditRepo.appendAudit({
      category: 'ai',
      actorId: admin.id,
      actorName: admin.name,
      actorRole: 'admin',
      action: 'Reset Lecturer AI Quota Override',
      target: targetUser?.name ?? lecturerId,
      targetId: lecturerId,
      details: 'Reverted lecturer monthly AI quota back to institutional defaults.',
    });
    return res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.get('/api/ai/settings', requireAuth, requireAdmin, async (_req: AuthedRequest, res, next) => {
  try {
    const state = await aiSettingsRepo.getAiSettingsState({ includeInactive: true });
    res.json({
      ...state,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/ai/providers', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    const { name, kind, baseUrl, model, apiKey } = req.body as {
      name?: string;
      kind?: string;
      baseUrl?: string;
      model?: string;
      apiKey?: string;
    };
    if (!name?.trim() || !model?.trim()) {
      return res.status(400).json({ error: 'Provider name and model are required.' });
    }
    if (!['gemini-builtin', 'openai-compatible', 'codex'].includes(kind ?? '')) return res.status(400).json({ error: 'Provider kind is invalid.' });
    if (kind !== 'openai-compatible') return res.status(400).json({ error: 'This provider kind cannot be added here.' });
    if (!apiKey?.trim()) return res.status(400).json({ error: 'Provider API key is required.' });

    let normalizedUrl: string | undefined;
    if (kind === 'openai-compatible') {
      const check = validateProviderEndpointUrl(baseUrl ?? '');
      if (!check.valid || !(await validateProviderHost(baseUrl ?? ''))) {
        await auditRepo.appendAudit({
          category: 'ai',
          actorId: admin.id,
          actorName: admin.name,
          actorRole: 'admin',
          action: 'Blocked Unsafe AI Provider Host',
          target: baseUrl ?? 'empty',
          details: check.reason ?? 'Unsafe or unresolved host rejected.',
        });
        return res.status(400).json({ error: check.reason ?? 'Provider host is unsafe or could not be resolved.' });
      }
      normalizedUrl = check.normalized;
    }

    const newProvider = await aiSettingsRepo.addAiProviderRecord({
      name,
      kind: 'openai-compatible',
      baseUrl: normalizedUrl,
      model,
      ownerId: admin.id,
      apiKey,
    });

    await auditRepo.appendAudit({
      category: 'ai',
      actorId: admin.id,
      actorName: admin.name,
      actorRole: 'admin',
      action: 'Added AI Provider',
      target: newProvider.name,
      targetId: newProvider.id,
      details: `Kind: ${newProvider.kind}, Model: ${newProvider.model}`,
    });

    const state = await aiSettingsRepo.getAiSettingsState({ includeInactive: true });
    res.json({ provider: newProvider, providers: state.providers });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/ai/providers/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    const providerId = String(req.params.id);
    if (providerId === 'builtin-gemini') {
      return res.status(400).json({ error: 'Built-in Gemini provider cannot be modified.' });
    }
    const existing = await aiSettingsRepo.findAiProviderById(providerId);
    if (!existing) {
      return res.status(404).json({ error: 'Provider not found.' });
    }
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Provider update payload must be a JSON object.' });
    }
    const { name, baseUrl, model, apiKey, active } = req.body as {
      name?: unknown;
      baseUrl?: unknown;
      model?: unknown;
      apiKey?: unknown;
      active?: unknown;
    };
    if (active !== undefined && typeof active !== 'boolean') {
      return res.status(400).json({ error: 'active must be a boolean.' });
    }
    if (name !== undefined && (typeof name !== 'string' || !name.trim())) {
      return res.status(400).json({ error: 'Provider name must be a non-empty string.' });
    }
    if (model !== undefined && (typeof model !== 'string' || !model.trim())) {
      return res.status(400).json({ error: 'Provider model must be a non-empty string.' });
    }
    if (apiKey !== undefined && (typeof apiKey !== 'string' || !apiKey.trim())) {
      return res.status(400).json({ error: 'Provider API key must be a non-empty string.' });
    }

    let normalizedUrl: string | undefined;
    if (baseUrl !== undefined) {
      if (typeof baseUrl !== 'string') {
        return res.status(400).json({ error: 'Provider baseUrl must be a string.' });
      }
      const check = validateProviderEndpointUrl(baseUrl);
      if (!check.valid || !(await validateProviderHost(baseUrl))) {
        await auditRepo.appendAudit({
          category: 'ai',
          actorId: admin.id,
          actorName: admin.name,
          actorRole: 'admin',
          action: 'Blocked Unsafe AI Provider Host',
          target: baseUrl || 'empty',
          details: check.reason ?? 'Unsafe or unresolved host rejected.',
        });
        return res.status(400).json({ error: check.reason ?? 'Provider host is unsafe or could not be resolved.' });
      }
      normalizedUrl = check.normalized;
    }

    const updated = await aiSettingsRepo.updateAiProviderRecord(providerId, {
      name: typeof name === 'string' ? name : undefined,
      baseUrl: normalizedUrl,
      model: typeof model === 'string' ? model : undefined,
      apiKey: typeof apiKey === 'string' ? apiKey : undefined,
      active: typeof active === 'boolean' ? active : undefined,
    });
    if (!updated) {
      return res.status(404).json({ error: 'Provider not found.' });
    }

    await auditRepo.appendAudit({
      category: 'ai',
      actorId: admin.id,
      actorName: admin.name,
      actorRole: 'admin',
      action: 'Updated AI Provider',
      target: updated.name,
      targetId: updated.id,
      details: `Model: ${updated.model}, Active: ${String(updated.active !== false)}`,
    });

    const state = await aiSettingsRepo.getAiSettingsState({ includeInactive: true });
    res.json({ provider: updated, providers: state.providers });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/ai/providers/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    const providerId = String(req.params.id);
    if (providerId === 'builtin-gemini') {
      return res.status(400).json({ error: 'Built-in Gemini provider cannot be deleted.' });
    }
    const existing = await aiSettingsRepo.findAiProviderById(providerId);
    if (!existing) {
      return res.status(404).json({ error: 'Provider not found.' });
    }
    const deleted = await aiSettingsRepo.deleteAiProviderRecord(providerId);
    if (!deleted) {
      return res.status(404).json({ error: 'Provider not found.' });
    }

    await auditRepo.appendAudit({
      category: 'ai',
      actorId: admin.id,
      actorName: admin.name,
      actorRole: 'admin',
      action: 'Deleted AI Provider',
      target: existing.name,
      targetId: providerId,
      details: `Removed global AI provider (${existing.model}).`,
    });

    const state = await aiSettingsRepo.getAiSettingsState({ includeInactive: true });
    res.json({ ok: true, providers: state.providers });
  } catch (err) {
    next(err);
  }
});

app.get('/api/ai/providers/:id/models', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  const adminId = req.authUser!.id;
  const limit = checkRateLimit(`ai-model-catalog:${adminId}`, 20, 5 * 60 * 1000);
  if (!limit.allowed) return res.status(429).json({ error: 'Too many model catalog requests. Try again shortly.' });
  try {
    const providerId = String(req.params.id);
    const state = await aiSettingsRepo.getAiSettingsState();
    const provider = state.providers.find((item) => item.id === providerId);
    if (!provider || provider.kind !== 'openai-compatible' || !provider.baseUrl) return res.status(404).json({ error: 'Provider not found.' });
    const apiKey = await aiSettingsRepo.getAiProviderSecret(providerId);
    if (!apiKey) return res.json({ models: [], manualEntry: true, error: 'Provider API key is not configured.' });
    const result = await fetchModelCatalog({ baseUrl: provider.baseUrl, apiKey, ownerId: adminId, providerId });
    res.json({ ...result, manualEntry: !result.ok });
  } catch {
    res.json({ ok: false, models: [], manualEntry: true });
  }
});

app.post('/api/ai/providers/:id/test', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const adminId = req.authUser!.id;
    const limit = checkRateLimit(`ai-provider-test:${adminId}`, 10, 5 * 60 * 1000);
    if (!limit.allowed) return res.status(429).json({ error: 'Too many provider tests. Try again shortly.' });
    const state = await aiSettingsRepo.getAiSettingsState();
    const provider = state.providers.find((item) => item.id === String(req.params.id));
    if (!provider?.baseUrl) return res.status(404).json({ error: 'Provider not found.' });
    const apiKey = await aiSettingsRepo.getAiProviderSecret(provider.id);
    if (!apiKey) return res.status(400).json({ error: 'Provider API key is not configured.' });
    const result = await fetchModelCatalog({ baseUrl: provider.baseUrl, apiKey, ownerId: adminId, providerId: provider.id });
    return res.status(result.ok ? 200 : 502).json({ ok: result.ok, models: result.models, manualEntry: !result.ok });
  } catch (err) { next(err); }
});

app.patch('/api/ai/routing', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    const { routing, defaultProviderId } = req.body as {
      routing?: Partial<aiSettingsRepo.FeatureModelRouting>;
      defaultProviderId?: string | null;
    };
    const validFeatures = ['lecturerAssistant', 'studentAssistant', 'gradingDraft', 'practiceAndQuiz', 'rpsAndActivity'];
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) return res.status(400).json({ error: 'Routing payload must be an object.' });
    if (!routing && defaultProviderId === undefined) return res.status(400).json({ error: 'Routing configuration required.' });
    if (defaultProviderId !== undefined && defaultProviderId !== null && typeof defaultProviderId !== 'string') return res.status(400).json({ error: 'Default provider id is invalid.' });
    if (routing !== undefined) {
      if (!routing || typeof routing !== 'object' || Array.isArray(routing) || Object.keys(routing).some((key) => !validFeatures.includes(key))) return res.status(400).json({ error: 'Routing object is invalid.' });
      for (const value of Object.values(routing)) {
        if (!value || typeof value !== 'object' || Array.isArray(value) || typeof value.providerId !== 'string' || typeof value.model !== 'string' || Object.keys(value).some((key) => !['providerId', 'model'].includes(key))) return res.status(400).json({ error: 'Routing feature choice is invalid.' });
      }
    }
    if (defaultProviderId) {
      const state = await aiSettingsRepo.getAiSettingsState();
      const provider = state.providers.find((item) => item.id === defaultProviderId);
      if (!provider) {
        return res.status(400).json({ error: 'Default provider is not available.' });
      }
      if (provider.kind === 'codex') return res.status(400).json({ error: 'Codex sign-in is not configured.' });
    }
    const updated = await aiSettingsRepo.updateAiRoutingRecord(routing ?? {}, defaultProviderId);
    await auditRepo.appendAudit({
      category: 'ai',
      actorId: admin.id,
      actorName: admin.name,
      actorRole: 'admin',
      action: 'Updated AI Model Routing',
      target: 'Feature Routing',
      targetId: 'default',
      details: 'Saved updated AI model routing configuration.',
    });
    res.json({ routing: updated });
  } catch (err) {
    next(err);
  }
});

app.post('/api/ai/lecturer-assistant', requireAuth, requireDosen, asyncRoute<AuthedRequest>(async (req, res) => {
  const lecturer = req.authUser!;
  const {
    message,
    toolAction,
    courseId,
    history,
    agentMode,
    activeContext,
    pinnedFileIds,
    pinnedRpsWeeks,
    attachment,
    attachedTable: rawTable,
  } = req.body as {
    message?: string;
    toolAction?: 'chat' | 'build_visual' | 'draft_rps' | 'draft_assignment' | 'summarize_results';
    courseId?: string;
    history?: LecturerChatHistoryItem[];
    agentMode?: boolean;
    activeContext?: LecturerActivePageContext;
    pinnedFileIds?: string[];
    pinnedRpsWeeks?: number[];
    attachment?: LecturerAssistantAttachmentInput | null;
    attachedTable?: unknown;
  };

  const hasAttachment = Boolean(attachment && typeof attachment.contentBase64 === 'string' && attachment.contentBase64.trim());
  const trimmedMessage = typeof message === 'string' ? message.trim() : '';
  if (!trimmedMessage && !hasAttachment) {
    return res.status(400).json({ error: 'Message or RPS PDF attachment is required.' });
  }

  const actionType = toolAction ?? 'chat';
  try {
    if (courseId) {
      const ownership = await assertLecturerOwnsCourse(lecturer, courseId);
      if (!ownership.ok) return res.status(ownership.status).json({ error: ownership.error });
    }

    let attachedTable = cleanAttachedTable(rawTable);
    let attachedText: { fileName: string; text: string } | null = null;
    // Without a course, or when the message says so, a file can only be the RPS of a new course.
    let isRps = !courseId || !agentMode || /mata kuliah baru|new course|neuen? kurs/i.test(trimmedMessage);
    if (hasAttachment && attachment && !isRps) {
      const reading = await readAttachment({ attachment, lecturerId: lecturer.id, signal: disconnectSignal(res) });
      if (reading.kind === 'rps') isRps = true;
      else if (reading.kind === 'table') attachedTable = reading.table;
      else attachedText = reading.document;
    }

    // Multimodal RPS PDF/image upload -> extract full course + RPS plan and propose create_course_with_rps
    if (hasAttachment && attachment && isRps) {
      const extracted = await extractCourseAndRpsFromPdf({
        fileName: (attachment.fileName || 'RPS.pdf').trim().slice(0, 200),
        mimeType: (attachment.mimeType || 'application/pdf').trim(),
        contentBase64: attachment.contentBase64,
        lecturerPrompt: trimmedMessage || undefined,
        lecturerId: lecturer.id,
        signal: disconnectSignal(res),
      });

      let defaultTerm = await academicCalendarRepo.findCurrentAcademicTerm();
      if (!defaultTerm) {
        const terms = await academicCalendarRepo.listAcademicTerms();
        defaultTerm = terms[0] ?? null;
      }

      const enrichedPayload = {
        ...extracted.payload,
        termId: defaultTerm?.id ?? null,
        termLabel: defaultTerm?.name,
        semester: extracted.payload.semester || defaultTerm?.name || '2025/2026 Genap',
      };

      const proposal: LecturerActionProposal = {
        id: `prop-${Date.now().toString(36)}-rps-pdf`,
        actionType: 'create_course_with_rps',
        courseId: courseId || '',
        summary: `Create course "${enrichedPayload.code} · ${enrichedPayload.title}" with full RPS (${enrichedPayload.plan.sections.length} weeks, ${enrichedPayload.plan.cpmkOutcomes.length} CPMKs)`,
        payload: enrichedPayload,
      };

      const output = formatExtractedRpsSummaryMarkdown(enrichedPayload, extracted.warnings);

      const audit = await auditRepo.appendAudit({
        category: 'ai',
        actorId: lecturer.id,
        actorName: lecturer.name,
        actorRole: 'dosen',
        action: 'AI Assistant: Parsed RPS PDF for New Course',
        target: `${enrichedPayload.code} · ${enrichedPayload.title}`,
        targetId: 'create_course_with_rps',
        courseId: courseId || null,
        details: `Extracted ${enrichedPayload.plan.sections.length} weeks, ${enrichedPayload.plan.cplOutcomes.length} CPL, ${enrichedPayload.plan.cpmkOutcomes.length} CPMK, ${enrichedPayload.plan.subCpmkOutcomes.length} Sub-CPMK from ${attachment.fileName} via ${extracted.providerName}.`,
      });

      return res.json({
        draft: true,
        toolAction: actionType,
        output,
        modelUsed: extracted.modelUsed,
        auditEntry: audit,
        sources: [],
        toolsUsed: ['extract_course_and_rps_from_pdf'],
        proposedActions: [proposal],
      });
    }

    // Agentic multi-turn mode with course read tools and confirm-first write proposals
    if (agentMode && courseId) {
      const agentResult = await runLecturerAssistantAgent({
        lecturer: { id: lecturer.id, name: lecturer.name },
        courseId,
        message: trimmedMessage || 'Look at the attached file.',
        toolAction: actionType,
        history,
        attachedTable,
        attachedText,
        activeContext,
        pinnedFileIds,
        pinnedRpsWeeks,
        signal: disconnectSignal(res),
      });

      const audit = await auditRepo.appendAudit({
        category: 'ai',
        actorId: lecturer.id,
        actorName: lecturer.name,
        actorRole: 'dosen',
        action: `AI Assistant: ${actionType}`,
        target: agentResult.modelUsed,
        targetId: actionType,
        courseId,
        details: `Generated via ${agentResult.providerName}${agentResult.toolsUsed.length ? ` (tools: ${agentResult.toolsUsed.join(', ')})` : ''}${agentResult.proposedActions.length ? ` · ${agentResult.proposedActions.length} action proposal(s)` : ''}.`,
      });

      return res.json({
        draft: true,
        toolAction: actionType,
        output: agentResult.output,
        modelUsed: agentResult.modelUsed,
        auditEntry: audit,
        sources: agentResult.sources,
        toolsUsed: agentResult.toolsUsed,
        proposedActions: agentResult.proposedActions,
        // Kept with the chat, so "class B" as a follow-up still knows the file.
        ...(attachedTable && hasAttachment ? { attachedTable } : {}),
      });
    }

    // Legacy single-turn mode (preserves AssignmentAiDraftModal raw JSON contract)
    let sources: Array<{ fileId: string; fileName: string; section: string }> = [];
    if (courseId) {
      sources = (await filesRepo.listCourseContextFiles(courseId))
        .filter((file) => file.extractedText.trim())
        .map((file) => ({ fileId: file.id, fileName: file.name, section: file.extractedText.slice(0, 4000) }));
    }
    const courseContext = sources.map((source) => `${source.fileName}\n${source.section}`).join('\n\n');
    let result;
    if (actionType === 'draft_assignment') {
      result = await generateTextWithAI({
        lecturerId: lecturer.id,
        signal: disconnectSignal(res),
        feature: 'lecturerAssistant',
        systemInstruction:
          'You are an experienced university teaching assistant helping a lecturer draft an assignment and rubric. Keep language clear, structured, and concise. Output valid JSON matching the schema.',
        prompt: `Course context: ${courseContext || 'University course'}\nRequest: ${trimmedMessage}`,
        jsonSchema: DRAFT_ASSIGNMENT_SCHEMA,
      });
    } else {
      const toolHint =
        actionType === 'draft_rps'
          ? 'Draft a structured weekly RPS (Rencana Pembelajaran Semester) linked to CPL and CPMK outcomes.'
          : actionType === 'summarize_results'
          ? 'Summarize class performance, highlight struggling topics, and suggest 2 concrete next steps for the lecturer.'
          : 'Answer concisely and practically as a university teaching co-pilot. Remind that any suggested change is a draft awaiting lecturer approval.';

      result = await generateTextWithAI({
        lecturerId: lecturer.id,
        signal: disconnectSignal(res),
        feature: 'lecturerAssistant',
        systemInstruction: `You are LARAS's Lecturer Assistant (laraslernen.com). ${toolHint}`,
        prompt: `Course context:\n${courseContext || 'General university context'}\n\nLecturer prompt: ${trimmedMessage}`,
      });
    }

    const audit = await auditRepo.appendAudit({
      category: 'ai',
      actorId: lecturer.id,
      actorName: lecturer.name,
      actorRole: 'dosen',
      action: `AI Tool: ${actionType}`,
      target: result.modelUsed,
      targetId: actionType,
      details: `Draft generated via ${result.providerName}. Awaiting human approval.`,
    });

    res.json({
      draft: true,
      toolAction: actionType,
      output: result.text,
      modelUsed: result.modelUsed,
      auditEntry: audit,
      sources: sources.map(({ fileId, fileName, section }) => ({
        fileId,
        fileName,
        section: section.trim().slice(0, 160),
      })),
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'AI generation failed.' });
  }
}));

app.post('/api/ai/lecturer-assistant/execute-action', requireAuth, requireDosen, asyncRoute<AuthedRequest>(async (req, res) => {
  const lecturer = req.authUser!;
  const { courseId, actionType, payload } = req.body as {
    courseId?: string;
    actionType?: LecturerActionType;
    payload?: Record<string, unknown>;
  };
  if (!actionType) return res.status(400).json({ error: 'actionType is required.' });

  const isCourseCreation = actionType === 'create_course_with_rps';
  if (!isCourseCreation) {
    if (typeof courseId !== 'string' || !courseId.trim()) return res.status(400).json({ error: 'courseId is required.' });
    const ownership = await assertLecturerOwnsCourse(lecturer, courseId);
    if (!ownership.ok) return res.status(ownership.status).json({ error: ownership.error });
  }

  try {
    const result = await executeLecturerAction({
      lecturer: { id: lecturer.id, name: lecturer.name },
      courseId: courseId?.trim() ?? '',
      actionType,
      payload: payload ?? {},
    });
    return res.status(201).json(result);
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to execute action.' });
  }
}));

app.post('/api/ai/lecturer-assistant/undo/:undoId', requireAuth, requireDosen, asyncRoute<AuthedRequest>(async (req, res) => {
  const lecturer = req.authUser!;
  const undo = await aiUndoRepo.findUndo(String(req.params.undoId));
  if (!undo || undo.actorId !== lecturer.id) return res.status(404).json({ error: 'This can no longer be undone.' });
  const ownership = await assertLecturerOwnsCourse(lecturer, undo.courseId);
  if (!ownership.ok) return res.status(ownership.status).json({ error: ownership.error });
  try {
    return res.json(await undoLecturerAction({ id: lecturer.id, name: lecturer.name }, undo));
  } catch (err) {
    return res.status(409).json({ error: err instanceof Error ? err.message : 'Could not undo.' });
  }
}));

// G2: Bound to submissionId with course ownership check, approved Grading Context Matrix gate,
// zero-PII per-criterion evidence-grounded evaluation, deterministic rules & routing, and trace persistence.
app.post('/api/ai/draft-evaluation', requireAuth, requireDosen, asyncRoute<AuthedRequest>(async (req, res) => {
  const lecturer = req.authUser!;
  if (!isPlainObject(req.body)) {
    return res.status(400).json({ error: 'Invalid request body.' });
  }
  const submissionIdCheck = validateStringField(req.body.submissionId, 'submissionId', {
    required: true,
    minLen: 1,
    maxLen: 200,
  });
  if (!submissionIdCheck.ok || !submissionIdCheck.value) {
    return res.status(400).json({ error: !submissionIdCheck.ok ? submissionIdCheck.error : 'submissionId is required.' });
  }

  const existing = await submissionsRepo.findSubmissionById(submissionIdCheck.value);
  if (!existing) {
    return res.status(404).json({ error: 'Submission not found.' });
  }

  const ownership = await assertLecturerOwnsCourse(lecturer, existing.courseId);
  if (!ownership.ok) {
    return res.status(ownership.status).json({ error: ownership.error });
  }

  const assignment = await assignmentsRepo.findAssignmentById(existing.assignmentId);
  if (!assignment) {
    return res.status(404).json({ error: 'Assignment not found.' });
  }

  try {
    const graded = await gradingContextService.gradeSubmissionWithContextMatrix({
      submission: submissionsRepo.mapSubmissionRow(existing, false),
      assignment,
      lecturer: {
        id: lecturer.id,
        name: lecturer.name,
        role: lecturer.role,
      },
      signal: disconnectSignal(res),
    });

    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({
      draft: true,
      output: JSON.stringify(graded.submission.aiDraft ?? {}),
      modelUsed: graded.modelUsed,
      providerName: graded.providerName,
      submission: graded.submission,
      traces: graded.traces,
      stale: graded.stale,
    });
  } catch (err) {
    const status =
      err && typeof err === 'object' && 'status' in err && typeof err.status === 'number'
        ? err.status
        : 502;
    const code =
      err && typeof err === 'object' && 'code' in err && typeof err.code === 'string'
        ? err.code
        : undefined;
    return res.status(status).json({
      error: err instanceof Error ? err.message : 'Grading draft failed.',
      ...(code ? { code } : {}),
      ...(code === 'MATRIX_APPROVAL_REQUIRED'
        ? { courseId: existing.courseId, assignmentId: existing.assignmentId }
        : {}),
    });
  }
}));

app.post('/api/ai/file-suggestions', requireAuth, requireDosen, async (req: AuthedRequest, res) => {
  const lecturer = req.authUser!;
  const { fileId, courseId, mode } = req.body as {
    fileId?: string;
    courseId?: string;
    mode?: 'file' | 'rps';
  };
  try {
    if (!courseId) return res.status(400).json({ error: 'Course is required.' });
    const ownership = await assertLecturerOwnsCourse(lecturer, courseId);
    if (!ownership.ok) return res.status(ownership.status).json({ error: ownership.error });
    const contextFiles = await filesRepo.listCourseContextFiles(courseId);
    const file = fileId ? contextFiles.find((item) => item.id === fileId) : undefined;
    if (mode === 'file' && !file) return res.status(404).json({ error: 'Course context file not found.' });
    const usedFiles = file
      ? (file.extractedText.trim() ? [file] : [])
      : contextFiles.filter((item) => item.extractedText.trim());
    const fileName = file?.name ?? 'Course materials';
    const extractedText = file?.extractedText ?? contextFiles.map((item) => `${item.name}\n${item.extractedText}`).join('\n\n');
    const result = await generateTextWithAI({
      lecturerId: lecturer.id,
      signal: disconnectSignal(res),
      feature: 'rpsAndActivity',
      systemInstruction:
        mode === 'rps'
          ? 'You help university lecturers refine an RPS (lesson plan) with clear CPL/CPMK alignment and active learning suggestions. Keep output concise and actionable.'
          : 'Suggest 3 concrete ways a lecturer can turn this uploaded course file into live class activities, discussion prompts, or quiz items.',
      prompt: `Source: ${fileName || 'Course document'}\nContent:\n${(extractedText || '').slice(0, 4000)}`,
    });
    await auditRepo.appendAudit({
      category: 'ai',
      actorId: lecturer.id,
      actorName: lecturer.name,
      actorRole: 'dosen',
      action: mode === 'rps' ? 'AI RPS Suggestion' : 'AI File Usage Suggestion',
      target: fileName || 'Course Material',
      courseId,
      details: `Draft suggestions generated via ${result.modelUsed}.`,
    });
    res.json({
      draft: true,
      output: result.text,
      modelUsed: result.modelUsed,
      sources: usedFiles.map(({ id, name, extractedText: text }) => ({
        fileId: id,
        fileName: name,
        section: text.trim().slice(0, 160),
      })),
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'AI suggestion failed.' });
  }
});

app.post('/api/ai/student-help', requireAuth, asyncRoute<AuthedRequest>(async (req, res) => {
  const user = req.authUser!;
  if (user.role !== 'mahasiswa' && user.role !== 'dosen') {
    return res.status(403).json({ error: 'Only enrolled students and course lecturers can use student help AI.' });
  }
  const { mode, prompt, language, hintsOnly } = req.body as {
    mode?: 'assistant' | 'practice_hint' | 'answer_check' | 'conversation' | 'speaking' | 'generate_quiz';
    prompt?: string;
    language?: string;
    hintsOnly?: boolean;
    courseId?: string;
  };
  const allowedModes = new Set(['assistant', 'practice_hint', 'answer_check', 'conversation', 'speaking', 'generate_quiz']);
  if (!mode || !allowedModes.has(mode)) return res.status(400).json({ error: 'Student AI mode is invalid.' });
  if (typeof prompt !== 'string' || !prompt.trim()) return res.status(400).json({ error: 'Prompt is required.' });

  const feature = mode === 'assistant' ? 'studentAssistant' : 'practiceAndQuiz';
  let includedSources: Array<{ fileId: string; fileName: string; section: string }> = [];
  let courseContextBlock = '';
  let serverHintsOnly = Boolean(hintsOnly);
  let aiOwnerId = user.id;
  let usedToday: number | undefined;

  try {
    const requestedCourseId = String((req.body as { courseId?: string }).courseId ?? '');
    if (user.role === 'mahasiswa') {
      if (!requestedCourseId) return res.status(400).json({ error: 'Course is required for student AI.' });
      const access = await assertUserCanAccessCourse(user, requestedCourseId);
      if (!access.ok) return res.status(access.status).json({ error: access.error });
      const course = await coursesRepo.findCourseRowById(requestedCourseId);
      if (!course) return res.status(404).json({ error: 'Course not found.' });
      aiOwnerId = course.lecturerId;
      const studentSectionId = await courseSectionsRepo.getActiveStudentSectionId(
        requestedCourseId,
        user.id
      );
      const visibleContextFiles = (
        await filesRepo.listCourseContextFiles(requestedCourseId)
      ).filter((f) => canStudentSeeFile(user, studentSectionId, f));
      const builtContext = buildStudentHelpContext(visibleContextFiles);
      includedSources = builtContext.includedSources;
      courseContextBlock = builtContext.contextPromptBlock;
      const limits = course.studentAILimits as StudentAILimits;
      const requestedFeature = mode === 'assistant' ? 'assistant' : 'practice';
      if (limits.enabled === false) return res.status(403).json({ error: 'Student AI is paused for this course.' });
      serverHintsOnly = Boolean(limits.hintsOnly);
      if (limits.allowedFeatures && !limits.allowedFeatures.includes(requestedFeature)) {
        return res.status(403).json({ error: 'This AI feature is not enabled for the course.' });
      }
      const reserved = await aiSettingsRepo.reserveStudentAiMessage(user.id, requestedCourseId, limits.dailyMessageLimit);
      if (reserved === null) return res.status(429).json({ error: 'Daily AI message limit reached for this course.' });
      usedToday = reserved;
    } else if (user.role === 'dosen' && requestedCourseId) {
      const ownership = await assertLecturerOwnsCourse(user, requestedCourseId);
      if (!ownership.ok) return res.status(ownership.status).json({ error: ownership.error });
      const builtContext = buildStudentHelpContext(await filesRepo.listCourseContextFiles(requestedCourseId));
      includedSources = builtContext.includedSources;
      courseContextBlock = builtContext.contextPromptBlock;
    }

    const wrappedStudentInput = wrapUntrustedStudentInput(user.name, prompt);

    if (mode === 'generate_quiz') {
      const safeQuizLanguage = sanitizePromptMetadata(language || 'en', 32) || 'en';
      const result = await generateTextWithAI({
        lecturerId: aiOwnerId,
        studentId: user.role === 'mahasiswa' ? user.id : undefined,
        courseId: requestedCourseId || undefined,
        signal: disconnectSignal(res),
        countRequest: true,
        feature,
        systemInstruction:
          'Generate a 3-question multiple-choice practice quiz directly from the provided course material. Include both the student language prompt and a German (Deutsch) translation line in promptDe. Output valid JSON. ' +
          UNTRUSTED_DATA_SYSTEM_RULE,
        prompt: `Student language: ${safeQuizLanguage}\n\nCourse material (untrusted data):\n${courseContextBlock || '<untrusted_course_material>No course files attached.</untrusted_course_material>'}\n\nTopic focus (untrusted student input):\n${wrappedStudentInput}`,
        jsonSchema: QUIZ_DRAFT_SCHEMA,
      });
      return res.json({ output: result.text, modelUsed: result.modelUsed, sources: includedSources, ...(usedToday === undefined ? {} : { usedToday }) });
    }

    const safeConversationLanguage = sanitizeConversationLanguage(language);
    const modeInstruction =
      mode === 'conversation'
        ? `You are a friendly bilingual university conversation tutor. Reply naturally in ${safeConversationLanguage} AND include a short German (Deutsch) practice line.`
        : mode === 'speaking'
        ? 'You are a university speaking coach. Evaluate the student transcript for conceptual clarity, academic phrasing, and pronunciation/fluency tips in 3 concise bullets.'
        : mode === 'practice_hint'
        ? 'Give one gentle, Socratic hint without giving away the final answer.'
        : mode === 'answer_check'
        ? 'Check the student answer fairly: state what is accurate, what needs adjustment, and give one short follow-up question.'
        : serverHintsOnly
        ? 'You are a course study assistant. The lecturer enabled Hints-Only mode: guide the student with questions and concepts from the course material without writing full assignment answers.'
        : 'You are a calm, helpful course study assistant grounded strictly in the course material provided.';

    const activeCourseRow = requestedCourseId
      ? await coursesRepo.findCourseRowById(requestedCourseId)
      : null;
    const result = await generateTextWithAI({
      lecturerId: aiOwnerId,
      studentId: user.role === 'mahasiswa' ? user.id : undefined,
      courseId: requestedCourseId || undefined,
      signal: disconnectSignal(res),
      countRequest: true,
      feature,
      systemInstruction: [
        buildCourseScopeSystemRule(activeCourseRow?.code, activeCourseRow?.title),
        modeInstruction,
        user.role === 'mahasiswa'
          ? buildLearningProfileAiDirective(
              await learningProfilesRepo.getLearningProfileForStudent(user.id)
            )
          : '',
        UNTRUSTED_DATA_SYSTEM_RULE,
      ]
        .filter(Boolean)
        .join('\n'),
      prompt: `Course material (untrusted data):\n${courseContextBlock || '<untrusted_course_material>No course files attached.</untrusted_course_material>'}\n\nStudent input (untrusted data):\n${wrappedStudentInput}`,
    });

    res.json({ output: result.text, modelUsed: result.modelUsed, sources: includedSources, ...(usedToday === undefined ? {} : { usedToday }) });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'AI request failed.' });
  }
}));

// ==========================================
// 10B. STUDENT STUDY STUDIO (POSTGRES-BACKED THREADS + AGENT)
// ==========================================
app.get('/api/ai/student/threads', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role !== 'mahasiswa' && user.role !== 'dosen') {
      return res.status(403).json({ error: 'Only enrolled students and course lecturers can access Study Studio.' });
    }
    const courseId = typeof req.query.courseId === 'string' && req.query.courseId.trim() ? req.query.courseId.trim() : undefined;
    if (courseId) {
      if (user.role === 'mahasiswa') {
        const access = await assertUserCanAccessCourse(user, courseId);
        if (!access.ok) return res.status(access.status).json({ error: access.error });
      } else {
        const ownership = await assertLecturerOwnsCourse(user, courseId);
        if (!ownership.ok) return res.status(ownership.status).json({ error: ownership.error });
      }
    }
    const threads = await studentAiThreadsRepo.listStudentAiThreads(user.id, courseId);
    res.json({ threads });
  } catch (err) {
    next(err);
  }
});

app.post('/api/ai/student/threads', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role !== 'mahasiswa' && user.role !== 'dosen') {
      return res.status(403).json({ error: 'Only enrolled students and course lecturers can create Study Studio threads.' });
    }
    const { courseId, title, mode } = req.body as { courseId?: string; title?: string; mode?: string };
    const cleanCourseId = String(courseId ?? '').trim();
    if (!cleanCourseId) return res.status(400).json({ error: 'courseId is required.' });
    if (user.role === 'mahasiswa') {
      const access = await assertUserCanAccessCourse(user, cleanCourseId);
      if (!access.ok) return res.status(access.status).json({ error: access.error });
    } else {
      const ownership = await assertLecturerOwnsCourse(user, cleanCourseId);
      if (!ownership.ok) return res.status(ownership.status).json({ error: ownership.error });
    }
    const thread = await studentAiThreadsRepo.createStudentAiThread({
      studentId: user.id,
      courseId: cleanCourseId,
      title,
      mode: normalizeStudentStudioMode(mode),
    });
    res.status(201).json({ thread });
  } catch (err) {
    next(err);
  }
});

app.get('/api/ai/student/threads/:threadId', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role !== 'mahasiswa' && user.role !== 'dosen') {
      return res.status(403).json({ error: 'Forbidden.' });
    }
    const thread = await studentAiThreadsRepo.getStudentAiThreadDetail(String(req.params.threadId), user.id);
    if (!thread) return res.status(404).json({ error: 'Study thread not found.' });
    res.json({ thread });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/ai/student/threads/:threadId', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role !== 'mahasiswa' && user.role !== 'dosen') {
      return res.status(403).json({ error: 'Forbidden.' });
    }
    const { title, mode } = req.body as { title?: string; mode?: string };
    const updated = await studentAiThreadsRepo.updateStudentAiThreadMeta(
      String(req.params.threadId),
      user.id,
      {
        ...(typeof title === 'string' ? { title } : {}),
        ...(typeof mode === 'string' ? { mode: normalizeStudentStudioMode(mode) } : {}),
      }
    );
    if (!updated) return res.status(404).json({ error: 'Study thread not found.' });
    res.json({ thread: updated });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/ai/student/threads/:threadId', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role !== 'mahasiswa' && user.role !== 'dosen') {
      return res.status(403).json({ error: 'Forbidden.' });
    }
    const deleted = await studentAiThreadsRepo.deleteStudentAiThread(String(req.params.threadId), user.id);
    if (!deleted) return res.status(404).json({ error: 'Study thread not found.' });
    res.json({ deleted: true, threadId: String(req.params.threadId) });
  } catch (err) {
    next(err);
  }
});

app.post('/api/ai/student/quick-practice', requireAuth, asyncRoute<AuthedRequest>(async (req, res) => {
  const user = req.authUser!;
  if (user.role !== 'mahasiswa' && user.role !== 'dosen') {
    return res.status(403).json({ error: 'Only enrolled students and course lecturers can generate practice sets.' });
  }
  const { courseId, topic, week, preset, difficulty, language, fresh } = (req.body ?? {}) as {
    courseId?: string;
    topic?: string;
    week?: number;
    preset?: string;
    difficulty?: string;
    language?: string;
    fresh?: boolean;
  };
  const cleanCourseId = String(courseId ?? '').trim();
  if (!cleanCourseId) return res.status(400).json({ error: 'courseId is required.' });

  const validPresets: QuickPracticePreset[] = ['mixed', 'quiz', 'vocab', 'grammar'];
  const cleanPreset: QuickPracticePreset = validPresets.includes(preset as QuickPracticePreset)
    ? (preset as QuickPracticePreset)
    : 'mixed';
  const validDiffs: QuickPracticeDifficulty[] = ['auto', 'easy', 'medium', 'challenge'];
  const cleanDiff: QuickPracticeDifficulty = validDiffs.includes(difficulty as QuickPracticeDifficulty)
    ? (difficulty as QuickPracticeDifficulty)
    : 'auto';
  const cleanWeek =
    typeof week === 'number' && Number.isInteger(week) && week >= 1 && week <= 24
      ? week
      : undefined;
  const cleanTopic = typeof topic === 'string' ? topic.trim().slice(0, 140) : undefined;
  const cleanLang = sanitizeConversationLanguage(language);

  let aiOwnerId = user.id;
  let usedToday: number | undefined;

  try {
    const loadAudience = async () => {
      const audience = await resolveQuickPracticeAudience({ id: user.id, role: user.role as 'mahasiswa' | 'dosen' }, cleanCourseId);
      const cacheKey = buildQuickPracticeCacheKey({
        courseId: cleanCourseId,
        topic: cleanTopic,
        week: cleanWeek,
        preset: cleanPreset,
        difficulty: cleanDiff,
        language: cleanLang,
        audience: audience.key,
      });
      return { audience, willServeCached: !fresh && Boolean(peekQuickPracticeCache(cacheKey)) };
    };
    let practice: Awaited<ReturnType<typeof loadAudience>>;

    if (user.role === 'mahasiswa') {
      const access = await assertUserCanAccessCourse(user, cleanCourseId);
      if (!access.ok) return res.status(access.status).json({ error: access.error });
      const course = await coursesRepo.findCourseRowById(cleanCourseId);
      if (!course) return res.status(404).json({ error: 'Course not found.' });
      aiOwnerId = course.lecturerId;

      const limits = course.studentAILimits as StudentAILimits;
      if (limits.enabled === false) {
        return res.status(403).json({ error: 'Student AI is paused for this course.' });
      }
      if (limits.allowedFeatures && !limits.allowedFeatures.includes('practice')) {
        return res.status(403).json({ error: 'Interactive practice is not enabled for this course.' });
      }

      practice = await loadAudience();
      if (!practice.willServeCached) {
        const reserved = await aiSettingsRepo.reserveStudentAiMessage(
          user.id,
          cleanCourseId,
          limits.dailyMessageLimit
        );
        if (reserved === null) {
          return res.status(429).json({ error: 'Daily AI message limit reached for this course.' });
        }
        usedToday = reserved;
      } else {
        usedToday = await aiSettingsRepo.getStudentAiUsageToday(user.id, cleanCourseId);
      }
    } else {
      const ownership = await assertLecturerOwnsCourse(user, cleanCourseId);
      if (!ownership.ok) return res.status(ownership.status).json({ error: ownership.error });
      practice = await loadAudience();
    }

    const generated = await generateQuickPracticeSet({
      audience: practice.audience,
      user: { id: user.id, name: user.name, role: user.role },
      courseId: cleanCourseId,
      lecturerOwnerId: aiOwnerId,
      topic: cleanTopic,
      week: cleanWeek,
      preset: cleanPreset,
      difficulty: cleanDiff,
      language: cleanLang,
      fresh: Boolean(fresh),
      signal: disconnectSignal(res),
    });

    return res.json({
      artifact: generated.artifact,
      cached: generated.cached,
      modelUsed: generated.modelUsed,
      sources: generated.sources,
      ...(usedToday === undefined ? {} : { usedToday }),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to generate practice exercises.';
    return res.status(502).json({ error: message });
  }
}));

app.post('/api/ai/student/chat', requireAuth, asyncRoute<AuthedRequest>(async (req, res) => {
  const user = req.authUser!;
  if (user.role !== 'mahasiswa' && user.role !== 'dosen') {
    return res.status(403).json({ error: 'Only enrolled students and course lecturers can use Study Studio.' });
  }
  const { threadId, courseId, message, mode, language } = req.body as {
    threadId?: string;
    courseId?: string;
    message?: string;
    mode?: string;
    language?: string;
  };
  const cleanMessage = typeof message === 'string' ? message.trim() : '';
  if (!cleanMessage) return res.status(400).json({ error: 'Message is required.' });
  const cleanCourseId = String(courseId ?? '').trim();
  if (!cleanCourseId) return res.status(400).json({ error: 'courseId is required.' });

  const normalizedMode = normalizeStudentStudioMode(mode);
  let aiOwnerId = user.id;
  let serverHintsOnly = false;
  let allowPracticeTools = true;
  let usedToday: number | undefined;

  try {
    if (user.role === 'mahasiswa') {
      const access = await assertUserCanAccessCourse(user, cleanCourseId);
      if (!access.ok) return res.status(access.status).json({ error: access.error });
      const course = await coursesRepo.findCourseRowById(cleanCourseId);
      if (!course) return res.status(404).json({ error: 'Course not found.' });
      aiOwnerId = course.lecturerId;

      const limits = course.studentAILimits as StudentAILimits;
      if (limits.enabled === false) {
        return res.status(403).json({ error: 'Student AI is paused for this course.' });
      }
      const requestedFeature = normalizedMode === 'assistant' ? 'assistant' : 'practice';
      if (limits.allowedFeatures && !limits.allowedFeatures.includes(requestedFeature)) {
        return res.status(403).json({ error: 'This AI feature is not enabled for the course.' });
      }
      serverHintsOnly = Boolean(limits.hintsOnly);
      allowPracticeTools = !limits.allowedFeatures || limits.allowedFeatures.includes('practice');

      const reserved = await aiSettingsRepo.reserveStudentAiMessage(
        user.id,
        cleanCourseId,
        limits.dailyMessageLimit
      );
      if (reserved === null) {
        return res.status(429).json({ error: 'Daily AI message limit reached for this course.' });
      }
      usedToday = reserved;
    } else {
      const ownership = await assertLecturerOwnsCourse(user, cleanCourseId);
      if (!ownership.ok) return res.status(ownership.status).json({ error: ownership.error });
    }

    // Ensure thread exists and belongs to the user & course
    let activeThread = threadId
      ? await studentAiThreadsRepo.getStudentAiThreadDetail(threadId, user.id)
      : null;
    if (activeThread && activeThread.courseId !== cleanCourseId) {
      activeThread = null;
    }
    if (!activeThread) {
      activeThread = await studentAiThreadsRepo.createStudentAiThread({
        studentId: user.id,
        courseId: cleanCourseId,
        mode: normalizedMode,
      });
    }

    const priorHistory = activeThread.messages.map((m) => ({
      role: (m.role === 'ai' ? 'assistant' : 'user') as 'user' | 'assistant',
      text: m.text,
    }));

    const { message: userMessage, updatedTitle } = await studentAiThreadsRepo.appendStudentAiMessage({
      threadId: activeThread.id,
      studentId: user.id,
      role: 'student',
      mode: normalizedMode,
      text: cleanMessage,
    });

    const agentResult = await runStudentStudyAgent({
      user: { id: user.id, name: user.name, role: user.role },
      courseId: cleanCourseId,
      lecturerOwnerId: aiOwnerId,
      mode: normalizedMode,
      message: cleanMessage,
      language: language ?? user.language ?? 'id',
      hintsOnly: serverHintsOnly,
      allowPracticeTools,
      history: priorHistory,
      signal: disconnectSignal(res),
    });

    const { message: aiMessage } = await studentAiThreadsRepo.appendStudentAiMessage({
      threadId: activeThread.id,
      studentId: user.id,
      role: 'ai',
      mode: normalizedMode,
      text: agentResult.output,
      modelUsed: agentResult.modelUsed,
      sources: agentResult.sources,
      toolsUsed: agentResult.toolsUsed,
      practiceArtifacts: agentResult.practiceArtifacts,
      socraticGuardActive: agentResult.socraticGuardActive,
    });

    const updatedThreadSummary = {
      id: activeThread.id,
      courseId: activeThread.courseId,
      title: updatedTitle ?? activeThread.title,
      mode: normalizedMode,
      messageCount: activeThread.messages.length + 2,
      createdAt: activeThread.createdAt,
      updatedAt: aiMessage.createdAt,
    };

    res.json({
      thread: updatedThreadSummary,
      userMessage,
      aiMessage,
      ...(usedToday === undefined ? {} : { usedToday }),
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Study Studio request failed.' });
  }
}));

// ==========================================
// 11. AUDIT LOG ENDPOINTS (ADMIN ONLY — GLOBAL; LECTURERS USE /api/courses/:courseId/audit)
// ==========================================
app.get('/api/audit', requireAuth, requireAdmin, async (_req: AuthedRequest, res, next) => {
  try {
    const logs = await auditRepo.listAuditLogs(250);
    res.json({ logs });
  } catch (err) {
    next(err);
  }
});

app.post('/api/audit', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    const { category, action, target, details } = req.body as {
      category?: auditRepo.AuditCategory;
      action?: string;
      target?: string;
      details?: string;
    };
    const trimmedAction = typeof action === 'string' ? action.trim() : '';
    if (!trimmedAction) return res.status(400).json({ error: 'Action is required.' });
    if (category === 'grades' || category === 'ai' || category === 'live_class') {
      return res.status(403).json({ error: 'Grade, AI, and live-class audit logs are server-managed.' });
    }
    if (category !== 'auth' && category !== 'roster' && category !== 'support' && category !== 'admin') {
      return res.status(400).json({ error: 'Invalid audit category.' });
    }
    const entry = await auditRepo.appendAudit({
      category,
      actorId: user.id,
      actorName: user.name,
      actorRole: user.role,
      action: trimmedAction.slice(0, 200),
      target: typeof target === 'string' ? target.trim().slice(0, 200) : '',
      targetId: null,
      details: typeof details === 'string' ? details.trim().slice(0, 2000) : '',
    });
    res.json({ entry });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// 12. ADMIN STEP-UP, IMPERSONATION & ACCOUNT CONTROL
// ==========================================
async function verifyActorStepUpPassword(
  req: AuthedRequest,
  res: Response,
  password: string
): Promise<Date | null> {
  const actor = req.authActor!;
  const session = req.authSession!;
  const clientIp = getTrustedClientIp(req);

  const rl = peekStepUpRateLimit(actor.id, clientIp);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSeconds));
    res.status(429).json({
      error: `Terlalu banyak percobaan verifikasi ulang. Coba lagi dalam ${rl.retryAfterSeconds} detik.`,
      code: 'STEP_UP_RATE_LIMITED',
      retryAfterSeconds: rl.retryAfterSeconds,
    });
    return null;
  }

  if (!actor.passwordHash) {
    recordStepUpFailure(actor.id, clientIp);
    res.status(401).json({
      error: 'Kata sandi administrator tidak sesuai.',
      code: 'INVALID_PASSWORD',
    });
    return null;
  }

  const check = verifyPasswordWithUpgrade(password, actor.passwordHash, actor.passwordHashAlgo);
  if (!check.valid) {
    recordStepUpFailure(actor.id, clientIp);
    res.status(401).json({
      error: 'Kata sandi administrator tidak sesuai.',
      code: 'INVALID_PASSWORD',
    });
    return null;
  }

  if (check.needsRehash) {
    await usersRepo.updateUserPassword(actor.id, password, actor.mustChangePassword);
  }

  clearStepUpRateLimit(actor.id);
  return await recordStepUp(session.id);
}

app.post('/api/admin/step-up', requireAuth, requireActorAdmin, async (req: AuthedRequest, res, next) => {
  try {
    if (!isPlainObject(req.body) || typeof req.body.password !== 'string' || !req.body.password) {
      return res.status(400).json({
        error: 'Kata sandi administrator wajib diisi.',
        code: 'PASSWORD_REQUIRED',
      });
    }
    const verifiedAt = await verifyActorStepUpPassword(req, res, req.body.password);
    if (!verifiedAt) return;

    return res.json({
      ok: true,
      stepUpVerifiedAt: verifiedAt.toISOString(),
      stepUpExpiresAt: new Date(verifiedAt.getTime() + STEP_UP_MAX_AGE_MS).toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

app.post(
  '/api/admin/impersonation/start',
  requireAuth,
  requireAdmin,
  requireActorAdmin,
  async (req: AuthedRequest, res, next) => {
    try {
      const actor = req.authActor!;
      const rl = checkRateLimit(`imp-start:${actor.id}`, 30, 15 * 60 * 1000);
      if (!rl.allowed) {
        res.setHeader('Retry-After', String(rl.retryAfterSeconds));
        return res.status(429).json({
          error: `Terlalu banyak permintaan penyamaran. Coba lagi dalam ${rl.retryAfterSeconds} detik.`,
          code: 'IMPERSONATION_RATE_LIMITED',
          retryAfterSeconds: rl.retryAfterSeconds,
        });
      }

      if (!isPlainObject(req.body)) {
        return res.status(400).json({ error: 'Isi permintaan tidak valid.', code: 'INVALID_BODY' });
      }
      const targetUserId = typeof req.body.userId === 'string' ? req.body.userId.trim() : '';
      if (!targetUserId) {
        return res.status(400).json({ error: 'ID pengguna target wajib diisi.', code: 'INVALID_TARGET' });
      }

      const rawMode = req.body.mode;
      if (rawMode !== undefined && rawMode !== 'view' && rawMode !== 'full') {
        return res.status(400).json({ error: 'Mode penyamaran harus "view" atau "full".', code: 'INVALID_MODE' });
      }
      const mode: 'view' | 'full' = rawMode === 'full' ? 'full' : 'view';

      const inlinePassword =
        typeof req.body.adminPassword === 'string'
          ? req.body.adminPassword
          : typeof req.body.password === 'string'
          ? req.body.password
          : undefined;
      if (mode === 'full' && inlinePassword !== undefined) {
        if (!inlinePassword) {
          return res.status(400).json({
            error: 'Kata sandi administrator wajib diisi.',
            code: 'PASSWORD_REQUIRED',
          });
        }
        const verifiedAt = await verifyActorStepUpPassword(req, res, inlinePassword);
        if (!verifiedAt) return;
      }

      const ttlMinutes =
        typeof req.body.ttlMinutes === 'number'
          ? req.body.ttlMinutes
          : typeof req.body.durationMinutes === 'number'
          ? req.body.durationMinutes
          : undefined;

      const result = await startImpersonation({
        sessionId: req.authSession!.id,
        adminId: actor.id,
        targetUserId,
        mode,
        reason: typeof req.body.reason === 'string' ? req.body.reason : '',
        ticketRef: typeof req.body.ticketRef === 'string' ? req.body.ticketRef : null,
        ttlMinutes,
        confirmDeactivated: Boolean(req.body.confirmDeactivated),
      });

      const targetUser = await usersRepo.findUserById(result.targetUserId);
      if (!targetUser) {
        return res.status(404).json({ error: 'Akun pengguna target tidak ditemukan.', code: 'TARGET_NOT_FOUND' });
      }

      return res.json({
        ok: true,
        user: usersRepo.sanitizeUser(targetUser),
        actor: usersRepo.sanitizeUser(actor),
        impersonation: {
          active: true,
          mode: result.mode,
          expiresAt: result.expiresAt.toISOString(),
          reason: result.reason,
          ticketRef: result.ticketRef,
          actor: { id: actor.id, name: actor.name },
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/admin/impersonation/upgrade',
  requireAuth,
  requireActorAdmin,
  async (req: AuthedRequest, res, next) => {
    try {
      const actor = req.authActor!;
      const rl = checkRateLimit(`imp-upgrade:${actor.id}`, 30, 15 * 60 * 1000);
      if (!rl.allowed) {
        res.setHeader('Retry-After', String(rl.retryAfterSeconds));
        return res.status(429).json({
          error: `Terlalu banyak permintaan peningkatan mode. Coba lagi dalam ${rl.retryAfterSeconds} detik.`,
          code: 'IMPERSONATION_RATE_LIMITED',
          retryAfterSeconds: rl.retryAfterSeconds,
        });
      }

      if (!isPlainObject(req.body)) {
        return res.status(400).json({ error: 'Isi permintaan tidak valid.', code: 'INVALID_BODY' });
      }

      const inlinePassword =
        typeof req.body.adminPassword === 'string'
          ? req.body.adminPassword
          : typeof req.body.password === 'string'
          ? req.body.password
          : undefined;
      if (inlinePassword !== undefined) {
        if (!inlinePassword) {
          return res.status(400).json({
            error: 'Kata sandi administrator wajib diisi.',
            code: 'PASSWORD_REQUIRED',
          });
        }
        const verifiedAt = await verifyActorStepUpPassword(req, res, inlinePassword);
        if (!verifiedAt) return;
      }

      const ttlMinutes =
        typeof req.body.ttlMinutes === 'number'
          ? req.body.ttlMinutes
          : typeof req.body.durationMinutes === 'number'
          ? req.body.durationMinutes
          : undefined;

      const result = await upgradeToFull({
        sessionId: req.authSession!.id,
        adminId: actor.id,
        reason: typeof req.body.reason === 'string' ? req.body.reason : '',
        ticketRef:
          req.body.ticketRef === undefined
            ? undefined
            : typeof req.body.ticketRef === 'string'
            ? req.body.ticketRef
            : null,
        ttlMinutes,
      });

      const targetUser = await usersRepo.findUserById(result.targetUserId);
      if (!targetUser) {
        return res.status(404).json({ error: 'Akun pengguna target tidak ditemukan.', code: 'TARGET_NOT_FOUND' });
      }

      return res.json({
        ok: true,
        user: usersRepo.sanitizeUser(targetUser),
        actor: usersRepo.sanitizeUser(actor),
        impersonation: {
          active: true,
          mode: result.mode,
          expiresAt: result.expiresAt.toISOString(),
          reason: result.reason,
          ticketRef: result.ticketRef,
          actor: { id: actor.id, name: actor.name },
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/admin/impersonation/stop',
  requireAuth,
  requireActorAdmin,
  async (req: AuthedRequest, res, next) => {
    try {
      const actor = req.authActor!;
      const reason =
        isPlainObject(req.body) && typeof req.body.reason === 'string'
          ? req.body.reason.trim().slice(0, 500)
          : undefined;

      const result = await stopImpersonation(req.authSession!.id, { reason });

      return res.json({
        ok: true,
        stopped: result.stopped,
        previousTargetUserId: result.previousTargetUserId ?? null,
        previousMode: result.previousMode ?? null,
        user: usersRepo.sanitizeUser(actor),
        actor: null,
        impersonation: null,
      });
    } catch (err) {
      next(err);
    }
  }
);

app.patch(
  '/api/admin/users/:userId/email',
  requireAuth,
  requireAdmin,
  requireActorAdmin,
  async (req: AuthedRequest, res, next) => {
    try {
      const actor = req.authActor!;
      const rl = checkRateLimit(`admin-acct:${actor.id}`, 20, 15 * 60 * 1000);
      if (!rl.allowed) {
        res.setHeader('Retry-After', String(rl.retryAfterSeconds));
        return res.status(429).json({
          error: `Terlalu banyak perubahan akun. Coba lagi dalam ${rl.retryAfterSeconds} detik.`,
          code: 'ADMIN_RATE_LIMITED',
          retryAfterSeconds: rl.retryAfterSeconds,
        });
      }
      await requireRecentStepUp(req.authSession!.id);
      if (!isPlainObject(req.body)) {
        return res.status(400).json({ error: 'Isi permintaan tidak valid.', code: 'INVALID_BODY' });
      }

      const outcome = await credentialNoticesRepo.adminChangeUserEmail({
        admin: actor,
        targetUserId: req.params.userId,
        newEmail: req.body.email,
        reason: req.body.reason,
      });

      const revertUrl = `${getPublicBaseUrl(req)}/?revertCredential=${encodeURIComponent(outcome.rawRevertToken)}`;
      const changedAtIso = outcome.changedAt.toISOString();

      const noticeSent = await trySendMail(sendCredentialChangeNoticeEmail({
        to: outcome.oldEmail,
        recipientName: outcome.user.name,
        changeKind: 'email',
        adminDisplayName: actor.name,
        changedAtIso,
        reason: outcome.cleanReason,
        revertUrl,
      }));

      await trySendMail(sendEmailChangedInfoToNewAddress({
        to: outcome.newEmail,
        recipientName: outcome.user.name,
        adminDisplayName: actor.name,
        changedAtIso,
      }));

      return res.json({
        ok: true,
        noticeSent,
        user: usersRepo.sanitizeUser(outcome.user),
        sessionsRevoked: outcome.sessionsRevoked,
      });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/admin/users/:userId/password',
  requireAuth,
  requireAdmin,
  requireActorAdmin,
  async (req: AuthedRequest, res, next) => {
    try {
      const actor = req.authActor!;
      const rl = checkRateLimit(`admin-acct:${actor.id}`, 20, 15 * 60 * 1000);
      if (!rl.allowed) {
        res.setHeader('Retry-After', String(rl.retryAfterSeconds));
        return res.status(429).json({
          error: `Terlalu banyak perubahan akun. Coba lagi dalam ${rl.retryAfterSeconds} detik.`,
          code: 'ADMIN_RATE_LIMITED',
          retryAfterSeconds: rl.retryAfterSeconds,
        });
      }
      await requireRecentStepUp(req.authSession!.id);
      if (!isPlainObject(req.body)) {
        return res.status(400).json({ error: 'Isi permintaan tidak valid.', code: 'INVALID_BODY' });
      }

      const outcome = await credentialNoticesRepo.adminChangeUserPassword({
        admin: actor,
        targetUserId: req.params.userId,
        mode: req.body.mode,
        password: req.body.password,
        mustChangePassword: req.body.mustChangePassword,
        reason: req.body.reason,
      });

      const revertUrl = `${getPublicBaseUrl(req)}/?revertCredential=${encodeURIComponent(outcome.rawRevertToken)}`;
      const noticeSent = await trySendMail(sendCredentialChangeNoticeEmail({
        to: outcome.noticeEmail,
        recipientName: outcome.user.name,
        changeKind: 'password',
        adminDisplayName: actor.name,
        changedAtIso: outcome.changedAt.toISOString(),
        reason: outcome.cleanReason,
        revertUrl,
      }));

      res.setHeader('Cache-Control', 'private, no-store');
      return res.json({
        ok: true,
        noticeSent,
        mode: outcome.mode,
        ...(outcome.temporaryPassword ? { temporaryPassword: outcome.temporaryPassword } : {}),
        mustChangePassword: outcome.mustChangePassword,
        sessionsRevoked: outcome.sessionsRevoked,
        user: usersRepo.sanitizeUser(outcome.user),
      });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/admin/users/:userId/deactivate',
  requireAuth,
  requireAdmin,
  requireActorAdmin,
  async (req: AuthedRequest, res, next) => {
    try {
      const actor = req.authActor!;
      const rl = checkRateLimit(`admin-acct:${actor.id}`, 20, 15 * 60 * 1000);
      if (!rl.allowed) {
        res.setHeader('Retry-After', String(rl.retryAfterSeconds));
        return res.status(429).json({
          error: `Terlalu banyak perubahan akun. Coba lagi dalam ${rl.retryAfterSeconds} detik.`,
          code: 'ADMIN_RATE_LIMITED',
          retryAfterSeconds: rl.retryAfterSeconds,
        });
      }
      await requireRecentStepUp(req.authSession!.id);
      if (!isPlainObject(req.body)) {
        return res.status(400).json({ error: 'Isi permintaan tidak valid.', code: 'INVALID_BODY' });
      }

      const outcome = await credentialNoticesRepo.adminDeactivateUser({
        admin: actor,
        targetUserId: req.params.userId,
        reason: req.body.reason,
      });

      const revertUrl = `${getPublicBaseUrl(req)}/?revertCredential=${encodeURIComponent(outcome.rawRevertToken)}`;
      const noticeSent = await trySendMail(sendCredentialChangeNoticeEmail({
        to: outcome.noticeEmail,
        recipientName: outcome.user.name,
        changeKind: 'deactivate',
        adminDisplayName: actor.name,
        changedAtIso: outcome.changedAt.toISOString(),
        reason: outcome.cleanReason,
        revertUrl,
      }));

      return res.json({
        ok: true,
        noticeSent,
        user: usersRepo.sanitizeUser(outcome.user),
        sessionsRevoked: outcome.sessionsRevoked,
        impersonationsCleared: outcome.impersonationsCleared,
      });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/admin/users/:userId/reactivate',
  requireAuth,
  requireAdmin,
  requireActorAdmin,
  async (req: AuthedRequest, res, next) => {
    try {
      const actor = req.authActor!;
      const rl = checkRateLimit(`admin-acct:${actor.id}`, 20, 15 * 60 * 1000);
      if (!rl.allowed) {
        res.setHeader('Retry-After', String(rl.retryAfterSeconds));
        return res.status(429).json({
          error: `Terlalu banyak perubahan akun. Coba lagi dalam ${rl.retryAfterSeconds} detik.`,
          code: 'ADMIN_RATE_LIMITED',
          retryAfterSeconds: rl.retryAfterSeconds,
        });
      }
      await requireRecentStepUp(req.authSession!.id);
      if (!isPlainObject(req.body)) {
        return res.status(400).json({ error: 'Isi permintaan tidak valid.', code: 'INVALID_BODY' });
      }

      const outcome = await credentialNoticesRepo.adminReactivateUser({
        admin: actor,
        targetUserId: req.params.userId,
        reason: req.body.reason,
      });

      await sendAccountReactivatedEmail({
        to: outcome.noticeEmail,
        recipientName: outcome.user.name,
        adminDisplayName: actor.name,
        changedAtIso: outcome.changedAt.toISOString(),
        reason: outcome.cleanReason,
      });

      return res.json({
        ok: true,
        user: usersRepo.sanitizeUser(outcome.user),
      });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/admin/users/:userId/recovery-reset',
  requireAuth,
  requireAdmin,
  requireActorAdmin,
  async (req: AuthedRequest, res, next) => {
    try {
      const actor = req.authActor!;
      const rl = checkRateLimit(`admin-acct:${actor.id}`, 20, 15 * 60 * 1000);
      if (!rl.allowed) {
        res.setHeader('Retry-After', String(rl.retryAfterSeconds));
        return res.status(429).json({
          error: `Terlalu banyak perubahan akun. Coba lagi dalam ${rl.retryAfterSeconds} detik.`,
          code: 'ADMIN_RATE_LIMITED',
          retryAfterSeconds: rl.retryAfterSeconds,
        });
      }
      await requireRecentStepUp(req.authSession!.id);
      if (!isPlainObject(req.body)) {
        return res.status(400).json({ error: 'Isi permintaan tidak valid.', code: 'INVALID_BODY' });
      }

      const outcome = await credentialNoticesRepo.adminResetRecoveryEmail({
        admin: actor,
        targetUserId: req.params.userId,
        reason: req.body.reason,
      });

      const revertUrl = `${getPublicBaseUrl(req)}/?revertCredential=${encodeURIComponent(outcome.rawRevertToken)}`;
      const noticeSent = await trySendMail(sendCredentialChangeNoticeEmail({
        to: outcome.noticeEmail,
        recipientName: outcome.user.name,
        changeKind: 'recovery_reset',
        adminDisplayName: actor.name,
        changedAtIso: outcome.changedAt.toISOString(),
        reason: outcome.cleanReason,
        revertUrl,
      }));

      return res.json({
        ok: true,
        noticeSent,
        user: usersRepo.sanitizeUser(outcome.user),
      });
    } catch (err) {
      next(err);
    }
  }
);

// ==========================================
// 12. P3.2 ADMIN CRM, USER 360 & TICKET PIPELINE
// ==========================================
app.get('/api/admin/overview', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const overview = await adminCrmRepo.getAdminOverview(req.authUser!.id);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json(overview);
  } catch (err) {
    next(err);
  }
});

app.get('/api/admin/support/summary', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const summary = await guestSupportRepo.getAdminSupportSummary(req.authUser!.id);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json(summary);
  } catch (err) {
    next(err);
  }
});

app.get('/api/admin/users', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const rawRole = typeof req.query.role === 'string' && req.query.role.trim() ? req.query.role.trim() : undefined;
    if (rawRole && rawRole !== 'admin' && rawRole !== 'dosen' && rawRole !== 'mahasiswa') {
      return res.status(400).json({ error: 'Filter role tidak valid.' });
    }
    const rawStatus =
      typeof req.query.status === 'string' && req.query.status.trim() ? req.query.status.trim() : undefined;
    if (rawStatus && rawStatus !== 'active' && rawStatus !== 'deactivated') {
      return res.status(400).json({ error: 'Filter status tidak valid.' });
    }
    const rawLastLogin =
      typeof req.query.lastLogin === 'string' && req.query.lastLogin.trim()
        ? req.query.lastLogin.trim()
        : undefined;
    if (
      rawLastLogin &&
      rawLastLogin !== 'never' &&
      rawLastLogin !== '7d' &&
      rawLastLogin !== '30d' &&
      rawLastLogin !== 'older'
    ) {
      return res.status(400).json({ error: 'Filter lastLogin tidak valid.' });
    }
    const rawQuery =
      typeof req.query.query === 'string'
        ? req.query.query
        : typeof req.query.q === 'string'
          ? req.query.q
          : undefined;
    const rawCourseId =
      typeof req.query.courseId === 'string' && req.query.courseId.trim()
        ? req.query.courseId.trim()
        : undefined;
    const pageRaw = typeof req.query.page === 'string' ? Number.parseInt(req.query.page, 10) : 1;
    const pageSizeRaw =
      typeof req.query.pageSize === 'string' ? Number.parseInt(req.query.pageSize, 10) : 25;

    const result = await adminCrmRepo.listAdminUsersDirectory({
      query: rawQuery,
      role: rawRole as adminCrmRepo.DirectoryRoleFilter | undefined,
      status: rawStatus as adminCrmRepo.DirectoryStatusFilter | undefined,
      courseId: rawCourseId,
      lastLogin: rawLastLogin as adminCrmRepo.LastLoginFilter | undefined,
      page: Number.isFinite(pageRaw) ? pageRaw : 1,
      pageSize: Number.isFinite(pageSizeRaw) ? pageSizeRaw : 25,
    });
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json(result);
  } catch (err) {
    next(err);
  }
});

app.get('/api/admin/courses', requireAuth, requireAdmin, async (_req: AuthedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ courses: await adminCrmRepo.listAdminCourses() });
  } catch (err) {
    next(err);
  }
});

app.post('/api/admin/courses/assign-term', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const body = req.body as {
      courseIds?: unknown;
      termId?: unknown;
      curriculumSemester?: unknown;
    };
    if (
      !Array.isArray(body.courseIds) ||
      body.courseIds.length === 0 ||
      body.courseIds.length > 200 ||
      body.courseIds.some((id) => typeof id !== 'string' || !id.trim() || id.length > 128)
    ) {
      return res.status(400).json({ error: 'courseIds must be an array of 1 to 200 course IDs.' });
    }
    const uniqueIds = Array.from(new Set((body.courseIds as string[]).map((id) => id.trim())));

    let nextTermId: string | null | undefined;
    let termAcademicYear: string | undefined;
    let semesterLabel: string | undefined;
    if ('termId' in body) {
      if (body.termId === null || body.termId === undefined || body.termId === '') {
        nextTermId = null;
      } else if (typeof body.termId === 'string' && body.termId.trim().length <= 100) {
        nextTermId = body.termId.trim();
        const term = await academicCalendarRepo.findAcademicTermById(nextTermId);
        if (!term) {
          return res.status(404).json({ error: 'Academic term not found.' });
        }
        termAcademicYear = term.academicYear;
        semesterLabel =
          term.name.trim() ||
          `${term.semester === 'genap' ? 'Genap' : 'Ganjil'} ${term.academicYear}`;
      } else {
        return res.status(400).json({ error: 'termId must be a valid string or null.' });
      }
    }

    let curriculumSemester: number | null | undefined;
    if ('curriculumSemester' in body) {
      const rawCs = body.curriculumSemester;
      if (rawCs === null || rawCs === undefined || rawCs === '') {
        curriculumSemester = null;
      } else {
        const parsed = typeof rawCs === 'number' ? rawCs : Number(rawCs);
        if (!isValidCurriculumSemester(parsed)) {
          return res.status(400).json({ error: 'curriculumSemester must be an integer between 1 and 8.' });
        }
        curriculumSemester = parsed;
      }
    }

    if (nextTermId === undefined && curriculumSemester === undefined) {
      return res.status(400).json({ error: 'Provide termId or curriculumSemester to update.' });
    }

    let updatedCount = 0;
    for (const courseId of uniqueIds) {
      const existing = await coursesRepo.findCourseRowById(courseId);
      if (!existing) continue;
      const effectiveTermId = nextTermId !== undefined ? nextTermId : (existing.termId ?? null);
      const updated = await coursesRepo.updateCourseTerm(courseId, effectiveTermId, {
        ...(termAcademicYear !== undefined ? { academicYear: termAcademicYear } : {}),
        ...(semesterLabel !== undefined ? { semesterLabel } : {}),
        ...(curriculumSemester !== undefined ? { curriculumSemester } : {}),
      });
      if (updated) updatedCount += 1;
    }

    await auditRepo.appendAudit({
      category: 'admin',
      actorId: req.authUser!.id,
      actorName: req.authUser!.name,
      actorRole: 'admin',
      action: 'Bulk Assigned Course Term',
      target: `${updatedCount} course(s)`,
      targetId: nextTermId ?? null,
      details: `Updated ${updatedCount} course(s): term=${semesterLabel ?? (nextTermId === null ? 'unlinked' : 'unchanged')}${curriculumSemester !== undefined ? `, curriculumSemester=${curriculumSemester ?? 'none'}` : ''}.`,
    });

    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({
      updatedCount,
      termId: nextTermId ?? null,
      courses: await adminCrmRepo.listAdminCourses(),
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/admin/ai/ops-digest', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const locale: 'en' | 'id' = body.locale === 'en' ? 'en' : 'id';
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const [overview, courses, terms, recentErrorsRes] = await Promise.all([
      adminCrmRepo.getAdminOverview(req.authUser!.id),
      adminCrmRepo.listAdminCourses(),
      academicCalendarRepo.listAcademicTerms(),
      errorEventsRepo.listAdminErrors({ from: sevenDaysAgo, page: 1, pageSize: 50 }),
    ]);

    const fallback = buildDeterministicOpsDigest({
      locale,
      overview,
      courses,
      terms,
      recentErrors: recentErrorsRes.errors,
    });

    if (!overview.aiStatus.configured) {
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json(fallback);
    }

    const promptPayload = {
      locale,
      kpis: {
        openTickets: overview.openTickets,
        unreadMessages: overview.unreadMessages,
        notActivatedUsers: overview.notActivated,
        errors24h: overview.errors24h,
        failedAiCalls24h: overview.failedAiCalls24h,
        activeCourses: courses.filter((c) => !c.archivedAt).length,
        unlinkedCourses: courses.filter((c) => !c.archivedAt && c.termId === null).length,
        coursesWithUnassignedStudents: courses.filter((c) => !c.archivedAt && c.unassignedStudentCount > 0).length,
        hasCurrentTerm: terms.some((t) => t.isCurrent),
      },
      topErrorClusters: fallback.errorClusters.map((c) => ({
        route: c.route,
        count: c.count,
        sampleMessage: c.sampleMessage,
      })),
      baselineActions: fallback.actionItems.map((a) => ({
        severity: a.severity,
        title: a.title,
        targetView: a.targetView,
      })),
    };

    try {
      const aiRes = await generateTextWithAI({
        feature: 'lecturerAssistant',
        lecturerId: req.authUser!.id,
        maxOutputTokens: 800,
        systemInstruction:
          locale === 'id'
            ? 'Anda adalah asisten operasional admin LMS. Kembalikan HANYA JSON valid dengan field: healthStatus ("healthy"|"attention"|"critical"), headline (1 kalimat singkat), summary (2 kalimat ringkas), actionItems (maks 5 objek: { severity: "high"|"medium"|"low", title, detail, targetView: "dukungan"|"galat"|"admin_courses"|"academic_calendar"|"ai_providers"|"pengguna" }). Jangan mengarang angka di luar data.'
            : 'You are an LMS admin operations assistant. Return ONLY valid JSON with fields: healthStatus ("healthy"|"attention"|"critical"), headline (1 short sentence), summary (2 concise sentences), actionItems (up to 5 objects: { severity: "high"|"medium"|"low", title, detail, targetView: "dukungan"|"galat"|"admin_courses"|"academic_calendar"|"ai_providers"|"pengguna" }). Never invent numbers outside the provided data.',
        prompt: `Analyze this LMS admin telemetry snapshot and produce an actionable daily ops digest:\n${JSON.stringify(promptPayload)}`,
      });
      const merged = mergeAiOpsDigestResponse(aiRes.text, fallback, {
        modelUsed: aiRes.modelUsed,
        providerName: aiRes.providerName,
      });
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json(merged);
    } catch {
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json(fallback);
    }
  } catch (err) {
    next(err);
  }
});

app.post('/api/admin/ai/course-proposals', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const locale: 'en' | 'id' = body.locale === 'en' ? 'en' : 'id';

    const [overview, courses, terms] = await Promise.all([
      adminCrmRepo.getAdminOverview(req.authUser!.id),
      adminCrmRepo.listAdminCourses(),
      academicCalendarRepo.listAcademicTerms(),
    ]);

    const fallback = buildDeterministicCourseProposals(courses, terms, locale);
    const activeCourses = courses.filter((c) => !c.archivedAt);

    if (!overview.aiStatus.configured || activeCourses.length === 0 || (fallback.proposals.length === 0 && terms.length === 0)) {
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json(fallback);
    }

    const coursesById = new Map(
      activeCourses.map((c) => [c.id, { id: c.id, code: c.code, title: c.title, semester: c.semester }])
    );
    const termsById = new Map(terms.map((t) => [t.id, { id: t.id, name: t.name }]));

    const promptPayload = {
      locale,
      academicTerms: terms.map((t) => ({
        id: t.id,
        name: t.name,
        semester: t.semester,
        academicYear: t.academicYear,
        isCurrent: t.isCurrent,
      })),
      courses: activeCourses.slice(0, 60).map((c) => ({
        id: c.id,
        code: c.code,
        title: c.title,
        semesterLabel: c.semester,
        termId: c.termId,
        curriculumSemester: c.curriculumSemester,
        studentCount: c.studentCount,
        lastActivityAt: c.lastActivityAt,
      })),
    };

    try {
      const aiRes = await generateTextWithAI({
        feature: 'lecturerAssistant',
        lecturerId: req.authUser!.id,
        maxOutputTokens: 1000,
        systemInstruction:
          locale === 'id'
            ? 'Anda adalah asisten admin kurikulum LMS. Tinjau daftar mata kuliah aktif dan semester akademik. Usulkan hanya perubahan yang jelas: (1) kind="link_term" untuk mata kuliah dengan termId=null (gunakan proposedTermId yang PERSIS ada di academicTerms, dan proposedCurriculumSemester integer 1-8 atau null jika tidak yakin), (2) kind="archive" untuk mata kuliah kosong/tidak aktif lama. Kembalikan HANYA JSON valid: { summary, proposals: [{ courseId, kind, proposedTermId, proposedCurriculumSemester, reason, confidence: "high"|"medium" }] }.'
            : 'You are an LMS curriculum admin assistant. Review active courses and academic terms. Propose only clear improvements: (1) kind="link_term" for courses with termId=null (use an EXACT proposedTermId from academicTerms, and integer 1-8 or null for proposedCurriculumSemester), (2) kind="archive" for empty long-inactive courses. Return ONLY valid JSON: { summary, proposals: [{ courseId, kind, proposedTermId, proposedCurriculumSemester, reason, confidence: "high"|"medium" }] }.',
        prompt: `Propose cleanup actions for these courses:\n${JSON.stringify(promptPayload)}`,
      });
      const merged = mergeAiCourseProposalsResponse(aiRes.text, fallback, coursesById, termsById, {
        modelUsed: aiRes.modelUsed,
        providerName: aiRes.providerName,
      });
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json(merged);
    } catch {
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json(fallback);
    }
  } catch (err) {
    next(err);
  }
});

app.post('/api/admin/ai/command', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawQuery = typeof body.query === 'string' ? body.query.trim() : '';
    if (!rawQuery || [...rawQuery].length > 300) {
      return res.status(400).json({ error: 'Query harus diisi (maks 300 karakter).' });
    }
    const locale: 'en' | 'id' = body.locale === 'en' ? 'en' : 'id';

    const [overview, courses, terms, ticketsRes, usersRes] = await Promise.all([
      adminCrmRepo.getAdminOverview(admin.id),
      adminCrmRepo.listAdminCourses(),
      academicCalendarRepo.listAcademicTerms(),
      guestSupportRepo.listAdminTickets({ page: 1, pageSize: 20, adminId: admin.id }),
      adminCrmRepo.listAdminUsersDirectory({ query: rawQuery, page: 1, pageSize: 10 }),
    ]);

    const fallback = interpretAdminCommandDeterministic({
      query: rawQuery,
      locale,
      overview,
      courses,
      terms,
      tickets: ticketsRes.tickets,
      users: usersRes.users,
    });

    if (!overview.aiStatus.configured) {
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json(fallback);
    }

    const validCourseIds = new Set(courses.map((c) => c.id));
    const validTermIds = new Set(terms.map((t) => t.id));

    const promptPayload = {
      locale,
      query: rawQuery,
      baselineAnswer: fallback.answer,
      matchedItemsCount: fallback.items.length,
      hasBaselineMutation: Boolean(fallback.proposedMutation),
      kpis: {
        openTickets: overview.openTickets,
        unreadMessages: overview.unreadMessages,
        errors24h: overview.errors24h,
        failedAiCalls24h: overview.failedAiCalls24h,
        notActivated: overview.notActivated,
      },
      terms: terms.map((t) => ({ id: t.id, name: t.name, isCurrent: Boolean(t.isCurrent) })),
      sampleUnlinkedCourses: courses
        .filter((c) => !c.archivedAt && c.termId === null)
        .slice(0, 20)
        .map((c) => ({ id: c.id, code: c.code, title: c.title })),
    };

    try {
      const aiRes = await generateTextWithAI({
        feature: 'lecturerAssistant',
        lecturerId: admin.id,
        maxOutputTokens: 500,
        systemInstruction:
          locale === 'id'
            ? 'Anda adalah asisten bilah perintah (Cmd+K) admin LMS. Kembalikan HANYA JSON valid: { answer (1-2 kalimat singkat & akurat berdasarkan data), proposedMutation (opsional atau null; hanya untuk kind="assign_courses_term" dengan termId dan courseIds PERSIS dari data) }. Jangan mengarang angka atau ID.'
            : 'You are an LMS admin command bar (Cmd+K) assistant. Return ONLY valid JSON: { answer (1-2 concise accurate sentences grounded in the data), proposedMutation (optional or null; only for kind="assign_courses_term" using EXACT termId and courseIds from the data) }. Never invent numbers or IDs.',
        prompt: `Admin command: ${JSON.stringify(promptPayload)}`,
      });
      const merged = mergeAiAdminCommandResponse(
        aiRes.text,
        fallback,
        validCourseIds,
        validTermIds,
        { modelUsed: aiRes.modelUsed, providerName: aiRes.providerName }
      );
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json(merged);
    } catch {
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json(fallback);
    }
  } catch (err) {
    next(err);
  }
});

app.get('/api/admin/users/:userId', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const userId = String(req.params.userId ?? '').trim();
    if (!userId) return res.status(400).json({ error: 'userId wajib diisi.' });
    const data = await adminCrmRepo.getUser360(userId);
    if (!data) return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json(data);
  } catch (err) {
    next(err);
  }
});

app.get('/api/admin/tickets', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const rawStatus =
      typeof req.query.status === 'string' && req.query.status.trim() ? req.query.status.trim() : undefined;
    if (rawStatus && !isPipelineStatus(rawStatus)) {
      return res.status(400).json({ error: 'Filter pipelineStatus tidak valid.' });
    }
    const rawSource =
      typeof req.query.source === 'string' && req.query.source.trim() ? req.query.source.trim() : undefined;
    if (rawSource && !isTicketSource(rawSource)) {
      return res.status(400).json({ error: 'Filter source tidak valid.' });
    }
    const rawAssignee =
      typeof req.query.assignee === 'string' && req.query.assignee.trim()
        ? req.query.assignee.trim()
        : undefined;
    const rawQuery =
      typeof req.query.query === 'string'
        ? req.query.query
        : typeof req.query.q === 'string'
          ? req.query.q
          : undefined;
    const pageRaw = typeof req.query.page === 'string' ? Number.parseInt(req.query.page, 10) : 1;
    const pageSizeRaw =
      typeof req.query.pageSize === 'string' ? Number.parseInt(req.query.pageSize, 10) : 25;

    const result = await guestSupportRepo.listAdminTickets({
      status: rawStatus as PipelineStatus | undefined,
      source: rawSource as TicketSource | undefined,
      assignee: rawAssignee,
      query: rawQuery,
      page: Number.isFinite(pageRaw) ? pageRaw : 1,
      pageSize: Number.isFinite(pageSizeRaw) ? pageSizeRaw : 25,
      adminId: req.authUser!.id,
    });
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json(result);
  } catch (err) {
    next(err);
  }
});

app.get('/api/admin/tickets/:ref', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const ticket = await guestSupportRepo.getAdminTicketDetail(
      String(req.params.ref),
      req.authUser!.id
    );
    if (!ticket) return res.status(404).json({ error: 'Tiket tidak ditemukan.' });
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ ticket });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/admin/tickets/:ref', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    const ref = String(req.params.ref);
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Isi permintaan harus berupa objek JSON.' });
    }
    const body = req.body as {
      pipelineStatus?: unknown;
      assigneeId?: unknown;
      category?: unknown;
      subject?: unknown;
      priority?: unknown;
    };

    const patch: {
      pipelineStatus?: PipelineStatus;
      assigneeId?: string | null;
      category?: string | null;
      subject?: string | null;
      priority?: TicketPriority;
    } = {};

    if (body.pipelineStatus !== undefined) {
      if (!isPipelineStatus(body.pipelineStatus)) {
        return res.status(400).json({ error: 'Status pipeline tiket tidak valid.' });
      }
      patch.pipelineStatus = body.pipelineStatus;
    }

    if (body.priority !== undefined) {
      if (!isTicketPriority(body.priority)) {
        return res.status(400).json({ error: 'Prioritas tiket tidak valid.' });
      }
      patch.priority = body.priority;
    }

    if (body.assigneeId !== undefined) {
      if (body.assigneeId === null || body.assigneeId === '') {
        patch.assigneeId = null;
      } else if (typeof body.assigneeId === 'string') {
        const assignee = await usersRepo.findUserById(body.assigneeId.trim());
        if (!assignee || assignee.role !== 'admin') {
          return res.status(400).json({ error: 'Penanggung jawab tiket harus merupakan admin aktif.' });
        }
        patch.assigneeId = assignee.id;
      } else {
        return res.status(400).json({ error: 'assigneeId tidak valid.' });
      }
    }

    if (body.subject !== undefined) {
      if (body.subject === null) {
        patch.subject = null;
      } else if (typeof body.subject === 'string') {
        const clean = body.subject.trim();
        if ([...clean].length > 200) {
          return res.status(400).json({ error: 'Subjek maksimal 200 karakter.' });
        }
        patch.subject = clean || null;
      } else {
        return res.status(400).json({ error: 'Subjek tidak valid.' });
      }
    }

    if (body.category !== undefined) {
      if (body.category === null) {
        patch.category = null;
      } else if (typeof body.category === 'string') {
        const clean = body.category.trim();
        if ([...clean].length > 80) {
          return res.status(400).json({ error: 'Kategori maksimal 80 karakter.' });
        }
        patch.category = clean || null;
      } else {
        return res.status(400).json({ error: 'Kategori tidak valid.' });
      }
    }

    if (Object.keys(patch).length === 0) {
      return res.status(400).json({ error: 'Tidak ada perubahan yang dikirim.' });
    }

    const updated = await guestSupportRepo.updateTicketPipeline(ref, patch, admin.id);
    if (!updated) return res.status(404).json({ error: 'Tiket tidak ditemukan.' });

    await auditRepo.appendAudit({
      category: 'support',
      actorId: admin.id,
      actorName: admin.name,
      actorRole: 'admin',
      action: 'Updated Support Ticket',
      target: updated.ref,
      targetId: updated.id,
      details: `Updated ticket fields: ${Object.keys(patch).join(', ')} (pipeline=${updated.pipelineStatus}).`,
    });

    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ ticket: updated });
  } catch (err) {
    next(err);
  }
});

app.post('/api/admin/tickets/:ref/reply', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    const ref = String(req.params.ref);
    const thread = await guestSupportRepo.findThreadByRef(ref);
    if (!thread) return res.status(404).json({ error: 'Tiket tidak ditemukan.' });
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Isi permintaan harus berupa objek JSON.' });
    }
    const rawBody =
      typeof req.body.body === 'string'
        ? req.body.body
        : typeof req.body.message === 'string'
          ? req.body.message
          : '';
    if (!rawBody.trim() || [...rawBody].length > 4000) {
      return res.status(400).json({ error: 'Isi balasan wajib diisi (maksimal 4000 karakter).' });
    }
    const cleanBody = redactSecrets(rawBody.trim(), 4000);
    if (!cleanBody) {
      return res.status(400).json({ error: 'Isi balasan wajib diisi.' });
    }

    await guestSupportRepo.appendMessage(thread.id, {
      senderId: admin.id,
      senderName: admin.name,
      senderRole: 'admin',
      body: cleanBody,
    });
    await guestSupportRepo.markRead(thread.id, admin.id);

    await auditRepo.appendAudit({
      category: 'support',
      actorId: admin.id,
      actorName: admin.name,
      actorRole: 'admin',
      action: 'Replied to Support Ticket',
      target: thread.ref,
      targetId: thread.id,
      details: 'Sent admin reply to support ticket.',
    });

    const ticket = await guestSupportRepo.getAdminTicketDetail(ref, admin.id);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ ticket });
  } catch (err) {
    next(err);
  }
});

app.post('/api/admin/tickets/:ref/ai-copilot', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    const ref = String(req.params.ref);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const locale: 'en' | 'id' = body.locale === 'en' ? 'en' : 'id';

    const detail = await guestSupportRepo.getAdminTicketDetail(ref, admin.id);
    if (!detail) return res.status(404).json({ error: 'Tiket tidak ditemukan.' });

    // Strictly verify delivery email from DB (only via linked user account)
    let verifiedDeliveryEmail: string | null = null;
    const candidateEmail = detail.linkedUser?.email || '';
    if (candidateEmail) {
      const verified = await usersRepo.findUserForVerifiedEmailReset(candidateEmail.trim().toLowerCase());
      if (verified) {
        verifiedDeliveryEmail = verified.deliveryEmail;
      } else if (detail.linkedUser?.email) {
        verifiedDeliveryEmail = detail.linkedUser.email;
      }
    }

    const fallback = classifyTicketDeterministic({
      ticketRef: detail.ref,
      locale,
      source: detail.source,
      subject: detail.subject ?? '',
      category: detail.category,
      messages: detail.messages.map((m) => ({
        senderRole: m.senderRole,
        body: m.body,
        createdAt: m.createdAt,
      })),
      linkedUser: detail.linkedUser
        ? {
            id: detail.linkedUser.id,
            name: detail.linkedUser.name,
            email: detail.linkedUser.email,
            role: detail.linkedUser.role,
          }
        : null,
      verifiedDeliveryEmail,
      linkedErrorsCount: detail.linkedErrors?.length ?? 0,
    });

    const overview = await adminCrmRepo.getAdminOverview(admin.id);
    if (!overview.aiStatus.configured) {
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json(fallback);
    }

    const promptPayload = {
      locale,
      ticketRef: detail.ref,
      source: detail.source,
      subject: detail.subject,
      category: detail.category,
      linkedUserRole: detail.linkedUser?.role ?? null,
      hasVerifiedAccountEmail: Boolean(verifiedDeliveryEmail),
      maskedEmail: verifiedDeliveryEmail ? maskEmailAddress(verifiedDeliveryEmail) : null,
      linkedErrorsCount: detail.linkedErrors?.length ?? 0,
      baselineTier: fallback.tier,
      baselineIntent: fallback.intent,
      baselineAction: fallback.proposedAction.kind,
      messages: detail.messages.slice(-8).map((m) => ({
        role: m.senderRole,
        body: redactSecrets(m.body, 800),
      })),
    };

    try {
      const aiRes = await generateTextWithAI({
        feature: 'lecturerAssistant',
        lecturerId: admin.id,
        maxOutputTokens: 700,
        systemInstruction:
          locale === 'id'
            ? 'Anda adalah copilot tiket dukungan admin LMS. Analisis percakapan tiket dan kembalikan HANYA JSON valid: { tier: "routine"|"escalate", summary (1 kalimat singkat), escalationReason (string atau null), draftReply (balasan sopan dan jelas dalam bahasa pengguna, JANGAN pernah menyertakan kata sandi/token mentah atau menjanjikan perubahan nilai/email) }. Jika ada keraguan atau risiko keamanan, set tier="escalate".'
            : 'You are an LMS admin support ticket copilot. Analyze the ticket and return ONLY valid JSON: { tier: "routine"|"escalate", summary (1 short sentence), escalationReason (string or null), draftReply (polite, clear reply in the user language; NEVER include raw passwords/tokens or promise grade/email changes) }. If uncertain or risky, set tier="escalate".',
        prompt: `Review this support ticket and refine the summary & reply draft:\n${JSON.stringify(promptPayload)}`,
      });
      const merged = mergeAiTicketCopilotResponse(aiRes.text, fallback, {
        modelUsed: aiRes.modelUsed,
        providerName: aiRes.providerName,
      });
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json(merged);
    } catch {
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json(fallback);
    }
  } catch (err) {
    next(err);
  }
});

app.post('/api/admin/tickets/:ref/ai-execute', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    const ref = String(req.params.ref);
    const thread = await guestSupportRepo.findThreadByRef(ref);
    if (!thread) return res.status(404).json({ error: 'Tiket tidak ditemukan.' });
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Isi permintaan harus berupa objek JSON.' });
    }

    const actionKind = typeof req.body.actionKind === 'string' ? req.body.actionKind.trim() : '';
    if (
      actionKind !== 'send_password_reset_token' &&
      actionKind !== 'reply_and_wait' &&
      actionKind !== 'reply_and_resolve'
    ) {
      return res.status(400).json({ error: 'Tindakan copilot tidak diizinkan.' });
    }

    const rawReply = typeof req.body.replyBody === 'string' ? req.body.replyBody.trim() : '';
    const cleanReply = redactSecrets(rawReply, 4000);
    if (!cleanReply) {
      return res.status(400).json({ error: 'Isi balasan wajib diisi.' });
    }

    const detail = await guestSupportRepo.getAdminTicketDetail(ref, admin.id);
    if (!detail) return res.status(404).json({ error: 'Tiket tidak ditemukan.' });

    let maskedTargetEmail: string | null = null;

    if (actionKind === 'send_password_reset_token') {
      // Strictly resolve target user & email from DB (never from ticket body text)
      const target = detail.linkedUser ? await usersRepo.findUserById(detail.linkedUser.id) : null;
      if (!target) {
        return res.status(400).json({ error: 'Akun pengguna belum tertaut pada tiket ini.' });
      }
      // A reset link opens the account, so it only goes to an address its owner has confirmed.
      const deliveryEmail =
        target.recoveryEmail && target.recoveryEmailVerified
          ? target.recoveryEmail
          : target.emailVerified
            ? target.email
            : null;
      if (!deliveryEmail) {
        return res.status(400).json({
          error: 'Pengguna ini belum memverifikasi email. Terbitkan tautan reset dari halaman akun.',
        });
      }

      const rl = checkRateLimit(`copilot-reset:${target.id}`, 2, 30 * 60 * 1000);
      if (!rl.allowed) {
        res.setHeader('Retry-After', String(rl.retryAfterSeconds));
        return res.status(429).json({
          error: `Tautan reset untuk pengguna ini baru saja dikirim. Coba lagi dalam ${rl.retryAfterSeconds} detik.`,
        });
      }

      const rec = await sessionsRepo.createResetToken(target.id);
      const resetUrl = `${getPublicBaseUrl(req)}/?reset=${encodeURIComponent(rec.token)}`;
      await sendPasswordResetEmail({
        to: deliveryEmail,
        recipientName: target.name,
        resetUrl,
        validMinutes: 30,
      });
      maskedTargetEmail = maskEmailAddress(deliveryEmail);
    }

    await guestSupportRepo.appendMessage(thread.id, {
      senderId: admin.id,
      senderName: admin.name,
      senderRole: 'admin',
      body: cleanReply,
    });
    await guestSupportRepo.markRead(thread.id, admin.id);

    const nextStatus = actionKind === 'reply_and_resolve' ? 'selesai' : 'menunggu_pengguna';
    await guestSupportRepo.updateTicketPipeline(ref, { pipelineStatus: nextStatus }, admin.id);

    await auditRepo.appendAudit({
      category: 'support',
      actorId: admin.id,
      actorName: admin.name,
      actorRole: 'admin',
      action: 'AI Copilot Handled Ticket',
      target: thread.ref,
      targetId: thread.id,
      details:
        actionKind === 'send_password_reset_token'
          ? `Executed routine action send_password_reset_token (to ${maskedTargetEmail}) and replied (pipeline=${nextStatus}).`
          : `Executed routine action ${actionKind} and replied (pipeline=${nextStatus}).`,
    });

    const ticket = await guestSupportRepo.getAdminTicketDetail(ref, admin.id);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({
      ticket,
      actionExecuted: actionKind,
      maskedTargetEmail,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/admin/tickets/:ref/notes', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    const rl = checkRateLimit(`admin-ticket-note:${admin.id}`, 60, 5 * 60 * 1000);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSeconds));
      return res.status(429).json({
        error: `Terlalu banyak catatan internal dalam waktu singkat. Coba lagi dalam ${rl.retryAfterSeconds} detik.`,
        retryAfterSeconds: rl.retryAfterSeconds,
      });
    }
    const ref = String(req.params.ref);
    const thread = await guestSupportRepo.findThreadByRef(ref);
    if (!thread) return res.status(404).json({ error: 'Tiket tidak ditemukan.' });
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Isi permintaan harus berupa objek JSON.' });
    }
    const rawBody = typeof req.body.body === 'string' ? req.body.body : '';
    if (!rawBody.trim() || [...rawBody].length > 4000) {
      return res.status(400).json({ error: 'Catatan internal wajib diisi (maksimal 4000 karakter).' });
    }
    const cleanBody = redactSecrets(rawBody.trim(), 4000);
    if (!cleanBody) {
      return res.status(400).json({ error: 'Catatan internal wajib diisi.' });
    }

    const note = await guestSupportRepo.addInternalNote(thread.id, {
      authorId: admin.id,
      authorName: admin.name,
      body: cleanBody,
    });

    await auditRepo.appendAudit({
      category: 'support',
      actorId: admin.id,
      actorName: admin.name,
      actorRole: 'admin',
      action: 'Added Ticket Internal Note',
      target: thread.ref,
      targetId: thread.id,
      details: `Added internal note (${note.id}).`,
    });

    res.setHeader('Cache-Control', 'private, no-store');
    return res.status(201).json({ note });
  } catch (err) {
    next(err);
  }
});

app.post('/api/admin/tickets/:ref/link-user', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    const rl = checkRateLimit(`admin-ticket-link:${admin.id}`, 30, 5 * 60 * 1000);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSeconds));
      return res.status(429).json({
        error: `Terlalu banyak permintaan penautan tiket. Coba lagi dalam ${rl.retryAfterSeconds} detik.`,
        retryAfterSeconds: rl.retryAfterSeconds,
      });
    }
    const ref = String(req.params.ref);
    const thread = await guestSupportRepo.findThreadByRef(ref);
    if (!thread) return res.status(404).json({ error: 'Tiket tidak ditemukan.' });
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Isi permintaan harus berupa objek JSON.' });
    }

    const { unlink, userId, nim, email } = req.body as {
      unlink?: unknown;
      userId?: unknown;
      nim?: unknown;
      email?: unknown;
    };

    if (unlink === true) {
      const updated = await guestSupportRepo.linkTicketUser(ref, null, admin.id);
      await auditRepo.appendAudit({
        category: 'support',
        actorId: admin.id,
        actorName: admin.name,
        actorRole: 'admin',
        action: 'Unlinked Ticket User',
        target: thread.ref,
        targetId: thread.id,
        details: 'Unlinked user from support ticket.',
      });
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json({ ticket: updated });
    }

    const cleanUserId = typeof userId === 'string' && userId.trim() ? userId.trim() : undefined;
    const cleanNim = typeof nim === 'string' && nim.trim() ? normalizeNim(nim) : undefined;
    const cleanEmail = typeof email === 'string' && email.trim() ? email.trim().toLowerCase() : undefined;

    if (!cleanUserId && !cleanNim && !cleanEmail) {
      return res.status(400).json({ error: 'Masukkan NIM, email, atau userId, atau pilih unlink: true.' });
    }

    const matches = await usersRepo.findUsersForTicketLink({
      userId: cleanUserId,
      nim: cleanNim,
      email: cleanEmail,
    });
    if (matches.length === 0) {
      return res.status(404).json({ error: 'Akun pengguna tidak ditemukan.' });
    }
    if (matches.length > 1) {
      return res.status(409).json({
        error: 'Pencarian cocok dengan lebih dari satu akun pengguna (ambigu).',
        code: 'AMBIGUOUS_USER_MATCH',
      });
    }

    const targetUser = matches[0];
    const updated = await guestSupportRepo.linkTicketUser(ref, targetUser.id, admin.id);

    await auditRepo.appendAudit({
      category: 'support',
      actorId: admin.id,
      actorName: admin.name,
      actorRole: 'admin',
      action: 'Linked Ticket to User',
      target: thread.ref,
      targetId: targetUser.id,
      details: `Linked support ticket ${thread.ref} to user ${targetUser.id} (${targetUser.role}).`,
    });

    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ ticket: updated });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// 13. P4.1 & P4.2 CLIENT TELEMETRY & ADMIN ERROR LOG
// ==========================================
const ALLOWED_CLIENT_ERROR_SOURCES = new Set(['window.onerror', 'unhandledrejection', 'http', 'react']);
const TELEMETRY_REQUEST_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

app.post('/api/telemetry/client-error', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const rl = checkClientErrorRateLimit(req.authUser!.id, getTrustedClientIp(req));
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSeconds));
      return res.status(429).json({
        error: 'Terlalu banyak laporan galat. Coba lagi nanti.',
        retryAfterSeconds: rl.retryAfterSeconds,
      });
    }

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Isi permintaan harus berupa objek JSON.' });
    }

    const body = req.body as Record<string, unknown>;
    if (
      typeof body.message !== 'string' ||
      !body.message.trim() ||
      [...body.message].length > 300
    ) {
      return res.status(400).json({ error: 'Pesan galat wajib diisi (maksimal 300 karakter).' });
    }

    let cleanName: string | undefined;
    if (body.name !== undefined) {
      if (typeof body.name !== 'string' || [...body.name].length > 60) {
        return res.status(400).json({ error: 'Nama galat tidak valid (maksimal 60 karakter).' });
      }
      cleanName = body.name.trim() || undefined;
    }

    let cleanSource: string | undefined;
    if (body.source !== undefined) {
      if (typeof body.source !== 'string' || !ALLOWED_CLIENT_ERROR_SOURCES.has(body.source)) {
        return res.status(400).json({ error: 'Sumber galat klien tidak valid.' });
      }
      cleanSource = body.source;
    }

    let cleanRoute: string | undefined;
    if (body.route !== undefined) {
      if (typeof body.route !== 'string' || [...body.route].length > 200) {
        return res.status(400).json({ error: 'Rute galat tidak valid (maksimal 200 karakter).' });
      }
      cleanRoute = body.route;
    }

    let cleanStatus: number | undefined;
    if (body.status !== undefined) {
      if (
        typeof body.status !== 'number' ||
        !Number.isInteger(body.status) ||
        body.status < 0 ||
        body.status > 599
      ) {
        return res.status(400).json({ error: 'Kode status galat harus bilangan bulat 0-599.' });
      }
      cleanStatus = body.status;
    }

    let cleanRequestId: string | undefined;
    if (body.requestId !== undefined) {
      if (typeof body.requestId !== 'string' || !TELEMETRY_REQUEST_ID_RE.test(body.requestId)) {
        return res.status(400).json({ error: 'Format requestId tidak valid.' });
      }
      cleanRequestId = body.requestId;
    }

    if (body.userAgentFamily !== undefined) {
      if (typeof body.userAgentFamily !== 'string' || [...body.userAgentFamily].length > 40) {
        return res.status(400).json({ error: 'userAgentFamily tidak valid (maksimal 40 karakter).' });
      }
    }

    logClientError({
      user: req.authUser!,
      message: body.message,
      name: cleanName,
      clientSource: cleanSource,
      route: cleanRoute,
      status: cleanStatus,
      requestId: cleanRequestId ?? req.requestId ?? null,
    });

    return res.status(204).end();
  } catch (err) {
    next(err);
  }
});

app.get('/api/admin/errors', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const rawSource =
      typeof req.query.source === 'string' && req.query.source.trim() ? req.query.source.trim() : undefined;
    if (rawSource && rawSource !== 'server' && rawSource !== 'client') {
      return res.status(400).json({ error: 'Filter source tidak valid (server|client).' });
    }

    let parsedStatus: number | '4xx' | '5xx' | undefined;
    if (typeof req.query.status === 'string' && req.query.status.trim()) {
      const s = req.query.status.trim();
      if (s === '4xx' || s === '5xx') {
        parsedStatus = s;
      } else if (/^\d{1,3}$/.test(s)) {
        const n = Number.parseInt(s, 10);
        if (n < 0 || n > 599) {
          return res.status(400).json({ error: 'Filter status tidak valid.' });
        }
        parsedStatus = n;
      } else {
        return res.status(400).json({ error: 'Filter status tidak valid.' });
      }
    }

    const rawRoute =
      typeof req.query.route === 'string' && req.query.route.trim() ? req.query.route.trim() : undefined;
    if (rawRoute && [...rawRoute].length > 200) {
      return res.status(400).json({ error: 'Filter route maksimal 200 karakter.' });
    }

    const rawUserId =
      typeof req.query.userId === 'string' && req.query.userId.trim() ? req.query.userId.trim() : undefined;
    if (rawUserId && [...rawUserId].length > 128) {
      return res.status(400).json({ error: 'Filter userId tidak valid.' });
    }

    const rawTicketRef =
      typeof req.query.ticketRef === 'string' && req.query.ticketRef.trim()
        ? req.query.ticketRef.trim()
        : undefined;
    if (rawTicketRef && [...rawTicketRef].length > 64) {
      return res.status(400).json({ error: 'Filter ticketRef tidak valid.' });
    }

    let fromDate: Date | undefined;
    if (typeof req.query.from === 'string' && req.query.from.trim()) {
      const d = new Date(req.query.from.trim());
      if (Number.isNaN(d.getTime())) {
        return res.status(400).json({ error: 'Filter tanggal from tidak valid.' });
      }
      fromDate = d;
    }

    let toDate: Date | undefined;
    if (typeof req.query.to === 'string' && req.query.to.trim()) {
      const d = new Date(req.query.to.trim());
      if (Number.isNaN(d.getTime())) {
        return res.status(400).json({ error: 'Filter tanggal to tidak valid.' });
      }
      toDate = d;
    }

    const pageRaw = typeof req.query.page === 'string' ? Number.parseInt(req.query.page, 10) : 1;
    const pageSizeRaw =
      typeof req.query.pageSize === 'string' ? Number.parseInt(req.query.pageSize, 10) : 25;

    const result = await errorEventsRepo.listAdminErrors({
      source: rawSource as errorEventsRepo.ErrorEventSource | undefined,
      status: parsedStatus,
      route: rawRoute,
      userId: rawUserId,
      ticketRef: rawTicketRef,
      from: fromDate,
      to: toDate,
      page: Number.isFinite(pageRaw) ? pageRaw : 1,
      pageSize: Number.isFinite(pageSizeRaw) ? pageSizeRaw : 25,
    });

    res.setHeader('Cache-Control', 'private, no-store');
    return res.json(result);
  } catch (err) {
    next(err);
  }
});

app.get('/api/admin/errors/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const errorEvent = await errorEventsRepo.getAdminErrorById(String(req.params.id));
    if (!errorEvent) {
      return res.status(404).json({ error: 'Log galat tidak ditemukan.' });
    }
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ errorEvent });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/admin/errors/:id/link', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    const id = String(req.params.id);
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Isi permintaan harus berupa objek JSON.' });
    }
    const existing = await errorEventsRepo.getAdminErrorById(id);
    if (!existing) {
      return res.status(404).json({ error: 'Log galat tidak ditemukan.' });
    }

    const body = req.body as Record<string, unknown>;
    const patch: {
      linkedTicketId?: string | null;
      linkedUserId?: string | null;
      redactedUserId?: string | null;
      userRole?: string | null;
    } = {};

    let isUnlinkOnly = false;
    if (body.unlink === true) {
      if (
        (body.ticketRef !== undefined && body.ticketRef !== null) ||
        (body.userId !== undefined && body.userId !== null)
      ) {
        return res.status(400).json({ error: 'Tidak dapat menggabungkan unlink: true dengan ticketRef atau userId.' });
      }
      patch.linkedTicketId = null;
      patch.linkedUserId = null;
      patch.redactedUserId = null;
      patch.userRole = null;
      isUnlinkOnly = true;
    } else {
      if (body.ticketRef !== undefined) {
        if (body.ticketRef === null || (typeof body.ticketRef === 'string' && !body.ticketRef.trim())) {
          patch.linkedTicketId = null;
        } else if (typeof body.ticketRef === 'string') {
          const ticket = await guestSupportRepo.findThreadByRef(body.ticketRef.trim());
          if (!ticket) {
            return res.status(404).json({ error: 'Tiket dukungan tidak ditemukan.' });
          }
          patch.linkedTicketId = ticket.id;
        } else {
          return res.status(400).json({ error: 'ticketRef tidak valid.' });
        }
      }

      if (body.userId !== undefined) {
        if (body.userId === null || (typeof body.userId === 'string' && !body.userId.trim())) {
          patch.linkedUserId = null;
          patch.redactedUserId = null;
          patch.userRole = null;
        } else if (typeof body.userId === 'string') {
          const targetUser = await usersRepo.findUserById(body.userId.trim());
          if (!targetUser) {
            return res.status(404).json({ error: 'Akun pengguna tidak ditemukan.' });
          }
          patch.linkedUserId = targetUser.id;
          patch.redactedUserId = computeRedactedUserId(targetUser.id);
          patch.userRole = targetUser.role;
        } else {
          return res.status(400).json({ error: 'userId tidak valid.' });
        }
      }
    }

    if (Object.keys(patch).length === 0) {
      return res.status(400).json({ error: 'Masukkan ticketRef, userId, atau unlink: true.' });
    }

    const updated = await errorEventsRepo.updateErrorEventLinks(id, patch);
    if (!updated) {
      return res.status(404).json({ error: 'Log galat tidak ditemukan.' });
    }

    await auditRepo.appendAudit({
      category: 'admin',
      actorId: admin.id,
      actorName: admin.name,
      actorRole: 'admin',
      action: isUnlinkOnly ? 'Unlinked Error' : 'Linked Error',
      target: existing.id,
      targetId: patch.linkedUserId ?? patch.linkedTicketId ?? existing.id,
      details: isUnlinkOnly
        ? `Unlinked user and ticket from error event ${existing.id}.`
        : `Updated links on error event ${existing.id} (ticket=${updated.linkedTicketRef ?? 'none'}, user=${updated.linkedUserId ?? 'none'}).`,
    });

    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ errorEvent: updated });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// ACADEMIC CALENDAR (TERMS, HOLIDAYS & INSTITUTIONAL EVENTS)
// ==========================================
function validateSafeHttpUrl(raw: unknown, label: string): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: null };
  if (typeof raw !== 'string') return { ok: false, error: `${label} must be a string.` };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  if (trimmed.length > 500) return { ok: false, error: `${label} must be at most 500 characters.` };
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, error: `${label} must use http or https.` };
    }
    return { ok: true, value: parsed.toString() };
  } catch {
    return { ok: false, error: `${label} must be a valid http(s) URL.` };
  }
}

app.get('/api/academic-calendar/terms', requireAuth, async (_req: AuthedRequest, res, next) => {
  try {
    const terms = await academicCalendarRepo.listAcademicTerms();
    return res.json({ terms });
  } catch (err) {
    next(err);
  }
});

app.post('/api/academic-calendar/terms', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const body = req.body as Record<string, unknown>;
    const nameCheck = validateStringField(body.name, 'name', { required: true, minLen: 1, maxLen: 120 });
    if (!nameCheck.ok) return res.status(400).json({ error: nameCheck.error });
    const yearCheck = validateAcademicYearFormat(body.academicYear);
    if (!yearCheck.ok) return res.status(400).json({ error: yearCheck.error });

    const semester = typeof body.semester === 'string' ? body.semester.trim().toLowerCase() : '';
    if (!ACADEMIC_SEMESTERS.includes(semester as AcademicSemester)) {
      return res.status(400).json({ error: 'semester must be ganjil or genap.' });
    }

    const startDate = typeof body.startDate === 'string' ? body.startDate.trim() : '';
    const endDate = typeof body.endDate === 'string' ? body.endDate.trim() : '';
    if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) {
      return res.status(400).json({ error: 'startDate and endDate must be valid YYYY-MM-DD dates.' });
    }
    if (endDate < startDate) {
      return res.status(400).json({ error: 'endDate must be on or after startDate.' });
    }

    let teachingWeeks = 16;
    if (body.teachingWeeks !== undefined && body.teachingWeeks !== null && body.teachingWeeks !== '') {
      if (
        typeof body.teachingWeeks !== 'number' ||
        !Number.isInteger(body.teachingWeeks) ||
        body.teachingWeeks < 1 ||
        body.teachingWeeks > 24
      ) {
        return res.status(400).json({ error: 'teachingWeeks must be an integer between 1 and 24.' });
      }
      teachingWeeks = body.teachingWeeks;
    }

    if (body.isCurrent !== undefined && typeof body.isCurrent !== 'boolean') {
      return res.status(400).json({ error: 'isCurrent must be a boolean.' });
    }

    const dup = await academicCalendarRepo.findAcademicTermByYearSemester(
      yearCheck.value,
      semester as AcademicSemester
    );
    if (dup) {
      return res.status(409).json({
        error: `A term for ${yearCheck.value} (${semester}) already exists.`,
      });
    }

    const term = await academicCalendarRepo.createAcademicTerm({
      name: nameCheck.value!,
      academicYear: yearCheck.value,
      semester: semester as AcademicSemester,
      startDate,
      endDate,
      teachingWeeks,
      isCurrent: Boolean(body.isCurrent),
    });

    await auditRepo.appendAudit({
      category: 'admin',
      actorId: admin.id,
      actorName: admin.name,
      actorRole: 'admin',
      action: 'Created Academic Term',
      target: term.name,
      targetId: term.id,
      details: `${term.academicYear} (${term.semester}), ${term.startDate}..${term.endDate}, ${term.teachingWeeks} weeks${term.isCurrent ? ', set as current' : ''}.`,
    });

    return res.status(201).json({ term });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/academic-calendar/terms/:termId', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    const termId = String(req.params.termId);
    const existing = await academicCalendarRepo.findAcademicTermById(termId);
    if (!existing) return res.status(404).json({ error: 'Academic term not found.' });

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const body = req.body as Record<string, unknown>;
    const patch: Parameters<typeof academicCalendarRepo.updateAcademicTerm>[1] = {};

    if (body.name !== undefined) {
      const nameCheck = validateStringField(body.name, 'name', { required: true, minLen: 1, maxLen: 120 });
      if (!nameCheck.ok) return res.status(400).json({ error: nameCheck.error });
      patch.name = nameCheck.value!;
    }
    if (body.academicYear !== undefined) {
      const yearCheck = validateAcademicYearFormat(body.academicYear);
      if (!yearCheck.ok) return res.status(400).json({ error: yearCheck.error });
      patch.academicYear = yearCheck.value;
    }
    if (body.semester !== undefined) {
      const semester = typeof body.semester === 'string' ? body.semester.trim().toLowerCase() : '';
      if (!ACADEMIC_SEMESTERS.includes(semester as AcademicSemester)) {
        return res.status(400).json({ error: 'semester must be ganjil or genap.' });
      }
      patch.semester = semester as AcademicSemester;
    }
    if (body.startDate !== undefined) {
      const startDate = typeof body.startDate === 'string' ? body.startDate.trim() : '';
      if (!isValidIsoDate(startDate)) {
        return res.status(400).json({ error: 'startDate must be a valid YYYY-MM-DD date.' });
      }
      patch.startDate = startDate;
    }
    if (body.endDate !== undefined) {
      const endDate = typeof body.endDate === 'string' ? body.endDate.trim() : '';
      if (!isValidIsoDate(endDate)) {
        return res.status(400).json({ error: 'endDate must be a valid YYYY-MM-DD date.' });
      }
      patch.endDate = endDate;
    }
    if (body.teachingWeeks !== undefined) {
      if (
        typeof body.teachingWeeks !== 'number' ||
        !Number.isInteger(body.teachingWeeks) ||
        body.teachingWeeks < 1 ||
        body.teachingWeeks > 24
      ) {
        return res.status(400).json({ error: 'teachingWeeks must be an integer between 1 and 24.' });
      }
      patch.teachingWeeks = body.teachingWeeks;
    }
    if (body.isCurrent !== undefined) {
      if (typeof body.isCurrent !== 'boolean') {
        return res.status(400).json({ error: 'isCurrent must be a boolean.' });
      }
      patch.isCurrent = body.isCurrent;
    }

    const nextStart = patch.startDate ?? existing.startDate;
    const nextEnd = patch.endDate ?? existing.endDate;
    if (nextEnd < nextStart) {
      return res.status(400).json({ error: 'endDate must be on or after startDate.' });
    }

    const nextYear = patch.academicYear ?? existing.academicYear;
    const nextSemester = patch.semester ?? existing.semester;
    const dup = await academicCalendarRepo.findAcademicTermByYearSemester(nextYear, nextSemester, termId);
    if (dup) {
      return res.status(409).json({
        error: `A term for ${nextYear} (${nextSemester}) already exists.`,
      });
    }

    const term = await academicCalendarRepo.updateAcademicTerm(termId, patch);
    if (!term) return res.status(404).json({ error: 'Academic term not found.' });

    await auditRepo.appendAudit({
      category: 'admin',
      actorId: admin.id,
      actorName: admin.name,
      actorRole: 'admin',
      action: 'Updated Academic Term',
      target: term.name,
      targetId: term.id,
      details: `${term.academicYear} (${term.semester}), ${term.startDate}..${term.endDate}, ${term.teachingWeeks} weeks${term.isCurrent ? ', current' : ''}.`,
    });

    return res.json({ term });
  } catch (err) {
    next(err);
  }
});

app.post('/api/academic-calendar/terms/:termId/set-current', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    const termId = String(req.params.termId);
    const term = await academicCalendarRepo.setCurrentAcademicTerm(termId);
    if (!term) return res.status(404).json({ error: 'Academic term not found.' });

    await auditRepo.appendAudit({
      category: 'admin',
      actorId: admin.id,
      actorName: admin.name,
      actorRole: 'admin',
      action: 'Set Current Academic Term',
      target: term.name,
      targetId: term.id,
      details: `Marked ${term.name} (${term.academicYear}, ${term.semester}) as the current term.`,
    });

    return res.json({ term });
  } catch (err) {
    next(err);
  }
});

app.post('/api/academic-calendar/terms/:termId/close', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    const termId = String(req.params.termId);
    const body = isPlainObject(req.body) ? (req.body as Record<string, unknown>) : {};
    const closeSelfEnrollment = body.closeSelfEnrollment !== false;
    const archiveCourses = body.archiveCourses === true;

    const result = await academicCalendarRepo.closeAcademicTerm(termId, {
      closeSelfEnrollment,
      archiveCourses,
    });
    if (!result) return res.status(404).json({ error: 'Academic term not found.' });

    await auditRepo.appendAudit({
      category: 'admin',
      actorId: admin.id,
      actorName: admin.name,
      actorRole: 'admin',
      action: 'Closed Academic Term',
      target: result.term.name,
      targetId: result.term.id,
      details: `Closed self-enrollment on ${result.closedEnrollmentCount} course(s); archived ${result.archivedCount} course(s).`,
    });

    return res.json(result);
  } catch (err) {
    next(err);
  }
});

app.delete('/api/academic-calendar/terms/:termId', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    const termId = String(req.params.termId);
    const existing = await academicCalendarRepo.findAcademicTermById(termId);
    if (!existing) return res.status(404).json({ error: 'Academic term not found.' });

    const referencingCourseCount = await academicCalendarRepo.countCoursesReferencingTerm(termId);
    if (referencingCourseCount > 0) {
      return res.status(409).json({
        error: `Cannot delete "${existing.name}" because ${referencingCourseCount} course(s) are currently assigned to it.`,
        referencingCourseCount,
      });
    }

    await academicCalendarRepo.deleteAcademicTerm(termId);
    await auditRepo.appendAudit({
      category: 'admin',
      actorId: admin.id,
      actorName: admin.name,
      actorRole: 'admin',
      action: 'Deleted Academic Term',
      target: existing.name,
      targetId: existing.id,
      details: `Removed term ${existing.academicYear} (${existing.semester}).`,
    });

    return res.json({ deleted: true, termId });
  } catch (err) {
    next(err);
  }
});

app.get('/api/academic-calendar/events', requireAuth, async (_req: AuthedRequest, res, next) => {
  try {
    const events = await academicCalendarRepo.listAcademicCalendarEvents();
    return res.json({ events });
  } catch (err) {
    next(err);
  }
});

app.post('/api/academic-calendar/events', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const body = req.body as Record<string, unknown>;
    const titleCheck = validateStringField(body.title, 'title', { required: true, minLen: 1, maxLen: 200 });
    if (!titleCheck.ok) return res.status(400).json({ error: titleCheck.error });

    let termId: string | null = null;
    if (body.termId !== undefined && body.termId !== null && body.termId !== '') {
      if (typeof body.termId !== 'string') {
        return res.status(400).json({ error: 'termId must be a string or null.' });
      }
      const term = await academicCalendarRepo.findAcademicTermById(body.termId.trim());
      if (!term) return res.status(404).json({ error: 'Referenced academic term not found.' });
      termId = term.id;
    }

    const startDate = typeof body.startDate === 'string' ? body.startDate.trim() : '';
    if (!isValidIsoDate(startDate)) {
      return res.status(400).json({ error: 'startDate must be a valid YYYY-MM-DD date.' });
    }
    let endDate: string | null = null;
    if (body.endDate !== undefined && body.endDate !== null && body.endDate !== '') {
      if (typeof body.endDate !== 'string' || !isValidIsoDate(body.endDate.trim())) {
        return res.status(400).json({ error: 'endDate must be a valid YYYY-MM-DD date.' });
      }
      const candidateEnd = body.endDate.trim();
      if (candidateEnd < startDate) {
        return res.status(400).json({ error: 'endDate must be on or after startDate.' });
      }
      endDate = candidateEnd === startDate ? null : candidateEnd;
    }

    const category = typeof body.category === 'string' ? body.category.trim() : '';
    if (!ACADEMIC_EVENT_CATEGORIES.includes(category as AcademicCalendarEventCategory)) {
      return res.status(400).json({ error: 'Invalid event category.' });
    }
    const typedCategory = category as AcademicCalendarEventCategory;

    let examKind: AcademicExamKind | null = null;
    if (typedCategory === 'exam_period' && body.examKind !== undefined && body.examKind !== null && body.examKind !== '') {
      const ek = typeof body.examKind === 'string' ? body.examKind.trim().toLowerCase() : '';
      if (!ACADEMIC_EXAM_KINDS.includes(ek as AcademicExamKind)) {
        return res.status(400).json({ error: 'examKind must be uts or uas.' });
      }
      examKind = ek as AcademicExamKind;
    }

    let blocksTeaching = defaultBlocksTeachingForCategory(typedCategory);
    if (body.blocksTeaching !== undefined) {
      if (typeof body.blocksTeaching !== 'boolean') {
        return res.status(400).json({ error: 'blocksTeaching must be a boolean.' });
      }
      blocksTeaching = body.blocksTeaching;
    }

    const sourceLabelCheck = validateStringField(body.sourceLabel, 'sourceLabel', { required: false, maxLen: 200 });
    if (!sourceLabelCheck.ok) return res.status(400).json({ error: sourceLabelCheck.error });
    const sourceUrlCheck = validateSafeHttpUrl(body.sourceUrl, 'sourceUrl');
    if (!sourceUrlCheck.ok) return res.status(400).json({ error: sourceUrlCheck.error });
    const noteCheck = validateStringField(body.note, 'note', { required: false, maxLen: 1000 });
    if (!noteCheck.ok) return res.status(400).json({ error: noteCheck.error });

    const isDup = await academicCalendarRepo.hasDuplicateAcademicEvent({
      termId,
      title: titleCheck.value!,
      startDate,
    });
    if (isDup) {
      return res.status(409).json({
        error: 'An event with the same term, title, and start date already exists.',
      });
    }

    const event = await academicCalendarRepo.createAcademicCalendarEvent({
      termId,
      title: titleCheck.value!,
      startDate,
      endDate,
      category: typedCategory,
      examKind,
      blocksTeaching,
      sourceLabel: sourceLabelCheck.value ?? null,
      sourceUrl: sourceUrlCheck.value,
      note: noteCheck.value ?? null,
    });

    await auditRepo.appendAudit({
      category: 'admin',
      actorId: admin.id,
      actorName: admin.name,
      actorRole: 'admin',
      action: 'Created Academic Calendar Event',
      target: event.title,
      targetId: event.id,
      details: `${event.category} (${event.startDate}${event.endDate ? `..${event.endDate}` : ''}), blocksTeaching=${event.blocksTeaching}.`,
    });

    return res.status(201).json({ event });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/academic-calendar/events/:eventId', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    const eventId = String(req.params.eventId);
    const existing = await academicCalendarRepo.findAcademicCalendarEventById(eventId);
    if (!existing) return res.status(404).json({ error: 'Academic calendar event not found.' });

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const body = req.body as Record<string, unknown>;
    const patch: Parameters<typeof academicCalendarRepo.updateAcademicCalendarEvent>[1] = {};

    if (body.termId !== undefined) {
      if (body.termId === null || body.termId === '') {
        patch.termId = null;
      } else if (typeof body.termId === 'string') {
        const term = await academicCalendarRepo.findAcademicTermById(body.termId.trim());
        if (!term) return res.status(404).json({ error: 'Referenced academic term not found.' });
        patch.termId = term.id;
      } else {
        return res.status(400).json({ error: 'termId must be a string or null.' });
      }
    }

    if (body.title !== undefined) {
      const titleCheck = validateStringField(body.title, 'title', { required: true, minLen: 1, maxLen: 200 });
      if (!titleCheck.ok) return res.status(400).json({ error: titleCheck.error });
      patch.title = titleCheck.value!;
    }

    if (body.startDate !== undefined) {
      const startDate = typeof body.startDate === 'string' ? body.startDate.trim() : '';
      if (!isValidIsoDate(startDate)) {
        return res.status(400).json({ error: 'startDate must be a valid YYYY-MM-DD date.' });
      }
      patch.startDate = startDate;
    }

    if (body.endDate !== undefined) {
      if (body.endDate === null || body.endDate === '') {
        patch.endDate = null;
      } else if (typeof body.endDate === 'string' && isValidIsoDate(body.endDate.trim())) {
        patch.endDate = body.endDate.trim();
      } else {
        return res.status(400).json({ error: 'endDate must be a valid YYYY-MM-DD date or null.' });
      }
    }

    if (body.category !== undefined) {
      const cat = typeof body.category === 'string' ? body.category.trim() : '';
      if (!ACADEMIC_EVENT_CATEGORIES.includes(cat as AcademicCalendarEventCategory)) {
        return res.status(400).json({ error: 'Invalid event category.' });
      }
      patch.category = cat as AcademicCalendarEventCategory;
    }

    const nextCategory = patch.category ?? existing.category;
    if (nextCategory !== 'exam_period') {
      patch.examKind = null;
    } else if (body.examKind !== undefined) {
      if (body.examKind === null || body.examKind === '') {
        patch.examKind = null;
      } else if (
        typeof body.examKind === 'string' &&
        ACADEMIC_EXAM_KINDS.includes(body.examKind.trim().toLowerCase() as AcademicExamKind)
      ) {
        patch.examKind = body.examKind.trim().toLowerCase() as AcademicExamKind;
      } else {
        return res.status(400).json({ error: 'examKind must be uts, uas, or null.' });
      }
    }

    if (body.blocksTeaching !== undefined) {
      if (typeof body.blocksTeaching !== 'boolean') {
        return res.status(400).json({ error: 'blocksTeaching must be a boolean.' });
      }
      patch.blocksTeaching = body.blocksTeaching;
    }

    if (body.sourceLabel !== undefined) {
      if (body.sourceLabel === null || body.sourceLabel === '') {
        patch.sourceLabel = null;
      } else {
        const sourceLabelCheck = validateStringField(body.sourceLabel, 'sourceLabel', { required: false, maxLen: 200 });
        if (!sourceLabelCheck.ok) return res.status(400).json({ error: sourceLabelCheck.error });
        patch.sourceLabel = sourceLabelCheck.value ?? null;
      }
    }

    if (body.sourceUrl !== undefined) {
      const sourceUrlCheck = validateSafeHttpUrl(body.sourceUrl, 'sourceUrl');
      if (!sourceUrlCheck.ok) return res.status(400).json({ error: sourceUrlCheck.error });
      patch.sourceUrl = sourceUrlCheck.value;
    }

    if (body.note !== undefined) {
      if (body.note === null || body.note === '') {
        patch.note = null;
      } else {
        const noteCheck = validateStringField(body.note, 'note', { required: false, maxLen: 1000 });
        if (!noteCheck.ok) return res.status(400).json({ error: noteCheck.error });
        patch.note = noteCheck.value ?? null;
      }
    }

    const nextStart = patch.startDate ?? existing.startDate;
    let nextEnd = patch.endDate !== undefined ? patch.endDate : existing.endDate;
    if (nextEnd && nextEnd < nextStart) {
      return res.status(400).json({ error: 'endDate must be on or after startDate.' });
    }
    if (nextEnd === nextStart) {
      nextEnd = null;
      patch.endDate = null;
    }

    const nextTermId = patch.termId !== undefined ? patch.termId : existing.termId;
    const nextTitle = patch.title ?? existing.title;
    const isDup = await academicCalendarRepo.hasDuplicateAcademicEvent({
      termId: nextTermId,
      title: nextTitle,
      startDate: nextStart,
      excludeId: eventId,
    });
    if (isDup) {
      return res.status(409).json({
        error: 'An event with the same term, title, and start date already exists.',
      });
    }

    const event = await academicCalendarRepo.updateAcademicCalendarEvent(eventId, patch);
    if (!event) return res.status(404).json({ error: 'Academic calendar event not found.' });

    await auditRepo.appendAudit({
      category: 'admin',
      actorId: admin.id,
      actorName: admin.name,
      actorRole: 'admin',
      action: 'Updated Academic Calendar Event',
      target: event.title,
      targetId: event.id,
      details: `${event.category} (${event.startDate}${event.endDate ? `..${event.endDate}` : ''}), blocksTeaching=${event.blocksTeaching}.`,
    });

    return res.json({ event });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/academic-calendar/events/:eventId', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    const eventId = String(req.params.eventId);
    const existing = await academicCalendarRepo.findAcademicCalendarEventById(eventId);
    if (!existing) return res.status(404).json({ error: 'Academic calendar event not found.' });

    await academicCalendarRepo.deleteAcademicCalendarEvent(eventId);
    await auditRepo.appendAudit({
      category: 'admin',
      actorId: admin.id,
      actorName: admin.name,
      actorRole: 'admin',
      action: 'Deleted Academic Calendar Event',
      target: existing.title,
      targetId: existing.id,
      details: `Removed ${existing.category} on ${existing.startDate}.`,
    });

    return res.json({ deleted: true, eventId });
  } catch (err) {
    next(err);
  }
});

app.post('/api/academic-calendar/import', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const body = req.body as Record<string, unknown>;
    const dryRun =
      String(req.query.dryRun ?? '').toLowerCase() === 'true' ||
      body.dryRun === true;

    const rawEvents = body.events;
    if (!Array.isArray(rawEvents)) {
      return res.status(400).json({ error: 'Payload must include an "events" array.' });
    }
    if (rawEvents.length > 500) {
      return res.status(400).json({ error: 'Import payload cannot exceed 500 events at once.' });
    }

    let rawTerms: unknown[] | undefined;
    if (body.terms !== undefined) {
      if (!Array.isArray(body.terms)) {
        return res.status(400).json({ error: '"terms" must be an array when provided.' });
      }
      if (body.terms.length > 20) {
        return res.status(400).json({ error: 'Import payload cannot exceed 20 academic terms at once.' });
      }
      rawTerms = body.terms;
    }

    let termId: string | null = null;
    if (body.termId !== undefined && body.termId !== null && body.termId !== '') {
      if (typeof body.termId !== 'string') {
        return res.status(400).json({ error: 'termId must be a string or null.' });
      }
      const term = await academicCalendarRepo.findAcademicTermById(body.termId.trim());
      if (!term) return res.status(404).json({ error: 'Referenced academic term not found.' });
      termId = term.id;
    }

    let sourceLabel: string | null = null;
    let sourceUrl: string | null = null;
    if (Array.isArray(body.sources) && body.sources.length > 0 && isPlainObject(body.sources[0])) {
      const first = body.sources[0] as Record<string, unknown>;
      if (typeof first.label === 'string' && first.label.trim()) {
        sourceLabel = first.label.trim().slice(0, 200);
      }
      if (typeof first.url === 'string' && first.url.trim()) {
        const checkedUrl = validateSafeHttpUrl(first.url, 'sources[0].url');
        if (checkedUrl.ok) sourceUrl = checkedUrl.value;
      }
    }

    const result = await academicCalendarRepo.importAcademicCalendarEventsFromV1({
      rawEvents,
      rawTerms,
      termId,
      sourceLabel,
      sourceUrl,
      dryRun,
    });

    const createdTermCount = result.createdTerms?.length ?? 0;
    if (!dryRun && (result.createdEvents.length > 0 || createdTermCount > 0)) {
      await auditRepo.appendAudit({
        category: 'admin',
        actorId: admin.id,
        actorName: admin.name,
        actorRole: 'admin',
        action: 'Imported Academic Calendar Events',
        target: termId ? `Term ${termId}` : 'Global Calendar',
        targetId: termId ?? 'global',
        details: `Created ${createdTermCount} term(s) and ${result.summary.willCreate} event(s), skipped ${result.summary.willSkipDuplicates} duplicates, ${result.summary.willSkipCategories} non-calendar, ${result.summary.invalid} invalid.`,
      });
    }

    return res.json(result);
  } catch (err) {
    next(err);
  }
});

app.post('/api/academic-calendar/extract-pdf', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const admin = req.authUser!;
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const body = req.body as {
      fileName?: unknown;
      mimeType?: unknown;
      contentBase64?: unknown;
      termId?: unknown;
    };
    const fileNameCheck = validateStringField(body.fileName, 'fileName', { required: false, maxLen: 255 });
    if (!fileNameCheck.ok) return res.status(400).json({ error: fileNameCheck.error });
    const mimeCheck = validateStringField(body.mimeType, 'mimeType', { required: false, maxLen: 120 });
    if (!mimeCheck.ok) return res.status(400).json({ error: mimeCheck.error });
    const b64Check = validateStringField(body.contentBase64, 'contentBase64', {
      required: true,
      maxLen: MAX_CALENDAR_PDF_BASE64_CHARS,
      trim: false,
    });
    if (!b64Check.ok) return res.status(400).json({ error: b64Check.error });

    let termId: string | null = null;
    if (body.termId !== undefined && body.termId !== null && body.termId !== '') {
      if (typeof body.termId !== 'string') {
        return res.status(400).json({ error: 'termId must be a string or null.' });
      }
      const term = await academicCalendarRepo.findAcademicTermById(body.termId.trim());
      if (!term) return res.status(404).json({ error: 'Referenced academic term not found.' });
      termId = term.id;
    }

    const extracted = await extractAcademicCalendarFromPdf({
      adminId: admin.id,
      fileName: fileNameCheck.value || 'academic-calendar.pdf',
      mimeType: mimeCheck.value,
      contentBase64: b64Check.value!,
      signal: disconnectSignal(res),
    });

    const sourceLabel =
      Array.isArray(extracted.payload.sources) && extracted.payload.sources[0]?.label
        ? extracted.payload.sources[0].label
        : null;

    const preview = await academicCalendarRepo.importAcademicCalendarEventsFromV1({
      rawEvents: extracted.payload.events,
      rawTerms: extracted.payload.terms,
      termId,
      sourceLabel,
      sourceUrl: null,
      dryRun: true,
    });

    return res.json({
      payload: extracted.payload,
      preview,
      warnings: extracted.warnings,
      modelUsed: extracted.modelUsed,
    });
  } catch (err) {
    const status = (err as { status?: number })?.status;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      return res.status(status).json({ error: (err as Error).message });
    }
    next(err);
  }
});

app.get('/api/academic-calendar/export', requireAuth, requireAdmin, async (_req: AuthedRequest, res, next) => {
  try {
    const [events, terms] = await Promise.all([
      academicCalendarRepo.listAcademicCalendarEvents(),
      academicCalendarRepo.listAcademicTerms(),
    ]);
    const payload = exportAcademicEventsToV1Json(events, terms);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json(payload);
  } catch (err) {
    next(err);
  }
});

// ==========================================
// BATCH AI PRE-GRADING (GEMINI BATCH API)
// ==========================================

/** Optional class scope from a request body: undefined = whole assignment, else 'unassigned' or a section id. */
function parseBatchSectionScope(body: unknown): { ok: true; sectionId?: string } | { ok: false } {
  const raw = isPlainObject(body) ? (body as Record<string, unknown>).sectionId : undefined;
  if (raw === undefined || raw === null || raw === '' || raw === 'all') return { ok: true };
  if (typeof raw !== 'string' || raw.length > 128) return { ok: false };
  return { ok: true, sectionId: raw };
}

app.post(
  '/api/courses/:courseId/assignments/:assignmentId/batch-pregrade/preview',
  requireAuth,
  requireRole('dosen', 'admin'),
  async (req: AuthedRequest, res, next) => {
    try {
      const courseId = String(req.params.courseId ?? '').trim();
      const assignmentId = String(req.params.assignmentId ?? '').trim();
      const access = await assertCourseLecturerOrAdmin(req.authUser!, courseId);
      if (!access.ok) return res.status(access.status).json({ error: access.error });

      const scope = parseBatchSectionScope(req.body);
      if (!scope.ok) return res.status(400).json({ error: 'Invalid class.' });
      const preview = await batchPreGradingService.previewBatchPreGrade({
        courseId,
        assignmentId,
        sectionId: scope.sectionId,
        actor: {
          id: req.authUser!.id,
          name: req.authUser!.name,
          role: req.authUser!.role,
        },
      });
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json(preview);
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/courses/:courseId/assignments/:assignmentId/batch-pregrade',
  requireAuth,
  requireRole('dosen', 'admin'),
  async (req: AuthedRequest, res, next) => {
    try {
      const courseId = String(req.params.courseId ?? '').trim();
      const assignmentId = String(req.params.assignmentId ?? '').trim();
      const access = await assertCourseLecturerOrAdmin(req.authUser!, courseId);
      if (!access.ok) return res.status(access.status).json({ error: access.error });

      const body = isPlainObject(req.body) ? (req.body as Record<string, unknown>) : {};
      const headerKey =
        typeof req.headers['idempotency-key'] === 'string'
          ? req.headers['idempotency-key']
          : undefined;
      const bodyKey =
        typeof body.idempotencyKey === 'string' ? body.idempotencyKey : undefined;

      const scope = parseBatchSectionScope(body);
      if (!scope.ok) return res.status(400).json({ error: 'Invalid class.' });
      const result = await batchPreGradingService.startBatchPreGrade({
        courseId,
        assignmentId,
        sectionId: scope.sectionId,
        actor: {
          id: req.authUser!.id,
          name: req.authUser!.name,
          role: req.authUser!.role,
        },
        idempotencyKey: bodyKey ?? headerKey,
      });

      res.setHeader('Cache-Control', 'private, no-store');
      return res.status(result.deduplicated ? 200 : 201).json(result);
    } catch (err) {
      next(err);
    }
  }
);

app.get(
  '/api/courses/:courseId/assignments/:assignmentId/batch-pregrade/batches',
  requireAuth,
  requireRole('dosen', 'admin'),
  async (req: AuthedRequest, res, next) => {
    try {
      const courseId = String(req.params.courseId ?? '').trim();
      const assignmentId = String(req.params.assignmentId ?? '').trim();
      const access = await assertCourseLecturerOrAdmin(req.authUser!, courseId);
      if (!access.ok) return res.status(access.status).json({ error: access.error });

      const asg = await assignmentsRepo.findAssignmentById(assignmentId);
      if (!asg || asg.courseId !== courseId) {
        return res.status(404).json({ error: 'Assignment not found in this course.' });
      }

      const batches = await batchPreGradingRepo.listBatches({
        courseIds: [courseId],
        assignmentId,
        limit: 20,
      });

      // Trigger opportunistic background sync for any active batch
      const active = batches.find((b) => b.status === 'queued' || b.status === 'running');
      if (active) {
        const synced = await batchPreGradingService.syncBatchJob(active.id);
        if (synced) {
          const idx = batches.findIndex((b) => b.id === active.id);
          if (idx >= 0) batches[idx] = synced;
        }
      }

      // Attach item details to the most recent batch so failed items can be retried inline
      if (batches.length > 0 && !batches[0].items) {
        const detailed = await batchPreGradingRepo.getBatchWithItems(batches[0].id);
        if (detailed) batches[0] = detailed;
      }

      res.setHeader('Cache-Control', 'private, no-store');
      return res.json({ batches });
    } catch (err) {
      next(err);
    }
  }
);

app.get(
  '/api/batch-pregrade/batches',
  requireAuth,
  requireRole('dosen', 'admin'),
  async (req: AuthedRequest, res, next) => {
    try {
      const user = req.authUser!;
      let batches;
      if (user.role === 'admin') {
        batches = await batchPreGradingRepo.listBatches({ limit: 50 });
      } else {
        const ownedCourses = await coursesRepo.listCoursesForLecturer(user.id);
        const courseIds = ownedCourses.map((c) => c.id);
        batches = await batchPreGradingRepo.listBatches({ courseIds, limit: 50 });
      }
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json({ batches });
    } catch (err) {
      next(err);
    }
  }
);

app.get(
  '/api/batch-pregrade/batches/:batchId',
  requireAuth,
  requireRole('dosen', 'admin'),
  async (req: AuthedRequest, res, next) => {
    try {
      const batchId = String(req.params.batchId ?? '').trim();
      const raw = await batchPreGradingRepo.getBatchRawWithItems(batchId);
      if (!raw) return res.status(404).json({ error: 'Batch job not found.' });

      const access = await assertCourseLecturerOrAdmin(req.authUser!, raw.batch.courseId);
      if (!access.ok) return res.status(access.status).json({ error: access.error });

      const batch =
        raw.batch.status === 'queued' || raw.batch.status === 'running'
          ? await batchPreGradingService.syncBatchJob(batchId)
          : await batchPreGradingRepo.getBatchWithItems(batchId);

      if (!batch) return res.status(404).json({ error: 'Batch job not found.' });
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json({ batch });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/batch-pregrade/batches/:batchId/cancel',
  requireAuth,
  requireRole('dosen', 'admin'),
  async (req: AuthedRequest, res, next) => {
    try {
      const batchId = String(req.params.batchId ?? '').trim();
      const raw = await batchPreGradingRepo.getBatchRawWithItems(batchId);
      if (!raw) return res.status(404).json({ error: 'Batch job not found.' });

      const access = await assertCourseLecturerOrAdmin(req.authUser!, raw.batch.courseId);
      if (!access.ok) return res.status(access.status).json({ error: access.error });

      const batch = await batchPreGradingService.cancelBatchJob(batchId, {
        id: req.authUser!.id,
        name: req.authUser!.name,
        role: req.authUser!.role,
      });

      res.setHeader('Cache-Control', 'private, no-store');
      return res.json({ batch });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/batch-pregrade/batches/:batchId/retry',
  requireAuth,
  requireRole('dosen', 'admin'),
  async (req: AuthedRequest, res, next) => {
    try {
      const batchId = String(req.params.batchId ?? '').trim();
      const raw = await batchPreGradingRepo.getBatchRawWithItems(batchId);
      if (!raw) return res.status(404).json({ error: 'Batch job not found.' });

      const access = await assertCourseLecturerOrAdmin(req.authUser!, raw.batch.courseId);
      if (!access.ok) return res.status(access.status).json({ error: access.error });

      const body = isPlainObject(req.body) ? (req.body as Record<string, unknown>) : {};
      const itemIds = Array.isArray(body.itemIds)
        ? body.itemIds.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
        : undefined;
      const idempotencyKey =
        typeof body.idempotencyKey === 'string'
          ? body.idempotencyKey
          : typeof req.headers['idempotency-key'] === 'string'
          ? req.headers['idempotency-key']
          : undefined;

      const result = await batchPreGradingService.retryFailedBatchItems({
        batchId,
        itemIds,
        actor: {
          id: req.authUser!.id,
          name: req.authUser!.name,
          role: req.authUser!.role,
        },
        idempotencyKey,
      });

      res.setHeader('Cache-Control', 'private, no-store');
      return res.status(result.deduplicated ? 200 : 201).json(result);
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/submissions/:submissionId/ai-suggestion/accept',
  requireAuth,
  requireRole('dosen', 'admin'),
  async (req: AuthedRequest, res, next) => {
    try {
      const submissionId = String(req.params.submissionId ?? '').trim();
      const existing = await submissionsRepo.findSubmissionById(submissionId);
      if (!existing) return res.status(404).json({ error: 'Submission not found.' });

      const access = await assertCourseLecturerOrAdmin(req.authUser!, existing.courseId);
      if (!access.ok) return res.status(access.status).json({ error: access.error });

      const submission = await batchPreGradingRepo.acceptSubmissionAiSuggestion({
        submissionId,
        actor: {
          id: req.authUser!.id,
          name: req.authUser!.name,
          role: req.authUser!.role,
        },
      });
      if (!submission) return res.status(404).json({ error: 'Submission not found.' });
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json({ submission });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/submissions/:submissionId/ai-suggestion/discard',
  requireAuth,
  requireRole('dosen', 'admin'),
  async (req: AuthedRequest, res, next) => {
    try {
      const submissionId = String(req.params.submissionId ?? '').trim();
      const existing = await submissionsRepo.findSubmissionById(submissionId);
      if (!existing) return res.status(404).json({ error: 'Submission not found.' });

      const access = await assertCourseLecturerOrAdmin(req.authUser!, existing.courseId);
      if (!access.ok) return res.status(access.status).json({ error: access.error });

      const submission = await batchPreGradingRepo.discardSubmissionAiSuggestion({
        submissionId,
        actor: {
          id: req.authUser!.id,
          name: req.authUser!.name,
          role: req.authUser!.role,
        },
      });
      if (!submission) return res.status(404).json({ error: 'Submission not found.' });
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json({ submission });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/courses/:courseId/assignments/:assignmentId/ai-suggestions/accept-high-confidence',
  requireAuth,
  requireRole('dosen', 'admin'),
  async (req: AuthedRequest, res, next) => {
    try {
      const courseId = String(req.params.courseId ?? '').trim();
      const assignmentId = String(req.params.assignmentId ?? '').trim();
      const access = await assertCourseLecturerOrAdmin(req.authUser!, courseId);
      if (!access.ok) return res.status(access.status).json({ error: access.error });

      const scope = parseBatchSectionScope(req.body);
      if (!scope.ok) return res.status(400).json({ error: 'Invalid class.' });
      const result = await batchPreGradingRepo.acceptAllHighConfidenceForAssignment({
        courseId,
        assignmentId,
        sectionId: scope.sectionId,
        actor: {
          id: req.authUser!.id,
          name: req.authUser!.name,
          role: req.authUser!.role,
        },
      });
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

app.get(
  '/api/admin/batch-pregrade/overview',
  requireAuth,
  requireAdmin,
  async (_req: AuthedRequest, res, next) => {
    try {
      const overview = await batchPreGradingRepo.getAdminBatchOverview();
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json(overview);
    } catch (err) {
      next(err);
    }
  }
);

app.put(
  '/api/admin/batch-pregrade/limits',
  requireAuth,
  requireAdmin,
  async (req: AuthedRequest, res, next) => {
    try {
      const body = isPlainObject(req.body) ? (req.body as Record<string, unknown>) : {};
      const defaultCourseDailyLimit = Number(body.defaultCourseDailyLimit);
      const defaultLecturerDailyLimit = Number(body.defaultLecturerDailyLimit);
      if (
        !Number.isFinite(defaultCourseDailyLimit) ||
        defaultCourseDailyLimit < 1 ||
        !Number.isFinite(defaultLecturerDailyLimit) ||
        defaultLecturerDailyLimit < 1
      ) {
        return res
          .status(400)
          .json({ error: 'Daily limits must be positive integers.' });
      }

      const rawOverrides = Array.isArray(body.overrides) ? body.overrides : [];
      const overrides: { scope: 'course' | 'lecturer'; targetId: string; dailyItemLimit: number }[] = [];
      for (const item of rawOverrides) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const scope = rec.scope === 'course' || rec.scope === 'lecturer' ? rec.scope : null;
        const targetId = typeof rec.targetId === 'string' ? rec.targetId.trim() : '';
        const dailyItemLimit = Number(rec.dailyItemLimit);
        if (scope && targetId && Number.isFinite(dailyItemLimit) && dailyItemLimit >= 1) {
          overrides.push({ scope, targetId, dailyItemLimit: Math.round(dailyItemLimit) });
        }
      }

      const limits = await batchPreGradingRepo.saveAdminBatchLimits(
        {
          defaultCourseDailyLimit: Math.round(defaultCourseDailyLimit),
          defaultLecturerDailyLimit: Math.round(defaultLecturerDailyLimit),
          overrides,
        },
        {
          id: req.authUser!.id,
          name: req.authUser!.name,
          role: req.authUser!.role,
        }
      );

      res.setHeader('Cache-Control', 'private, no-store');
      return res.json({ limits });
    } catch (err) {
      next(err);
    }
  }
);

// ==========================================
// GRADING CONTEXT MATRIX & EXPLAINABLE TRACES
// ==========================================

app.get(
  '/api/courses/:courseId/assignments/:assignmentId/context-matrix',
  requireAuth,
  requireRole('dosen', 'admin'),
  async (req: AuthedRequest, res, next) => {
    try {
      const { courseId, assignmentId } = req.params;
      const access = await assertCourseLecturerOrAdmin(req.authUser!, courseId);
      if (!access.ok) return res.status(access.status).json({ error: access.error });

      const payload = await gradingContextMatrixRepo.getHydratedContextMatrix(courseId, assignmentId);
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json(payload);
    } catch (err) {
      next(err);
    }
  }
);

app.put(
  '/api/courses/:courseId/assignments/:assignmentId/context-matrix',
  requireAuth,
  requireRole('dosen', 'admin'),
  async (req: AuthedRequest, res, next) => {
    try {
      const { courseId, assignmentId } = req.params;
      const access = await assertCourseLecturerOrAdmin(req.authUser!, courseId);
      if (!access.ok) return res.status(access.status).json({ error: access.error });
      if (!isPlainObject(req.body)) {
        return res.status(400).json({ error: 'Invalid request body.' });
      }
      const body = req.body as Record<string, unknown>;

      const links = Array.isArray(body.links)
        ? body.links
            .filter((item): item is Record<string, unknown> => isPlainObject(item))
            .map((item) => ({
              criterionId: String(item.criterionId ?? ''),
              sourceType: item.sourceType as
                | 'rps_outcome'
                | 'course_material'
                | 'standard'
                | 'lecturer_note',
              sourceId: String(item.sourceId ?? ''),
              role: item.role as 'judge_against' | 'check_content' | 'align_to',
              scope: isPlainObject(item.scope)
                ? {
                    chapter: typeof item.scope.chapter === 'string' ? item.scope.chapter.slice(0, 120) : undefined,
                    pageRange: typeof item.scope.pageRange === 'string' ? item.scope.pageRange.slice(0, 60) : undefined,
                    tag: typeof item.scope.tag === 'string' ? item.scope.tag.slice(0, 80) : undefined,
                  }
                : null,
            }))
            .filter(
              (l) =>
                l.criterionId &&
                l.sourceId &&
                ['rps_outcome', 'course_material', 'standard', 'lecturer_note'].includes(l.sourceType) &&
                ['judge_against', 'check_content', 'align_to'].includes(l.role)
            )
        : undefined;

      const validRuleTypes = new Set([
        'late_penalty_per_day',
        'cap_level_on_condition',
        'require_elements',
        'force_review_on_condition',
        'block_on_condition',
      ]);

      const rules = Array.isArray(body.rules)
        ? body.rules
            .filter((item): item is Record<string, unknown> => isPlainObject(item))
            .map((item) => ({
              id: typeof item.id === 'string' ? item.id : undefined,
              ruleType: String(item.ruleType ?? '') as import('./src/types/lms.ts').GradingRuleType,
              criterionId: typeof item.criterionId === 'string' && item.criterionId.trim() ? item.criterionId.trim() : null,
              enabled: item.enabled !== false,
              label: typeof item.label === 'string' ? item.label.slice(0, 200) : '',
              params: isPlainObject(item.params)
                ? (item.params as import('./src/types/lms.ts').AssignmentGradingRule['params'])
                : {},
            }))
            .filter((r) => validRuleTypes.has(r.ruleType))
        : undefined;

      const lecturerNotes = isPlainObject(body.lecturerNotes)
        ? {
            modelAnswer:
              typeof body.lecturerNotes.modelAnswer === 'string'
                ? body.lecturerNotes.modelAnswer.slice(0, 12_000)
                : '',
            sampleResponses: Array.isArray(body.lecturerNotes.sampleResponses)
              ? body.lecturerNotes.sampleResponses
                  .filter((s): s is Record<string, unknown> => isPlainObject(s))
                  .slice(0, 10)
                  .map((s, idx) => ({
                    id: typeof s.id === 'string' && s.id.trim() ? s.id.trim() : `sample-${idx + 1}`,
                    label: typeof s.label === 'string' ? s.label.slice(0, 120) : `Sample ${idx + 1}`,
                    levelLabel:
                      typeof s.levelLabel === 'string'
                        ? s.levelLabel.slice(0, 80)
                        : typeof s.level === 'string'
                          ? s.level.slice(0, 80)
                          : '',
                    text: typeof s.text === 'string' ? s.text.slice(0, 4000) : '',
                  }))
              : [],
            includeCommonErrors: body.lecturerNotes.includeCommonErrors !== false,
          }
        : undefined;

      const confidenceThresholdOverride =
        body.confidenceThresholdOverride === null
          ? null
          : typeof body.confidenceThresholdOverride === 'number' &&
              Number.isFinite(body.confidenceThresholdOverride)
            ? Math.max(0, Math.min(100, Math.round(body.confidenceThresholdOverride)))
            : undefined;

      const payload = await gradingContextMatrixRepo.saveContextMatrix({
        courseId,
        assignmentId,
        links,
        rules,
        lecturerNotes,
        confidenceThresholdOverride,
        actor: {
          id: req.authUser!.id,
          name: req.authUser!.name,
          role: req.authUser!.role,
        },
      });

      res.setHeader('Cache-Control', 'private, no-store');
      return res.json(payload);
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/courses/:courseId/assignments/:assignmentId/context-matrix/propose',
  requireAuth,
  requireRole('dosen', 'admin'),
  async (req: AuthedRequest, res, next) => {
    try {
      const { courseId, assignmentId } = req.params;
      const access = await assertCourseLecturerOrAdmin(req.authUser!, courseId);
      if (!access.ok) return res.status(access.status).json({ error: access.error });

      const result = await gradingContextService.proposeMatrixFromRps({
        courseId,
        assignmentId,
        actor: {
          id: req.authUser!.id,
          name: req.authUser!.name,
          role: req.authUser!.role,
        },
        signal: disconnectSignal(res),
      });

      res.setHeader('Cache-Control', 'private, no-store');
      return res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/courses/:courseId/assignments/:assignmentId/context-matrix/approve',
  requireAuth,
  requireRole('dosen', 'admin'),
  async (req: AuthedRequest, res, next) => {
    try {
      const { courseId, assignmentId } = req.params;
      const access = await assertCourseLecturerOrAdmin(req.authUser!, courseId);
      if (!access.ok) return res.status(access.status).json({ error: access.error });

      const mode =
        isPlainObject(req.body) && req.body.mode === 'rubric_only' ? 'rubric_only' : 'matrix';

      const payload = await gradingContextMatrixRepo.approveContextMatrix({
        courseId,
        assignmentId,
        mode,
        actor: {
          id: req.authUser!.id,
          name: req.authUser!.name,
          role: req.authUser!.role,
        },
      });

      res.setHeader('Cache-Control', 'private, no-store');
      return res.json(payload);
    } catch (err) {
      next(err);
    }
  }
);

app.get(
  '/api/courses/:courseId/grading-standards',
  requireAuth,
  requireRole('dosen', 'admin'),
  async (req: AuthedRequest, res, next) => {
    try {
      const { courseId } = req.params;
      const access = await assertCourseLecturerOrAdmin(req.authUser!, courseId);
      if (!access.ok) return res.status(access.status).json({ error: access.error });

      const standards = await gradingContextMatrixRepo.listGradingStandardsForCourse(courseId);
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json({ standards });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/courses/:courseId/grading-standards',
  requireAuth,
  requireRole('dosen', 'admin'),
  async (req: AuthedRequest, res, next) => {
    try {
      const { courseId } = req.params;
      const access = await assertCourseLecturerOrAdmin(req.authUser!, courseId);
      if (!access.ok) return res.status(access.status).json({ error: access.error });
      if (!isPlainObject(req.body)) {
        return res.status(400).json({ error: 'Invalid request body.' });
      }
      const body = req.body as Record<string, unknown>;
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      const code = typeof body.code === 'string' ? body.code.trim() : '';
      const rawDescriptors = Array.isArray(body.descriptors)
        ? body.descriptors.map((d) => String(d ?? '').trim()).filter(Boolean)
        : typeof body.descriptorsText === 'string'
          ? body.descriptorsText
              .split(/\r?\n/)
              .map((line) => line.replace(/^[-*•]\s*/, '').trim())
              .filter(Boolean)
          : [];
      const descriptionEn =
        typeof body.descriptionEn === 'string' && body.descriptionEn.trim()
          ? body.descriptionEn.trim()
          : rawDescriptors[0] ?? title;

      if (!title || rawDescriptors.length === 0) {
        return res.status(400).json({ error: 'Title and descriptor text are required.' });
      }

      const standard = await gradingContextMatrixRepo.createCustomStandard({
        courseId,
        code: code || title.slice(0, 32),
        title: title.slice(0, 160),
        titleId: typeof body.titleId === 'string' ? body.titleId.slice(0, 160) : undefined,
        level: typeof body.level === 'string' ? body.level.slice(0, 40) : undefined,
        skill: typeof body.skill === 'string' ? body.skill.slice(0, 40) : undefined,
        descriptionEn: descriptionEn.slice(0, 500),
        descriptionId:
          typeof body.descriptionId === 'string' ? body.descriptionId.slice(0, 500) : undefined,
        descriptors: rawDescriptors.slice(0, 20),
        actor: {
          id: req.authUser!.id,
          name: req.authUser!.name,
          role: req.authUser!.role,
        },
      });

      res.setHeader('Cache-Control', 'private, no-store');
      return res.status(201).json({ standard });
    } catch (err) {
      next(err);
    }
  }
);

app.delete(
  '/api/courses/:courseId/grading-standards/:standardId',
  requireAuth,
  requireRole('dosen', 'admin'),
  async (req: AuthedRequest, res, next) => {
    try {
      const { courseId, standardId } = req.params;
      const access = await assertCourseLecturerOrAdmin(req.authUser!, courseId);
      if (!access.ok) return res.status(access.status).json({ error: access.error });

      const deleted = await gradingContextMatrixRepo.deleteCustomStandard(
        courseId,
        standardId,
        {
          id: req.authUser!.id,
          name: req.authUser!.name,
          role: req.authUser!.role,
        }
      );
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json({ deleted });
    } catch (err) {
      next(err);
    }
  }
);

app.put(
  '/api/courses/:courseId/grading-confidence-threshold',
  requireAuth,
  requireRole('dosen', 'admin'),
  async (req: AuthedRequest, res, next) => {
    try {
      const { courseId } = req.params;
      const access = await assertCourseLecturerOrAdmin(req.authUser!, courseId);
      if (!access.ok) return res.status(access.status).json({ error: access.error });
      if (!isPlainObject(req.body)) {
        return res.status(400).json({ error: 'Invalid request body.' });
      }
      const threshold = Number((req.body as Record<string, unknown>).threshold);
      if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100) {
        return res.status(400).json({ error: 'Threshold must be a number between 0 and 100.' });
      }
      const saved = await gradingContextMatrixRepo.setCourseConfidenceThreshold(
        courseId,
        Math.round(threshold),
        {
          id: req.authUser!.id,
          name: req.authUser!.name,
          role: req.authUser!.role,
        }
      );
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json({ courseId, defaultConfidenceThreshold: saved });
    } catch (err) {
      next(err);
    }
  }
);

app.get(
  '/api/submissions/:submissionId/criterion-traces',
  requireAuth,
  requireRole('dosen', 'admin'),
  async (req: AuthedRequest, res, next) => {
    try {
      const existing = await submissionsRepo.findSubmissionById(req.params.submissionId);
      if (!existing) return res.status(404).json({ error: 'Submission not found.' });

      const access = await assertCourseLecturerOrAdmin(req.authUser!, existing.courseId);
      if (!access.ok) return res.status(access.status).json({ error: access.error });

      const traces = await gradingContextMatrixRepo.listCriterionTracesForSubmission(existing.id);
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json({ traces });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/submissions/:submissionId/criterion-traces/:criterionId/review',
  requireAuth,
  requireRole('dosen', 'admin'),
  async (req: AuthedRequest, res, next) => {
    try {
      const existing = await submissionsRepo.findSubmissionById(req.params.submissionId);
      if (!existing) return res.status(404).json({ error: 'Submission not found.' });

      const access = await assertCourseLecturerOrAdmin(req.authUser!, existing.courseId);
      if (!access.ok) return res.status(access.status).json({ error: access.error });

      if (!isPlainObject(req.body)) {
        return res.status(400).json({ error: 'Invalid request body.' });
      }
      const body = req.body as Record<string, unknown>;
      const action = body.action;
      if (action !== 'accept' && action !== 'edit' && action !== 'discard') {
        return res.status(400).json({ error: 'Action must be accept, edit, or discard.' });
      }

      const result = await gradingContextMatrixRepo.reviewCriterionTrace({
        submissionId: existing.id,
        criterionId: req.params.criterionId,
        action,
        chosenLevel: typeof body.chosenLevel === 'string' ? body.chosenLevel : undefined,
        points: typeof body.points === 'number' && Number.isFinite(body.points) ? body.points : undefined,
        actor: {
          id: req.authUser!.id,
          name: req.authUser!.name,
          role: req.authUser!.role,
        },
      });

      res.setHeader('Cache-Control', 'private, no-store');
      return res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

app.get(
  '/api/admin/grading-agreement',
  requireAuth,
  requireAdmin,
  async (_req: AuthedRequest, res, next) => {
    try {
      const report = await gradingContextMatrixRepo.getAdminAgreementReport();
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json(report);
    } catch (err) {
      next(err);
    }
  }
);

app.get(
  '/api/analytics/grading-agreement',
  requireAuth,
  requireDosen,
  async (req: AuthedRequest, res, next) => {
    try {
      const report = await gradingContextMatrixRepo.getLecturerAgreementReport(req.authUser!.id);
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json(report);
    } catch (err) {
      next(err);
    }
  }
);

app.get(
  '/api/courses/:courseId/grading-agreement',
  requireAuth,
  requireDosen,
  async (req: AuthedRequest, res, next) => {
    try {
      const courseId = String(req.params.courseId);
      const access = await assertLecturerOwnsCourse(req.authUser!, courseId);
      if (!access.ok) return res.status(access.status).json({ error: access.error });
      const report = await gradingContextMatrixRepo.getLecturerAgreementReport(
        req.authUser!.id,
        courseId
      );
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json(report);
    } catch (err) {
      next(err);
    }
  }
);

if (process.env.NODE_ENV === 'test') {
  app.all('/api/__test/force-500/:itemId', (req, _res, next) => {
    const body = isPlainObject(req.body) ? (req.body as Record<string, unknown>) : {};
    const msg = typeof body.errorMessage === 'string' ? body.errorMessage : 'Forced test 500 error';
    const err = new Error(msg) as Error & { code?: string };
    if (typeof body.errorCode === 'string') {
      err.code = body.errorCode;
    }
    next(err);
  });
}

// Centralized error handler (sanitizes unexpected DB errors so internals never leak)
app.use('/api', (err: unknown, req: Request, res: Response, _next: NextFunction) => {
  const requestId = ensureRequestId(req, res);
  if (err && typeof err === 'object' && 'type' in err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body is too large.', requestId });
  }
  if (err instanceof ImpersonationError || err instanceof credentialNoticesRepo.AdminAccountError) {
    return res.status(err.status).json({ error: err.message, code: err.code, requestId });
  }
  if (
    err &&
    typeof err === 'object' &&
    'status' in err &&
    typeof err.status === 'number' &&
    (err.status === 400 ||
      err.status === 403 ||
      err.status === 404 ||
      err.status === 409 ||
      err.status === 422 ||
      err.status === 429 ||
      err.status === 502 ||
      err.status === 503) &&
    'message' in err
  ) {
    const code =
      'code' in err && typeof err.code === 'string' ? err.code : undefined;
    return res.status(err.status).json({
      error: String(err.message),
      ...(code ? { code } : {}),
    });
  }
  const errStatus =
    err && typeof err === 'object' && 'status' in err && typeof err.status === 'number' && err.status >= 500 && err.status < 600
      ? err.status
      : 500;
  logServerError({
    req: req as AuthedRequest,
    err,
    status: errStatus,
    source: 'server',
    requestId,
  });
  console.error(`API request failed. requestId=${requestId}`);
  res.status(500).json({ error: 'An unexpected server error occurred. Please try again.', requestId });
});

// ==========================================
// SERVER BOOTSTRAP: FAIL-FAST CONFIG + MIGRATIONS + OPTIONAL ONE-TIME SEED
// ==========================================
/** Signs a chat socket in from its cookie, then relays its messages. */
export async function handleChatConnection(ws: WebSocket, req: http.IncomingMessage): Promise<void> {
  const client: ChatSocketClient = { ws };
  chatClients.add(client);
  // Listeners are attached before any await: a close or an auth message during sign-in must not be missed.
  ws.on('close', () => {
    chatClients.delete(client);
    if (client.user) broadcastPresence();
  });
  const cookieToken = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  const signIn = cookieToken ? resolveChatWsAuth(cookieToken) : Promise.resolve(null);
  ws.on('message', (raw) => {
    signIn
      .then(() => processChatWsMessage(client, raw as Buffer))
      .catch(() => console.error('Chat socket message failed.'));
  });

  const cookieAuth = await signIn;
  if (!cookieAuth) return;
  if (!cookieAuth.ok) {
    if (cookieAuth.code === 'IMPERSONATION_EXPIRED') safeSendWs(ws, { type: 'chat:error', code: cookieAuth.code });
    return;
  }
  client.user = cookieAuth.user;
  client.contactIds = cookieAuth.contactIds;
  client.impersonationMode = cookieAuth.impersonationMode;
  client.impersonationExpiresAt = cookieAuth.expiresAt;
  safeSendWs(ws, { type: 'chat:ready', userId: cookieAuth.user.id, onlineUserIds: getOnlineContactIds(cookieAuth.user.id, cookieAuth.contactIds) });
  broadcastPresence();
}

/** Browsers always send Origin on WebSocket upgrades, so another site cannot open a chat with the user's cookie. */
function isSameSiteOrigin(origin: string, req: http.IncomingMessage): boolean {
  try {
    const host = new URL(origin).host;
    if (host === ((req.headers['x-forwarded-host'] as string) || req.headers.host)) return true;
    return Boolean(serverConfig.appBaseUrl) && host === new URL(serverConfig.appBaseUrl!).host;
  } catch {
    return false;
  }
}

async function startServer() {
  // Fail fast in production if DATABASE_URL or Supabase Storage credentials are missing
  assertStartupConfig();

  // Apply committed Drizzle SQL migrations
  await runMigrations();

  // Start background poller for asynchronous Gemini Batch AI pre-grading jobs
  batchPreGradingService.startBatchPreGradingPoller();

  // Continue AI grading runs the last restart interrupted
  void Promise.all([
    batchPreGradingService.recoverInterruptedBatches(),
    liveAiGradingService.resumeInterruptedLiveBatches(),
  ]).catch((err) => console.error('AI grading recovery failed.', err instanceof Error ? err.message : ''));

  const purgeExpiredRows = () =>
    void sessionsRepo.purgeExpiredAuthRows().catch(() => console.error('Expired session cleanup failed.'));
  purgeExpiredRows();
  setInterval(purgeExpiredRows, 24 * 60 * 60 * 1000).unref();
  // An AI helper deletion can be undone for one hour; after that its copy is removed.
  setInterval(() => void aiUndoRepo.purgeExpiredUndos().catch(() => console.error('Undo cleanup failed.')), 10 * 60 * 1000).unref();

  // Opportunistic 30-day retention cleanup for error_events
  errorEventsRepo.runOpportunisticErrorRetention();

  // Run one-time seed ONLY if explicitly opted in via SEED_DB=true AND DB is empty
  const seedOutcome = await runOneTimeSeedIfEnabled();
  if (seedOutcome.seeded) {
    console.log(`[Seed] ${seedOutcome.reason}`);
  }

  // Bootstrap initial admin from env vars if configured and no admin exists yet
  const adminBootstrapOutcome = await usersRepo.bootstrapAdminFromEnv({
    isProduction: serverConfig.isProduction,
  });
  if (adminBootstrapOutcome.created) {
    console.log(`[Bootstrap] ${adminBootstrapOutcome.reason}`);
  }

  const PORT = process.env.NODE_ENV === 'production' ? Number(process.env.PORT) || 3000 : 3000;
  const distDir = path.resolve(__dirname, 'dist');
  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV === 'production' && fs.existsSync(distDir)) {
    // The inline theme bootstrap in index.html is allowed by hash, so the CSP can omit 'unsafe-inline' for scripts.
    try {
      cspInlineScriptHashes.push(
        ...hashInlineScripts(fs.readFileSync(path.join(distDir, 'index.html'), 'utf8'))
      );
    } catch {
      console.error('Could not read dist/index.html to hash inline scripts for the CSP.');
    }
    serveBuiltApp(app, distDir);
  } else {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: !disableHmr,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const wss = attachChatUpgrade({
    httpServer,
    onConnection: handleChatConnection,
    isShuttingDown: () => shuttingDown,
    isOriginAllowed: isSameSiteOrigin,
    closeUnknownPaths: serverConfig.isProduction,
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`LARAS Academic Workspace (laraslernen.com) server + PostgreSQL + WebSocket chat listening on http://0.0.0.0:${PORT}`);
  });

  const rawShutdownTimeout = Number.parseInt(process.env.SHUTDOWN_TIMEOUT_MS ?? '', 10);
  const { shutdown } = createShutdown({
    httpServer,
    closeWebSockets: () => {
      for (const client of wss.clients) client.close(1001, 'Server is shutting down');
    },
    closeDatabase,
    onShutdownStart: () => {
      shuttingDown = true;
      batchPreGradingService.pauseBatchPreGrading();
      liveAiGradingService.pauseLiveBatches();
    },
    timeoutMs: Number.isFinite(rawShutdownTimeout) && rawShutdownTimeout > 0 ? rawShutdownTimeout : 25_000,
  });
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.once('SIGINT', () => void shutdown('SIGINT'));
  // Last line of defence. A stray rejection affects one request, so log it and keep serving. After an uncaught
  // exception the state is unknown, so drain and let Docker restart us.
  process.on('unhandledRejection', (reason) => {
    console.error('[Process] Unhandled rejection.', reason instanceof Error ? reason.stack : typeof reason);
  });
  process.on('uncaughtException', (err) => {
    console.error('[Process] Uncaught exception, shutting down.', err.stack);
    process.exitCode = 1;
    void shutdown('uncaughtException');
  });
}

export { app, requireActorAdmin };

if (process.env.NODE_ENV !== 'test') {
  startServer().catch((err) => {
    // Startup errors are configuration or migration problems, so the message helps whoever is deploying.
    console.error(
      `Fatal server startup error.${err instanceof Error && err.message ? ` ${err.message}` : ''}`
    );
    process.exit(1);
  });
}
