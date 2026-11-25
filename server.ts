import 'dotenv/config';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  checkRateLimit,
  clearRateLimit,
  hashPassword,
  parseCookies,
  validateProviderEndpointUrl,
  verifyPassword,
} from './server/security.ts';
import {
  appendAudit,
  claimInitialWorkspacePassword,
  createResetToken,
  createSession,
  findStudentByNim,
  findUserByEmailOrNim,
  getAndRenewSession,
  MAX_ACTIVE_CHATS_PER_LECTURER,
  resetTokens,
  sanitizeUser,
  serverAuditLogs,
  serverSessions,
  serverUsers,
  ServerUser,
  supportConversations,
  verifyUserCredentials,
  workspaceClaimed,
} from './server/authStore.ts';
import {
  aiFeatureRouting,
  aiProviders,
  aiUsage,
  DRAFT_ASSIGNMENT_SCHEMA,
  generateTextWithAI,
  GRADING_DRAFT_SCHEMA,
  QUIZ_DRAFT_SCHEMA,
} from './server/aiService.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '12mb' }));

const SESSION_COOKIE = 'alder_session';
const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

interface AuthedRequest extends Request {
  authUser?: ServerUser;
  authToken?: string;
}

function setSessionCookie(res: Response, token: string) {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${ONE_YEAR_SECONDS}; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

function clearSessionCookie(res: Response) {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

function extractToken(req: Request): string | undefined {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies[SESSION_COOKIE];
}

// CSRF guard for mutating cookie-authenticated endpoints
function verifyCsrfIfCookieAuth(req: Request, res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.headers.authorization?.startsWith('Bearer ')) return next();
  if (req.headers['x-requested-with'] === 'AlderApp') return next();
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

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = extractToken(req);
  const found = getAndRenewSession(token);
  if (!found) {
    return res.status(401).json({ error: 'Sign in required.' });
  }
  req.authUser = found.user;
  req.authToken = found.session.token;
  // Silently renew cookie expiry on active requests
  setSessionCookie(res, found.session.token);
  return next();
}

function requireDosen(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.authUser || req.authUser.role !== 'dosen') {
    return res.status(403).json({ error: 'Lecturer access required.' });
  }
  return next();
}

app.use('/api', verifyCsrfIfCookieAuth);

// ==========================================
// 12. PLATFORM: HEALTH, ROBOTS, SITEMAP
// ==========================================
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'alder-lms',
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
    aiConfigured: Boolean(process.env.GEMINI_API_KEY),
  });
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
  <url><loc>${base}/?view=login</loc><priority>0.8</priority></url>
</urlset>`;
  res.type('application/xml').send(xml);
});

// ==========================================
// 1. ACCOUNTS & ACCESS
// ==========================================
app.get('/api/auth/session', (req, res) => {
  const token = extractToken(req);
  const found = getAndRenewSession(token);
  if (!found) {
    return res.json({
      authenticated: false,
      workspaceClaimed,
      user: null,
    });
  }
  setSessionCookie(res, found.session.token);
  return res.json({
    authenticated: true,
    workspaceClaimed,
    token: found.session.token,
    sessionExpiresAt: new Date(found.session.expiresAt).toISOString(),
    user: sanitizeUser(found.user),
  });
});

app.post('/api/auth/bootstrap', (req, res) => {
  const { password, role = 'dosen' } = req.body as {
    password?: string;
    role?: 'dosen' | 'mahasiswa';
  };
  if (workspaceClaimed) {
    return res.status(409).json({ error: 'Workspace password is already configured.' });
  }
  if (!password || password.length < 8) {
    return res.status(400).json({ error: 'Choose a password with at least 8 characters.' });
  }
  claimInitialWorkspacePassword(password);
  const userId = role === 'mahasiswa' ? 'stu-maya' : 'dos-rostova';
  const user = serverUsers.get(userId)!;
  const session = createSession(user.id);
  setSessionCookie(res, session.token);

  return res.json({
    authenticated: true,
    workspaceClaimed: true,
    token: session.token,
    sessionExpiresAt: new Date(session.expiresAt).toISOString(),
    user: sanitizeUser(user),
  });
});

app.post('/api/auth/login', (req, res) => {
  const { identifier, password } = req.body as { identifier?: string; password?: string };
  if (!identifier || !password) {
    return res.status(400).json({ error: 'Email/NIM and password are required.' });
  }
  if (!workspaceClaimed) {
    return res.status(400).json({
      error: 'Complete the initial workspace password setup first.',
      needsBootstrap: true,
    });
  }

  const rlKey = `login:${req.ip}:${identifier.trim().toLowerCase()}`;
  const rl = checkRateLimit(rlKey, 5, 15 * 60 * 1000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSeconds));
    return res.status(429).json({
      error: `Too many sign-in attempts. Try again in ${rl.retryAfterSeconds}s.`,
      retryAfterSeconds: rl.retryAfterSeconds,
    });
  }

  const user = verifyUserCredentials(identifier, password);
  if (!user) {
    return res.status(401).json({
      error: 'Invalid email/NIM or password.',
      attemptsRemaining: rl.remaining,
    });
  }

  clearRateLimit(rlKey);
  const session = createSession(user.id);
  setSessionCookie(res, session.token);

  appendAudit({
    category: 'auth',
    actorName: user.name,
    actorRole: user.role,
    action: 'Signed In',
    target: user.email,
    details: 'Long-lived 1-year session issued.',
  });

  return res.json({
    authenticated: true,
    token: session.token,
    sessionExpiresAt: new Date(session.expiresAt).toISOString(),
    user: sanitizeUser(user),
  });
});

app.post('/api/auth/logout', (req, res) => {
  const token = extractToken(req);
  if (token) serverSessions.delete(token);
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.post('/api/auth/forgot-password', (req, res) => {
  const { email } = req.body as { email?: string };
  if (!email) return res.status(400).json({ error: 'Email is required.' });

  const rl = checkRateLimit(`forgot:${req.ip}`, 5, 15 * 60 * 1000);
  if (!rl.allowed) {
    return res.status(429).json({
      error: `Too many reset requests. Please wait ${rl.retryAfterSeconds}s.`,
    });
  }

  const user = findUserByEmailOrNim(email);
  let previewResetToken: string | undefined;
  if (user) {
    const rec = createResetToken(user.id);
    previewResetToken = rec.token;
    appendAudit({
      category: 'auth',
      actorName: user.name,
      actorRole: user.role,
      action: 'Password Reset Requested',
      target: user.email,
      details: 'Issued 30-minute password reset link.',
    });
  }

  // Always return generic confirmation message; include preview token only for demo testing in-app
  return res.json({
    message: 'If that account exists, a password reset link valid for 30 minutes has been sent.',
    validMinutes: 30,
    demoResetToken: previewResetToken,
  });
});

app.post('/api/auth/reset-password', (req, res) => {
  const { token, newPassword } = req.body as { token?: string; newPassword?: string };
  if (!token || !newPassword || newPassword.length < 8) {
    return res
      .status(400)
      .json({ error: 'Valid reset token and a new password (min 8 chars) are required.' });
  }
  const rec = resetTokens.get(token);
  if (!rec || rec.used || rec.expiresAt < Date.now()) {
    return res.status(400).json({ error: 'Reset link is invalid or has expired (30-min limit).' });
  }
  const user = serverUsers.get(rec.userId);
  if (!user) return res.status(404).json({ error: 'Account not found.' });

  user.passwordHash = hashPassword(newPassword);
  user.mustChangePassword = false;
  rec.used = true;

  appendAudit({
    category: 'auth',
    actorName: user.name,
    actorRole: user.role,
    action: 'Password Reset Completed',
    target: user.email,
    details: rec.oneTimeByLecturer
      ? `Used one-time reset link issued by ${rec.issuedBy}.`
      : 'Completed self-service password reset.',
  });

  return res.json({ ok: true, message: 'Password updated. You can sign in now.' });
});

app.post('/api/auth/change-password', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const { currentPassword, newPassword } = req.body as {
    currentPassword?: string;
    newPassword?: string;
  };
  if (!newPassword || newPassword.length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters.' });
  }
  if (!user.mustChangePassword) {
    if (!currentPassword || !user.passwordHash || !verifyPassword(currentPassword, user.passwordHash)) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }
  }
  user.passwordHash = hashPassword(newPassword);
  user.mustChangePassword = false;

  appendAudit({
    category: 'auth',
    actorName: user.name,
    actorRole: user.role,
    action: 'Password Changed',
    target: user.email,
    details: 'Updated account password.',
  });

  return res.json({ user: sanitizeUser(user) });
});

app.patch('/api/auth/settings', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const { name, language, recoveryEmail, recoveryPromptDismissed, welcomeTourSeen, verifyEmail } =
    req.body as {
      name?: string;
      language?: 'id' | 'en' | 'de';
      recoveryEmail?: string;
      recoveryPromptDismissed?: boolean;
      welcomeTourSeen?: boolean;
      verifyEmail?: boolean;
    };

  if (typeof name === 'string' && name.trim()) user.name = name.trim();
  if (language === 'id' || language === 'en' || language === 'de') user.language = language;
  if (typeof recoveryEmail === 'string') {
    user.recoveryEmail = recoveryEmail.trim() || undefined;
    user.recoveryPromptDismissed = true;
  }
  if (typeof recoveryPromptDismissed === 'boolean') {
    user.recoveryPromptDismissed = recoveryPromptDismissed;
  }
  if (typeof welcomeTourSeen === 'boolean') {
    user.welcomeTourSeen = welcomeTourSeen;
  }
  if (verifyEmail === true) {
    user.emailVerified = true;
    appendAudit({
      category: 'auth',
      actorName: user.name,
      actorRole: user.role,
      action: 'Email Verified',
      target: user.email,
      details: 'Completed email verification.',
    });
  }

  return res.json({ user: sanitizeUser(user) });
});

// Lecturer: list enrolled users, bulk activate NIMs (up to 200 rows), or issue 1-time reset link
app.get('/api/roster/users', requireAuth, requireDosen, (_req, res) => {
  const students = Array.from(serverUsers.values())
    .filter((u) => u.role === 'mahasiswa')
    .map(sanitizeUser);
  const lecturers = Array.from(serverUsers.values())
    .filter((u) => u.role === 'dosen')
    .map(sanitizeUser);
  res.json({ students, lecturers });
});

app.post('/api/roster/bulk-activate', requireAuth, requireDosen, (req: AuthedRequest, res) => {
  const lecturer = req.authUser!;
  const { rows } = req.body as {
    rows?: { nim: string; name: string; email?: string; major?: string; language?: 'id' | 'en' | 'de' }[];
  };

  if (!Array.isArray(rows) || rows.length === 0) {
    return res.status(400).json({ error: 'Provide at least 1 roster row.' });
  }
  if (rows.length > 200) {
    return res.status(400).json({ error: 'Bulk upload limit is 200 rows per batch.' });
  }

  const activated: ReturnType<typeof sanitizeUser>[] = [];
  const failed: { rowIndex: number; nim: string; name: string; reason: string }[] = [];

  rows.forEach((row, idx) => {
    const nim = (row.nim ?? '').trim();
    const name = (row.name ?? '').trim();
    if (!nim || !/^[A-Za-z0-9-]{4,20}$/.test(nim)) {
      failed.push({ rowIndex: idx + 1, nim, name, reason: 'Invalid NIM format (4–20 alphanumeric chars).' });
      return;
    }
    if (!name || name.length < 2) {
      failed.push({ rowIndex: idx + 1, nim, name, reason: 'Student name is required.' });
      return;
    }
    const existing = findStudentByNim(nim);
    if (existing) {
      if (row.language === 'id' || row.language === 'en' || row.language === 'de') {
        existing.language = row.language;
      }
      activated.push(sanitizeUser(existing));
      return;
    }

    const email = (row.email?.trim() || `${nim.toLowerCase()}@alder.ac.id`).toLowerCase();
    const parts = name.split(/\s+/);
    const initials = ((parts[0]?.[0] ?? 'S') + (parts[1]?.[0] ?? parts[0]?.[1] ?? '')).toUpperCase();
    const newStu: ServerUser = {
      id: `stu-${nim.toLowerCase()}-${Date.now().toString(36).slice(-3)}`,
      role: 'mahasiswa',
      name,
      email,
      nim,
      major: row.major?.trim() || 'General Studies',
      year: 'Semester 1',
      initials,
      language: row.language === 'en' || row.language === 'de' ? row.language : 'id',
      passwordHash: lecturer.passwordHash,
      mustChangePassword: true,
      emailVerified: false,
      recoveryPromptDismissed: false,
      welcomeTourSeen: false,
      activatedBy: lecturer.name,
      activatedAt: new Date().toISOString(),
    };
    serverUsers.set(newStu.id, newStu);
    activated.push(sanitizeUser(newStu));
  });

  appendAudit({
    category: 'roster',
    actorName: lecturer.name,
    actorRole: 'dosen',
    action: 'Bulk NIM Activation',
    target: `${activated.length} activated, ${failed.length} failed`,
    details: `Processed ${rows.length} rows. Forced password change enabled on new accounts.`,
  });

  return res.json({ activated, failed });
});

app.post('/api/roster/student/:studentId/reset-link', requireAuth, requireDosen, (req: AuthedRequest, res) => {
  const lecturer = req.authUser!;
  const student = serverUsers.get(String(req.params.studentId));
  if (!student || student.role !== 'mahasiswa') {
    return res.status(404).json({ error: 'Enrolled student not found.' });
  }
  const rec = createResetToken(student.id, {
    oneTimeByLecturer: true,
    issuedBy: lecturer.name,
  });
  student.mustChangePassword = true;

  appendAudit({
    category: 'roster',
    actorName: lecturer.name,
    actorRole: 'dosen',
    action: 'Issued One-Time Reset Link',
    target: `${student.name} (${student.nim})`,
    details: 'Valid for 30 minutes; forced password change set.',
  });

  return res.json({
    token: rec.token,
    expiresAt: new Date(rec.expiresAt).toISOString(),
    studentName: student.name,
    nim: student.nim,
  });
});

app.patch('/api/roster/student/:studentId/language', requireAuth, requireDosen, (req: AuthedRequest, res) => {
  const lecturer = req.authUser!;
  const student = serverUsers.get(String(req.params.studentId));
  const { language } = req.body as { language?: 'id' | 'en' | 'de' };
  if (!student || student.role !== 'mahasiswa') {
    return res.status(404).json({ error: 'Student not found.' });
  }
  if (language !== 'id' && language !== 'en' && language !== 'de') {
    return res.status(400).json({ error: 'Invalid language code.' });
  }
  student.language = language;
  appendAudit({
    category: 'roster',
    actorName: lecturer.name,
    actorRole: 'dosen',
    action: 'Updated Student Language',
    target: `${student.name} (${student.nim})`,
    details: `Set instruction language to ${language.toUpperCase()}.`,
  });
  return res.json({ student: sanitizeUser(student) });
});

// ==========================================
// 10. GUEST SUPPORT CHAT & LECTURER INBOX
// ==========================================
// Privacy-preserving Guest Support: unknown NIMs get identical UI & response, NEVER stored, NEVER visible to lecturers!
app.get('/api/support/guest', (req, res) => {
  const nim = String(req.query.nim ?? '').trim();
  if (!nim) return res.json({ messages: [], unreadCount: 0 });

  const student = findStudentByNim(nim);
  if (!student) {
    // Unknown NIM: return empty plausible state without revealing non-existence
    return res.json({ messages: [], unreadCount: 0 });
  }

  const conv = Array.from(supportConversations.values()).find(
    (c) => c.studentId === student.id && c.status !== 'resolved'
  );
  if (!conv) return res.json({ messages: [], unreadCount: 0 });

  const unreadCount = conv.unreadByGuest;
  return res.json({
    conversationId: conv.id,
    messages: conv.messages,
    unreadCount,
  });
});

app.post('/api/support/guest/read', (req, res) => {
  const nim = String(req.body?.nim ?? '').trim();
  const student = findStudentByNim(nim);
  if (student) {
    const conv = Array.from(supportConversations.values()).find(
      (c) => c.studentId === student.id && c.status !== 'resolved'
    );
    if (conv) conv.unreadByGuest = 0;
  }
  return res.json({ ok: true });
});

app.post('/api/support/guest', (req, res) => {
  const { nim, message } = req.body as { nim?: string; message?: string };
  const cleanNim = (nim ?? '').trim();
  const cleanMsg = (message ?? '').trim();
  if (!cleanNim || !cleanMsg) {
    return res.status(400).json({ error: 'NIM and message are required.' });
  }

  const rl = checkRateLimit(`guest-support:${req.ip}`, 20, 15 * 60 * 1000);
  if (!rl.allowed) {
    return res.status(429).json({ error: 'Too many messages. Please wait a moment.' });
  }

  const nowLabel = new Date().toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const student = findStudentByNim(cleanNim);
  if (!student) {
    // CRITICAL REQUIREMENT: Identical-looking response for unknown NIM, NOTHING stored, no lecturer sees it.
    return res.json({
      message: {
        id: `sm-ephemeral-${Date.now()}`,
        sender: 'guest',
        senderName: `NIM ${cleanNim}`,
        body: cleanMsg,
        createdAt: `Today, ${nowLabel}`,
      },
      statusNotice: 'Message received. A lecturer will reply here shortly.',
    });
  }

  let conv = Array.from(supportConversations.values()).find(
    (c) => c.studentId === student.id && c.status !== 'resolved'
  );
  const msgObj = {
    id: `sm-${Date.now()}`,
    sender: 'guest' as const,
    senderName: `${student.name} (${student.nim})`,
    body: cleanMsg,
    createdAt: `Today, ${nowLabel}`,
  };

  if (conv) {
    conv.messages.push(msgObj);
    conv.unreadByLecturer += 1;
    conv.updatedAt = `Today, ${nowLabel}`;
  } else {
    // Check concurrency cap for Dr. Rostova -> put in held queue if >= MAX_ACTIVE_CHATS_PER_LECTURER
    const activeCount = Array.from(supportConversations.values()).filter(
      (c) => c.status === 'active'
    ).length;
    const isHeld = activeCount >= MAX_ACTIVE_CHATS_PER_LECTURER;
    conv = {
      id: `sup-${Date.now()}`,
      nim: student.nim!,
      studentId: student.id,
      studentName: student.name,
      status: isHeld ? 'held' : 'active',
      assignedLecturerId: isHeld ? null : 'dos-rostova',
      assignedLecturerName: isHeld ? null : 'Dr. Elena Rostova',
      unreadByLecturer: 1,
      unreadByGuest: 0,
      updatedAt: `Today, ${nowLabel}`,
      messages: [msgObj],
    };
    supportConversations.set(conv.id, conv);
  }

  return res.json({
    message: msgObj,
    statusNotice: 'Message received. A lecturer will reply here shortly.',
  });
});

// Lecturer Support Inbox
app.get('/api/support/inbox', requireAuth, requireDosen, (_req, res) => {
  const list = Array.from(supportConversations.values());
  res.json({
    conversations: list,
    maxActiveLimit: MAX_ACTIVE_CHATS_PER_LECTURER,
  });
});

app.post('/api/support/inbox/:id/reply', requireAuth, requireDosen, (req: AuthedRequest, res) => {
  const lecturer = req.authUser!;
  const conv = supportConversations.get(String(req.params.id));
  const { body } = req.body as { body?: string };
  if (!conv) return res.status(404).json({ error: 'Conversation not found.' });
  if (!body?.trim()) return res.status(400).json({ error: 'Reply cannot be empty.' });

  const nowLabel = new Date().toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  conv.messages.push({
    id: `sm-${Date.now()}`,
    sender: 'lecturer',
    senderName: lecturer.name,
    body: body.trim(),
    createdAt: `Today, ${nowLabel}`,
  });
  conv.unreadByLecturer = 0;
  conv.unreadByGuest += 1;
  conv.updatedAt = `Today, ${nowLabel}`;
  if (conv.status === 'held') {
    conv.status = 'active';
    conv.assignedLecturerId = lecturer.id;
    conv.assignedLecturerName = lecturer.name;
  }

  res.json({ conversation: conv });
});

app.post('/api/support/inbox/:id/action', requireAuth, requireDosen, (req: AuthedRequest, res) => {
  const lecturer = req.authUser!;
  const conv = supportConversations.get(String(req.params.id));
  const { action, targetLecturerId } = req.body as {
    action?: 'resolve' | 'claim' | 'release' | 'mark_read';
    targetLecturerId?: string;
  };
  if (!conv) return res.status(404).json({ error: 'Conversation not found.' });

  if (action === 'mark_read') {
    conv.unreadByLecturer = 0;
  } else if (action === 'resolve') {
    conv.status = 'resolved';
    conv.unreadByLecturer = 0;
    appendAudit({
      category: 'support',
      actorName: lecturer.name,
      actorRole: 'dosen',
      action: 'Resolved Support Chat',
      target: `${conv.studentName} (${conv.nim})`,
      details: 'Marked support conversation resolved.',
    });
  } else if (action === 'claim') {
    conv.status = 'active';
    conv.assignedLecturerId = lecturer.id;
    conv.assignedLecturerName = lecturer.name;
    conv.unreadByLecturer = 0;
  } else if (action === 'release') {
    const other = targetLecturerId
      ? serverUsers.get(targetLecturerId)
      : Array.from(serverUsers.values()).find(
          (u) => u.role === 'dosen' && u.id !== lecturer.id
        );
    if (other) {
      conv.assignedLecturerId = other.id;
      conv.assignedLecturerName = other.name;
      appendAudit({
        category: 'support',
        actorName: lecturer.name,
        actorRole: 'dosen',
        action: 'Released Support Chat',
        target: `${conv.studentName} -> ${other.name}`,
        details: 'Transferred support conversation to another lecturer.',
      });
    }
  }
  res.json({ conversation: conv });
});

app.post('/api/support/report', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const { category, summary, details } = req.body as {
    category?: string;
    summary?: string;
    details?: string;
  };
  if (!summary?.trim()) return res.status(400).json({ error: 'Summary is required.' });

  const entry = appendAudit({
    category: 'support',
    actorName: user.name,
    actorRole: user.role,
    action: `Problem Report (${category || 'General'})`,
    target: summary.trim(),
    details: (details ?? '').trim() || 'Submitted from in-app Help page.',
  });
  res.json({ ok: true, reportId: entry.id });
});

// ==========================================
// 8. AI SETTINGS & ENDPOINTS (Server-side Gemini + SSRF Guard)
// ==========================================
app.get('/api/ai/settings', requireAuth, requireDosen, (_req, res) => {
  res.json({
    providers: aiProviders,
    routing: aiFeatureRouting,
    usage: aiUsage,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
  });
});

app.post('/api/ai/providers', requireAuth, requireDosen, (req: AuthedRequest, res) => {
  const lecturer = req.authUser!;
  const { name, kind, baseUrl, model } = req.body as {
    name?: string;
    kind?: 'openai-compatible' | 'codex';
    baseUrl?: string;
    model?: string;
  };
  if (!name?.trim() || !model?.trim()) {
    return res.status(400).json({ error: 'Provider name and model are required.' });
  }

  let normalizedUrl: string | undefined;
  if (kind === 'openai-compatible') {
    const check = validateProviderEndpointUrl(baseUrl ?? '');
    if (!check.valid) {
      appendAudit({
        category: 'ai',
        actorName: lecturer.name,
        actorRole: 'dosen',
        action: 'Blocked Unsafe AI Provider Host',
        target: baseUrl ?? 'empty',
        details: check.reason ?? 'Unsafe host rejected.',
      });
      return res.status(400).json({ error: check.reason });
    }
    normalizedUrl = check.normalized;
  }

  const newProvider = {
    id: `prov-${Date.now()}`,
    name: name.trim(),
    kind: kind === 'codex' ? ('codex' as const) : ('openai-compatible' as const),
    baseUrl: normalizedUrl,
    model: model.trim(),
  };
  aiProviders.push(newProvider);

  appendAudit({
    category: 'ai',
    actorName: lecturer.name,
    actorRole: 'dosen',
    action: 'Added AI Provider',
    target: newProvider.name,
    details: `Kind: ${newProvider.kind}, Model: ${newProvider.model}`,
  });

  res.json({ provider: newProvider, providers: aiProviders });
});

app.patch('/api/ai/routing', requireAuth, requireDosen, (req: AuthedRequest, res) => {
  const { routing } = req.body as { routing?: typeof aiFeatureRouting };
  if (!routing) return res.status(400).json({ error: 'Routing configuration required.' });
  Object.assign(aiFeatureRouting, routing);
  res.json({ routing: aiFeatureRouting });
});

// Lecturer Assistant (with tool actions + audit log)
app.post('/api/ai/lecturer-assistant', requireAuth, requireDosen, async (req: AuthedRequest, res) => {
  const lecturer = req.authUser!;
  const { message, toolAction, courseContext } = req.body as {
    message?: string;
    toolAction?: 'chat' | 'draft_rps' | 'draft_assignment' | 'summarize_results';
    courseContext?: string;
  };
  if (!message?.trim()) return res.status(400).json({ error: 'Message is required.' });

  const actionType = toolAction ?? 'chat';
  try {
    let result;
    if (actionType === 'draft_assignment') {
      result = await generateTextWithAI({
        feature: 'lecturerAssistant',
        systemInstruction:
          'You are an experienced university teaching assistant helping a lecturer draft an assignment and rubric. Keep language clear, structured, and concise. Output valid JSON matching the schema.',
        prompt: `Course context: ${courseContext || 'University course'}\nRequest: ${message}`,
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
        feature: 'lecturerAssistant',
        systemInstruction: `You are Alder's Lecturer Assistant. ${toolHint}`,
        prompt: `Course context:\n${courseContext || 'General university context'}\n\nLecturer prompt: ${message}`,
      });
    }

    const audit = appendAudit({
      category: 'ai',
      actorName: lecturer.name,
      actorRole: 'dosen',
      action: `AI Tool: ${actionType}`,
      target: result.modelUsed,
      details: `Draft generated via ${result.providerName}. Awaiting human approval.`,
    });

    res.json({
      draft: true,
      toolAction: actionType,
      output: result.text,
      modelUsed: result.modelUsed,
      auditEntry: audit,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'AI generation failed.';
    res.status(502).json({ error: msg });
  }
});

// Grading Draft Evaluation
app.post('/api/ai/draft-evaluation', requireAuth, requireDosen, async (req: AuthedRequest, res) => {
  const lecturer = req.authUser!;
  const { assignmentTitle, maxPoints, rubricSummary, studentName, submissionText } = req.body as {
    assignmentTitle?: string;
    maxPoints?: number;
    rubricSummary?: string;
    studentName?: string;
    submissionText?: string;
  };
  if (!submissionText?.trim()) {
    return res.status(400).json({ error: 'Submission text is required.' });
  }

  try {
    const result = await generateTextWithAI({
      feature: 'gradingDraft',
      systemInstruction:
        'You are drafting an objective, constructive grading evaluation for a university lecturer to review and edit. Never claim final authority. Output valid JSON.',
      prompt: `Assignment: ${assignmentTitle} (Max ${maxPoints ?? 100} points)\nRubric: ${rubricSummary}\nStudent submission:\n${submissionText}`,
      jsonSchema: GRADING_DRAFT_SCHEMA,
    });

    appendAudit({
      category: 'ai',
      actorName: lecturer.name,
      actorRole: 'dosen',
      action: 'Generated AI Grading Draft',
      target: `${studentName || 'Student'} · ${assignmentTitle || 'Assignment'}`,
      details: `Draft evaluation created via ${result.modelUsed}; requires lecturer review.`,
    });

    res.json({ draft: true, output: result.text, modelUsed: result.modelUsed });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Grading draft failed.' });
  }
});

// File usage suggestions & RPS editing
app.post('/api/ai/file-suggestions', requireAuth, requireDosen, async (req: AuthedRequest, res) => {
  const lecturer = req.authUser!;
  const { fileName, extractedText, mode } = req.body as {
    fileName?: string;
    extractedText?: string;
    mode?: 'file' | 'rps';
  };
  try {
    const result = await generateTextWithAI({
      feature: 'rpsAndActivity',
      systemInstruction:
        mode === 'rps'
          ? 'You help university lecturers refine an RPS (lesson plan) with clear CPL/CPMK alignment and active learning suggestions. Keep output concise and actionable.'
          : 'Suggest 3 concrete ways a lecturer can turn this uploaded course file into live class activities, discussion prompts, or quiz items.',
      prompt: `Source: ${fileName || 'Course document'}\nContent:\n${(extractedText || '').slice(0, 4000)}`,
    });
    appendAudit({
      category: 'ai',
      actorName: lecturer.name,
      actorRole: 'dosen',
      action: mode === 'rps' ? 'AI RPS Suggestion' : 'AI File Usage Suggestion',
      target: fileName || 'Course Material',
      details: `Draft suggestions generated via ${result.modelUsed}.`,
    });
    res.json({ draft: true, output: result.text, modelUsed: result.modelUsed });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'AI suggestion failed.' });
  }
});

// Student Course Assistant & Practice (personal, conversation, speaking, hints, answer check, quiz gen)
app.post('/api/ai/student-help', requireAuth, async (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const { mode, prompt, courseContext, language, hintsOnly } = req.body as {
    mode?: 'assistant' | 'practice_hint' | 'answer_check' | 'conversation' | 'speaking' | 'generate_quiz';
    prompt?: string;
    courseContext?: string;
    language?: string;
    hintsOnly?: boolean;
  };
  if (!prompt?.trim()) return res.status(400).json({ error: 'Prompt is required.' });

  const feature = mode === 'assistant' ? 'studentAssistant' : 'practiceAndQuiz';

  try {
    if (mode === 'generate_quiz') {
      const result = await generateTextWithAI({
        feature,
        systemInstruction:
          'Generate a 3-question multiple-choice practice quiz directly from the provided course material. Include both the student language prompt and a German (Deutsch) translation line in promptDe. Output valid JSON.',
        prompt: `Student language: ${language || 'en'}\nCourse material:\n${courseContext || ''}\nTopic focus: ${prompt}`,
        jsonSchema: QUIZ_DRAFT_SCHEMA,
      });
      return res.json({ output: result.text, modelUsed: result.modelUsed });
    }

    const modeInstruction =
      mode === 'conversation'
        ? `You are a friendly bilingual university conversation tutor. Reply naturally in ${language || 'English'} AND include a short German (Deutsch) practice line.`
        : mode === 'speaking'
        ? 'You are a university speaking coach. Evaluate the student transcript for conceptual clarity, academic phrasing, and pronunciation/fluency tips in 3 concise bullets.'
        : mode === 'practice_hint'
        ? 'Give one gentle, Socratic hint without giving away the final answer.'
        : mode === 'answer_check'
        ? 'Check the student answer fairly: state what is accurate, what needs adjustment, and give one short follow-up question.'
        : hintsOnly
        ? 'You are a course study assistant. The lecturer enabled Hints-Only mode: guide the student with questions and concepts from the course material without writing full assignment answers.'
        : 'You are a calm, helpful course study assistant grounded strictly in the course material provided.';

    const result = await generateTextWithAI({
      feature,
      systemInstruction: modeInstruction,
      prompt: `Course material:\n${courseContext || 'General course material'}\n\nStudent (${user.name}): ${prompt}`,
    });

    res.json({ output: result.text, modelUsed: result.modelUsed });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'AI request failed.' });
  }
});

// Audit log endpoint (Lecturer only)
app.get('/api/audit', requireAuth, requireDosen, (_req, res) => {
  res.json({ logs: serverAuditLogs });
});

app.post('/api/audit', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const { category, action, target, details } = req.body as {
    category?: 'auth' | 'roster' | 'grades' | 'ai' | 'support';
    action?: string;
    target?: string;
    details?: string;
  };
  if (!action) return res.status(400).json({ error: 'Action is required.' });
  const entry = appendAudit({
    category: category || 'grades',
    actorName: user.name,
    actorRole: user.role,
    action,
    target: target || '',
    details: details || '',
  });
  res.json({ entry });
});

// ==========================================
// VITE DEV MIDDLEWARE / PRODUCTION STATIC
// ==========================================
async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;
  const distDir = path.resolve(__dirname, 'dist');

  if (process.env.NODE_ENV === 'production' && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('/{*path}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Alder LMS server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
