import type { ErrorEventSource } from '../data/api/types';

export interface ErrorPromptInput {
  id: string;
  source: ErrorEventSource;
  route: string;
  method: string;
  status: number;
  requestId: string | null;
  errorCode: string | null;
  summary: string;
  occurrences: number;
  redactedUserId: string | null;
  userRole: string | null;
  linkedTicketRef: string | null;
  aiProviderId: string | null;
  createdAt: string;
}

export function inferLikelyErrorFiles(
  err: Pick<ErrorPromptInput, 'source' | 'route' | 'aiProviderId'>
): string[] {
  const route = (err.route || '').toLowerCase();
  const files: string[] = [];

  if (err.source === 'server') {
    files.push('server.ts');
    if (err.aiProviderId || route.startsWith('/api/ai/') || route.includes('/ai/')) {
      files.push('server/aiService.ts', 'server/repositories/aiSettingsRepo.ts');
    } else if (route.startsWith('/api/admin/tickets') || route.startsWith('/api/support')) {
      files.push('server/repositories/guestSupportRepo.ts');
    } else if (route.startsWith('/api/admin/errors')) {
      files.push('server/repositories/errorEventsRepo.ts');
    } else if (route.startsWith('/api/admin/')) {
      files.push('server/repositories/adminCrmRepo.ts');
    } else if (route.startsWith('/api/academic-calendar')) {
      files.push('server/repositories/academicCalendarRepo.ts');
    } else if (route.startsWith('/api/courses') || route.startsWith('/api/gradebook')) {
      files.push('server/repositories/coursesRepo.ts', 'src/shared/gradebook.ts');
    } else if (route.startsWith('/api/auth')) {
      files.push('server/repositories/usersRepo.ts', 'server/repositories/sessionsRepo.ts');
    }
  } else {
    files.push('src/App.tsx', 'src/data/api/real/');
    if (route.includes('penilaian') || route.includes('grade')) {
      files.push('src/components/penilaian/PenilaianWorkspace.tsx', 'src/components/penilaian/PenilaianSpreadsheet.tsx');
    } else if (route.includes('calendar') || route.includes('jadwal')) {
      files.push('src/components/calendar/CalendarMonthView.tsx');
    } else if (route.includes('admin')) {
      files.push('src/components/admin/');
    } else if (route.includes('course') || route.includes('kelas')) {
      files.push('src/components/CourseWorkspace.tsx', 'src/components/CourseOverviewTab.tsx');
    }
  }

  return Array.from(new Set(files));
}

export function buildCodingAgentErrorPrompt(
  err: ErrorPromptInput,
  adminNotes?: string
): string {
  const likelyFiles = inferLikelyErrorFiles(err);
  const cleanNotes = adminNotes?.trim() ?? '';

  const lines: string[] = [
    `Investigate and fix the following production error in **Larasv2**:`,
    '',
    '### Error Telemetry',
    `- **Source**: \`${err.source}\``,
    `- **Endpoint / Route**: \`${err.method} ${err.route}\``,
    `- **HTTP Status**: \`${err.status}\`${err.errorCode ? ` (\`${err.errorCode}\`)` : ''}`,
    `- **Occurrences**: ${err.occurrences}`,
    `- **Timestamp**: ${err.createdAt}`,
    `- **Request ID**: \`${err.requestId ?? 'n/a'}\``,
    `- **User Role**: ${err.userRole ?? 'unknown'}${err.redactedUserId ? ` (redacted ID: \`${err.redactedUserId}\`)` : ''}`,
  ];

  if (err.aiProviderId) {
    lines.push(`- **AI Provider ID**: \`${err.aiProviderId}\``);
  }
  if (err.linkedTicketRef) {
    lines.push(`- **Linked Support Ticket**: \`${err.linkedTicketRef}\``);
  }

  lines.push(
    '',
    '### Error Summary',
    '```text',
    err.summary || '(no summary recorded)',
    '```'
  );

  if (cleanNotes) {
    lines.push('', '### Additional Admin Notes / Repro Context', cleanNotes);
  }

  lines.push(
    '',
    '### Likely Starting Files',
    ...likelyFiles.map((f) => `- \`${f}\``),
    '',
    '### Tasks',
    `1. Trace \`${err.method} ${err.route}\` and identify the root cause of status \`${err.status}\`${err.errorCode ? ` (\`${err.errorCode}\`)` : ''}.`,
    '2. Implement a minimal, safe fix without breaking existing API contracts or UI behavior.',
    '3. Add or update a regression unit test covering this failure mode.',
    '4. Verify with `npx tsc --noEmit`, `node --import tsx scripts/i18n-check.ts`, and the relevant unit tests.'
  );

  return lines.join('\n');
}
