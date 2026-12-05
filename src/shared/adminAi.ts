import { daysSince } from './adminCourses';

export type AdminAiTargetView =
  | 'dukungan'
  | 'galat'
  | 'admin_courses'
  | 'academic_calendar'
  | 'ai_providers'
  | 'pengguna';

export type AdminAiHealthStatus = 'healthy' | 'attention' | 'critical';
export type AdminAiSeverity = 'high' | 'medium' | 'low';

export interface AdminOpsErrorCluster {
  route: string;
  count: number;
  sampleMessage: string;
  hint: string;
}

export interface AdminOpsActionItem {
  id: string;
  severity: AdminAiSeverity;
  title: string;
  detail: string;
  targetView: AdminAiTargetView;
}

export interface AdminOpsDigestDTO {
  generatedAt: string;
  source: 'ai' | 'rules';
  modelUsed?: string;
  providerName?: string;
  healthStatus: AdminAiHealthStatus;
  headline: string;
  summary: string;
  errorClusters: AdminOpsErrorCluster[];
  actionItems: AdminOpsActionItem[];
}

export type AdminCourseProposalKind = 'link_term' | 'archive';

export interface AdminCourseProposalDTO {
  id: string;
  courseId: string;
  courseCode: string;
  courseTitle: string;
  kind: AdminCourseProposalKind;
  currentTermLabel: string;
  proposedTermId: string | null;
  proposedTermLabel: string | null;
  proposedCurriculumSemester: number | null;
  reason: string;
  confidence: 'high' | 'medium';
}

export interface AdminCourseProposalsResponseDTO {
  generatedAt: string;
  source: 'ai' | 'rules';
  modelUsed?: string;
  providerName?: string;
  summary: string;
  proposals: AdminCourseProposalDTO[];
}

export interface OpsDigestCourseSummary {
  id: string;
  code: string;
  title: string;
  termId: string | null;
  archivedAt: string | null;
  studentCount: number;
  unassignedStudentCount: number;
  enrollment: { mode: string; closesAt: string | null };
  lastActivityAt: string | null;
}

export interface OpsDigestErrorSummary {
  route?: string | null;
  status?: number | null;
  statusCode?: number | null;
  summary?: string | null;
  message?: string | null;
  occurrences?: number | null;
  source: string;
}

export interface OpsDigestTermSummary {
  id: string;
  name: string;
  semester: string;
  academicYear: string;
  isCurrent?: boolean;
  startDate?: string | null;
  endDate?: string | null;
}

export interface BuildOpsDigestInput {
  locale: 'en' | 'id';
  overview: {
    openTickets: number;
    unreadMessages: number;
    notActivated: number;
    errors24h: number;
    failedAiCalls24h: number;
    aiStatus: { configured: boolean; defaultProvider?: string | null };
  };
  courses: readonly OpsDigestCourseSummary[];
  terms: readonly OpsDigestTermSummary[];
  recentErrors: readonly OpsDigestErrorSummary[];
  now?: Date;
}

const VALID_TARGET_VIEWS = new Set<AdminAiTargetView>([
  'dukungan',
  'galat',
  'admin_courses',
  'academic_calendar',
  'ai_providers',
  'pengguna',
]);

const VALID_HEALTH = new Set<AdminAiHealthStatus>(['healthy', 'attention', 'critical']);
const VALID_SEVERITY = new Set<AdminAiSeverity>(['high', 'medium', 'low']);

export function clusterRecentErrors(
  errors: readonly OpsDigestErrorSummary[],
  locale: 'en' | 'id'
): AdminOpsErrorCluster[] {
  const byRoute = new Map<string, { count: number; sampleMessage: string; has5xx: boolean }>();
  for (const err of errors) {
    const route = (err.route || (err.source === 'client' ? 'client-ui' : 'unknown')).trim();
    const existing = byRoute.get(route);
    const statusNum = err.status ?? err.statusCode ?? 0;
    const has5xx = statusNum >= 500;
    const weight = Math.max(1, err.occurrences ?? 1);
    const msg = (err.summary || err.message || 'Unexpected error').slice(0, 140);
    if (existing) {
      existing.count += weight;
      existing.has5xx = existing.has5xx || has5xx;
    } else {
      byRoute.set(route, {
        count: weight,
        sampleMessage: msg,
        has5xx,
      });
    }
  }
  return Array.from(byRoute.entries())
    .sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([route, info]) => ({
      route,
      count: info.count,
      sampleMessage: info.sampleMessage,
      hint:
        locale === 'id'
          ? info.has5xx
            ? 'Terdapat galat server 5xx — periksa log rute ini.'
            : 'Periksa pola permintaan atau validasi pada rute ini.'
          : info.has5xx
            ? 'Includes 5xx server failures — inspect stack trace on this route.'
            : 'Check validation or client payload patterns on this route.',
    }));
}

export function buildDeterministicOpsDigest(input: BuildOpsDigestInput): AdminOpsDigestDTO {
  const { locale, overview, courses, terms, recentErrors } = input;
  const now = input.now ?? new Date();
  const isId = locale === 'id';

  const activeCourses = courses.filter((c) => !c.archivedAt);
  const unlinkedCourses = activeCourses.filter((c) => c.termId === null);
  const unassignedClassCourses = activeCourses.filter((c) => c.unassignedStudentCount > 0);
  const openPastCloseCourses = activeCourses.filter(
    (c) =>
      c.enrollment.mode !== 'closed' &&
      c.enrollment.closesAt !== null &&
      Date.parse(c.enrollment.closesAt) < now.getTime()
  );
  const hasCurrentTerm = terms.some((t) => t.isCurrent);
  const errorClusters = clusterRecentErrors(recentErrors, locale);
  const actionItems: AdminOpsActionItem[] = [];

  if (overview.errors24h >= 10) {
    actionItems.push({
      id: 'errors-spike',
      severity: 'high',
      title: isId
        ? `${overview.errors24h} galat tercatat dalam 24 jam terakhir`
        : `${overview.errors24h} errors logged in the last 24 hours`,
      detail: errorClusters[0]
        ? isId
          ? `Rute terbanyak: ${errorClusters[0].route} (${errorClusters[0].count}x).`
          : `Top route: ${errorClusters[0].route} (${errorClusters[0].count}x).`
        : isId
          ? 'Tinjau log galat untuk mengidentifikasi akar masalah.'
          : 'Inspect the error log to isolate the root cause.',
      targetView: 'galat',
    });
  } else if (overview.errors24h > 0) {
    actionItems.push({
      id: 'errors-recent',
      severity: 'medium',
      title: isId
        ? `${overview.errors24h} galat dalam 24 jam terakhir`
        : `${overview.errors24h} error(s) in the last 24 hours`,
      detail: errorClusters[0]
        ? `${errorClusters[0].route}: ${errorClusters[0].sampleMessage}`
        : isId
          ? 'Periksa detail galat terbaru.'
          : 'Review recent error details.',
      targetView: 'galat',
    });
  }

  if (!overview.aiStatus.configured || overview.failedAiCalls24h > 0) {
    actionItems.push({
      id: 'ai-health',
      severity: !overview.aiStatus.configured || overview.failedAiCalls24h >= 5 ? 'high' : 'medium',
      title: !overview.aiStatus.configured
        ? isId
          ? 'Penyedia AI belum dikonfigurasi'
          : 'No AI provider is configured'
        : isId
          ? `${overview.failedAiCalls24h} panggilan AI gagal (24 jam)`
          : `${overview.failedAiCalls24h} failed AI call(s) in 24h`,
      detail: !overview.aiStatus.configured
        ? isId
          ? 'Atur penyedia AI default agar fitur AI dosen & mahasiswa aktif.'
          : 'Configure a default AI provider to enable lecturer and student AI tools.'
        : isId
          ? 'Cek kunci API, kuota, atau model cadangan di Penyedia AI.'
          : 'Check API keys, quota, or fallback models in AI Providers.',
      targetView: 'ai_providers',
    });
  }

  if (terms.length === 0 || !hasCurrentTerm) {
    actionItems.push({
      id: 'calendar-current-term',
      severity: 'medium',
      title: isId ? 'Belum ada semester aktif di Kalender Akademik' : 'No active academic term set',
      detail: isId
        ? 'Tetapkan semester aktif agar pendaftaran dan filter mata kuliah sinkron.'
        : 'Set a current term so enrollment and course filters stay aligned.',
      targetView: 'academic_calendar',
    });
  }

  if (unlinkedCourses.length > 0 || openPastCloseCourses.length > 0) {
    actionItems.push({
      id: 'courses-cleanup',
      severity: unlinkedCourses.length >= 5 ? 'medium' : 'low',
      title: isId
        ? `${unlinkedCourses.length} mata kuliah belum terhubung ke semester`
        : `${unlinkedCourses.length} active course(s) unlinked from a semester`,
      detail:
        openPastCloseCourses.length > 0
          ? isId
            ? `Juga ada ${openPastCloseCourses.length} mata kuliah dengan pendaftaran melewati batas tutup.`
            : `Also ${openPastCloseCourses.length} course(s) with enrollment open past close date.`
          : isId
            ? 'Gunakan kontrol massal atau AI Cleanup di halaman Mata Kuliah.'
            : 'Use bulk assign or AI Cleanup in the Courses view.',
      targetView: 'admin_courses',
    });
  }

  if (unassignedClassCourses.length > 0) {
    actionItems.push({
      id: 'courses-unassigned-students',
      severity: 'low',
      title: isId
        ? `${unassignedClassCourses.length} mata kuliah memiliki mahasiswa tanpa kelas`
        : `${unassignedClassCourses.length} course(s) have students without a class`,
      detail: isId
        ? 'Tinjau pembagian kelas untuk menghindari jadwal atau penilaian terlewat.'
        : 'Review class assignments so schedules and grading stay clean.',
      targetView: 'admin_courses',
    });
  }

  if (overview.openTickets > 0) {
    actionItems.push({
      id: 'support-tickets',
      severity: overview.openTickets >= 5 || overview.unreadMessages >= 5 ? 'medium' : 'low',
      title: isId
        ? `${overview.openTickets} tiket dukungan terbuka (${overview.unreadMessages} belum dibaca)`
        : `${overview.openTickets} open support ticket(s) (${overview.unreadMessages} unread)`,
      detail: isId
        ? 'Tindak lanjuti tiket terlama di Papan Dukungan.'
        : 'Follow up on the oldest waiting ticket in Support.',
      targetView: 'dukungan',
    });
  }

  if (overview.notActivated > 0) {
    actionItems.push({
      id: 'users-unactivated',
      severity: 'low',
      title: isId
        ? `${overview.notActivated} akun pengguna belum diaktivasi`
        : `${overview.notActivated} user account(s) not yet activated`,
      detail: isId
        ? 'Cek daftar pengguna yang belum mengaktifkan akun.'
        : 'Check the directory for pending account activations.',
      targetView: 'pengguna',
    });
  }

  const highCount = actionItems.filter((a) => a.severity === 'high').length;
  const mediumCount = actionItems.filter((a) => a.severity === 'medium').length;
  const healthStatus: AdminAiHealthStatus =
    highCount > 0 ? 'critical' : mediumCount > 0 ? 'attention' : 'healthy';

  const headline =
    healthStatus === 'healthy'
      ? isId
        ? 'Platform berjalan normal tanpa isu mendesak.'
        : 'Platform looks healthy with no urgent issues.'
      : healthStatus === 'critical'
        ? isId
          ? `Perlu perhatian segera: ${highCount} isu prioritas tinggi terdeteksi.`
          : `Immediate attention needed: ${highCount} high-priority issue(s) detected.`
        : isId
          ? `${actionItems.length} hal operasional perlu ditinjau hari ini.`
          : `${actionItems.length} operational item(s) to review today.`;

  const summary = isId
    ? `Ringkasan saat ini: ${overview.openTickets} tiket terbuka, ${overview.errors24h} galat (24 jam), ${overview.failedAiCalls24h} panggilan AI gagal, dan ${unlinkedCourses.length} mata kuliah aktif belum terhubung ke semester.`
    : `Current snapshot: ${overview.openTickets} open ticket(s), ${overview.errors24h} error(s) in 24h, ${overview.failedAiCalls24h} failed AI call(s), and ${unlinkedCourses.length} active course(s) unlinked from an academic term.`;

  return {
    generatedAt: now.toISOString(),
    source: 'rules',
    healthStatus,
    headline,
    summary,
    errorClusters,
    actionItems: actionItems.slice(0, 6),
  };
}

function inferCurriculumSemester(code: string, title: string): number | null {
  const combined = `${code} ${title}`;
  const explicit = combined.match(/\bsem(?:ester)?\s*([1-8])\b/i);
  if (explicit) return Number(explicit[1]);
  const romanLevel = combined.match(/\b(I|II|III|IV|V|VI)\b/);
  if (romanLevel) {
    const map: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6 };
    return map[romanLevel[1]] ?? null;
  }
  return null;
}

function matchTermForCourse(
  semesterLabel: string,
  terms: readonly OpsDigestTermSummary[]
): { term: OpsDigestTermSummary; confidence: 'high' | 'medium'; matchedByLabel: boolean } | null {
  if (terms.length === 0) return null;
  const norm = semesterLabel.trim().toLowerCase();
  if (norm) {
    const exact = terms.find(
      (t) =>
        t.name.trim().toLowerCase() === norm ||
        `${t.semester} ${t.academicYear}`.toLowerCase() === norm
    );
    if (exact) return { term: exact, confidence: 'high', matchedByLabel: true };

    const partial = terms.find(
      (t) => norm.includes(t.academicYear.toLowerCase()) && norm.includes(t.semester.toLowerCase())
    );
    if (partial) return { term: partial, confidence: 'high', matchedByLabel: true };
  }

  const current = terms.find((t) => t.isCurrent);
  if (current) return { term: current, confidence: 'medium', matchedByLabel: false };
  return { term: terms[0], confidence: 'medium', matchedByLabel: false };
}

export function buildDeterministicCourseProposals(
  courses: readonly (OpsDigestCourseSummary & { semester: string; curriculumSemester: number | null })[],
  terms: readonly OpsDigestTermSummary[],
  locale: 'en' | 'id',
  now: Date = new Date()
): AdminCourseProposalsResponseDTO {
  const isId = locale === 'id';
  const proposals: AdminCourseProposalDTO[] = [];
  const activeCourses = courses.filter((c) => !c.archivedAt);

  for (const c of activeCourses) {
    if (c.termId === null && terms.length > 0) {
      const matched = matchTermForCourse(c.semester, terms);
      if (matched) {
        const inferredCs = c.curriculumSemester ?? inferCurriculumSemester(c.code, c.title);
        proposals.push({
          id: `link-${c.id}`,
          courseId: c.id,
          courseCode: c.code,
          courseTitle: c.title,
          kind: 'link_term',
          currentTermLabel: c.semester || (isId ? 'Belum terhubung' : 'Unlinked'),
          proposedTermId: matched.term.id,
          proposedTermLabel: matched.term.name,
          proposedCurriculumSemester: inferredCs,
          reason: matched.matchedByLabel
            ? isId
              ? `Cocok dengan label semester "${c.semester}".`
              : `Matches existing semester label "${c.semester}".`
            : isId
              ? `Belum terhubung — disarankan ke semester aktif (${matched.term.name}).`
              : `Unlinked — suggested for the current term (${matched.term.name}).`,
          confidence: matched.confidence,
        });
      }
      continue;
    }

    const inactiveDays = daysSince(c.lastActivityAt, now.getTime());
    if (c.studentCount === 0 && (inactiveDays === null || inactiveDays >= 60)) {
      proposals.push({
        id: `archive-${c.id}`,
        courseId: c.id,
        courseCode: c.code,
        courseTitle: c.title,
        kind: 'archive',
        currentTermLabel: c.semester || '-',
        proposedTermId: null,
        proposedTermLabel: null,
        proposedCurriculumSemester: null,
        reason: isId
          ? '0 mahasiswa dan tidak ada aktivitas selama ≥ 60 hari.'
          : '0 enrolled students and inactive for ≥ 60 days.',
        confidence: 'medium',
      });
    }
  }

  const summary =
    proposals.length === 0
      ? isId
        ? 'Semua mata kuliah aktif sudah rapi — tidak ada saran pembersihan.'
        : 'All active courses look tidy — no cleanup changes suggested.'
      : isId
        ? `Ditemukan ${proposals.length} saran pembersihan mata kuliah untuk ditinjau.`
        : `Found ${proposals.length} suggested course cleanup update(s) to review.`;

  return {
    generatedAt: now.toISOString(),
    source: 'rules',
    summary,
    proposals: proposals.slice(0, 30),
  };
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function mergeAiOpsDigestResponse(
  rawText: string,
  fallback: AdminOpsDigestDTO,
  meta: { modelUsed: string; providerName: string }
): AdminOpsDigestDTO {
  const parsed = extractJsonObject(rawText);
  if (!parsed) return fallback;

  const healthStatus =
    typeof parsed.healthStatus === 'string' && VALID_HEALTH.has(parsed.healthStatus as AdminAiHealthStatus)
      ? (parsed.healthStatus as AdminAiHealthStatus)
      : fallback.healthStatus;
  const headline =
    typeof parsed.headline === 'string' && parsed.headline.trim().length > 0
      ? parsed.headline.trim().slice(0, 180)
      : fallback.headline;
  const summary =
    typeof parsed.summary === 'string' && parsed.summary.trim().length > 0
      ? parsed.summary.trim().slice(0, 500)
      : fallback.summary;

  let actionItems = fallback.actionItems;
  if (Array.isArray(parsed.actionItems)) {
    const validated: AdminOpsActionItem[] = [];
    for (let i = 0; i < parsed.actionItems.length && validated.length < 6; i++) {
      const item = parsed.actionItems[i];
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const title = typeof rec.title === 'string' ? rec.title.trim() : '';
      const detail = typeof rec.detail === 'string' ? rec.detail.trim() : '';
      const severity =
        typeof rec.severity === 'string' && VALID_SEVERITY.has(rec.severity as AdminAiSeverity)
          ? (rec.severity as AdminAiSeverity)
          : 'medium';
      const targetView =
        typeof rec.targetView === 'string' && VALID_TARGET_VIEWS.has(rec.targetView as AdminAiTargetView)
          ? (rec.targetView as AdminAiTargetView)
          : null;
      if (title && targetView) {
        validated.push({
          id: `ai-action-${i + 1}`,
          severity,
          title: title.slice(0, 140),
          detail: detail.slice(0, 220),
          targetView,
        });
      }
    }
    if (validated.length > 0) actionItems = validated;
  }

  return {
    ...fallback,
    source: 'ai',
    modelUsed: meta.modelUsed,
    providerName: meta.providerName,
    healthStatus,
    headline,
    summary,
    actionItems,
  };
}

export function mergeAiCourseProposalsResponse(
  rawText: string,
  fallback: AdminCourseProposalsResponseDTO,
  coursesById: ReadonlyMap<string, { id: string; code: string; title: string; semester: string }>,
  termsById: ReadonlyMap<string, { id: string; name: string }>,
  meta: { modelUsed: string; providerName: string }
): AdminCourseProposalsResponseDTO {
  const parsed = extractJsonObject(rawText);
  if (!parsed) return fallback;

  const summary =
    typeof parsed.summary === 'string' && parsed.summary.trim().length > 0
      ? parsed.summary.trim().slice(0, 300)
      : fallback.summary;

  const validated: AdminCourseProposalDTO[] = [];
  const seenCourseIds = new Set<string>();
  if (Array.isArray(parsed.proposals)) {
    for (const rawItem of parsed.proposals) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const rec = rawItem as Record<string, unknown>;
      const courseId = typeof rec.courseId === 'string' ? rec.courseId.trim() : '';
      const course = coursesById.get(courseId);
      if (!course || seenCourseIds.has(courseId)) continue;

      const kind = rec.kind === 'archive' ? 'archive' : rec.kind === 'link_term' ? 'link_term' : null;
      if (!kind) continue;

      const reason =
        typeof rec.reason === 'string' && rec.reason.trim()
          ? rec.reason.trim().slice(0, 180)
          : '';
      if (!reason) continue;

      const confidence = rec.confidence === 'high' ? 'high' : 'medium';

      if (kind === 'link_term') {
        const termId = typeof rec.proposedTermId === 'string' ? rec.proposedTermId.trim() : '';
        const term = termsById.get(termId);
        if (!term) continue;
        const rawCs = rec.proposedCurriculumSemester;
        const cs =
          typeof rawCs === 'number' && Number.isInteger(rawCs) && rawCs >= 1 && rawCs <= 8
            ? rawCs
            : null;
        seenCourseIds.add(courseId);
        validated.push({
          id: `ai-link-${courseId}`,
          courseId,
          courseCode: course.code,
          courseTitle: course.title,
          kind: 'link_term',
          currentTermLabel: course.semester || '-',
          proposedTermId: term.id,
          proposedTermLabel: term.name,
          proposedCurriculumSemester: cs,
          reason,
          confidence,
        });
      } else {
        seenCourseIds.add(courseId);
        validated.push({
          id: `ai-archive-${courseId}`,
          courseId,
          courseCode: course.code,
          courseTitle: course.title,
          kind: 'archive',
          currentTermLabel: course.semester || '-',
          proposedTermId: null,
          proposedTermLabel: null,
          proposedCurriculumSemester: null,
          reason,
          confidence,
        });
      }
      if (validated.length >= 30) break;
    }
  }

  return {
    generatedAt: fallback.generatedAt,
    source: 'ai',
    modelUsed: meta.modelUsed,
    providerName: meta.providerName,
    summary,
    proposals: validated.length > 0 ? validated : fallback.proposals,
  };
}
