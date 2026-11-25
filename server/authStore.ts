import { generateSecureToken, hashPassword, verifyPassword } from './security.ts';

export type ServerUserRole = 'dosen' | 'mahasiswa';

export interface ServerUser {
  id: string;
  role: ServerUserRole;
  name: string;
  email: string;
  nim?: string;
  major?: string;
  year?: string;
  initials: string;
  language: 'id' | 'en' | 'de';
  passwordHash: string | null;
  mustChangePassword: boolean;
  emailVerified: boolean;
  recoveryEmail?: string;
  recoveryPromptDismissed: boolean;
  welcomeTourSeen: boolean;
  activatedBy?: string;
  activatedAt?: string;
}

export interface ServerSession {
  token: string;
  userId: string;
  createdAt: number;
  lastRenewedAt: number;
  expiresAt: number; // 1-year long-lived session
}

export interface ResetTokenRecord {
  token: string;
  userId: string;
  expiresAt: number; // 30 minutes
  oneTimeByLecturer?: boolean;
  issuedBy?: string;
  used: boolean;
}

export interface SupportMessage {
  id: string;
  sender: 'guest' | 'lecturer';
  senderName: string;
  body: string;
  createdAt: string;
}

export interface SupportConversation {
  id: string;
  nim: string;
  studentId: string;
  studentName: string;
  status: 'active' | 'held' | 'resolved';
  assignedLecturerId: string | null;
  assignedLecturerName: string | null;
  unreadByLecturer: number;
  unreadByGuest: number;
  messages: SupportMessage[];
  updatedAt: string;
}

export interface ServerAuditEntry {
  id: string;
  category: 'auth' | 'roster' | 'grades' | 'ai' | 'support';
  actorName: string;
  actorRole: string;
  action: string;
  target: string;
  details: string;
  timestamp: string;
}

const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;
const THIRTY_MIN_MS = 30 * 60 * 1000;
export const MAX_ACTIVE_CHATS_PER_LECTURER = 3;

const initialLecturerPassword = process.env.DEMO_LECTURER_PASSWORD?.trim() || '';
const initialStudentPassword = process.env.DEMO_STUDENT_PASSWORD?.trim() || '';

export const serverUsers = new Map<string, ServerUser>();
export const serverSessions = new Map<string, ServerSession>();
export const resetTokens = new Map<string, ResetTokenRecord>();
export const supportConversations = new Map<string, SupportConversation>();
export const serverAuditLogs: ServerAuditEntry[] = [];

export let workspaceClaimed = Boolean(initialLecturerPassword);

export function appendAudit(entry: Omit<ServerAuditEntry, 'id' | 'timestamp'>): ServerAuditEntry {
  const full: ServerAuditEntry = {
    ...entry,
    id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
  };
  serverAuditLogs.unshift(full);
  if (serverAuditLogs.length > 250) serverAuditLogs.length = 250;
  return full;
}

function seedUsers(): void {
  const lecturerHash = initialLecturerPassword ? hashPassword(initialLecturerPassword) : null;
  const studentHash = initialStudentPassword ? hashPassword(initialStudentPassword) : null;

  const seeded: ServerUser[] = [
    {
      id: 'dos-rostova',
      role: 'dosen',
      name: 'Dr. Elena Rostova',
      email: 'elena.rostova@alder.ac.id',
      initials: 'ER',
      language: 'en',
      passwordHash: lecturerHash,
      mustChangePassword: false,
      emailVerified: true,
      recoveryEmail: 'elena.backup@faculty.alder.ac.id',
      recoveryPromptDismissed: true,
      welcomeTourSeen: false,
    },
    {
      id: 'dos-vance',
      role: 'dosen',
      name: 'Prof. Marcus Vance',
      email: 'marcus.vance@alder.ac.id',
      initials: 'MV',
      language: 'id',
      passwordHash: lecturerHash,
      mustChangePassword: false,
      emailVerified: true,
      recoveryPromptDismissed: true,
      welcomeTourSeen: true,
    },
    {
      id: 'stu-maya',
      role: 'mahasiswa',
      name: 'Maya Chen',
      email: 'maya.chen@alder.ac.id',
      nim: '230610042',
      major: 'Data Science & Economics',
      year: 'Semester 5',
      initials: 'MC',
      language: 'id',
      passwordHash: studentHash,
      mustChangePassword: false,
      emailVerified: false,
      recoveryPromptDismissed: false,
      welcomeTourSeen: false,
      activatedBy: 'Dr. Elena Rostova',
      activatedAt: '2026-08-18T08:30:00Z',
    },
    {
      id: 'stu-liam',
      role: 'mahasiswa',
      name: "Liam O'Connor",
      email: 'liam.oconnor@alder.ac.id',
      nim: '230610048',
      major: 'Computer Science',
      year: 'Semester 3',
      initials: 'LO',
      language: 'en',
      passwordHash: studentHash,
      mustChangePassword: true,
      emailVerified: true,
      recoveryEmail: 'liam.personal@mail.edu',
      recoveryPromptDismissed: true,
      welcomeTourSeen: true,
      activatedBy: 'Dr. Elena Rostova',
      activatedAt: '2026-08-18T08:31:00Z',
    },
    {
      id: 'stu-sofia',
      role: 'mahasiswa',
      name: 'Sofia Alvarez',
      email: 'sofia.alvarez@alder.ac.id',
      nim: '230610051',
      major: 'Cognitive Science',
      year: 'Semester 5',
      initials: 'SA',
      language: 'en',
      passwordHash: studentHash,
      mustChangePassword: false,
      emailVerified: true,
      recoveryPromptDismissed: true,
      welcomeTourSeen: true,
      activatedBy: 'Dr. Elena Rostova',
      activatedAt: '2026-08-18T08:32:00Z',
    },
    {
      id: 'stu-noah',
      role: 'mahasiswa',
      name: 'Noah Takahashi',
      email: 'noah.takahashi@alder.ac.id',
      nim: '230610063',
      major: 'Modern History',
      year: 'Semester 7',
      initials: 'NT',
      language: 'id',
      passwordHash: studentHash,
      mustChangePassword: false,
      emailVerified: true,
      recoveryPromptDismissed: true,
      welcomeTourSeen: true,
      activatedBy: 'Prof. Marcus Vance',
      activatedAt: '2026-08-19T09:10:00Z',
    },
    {
      id: 'stu-amara',
      role: 'mahasiswa',
      name: 'Amara Okafor',
      email: 'amara.okafor@alder.ac.id',
      nim: '230610074',
      major: 'Economics',
      year: 'Semester 5',
      initials: 'AO',
      language: 'en',
      passwordHash: studentHash,
      mustChangePassword: false,
      emailVerified: true,
      recoveryPromptDismissed: true,
      welcomeTourSeen: true,
      activatedBy: 'Dr. Elena Rostova',
      activatedAt: '2026-08-18T08:34:00Z',
    },
    {
      id: 'stu-ethan',
      role: 'mahasiswa',
      name: 'Ethan Brooks',
      email: 'ethan.brooks@alder.ac.id',
      nim: '230610089',
      major: 'Psychology',
      year: 'Semester 3',
      initials: 'EB',
      language: 'id',
      passwordHash: studentHash,
      mustChangePassword: true,
      emailVerified: false,
      recoveryPromptDismissed: false,
      welcomeTourSeen: false,
      activatedBy: 'Dr. Elena Rostova',
      activatedAt: '2026-08-20T11:05:00Z',
    },
    {
      id: 'stu-chloe',
      role: 'mahasiswa',
      name: 'Chloe Park',
      email: 'chloe.park@alder.ac.id',
      nim: '230610095',
      major: 'Statistics',
      year: 'Semester 7',
      initials: 'CP',
      language: 'de',
      passwordHash: studentHash,
      mustChangePassword: false,
      emailVerified: true,
      recoveryPromptDismissed: true,
      welcomeTourSeen: true,
      activatedBy: 'Dr. Elena Rostova',
      activatedAt: '2026-08-18T08:35:00Z',
    },
  ];

  for (const u of seeded) serverUsers.set(u.id, u);

  // Seed realistic Support Inbox conversations (3 active + 1 held so lecturer can test held queue!)
  const seededSupport: SupportConversation[] = [
    {
      id: 'sup-1',
      nim: '230610042',
      studentId: 'stu-maya',
      studentName: 'Maya Chen',
      status: 'active',
      assignedLecturerId: 'dos-rostova',
      assignedLecturerName: 'Dr. Elena Rostova',
      unreadByLecturer: 1,
      unreadByGuest: 0,
      updatedAt: 'Today, 09:15',
      messages: [
        {
          id: 'sm-1',
          sender: 'guest',
          senderName: 'Maya Chen (230610042)',
          body: 'Halo Bu Elena, saya kesulitan membuka tautan reset kata sandi dari browser kampus.',
          createdAt: 'Today, 09:15',
        },
      ],
    },
    {
      id: 'sup-2',
      nim: '230610048',
      studentId: 'stu-liam',
      studentName: "Liam O'Connor",
      status: 'active',
      assignedLecturerId: 'dos-rostova',
      assignedLecturerName: 'Dr. Elena Rostova',
      unreadByLecturer: 1,
      unreadByGuest: 0,
      updatedAt: 'Today, 08:42',
      messages: [
        {
          id: 'sm-2',
          sender: 'guest',
          senderName: "Liam O'Connor (230610048)",
          body: 'Hi Prof, could you issue a one-time reset link for my NIM? My initial password expired.',
          createdAt: 'Today, 08:42',
        },
      ],
    },
    {
      id: 'sup-3',
      nim: '230610089',
      studentId: 'stu-ethan',
      studentName: 'Ethan Brooks',
      status: 'active',
      assignedLecturerId: 'dos-rostova',
      assignedLecturerName: 'Dr. Elena Rostova',
      unreadByLecturer: 0,
      unreadByGuest: 1,
      updatedAt: 'Yesterday, 17:10',
      messages: [
        {
          id: 'sm-3',
          sender: 'guest',
          senderName: 'Ethan Brooks (230610089)',
          body: 'I missed the join window for Tuesday live class due to a train delay.',
          createdAt: 'Yesterday, 16:40',
        },
        {
          id: 'sm-4',
          sender: 'lecturer',
          senderName: 'Dr. Elena Rostova',
          body: 'Thanks for letting me know, Ethan. I marked your attendance as excused—please review the lesson slides.',
          createdAt: 'Yesterday, 17:10',
        },
      ],
    },
    {
      id: 'sup-4',
      nim: '230610063',
      studentId: 'stu-noah',
      studentName: 'Noah Takahashi',
      status: 'held',
      assignedLecturerId: null,
      assignedLecturerName: null,
      unreadByLecturer: 1,
      unreadByGuest: 0,
      updatedAt: 'Today, 09:28',
      messages: [
        {
          id: 'sm-5',
          sender: 'guest',
          senderName: 'Noah Takahashi (230610063)',
          body: 'Permisi, apakah saya bisa pindah bahasa instruksi dari ID ke DE di kelas DATA 101?',
          createdAt: 'Today, 09:28',
        },
      ],
    },
  ];

  for (const conv of seededSupport) supportConversations.set(conv.id, conv);

  // Seed initial audit trail
  appendAudit({
    category: 'roster',
    actorName: 'Dr. Elena Rostova',
    actorRole: 'dosen',
    action: 'Bulk NIM Activation',
    target: 'DATA 101 (7 students)',
    details: 'Activated 7 student accounts via CSV roster upload (0 failed).',
  });
  appendAudit({
    category: 'grades',
    actorName: 'Dr. Elena Rostova',
    actorRole: 'dosen',
    action: 'Released Grade Batch',
    target: 'HIST 204 · Global Trade Response',
    details: 'Published 6 graded submissions to students.',
  });
  appendAudit({
    category: 'ai',
    actorName: 'Dr. Elena Rostova',
    actorRole: 'dosen',
    action: 'Approved AI Draft Evaluation',
    target: 'Maya Chen · Consumer Choice Problem Set',
    details: 'Reviewed rubric scores and edited instructor feedback before publishing.',
  });
}

seedUsers();

export function sanitizeUser(user: ServerUser) {
  return {
    id: user.id,
    role: user.role,
    name: user.name,
    email: user.email,
    nim: user.nim,
    major: user.major,
    year: user.year,
    initials: user.initials,
    language: user.language,
    mustChangePassword: user.mustChangePassword,
    emailVerified: user.emailVerified,
    recoveryEmail: user.recoveryEmail,
    recoveryPromptDismissed: user.recoveryPromptDismissed,
    welcomeTourSeen: user.welcomeTourSeen,
    activatedBy: user.activatedBy,
    activatedAt: user.activatedAt,
  };
}

export function findUserByEmailOrNim(identifier: string): ServerUser | undefined {
  const clean = identifier.trim().toLowerCase();
  for (const u of serverUsers.values()) {
    if (u.email.toLowerCase() === clean || (u.nim && u.nim.toLowerCase() === clean)) {
      return u;
    }
  }
  return undefined;
}

export function findStudentByNim(nim: string): ServerUser | undefined {
  const clean = nim.trim().toLowerCase();
  for (const u of serverUsers.values()) {
    if (u.role === 'mahasiswa' && u.nim && u.nim.toLowerCase() === clean) {
      return u;
    }
  }
  return undefined;
}

export function claimInitialWorkspacePassword(password: string): boolean {
  if (workspaceClaimed) return false;
  const hash = hashPassword(password);
  for (const u of serverUsers.values()) {
    if (!u.passwordHash) {
      u.passwordHash = hash;
    }
  }
  workspaceClaimed = true;
  appendAudit({
    category: 'auth',
    actorName: 'Workspace Setup',
    actorRole: 'dosen',
    action: 'Initial Workspace Claimed',
    target: 'Alder University Accounts',
    details: 'Configured initial scrypt-hashed password for seeded faculty and student accounts.',
  });
  return true;
}

export function createSession(userId: string): ServerSession {
  const now = Date.now();
  const session: ServerSession = {
    token: generateSecureToken(32),
    userId,
    createdAt: now,
    lastRenewedAt: now,
    expiresAt: now + ONE_YEAR_MS,
  };
  serverSessions.set(session.token, session);
  return session;
}

export function getAndRenewSession(token: string | undefined): {
  session: ServerSession;
  user: ServerUser;
} | null {
  if (!token) return null;
  const session = serverSessions.get(token);
  if (!session) return null;
  const now = Date.now();
  if (session.expiresAt < now) {
    serverSessions.delete(token);
    return null;
  }
  const user = serverUsers.get(session.userId);
  if (!user) return null;

  // Silent renewal: extend 1-year expiry on active use
  session.lastRenewedAt = now;
  session.expiresAt = now + ONE_YEAR_MS;
  return { session, user };
}

export function createResetToken(
  userId: string,
  options?: { oneTimeByLecturer?: boolean; issuedBy?: string }
): ResetTokenRecord {
  const rec: ResetTokenRecord = {
    token: generateSecureToken(24),
    userId,
    expiresAt: Date.now() + THIRTY_MIN_MS,
    oneTimeByLecturer: options?.oneTimeByLecturer,
    issuedBy: options?.issuedBy,
    used: false,
  };
  resetTokens.set(rec.token, rec);
  return rec;
}

export function verifyUserCredentials(identifier: string, password: string): ServerUser | null {
  const user = findUserByEmailOrNim(identifier);
  if (!user || !user.passwordHash) return null;
  if (!verifyPassword(password, user.passwordHash)) return null;
  return user;
}
