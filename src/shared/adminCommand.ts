export type AdminCommandTargetView =
  | 'beranda'
  | 'dukungan'
  | 'pengguna'
  | 'admin_user'
  | 'admin_courses'
  | 'academic_calendar'
  | 'ai_providers'
  | 'audit'
  | 'galat'
  | 'settings';

export type AdminCommandAction =
  | {
      kind: 'navigate';
      view: AdminCommandTargetView;
      ticketRef?: string;
      userId?: string;
      preset?: '24h' | 'ai';
    }
  | {
      kind: 'assign_courses_term';
      courseIds: string[];
      courseCodes: string[];
      termId: string;
      termLabel: string;
      curriculumSemester?: number | null;
    }
  | {
      kind: 'archive_courses';
      courseIds: string[];
      courseCodes: string[];
    };

export interface AdminCommandItemDTO {
  id: string;
  title: string;
  subtitle: string;
  badge?: string;
  action: AdminCommandAction;
}

export interface AdminCommandProposedMutationDTO {
  label: string;
  summary: string;
  action: Extract<AdminCommandAction, { kind: 'assign_courses_term' | 'archive_courses' }>;
}

export interface AdminCommandResultDTO {
  query: string;
  generatedAt: string;
  source: 'ai' | 'rules';
  modelUsed?: string;
  providerName?: string;
  answer: string;
  items: AdminCommandItemDTO[];
  proposedMutation?: AdminCommandProposedMutationDTO | null;
}

export interface AdminCommandCourseInput {
  id: string;
  code: string;
  title: string;
  semester: string;
  termId: string | null;
  curriculumSemester: number | null;
  studentCount: number;
  unassignedStudentCount: number;
  archivedAt: string | null;
}

export interface AdminCommandTermInput {
  id: string;
  name: string;
  semester: string;
  academicYear: string;
  isCurrent?: boolean;
}

export interface AdminCommandTicketInput {
  ref: string;
  subject: string | null;
  pipelineStatus: string;
  priority: string;
  source: string;
  unreadCount: number;
}

export interface AdminCommandUserInput {
  id: string;
  name: string;
  email: string;
  role: string;
  nim?: string | null;
  activated?: boolean;
}

export interface InterpretAdminCommandInput {
  query: string;
  locale: 'en' | 'id';
  overview: {
    openTickets: number;
    unreadMessages: number;
    notActivated: number;
    errors24h: number;
    failedAiCalls24h: number;
  };
  courses: readonly AdminCommandCourseInput[];
  terms: readonly AdminCommandTermInput[];
  tickets: readonly AdminCommandTicketInput[];
  users: readonly AdminCommandUserInput[];
  now?: Date;
}

function findMentionedTerm(
  q: string,
  terms: readonly AdminCommandTermInput[]
): AdminCommandTermInput | null {
  if (terms.length === 0) return null;
  const lower = q.toLowerCase();
  for (const t of terms) {
    if (lower.includes(t.name.toLowerCase())) return t;
    if (lower.includes(t.academicYear.toLowerCase()) && lower.includes(t.semester.toLowerCase())) {
      return t;
    }
  }
  if (/\b(current|aktif|sekarang)\b/i.test(lower)) {
    return terms.find((t) => t.isCurrent) ?? terms[0] ?? null;
  }
  return terms.find((t) => t.isCurrent) ?? terms[0] ?? null;
}

export function interpretAdminCommandDeterministic(
  input: InterpretAdminCommandInput
): AdminCommandResultDTO {
  const { query, locale, overview, courses, terms, tickets, users } = input;
  const isId = locale === 'id';
  const now = input.now ?? new Date();
  const q = query.trim();
  const lower = q.toLowerCase();
  const activeCourses = courses.filter((c) => !c.archivedAt);

  // 1. Assign / link unlinked courses to a semester
  const wantsAssign = /\b(assign|link|hubungkan|tautkan|set|atur|masukkan)\b/i.test(lower);
  const mentionsUnlinked = /\b(unlinked|belum terhubung|tanpa semester|no term|no semester)\b/i.test(lower);
  const mentionsCourses = /\b(course|courses|mata kuliah|matkul|mk)\b/i.test(lower);

  if (mentionsUnlinked || (wantsAssign && mentionsCourses && /\b(semester|term|ganjil|genap)\b/i.test(lower))) {
    const unlinked = activeCourses.filter((c) => c.termId === null);
    const targetTerm = findMentionedTerm(q, terms);
    const semMatch = q.match(/\bsem(?:ester)?\s*([1-8])\b/i);
    const targetCurrSem = semMatch ? Number(semMatch[1]) : null;

    const matchingCourses =
      targetCurrSem !== null && !mentionsUnlinked
        ? unlinked.filter((c) => c.curriculumSemester === targetCurrSem || c.curriculumSemester === null)
        : unlinked;

    const items: AdminCommandItemDTO[] = matchingCourses.slice(0, 8).map((c) => ({
      id: `course-${c.id}`,
      title: `${c.code} · ${c.title}`,
      subtitle: isId
        ? `${c.studentCount} mahasiswa · belum terhubung`
        : `${c.studentCount} students · unlinked`,
      badge: c.semester || (isId ? 'Belum terhubung' : 'Unlinked'),
      action: { kind: 'navigate', view: 'admin_courses' },
    }));

    const proposedMutation: AdminCommandProposedMutationDTO | null =
      wantsAssign && targetTerm && matchingCourses.length > 0
        ? {
            label: isId
              ? `Hubungkan ${matchingCourses.length} mata kuliah → ${targetTerm.name}`
              : `Assign ${matchingCourses.length} course(s) → ${targetTerm.name}`,
            summary: isId
              ? `Akan menautkan ${matchingCourses.slice(0, 5).map((c) => c.code).join(', ')}${matchingCourses.length > 5 ? ', …' : ''} ke ${targetTerm.name}.`
              : `Will link ${matchingCourses.slice(0, 5).map((c) => c.code).join(', ')}${matchingCourses.length > 5 ? ', …' : ''} to ${targetTerm.name}.`,
            action: {
              kind: 'assign_courses_term',
              courseIds: matchingCourses.map((c) => c.id),
              courseCodes: matchingCourses.map((c) => c.code),
              termId: targetTerm.id,
              termLabel: targetTerm.name,
              ...(targetCurrSem !== null ? { curriculumSemester: targetCurrSem } : {}),
            },
          }
        : null;

    const answer =
      matchingCourses.length === 0
        ? isId
          ? 'Semua mata kuliah aktif sudah terhubung ke semester akademik.'
          : 'All active courses are already linked to an academic term.'
        : proposedMutation
          ? isId
            ? `Ditemukan ${matchingCourses.length} mata kuliah belum terhubung. Konfirmasi di bawah untuk menautkannya ke ${targetTerm!.name}.`
            : `Found ${matchingCourses.length} unlinked active course(s). Confirm below to assign them to ${targetTerm!.name}.`
          : isId
            ? `Ada ${matchingCourses.length} mata kuliah aktif yang belum terhubung ke semester.`
            : `There are ${matchingCourses.length} active course(s) not linked to an academic term.`;

    return {
      query: q,
      generatedAt: now.toISOString(),
      source: 'rules',
      answer,
      items,
      proposedMutation,
    };
  }

  // 2. Courses with unassigned students
  if (/\b(unassigned|tanpa kelas|belum punya kelas|without a class)\b/i.test(lower)) {
    const flagged = activeCourses.filter((c) => c.unassignedStudentCount > 0);
    return {
      query: q,
      generatedAt: now.toISOString(),
      source: 'rules',
      answer:
        flagged.length === 0
          ? isId
            ? 'Semua mahasiswa di mata kuliah aktif sudah memiliki kelas.'
            : 'All students in active courses are assigned to a class.'
          : isId
            ? `${flagged.length} mata kuliah memiliki mahasiswa yang belum masuk kelas.`
            : `${flagged.length} course(s) have students without a class assignment.`,
      items: flagged.slice(0, 8).map((c) => ({
        id: `unassigned-${c.id}`,
        title: `${c.code} · ${c.title}`,
        subtitle: isId
          ? `${c.unassignedStudentCount} dari ${c.studentCount} mahasiswa tanpa kelas`
          : `${c.unassignedStudentCount} of ${c.studentCount} students unassigned`,
        badge: `${c.unassignedStudentCount}`,
        action: { kind: 'navigate', view: 'admin_courses' },
      })),
      proposedMutation: null,
    };
  }

  // 3. Errors / AI failures
  if (/\b(error|errors|galat|crash|500|failed ai|ai gagal|ai fail)\b/i.test(lower)) {
    const aiFocused = /\b(ai|provider|model|quota)\b/i.test(lower);
    return {
      query: q,
      generatedAt: now.toISOString(),
      source: 'rules',
      answer: isId
        ? `Dalam 24 jam terakhir terdapat ${overview.errors24h} galat dan ${overview.failedAiCalls24h} panggilan AI gagal.`
        : `In the last 24 hours there were ${overview.errors24h} error(s) and ${overview.failedAiCalls24h} failed AI call(s).`,
      items: [
        {
          id: 'jump-errors-24h',
          title: isId ? 'Buka Log Galat (24 jam)' : 'Open Error Log (24h)',
          subtitle: isId
            ? `${overview.errors24h} galat tercatat`
            : `${overview.errors24h} error(s) recorded`,
          badge: `${overview.errors24h}`,
          action: { kind: 'navigate', view: 'galat', preset: aiFocused ? 'ai' : '24h' },
        },
        {
          id: 'jump-ai-providers',
          title: isId ? 'Buka Penyedia AI' : 'Open AI Providers',
          subtitle: isId
            ? `${overview.failedAiCalls24h} panggilan AI gagal (24 jam)`
            : `${overview.failedAiCalls24h} failed AI call(s) (24h)`,
          badge: `${overview.failedAiCalls24h}`,
          action: { kind: 'navigate', view: 'ai_providers' },
        },
      ],
      proposedMutation: null,
    };
  }

  // 4. Support tickets (open / urgent / SUP-ref)
  const refMatch = q.match(/\b(SUP-[A-Z0-9-]+)\b/i);
  if (refMatch || /\b(ticket|tickets|tiket|dukungan|support|unread|belum dibaca)\b/i.test(lower)) {
    const matchedTickets = refMatch
      ? tickets.filter((t) => t.ref.toLowerCase().includes(refMatch[1].toLowerCase()))
      : tickets.filter((t) => t.pipelineStatus !== 'selesai');
    return {
      query: q,
      generatedAt: now.toISOString(),
      source: 'rules',
      answer: isId
        ? `Saat ini ada ${overview.openTickets} tiket dukungan terbuka (${overview.unreadMessages} belum dibaca).`
        : `There are currently ${overview.openTickets} open support ticket(s) (${overview.unreadMessages} unread).`,
      items:
        matchedTickets.length > 0
          ? matchedTickets.slice(0, 6).map((tk) => ({
              id: `ticket-${tk.ref}`,
              title: `${tk.ref} · ${tk.subject || (isId ? '(Tanpa subjek)' : '(No subject)')}`,
              subtitle: `${tk.pipelineStatus} · ${tk.priority}`,
              badge: tk.unreadCount > 0 ? `${tk.unreadCount} unread` : tk.priority,
              action: { kind: 'navigate', view: 'dukungan', ticketRef: tk.ref },
            }))
          : [
              {
                id: 'jump-support',
                title: isId ? 'Buka Papan Dukungan' : 'Open Support Board',
                subtitle: isId ? 'Lihat semua tiket dukungan' : 'View all support tickets',
                action: { kind: 'navigate', view: 'dukungan' },
              },
            ],
      proposedMutation: null,
    };
  }

  // 5. User / student / lecturer lookup
  const matchedUsers = users.filter((u) => {
    const hay = `${u.name} ${u.email} ${u.nim ?? ''} ${u.role}`.toLowerCase();
    return hay.includes(lower);
  });
  if (matchedUsers.length > 0 || /\b(unactivated|belum aktif|pengguna|user|users|mahasiswa|dosen)\b/i.test(lower)) {
    const list = matchedUsers.length > 0 ? matchedUsers : users;
    return {
      query: q,
      generatedAt: now.toISOString(),
      source: 'rules',
      answer:
        matchedUsers.length > 0
          ? isId
            ? `Ditemukan ${matchedUsers.length} pengguna cocok dengan "${q}".`
            : `Found ${matchedUsers.length} user(s) matching "${q}".`
          : isId
            ? `Ada ${overview.notActivated} akun pengguna yang belum diaktivasi.`
            : `There are ${overview.notActivated} user account(s) not yet activated.`,
      items:
        list.length > 0
          ? list.slice(0, 6).map((u) => ({
              id: `user-${u.id}`,
              title: u.name,
              subtitle: `${u.email}${u.nim ? ` · ${u.nim}` : ''}`,
              badge: u.role,
              action: { kind: 'navigate', view: 'admin_user', userId: u.id },
            }))
          : [
              {
                id: 'jump-users',
                title: isId ? 'Buka Direktori Pengguna' : 'Open Users Directory',
                subtitle: isId ? 'Cari dan kelola pengguna' : 'Search and manage users',
                action: { kind: 'navigate', view: 'pengguna' },
              },
            ],
      proposedMutation: null,
    };
  }

  // 6. Course code/title lookup
  const matchedCourses = activeCourses.filter((c) =>
    `${c.code} ${c.title} ${c.semester}`.toLowerCase().includes(lower)
  );
  if (matchedCourses.length > 0) {
    return {
      query: q,
      generatedAt: now.toISOString(),
      source: 'rules',
      answer: isId
        ? `Ditemukan ${matchedCourses.length} mata kuliah cocok dengan "${q}".`
        : `Found ${matchedCourses.length} course(s) matching "${q}".`,
      items: matchedCourses.slice(0, 6).map((c) => ({
        id: `course-match-${c.id}`,
        title: `${c.code} · ${c.title}`,
        subtitle: `${c.semester || '-'} · ${c.studentCount} ${isId ? 'mahasiswa' : 'students'}`,
        badge: c.termId ? c.semester : isId ? 'Belum terhubung' : 'Unlinked',
        action: { kind: 'navigate', view: 'admin_courses' },
      })),
      proposedMutation: null,
    };
  }

  // Default helpful summary
  return {
    query: q,
    generatedAt: now.toISOString(),
    source: 'rules',
    answer: isId
      ? `Ringkasan cepat: ${overview.openTickets} tiket terbuka, ${overview.errors24h} galat (24 jam), ${activeCourses.filter((c) => c.termId === null).length} mata kuliah belum terhubung.`
      : `Quick status: ${overview.openTickets} open ticket(s), ${overview.errors24h} error(s) in 24h, ${activeCourses.filter((c) => c.termId === null).length} unlinked course(s).`,
    items: [
      {
        id: 'default-courses',
        title: isId ? 'Mata Kuliah' : 'Courses',
        subtitle: isId ? 'Kelola semester & arsip mata kuliah' : 'Manage course terms & archive',
        action: { kind: 'navigate', view: 'admin_courses' },
      },
      {
        id: 'default-support',
        title: isId ? 'Papan Dukungan' : 'Support Board',
        subtitle: `${overview.openTickets} ${isId ? 'tiket terbuka' : 'open tickets'}`,
        action: { kind: 'navigate', view: 'dukungan' },
      },
      {
        id: 'default-calendar',
        title: isId ? 'Kalender Akademik' : 'Academic Calendar',
        subtitle: isId ? 'Kelola semester & jadwal libur/ujian' : 'Manage terms, holidays & exams',
        action: { kind: 'navigate', view: 'academic_calendar' },
      },
    ],
    proposedMutation: null,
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

export function mergeAiAdminCommandResponse(
  rawText: string,
  fallback: AdminCommandResultDTO,
  validCourseIds: ReadonlySet<string>,
  validTermIds: ReadonlySet<string>,
  meta: { modelUsed: string; providerName: string }
): AdminCommandResultDTO {
  const parsed = extractJsonObject(rawText);
  if (!parsed) return fallback;

  const answer =
    typeof parsed.answer === 'string' && parsed.answer.trim().length > 0
      ? parsed.answer.trim().slice(0, 400)
      : fallback.answer;

  // Validate proposedMutation strictly if AI suggested one and fallback didn't already have one
  let proposedMutation = fallback.proposedMutation ?? null;
  if (!proposedMutation && parsed.proposedMutation && typeof parsed.proposedMutation === 'object') {
    const pm = parsed.proposedMutation as Record<string, unknown>;
    const action = pm.action && typeof pm.action === 'object' ? (pm.action as Record<string, unknown>) : null;
    if (action && action.kind === 'assign_courses_term') {
      const termId = typeof action.termId === 'string' ? action.termId.trim() : '';
      const termLabel = typeof action.termLabel === 'string' ? action.termLabel.trim() : '';
      const courseIds = Array.isArray(action.courseIds)
        ? action.courseIds.filter((id): id is string => typeof id === 'string' && validCourseIds.has(id))
        : [];
      const courseCodes = Array.isArray(action.courseCodes)
        ? action.courseCodes.filter((c): c is string => typeof c === 'string')
        : [];
      if (validTermIds.has(termId) && courseIds.length > 0 && termLabel) {
        proposedMutation = {
          label:
            typeof pm.label === 'string' && pm.label.trim()
              ? pm.label.trim().slice(0, 120)
              : `Assign ${courseIds.length} course(s) → ${termLabel}`,
          summary:
            typeof pm.summary === 'string' && pm.summary.trim()
              ? pm.summary.trim().slice(0, 220)
              : `${courseIds.length} course(s) → ${termLabel}`,
          action: {
            kind: 'assign_courses_term',
            courseIds,
            courseCodes,
            termId,
            termLabel,
          },
        };
      }
    }
  }

  return {
    ...fallback,
    source: 'ai',
    modelUsed: meta.modelUsed,
    providerName: meta.providerName,
    answer,
    proposedMutation,
  };
}
