export type TicketCopilotTier = 'routine' | 'escalate';

export type TicketCopilotIntent =
  | 'password_reset'
  | 'activation_help'
  | 'enrollment_help'
  | 'general_howto'
  | 'email_change'
  | 'grade_dispute'
  | 'bug_report'
  | 'account_security'
  | 'other';

export type TicketCopilotActionKind =
  | 'send_password_reset_token'
  | 'reply_and_wait'
  | 'reply_and_resolve'
  | 'escalate_manual';

export interface TicketCopilotProposedAction {
  kind: TicketCopilotActionKind;
  label: string;
  canExecuteDirectly: boolean;
  maskedTargetEmail?: string | null;
  blockedReason?: string | null;
}

export interface TicketCopilotProposalDTO {
  ticketRef: string;
  generatedAt: string;
  source: 'ai' | 'rules';
  modelUsed?: string;
  providerName?: string;
  tier: TicketCopilotTier;
  intent: TicketCopilotIntent;
  confidence: 'high' | 'medium' | 'low';
  summary: string;
  proposedAction: TicketCopilotProposedAction;
  escalationReason?: string | null;
  draftReply: string;
}

export interface TicketCopilotMessageInput {
  senderRole: string;
  body: string;
  createdAt?: string;
}

export interface TicketCopilotClassifyInput {
  ticketRef: string;
  locale: 'en' | 'id';
  source: string;
  subject: string;
  category?: string | null;
  messages: readonly TicketCopilotMessageInput[];
  linkedUser?: {
    id: string;
    name: string;
    email: string;
    role: string;
  } | null;
  verifiedDeliveryEmail?: string | null;
  linkedErrorsCount?: number;
  now?: Date;
}

export function maskEmailAddress(email: string): string {
  const trimmed = email.trim();
  const at = trimmed.indexOf('@');
  if (at <= 0) return '***';
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);
  if (local.length <= 2) return `${local[0]}***@${domain}`;
  return `${local.slice(0, 2)}***@${domain}`;
}

const EMAIL_CHANGE_RE =
  /\b(ganti\s+email|ubah\s+email|change\s+email|update\s+email|salah\s+email|wrong\s+email|email\s+baru|new\s+email)\b/i;
const GRADE_DISPUTE_RE =
  /\b(nilai|grade|revisi\s+nilai|ubah\s+nilai|absen|presensi|attendance|terlambat|late\s+submission|buka\s+kunci|unlock\s+submission|uas|uts|skor|score)\b/i;
const SECURITY_RE =
  /\b(hack|dibajak|suspend|nonaktif|deactivat|hapus\s+akun|delete\s+account|ganti\s+role|change\s+role|admin\s+access)\b/i;
const BUG_RE =
  /\b(bug|error|galat|crash|500|404|403|blank|layar\s+putih|tidak\s+bisa\s+dibuka|gagal\s+muat|broken|stuck)\b/i;
const PASSWORD_RESET_RE =
  /\b(lupa\s+password|lupa\s+kata\s+sandi|reset\s+password|reset\s+kata\s+sandi|forgot\s+password|password\s+reset|token\s+reset|tidak\s+bisa\s+login|gagal\s+login|can'?t\s+log\s*in|cannot\s+log\s*in|kata\s+sandi)\b/i;
const ACTIVATION_RE =
  /\b(aktivasi|activat|verifikasi\s+akun|verify\s+account|belum\s+aktif|not\s+activated|email\s+aktivasi)\b/i;
const ENROLLMENT_RE =
  /\b(kode\s+kelas|enrollment\s+code|daftar\s+kelas|gabung\s+kelas|join\s+course|self[- ]?enroll|masuk\s+kelas|pindah\s+kelas)\b/i;
const HOWTO_RE =
  /\b(cara\s+|how\s+to|bagaimana\s+|dimana\s+|where\s+do\s+i|panduan|guide)\b/i;

function hasUserRepliedAfterStaff(messages: readonly TicketCopilotMessageInput[]): boolean {
  let seenStaff = false;
  for (const m of messages) {
    const isStaff = m.senderRole === 'admin' || m.senderRole === 'lecturer';
    if (isStaff) {
      seenStaff = true;
    } else if (seenStaff) {
      return true;
    }
  }
  return false;
}

export function classifyTicketDeterministic(
  input: TicketCopilotClassifyInput
): TicketCopilotProposalDTO {
  const isId = input.locale === 'id';
  const now = input.now ?? new Date();
  const userMessages = input.messages.filter(
    (m) => m.senderRole !== 'admin' && m.senderRole !== 'lecturer'
  );
  const fullText = [input.subject, ...userMessages.map((m) => m.body)].join('\n').trim();
  const recipientName = input.linkedUser?.name?.split(/\s+/)[0] || (isId ? 'Kak' : 'there');

  // 1-bounce escalation rule: if staff already replied and user came back, escalate to human
  if (hasUserRepliedAfterStaff(input.messages)) {
    return {
      ticketRef: input.ticketRef,
      generatedAt: now.toISOString(),
      source: 'rules',
      tier: 'escalate',
      intent: 'other',
      confidence: 'high',
      summary: isId
        ? 'Pengguna membalas kembali setelah tanggapan staf sebelumnya — perlu tinjauan admin.'
        : 'User followed up after a previous staff response — requires admin review.',
      proposedAction: {
        kind: 'escalate_manual',
        label: isId ? 'Tangani secara manual' : 'Handle manually',
        canExecuteDirectly: false,
        blockedReason: isId
          ? 'Aturan eskalasi 1-balasan aktif agar pengguna tidak terjebak di balasan otomatis.'
          : '1-bounce escalation rule triggered so the user is not stuck in an automated loop.',
      },
      escalationReason: isId
        ? 'Pengguna menindaklanjuti balasan sebelumnya.'
        : 'User replied again after a previous response.',
      draftReply: isId
        ? `Halo ${recipientName}, terima kasih atas tindak lanjutnya. Tim admin sedang meninjau detail kendala Anda dan akan segera membantu.`
        : `Hi ${recipientName}, thank you for following up. An administrator is reviewing your case directly and will get back to you shortly.`,
    };
  }

  // Hard escalations (checked BEFORE routine intents so mixed requests escalate safely)
  if (EMAIL_CHANGE_RE.test(fullText)) {
    return {
      ticketRef: input.ticketRef,
      generatedAt: now.toISOString(),
      source: 'rules',
      tier: 'escalate',
      intent: 'email_change',
      confidence: 'high',
      summary: isId
        ? 'Permintaan perubahan alamat email akun — wajib verifikasi identitas oleh admin.'
        : 'Account email change request — requires manual identity verification by an admin.',
      proposedAction: {
        kind: 'escalate_manual',
        label: isId ? 'Verifikasi & ubah email di User 360' : 'Verify & update email in User 360',
        canExecuteDirectly: false,
        blockedReason: isId
          ? 'Perubahan email termasuk tindakan keamanan tinggi dan tidak boleh dijalankan otomatis oleh AI.'
          : 'Email changes are high-security actions and cannot be executed automatically by AI.',
      },
      escalationReason: isId
        ? 'Permintaan perubahan email memerlukan verifikasi identitas manual.'
        : 'Email address changes require manual identity verification.',
      draftReply: isId
        ? `Halo ${recipientName}, untuk perubahan alamat email akun, mohon konfirmasikan NIM/NIP serta nama lengkap Anda agar admin dapat memverifikasi dan memproses perubahan dengan aman.`
        : `Hi ${recipientName}, to update your account email address, please confirm your full name and student/staff ID so an administrator can verify your identity and update it safely.`,
    };
  }

  if (SECURITY_RE.test(fullText)) {
    return {
      ticketRef: input.ticketRef,
      generatedAt: now.toISOString(),
      source: 'rules',
      tier: 'escalate',
      intent: 'account_security',
      confidence: 'high',
      summary: isId
        ? 'Permintaan sensitif terkait keamanan, status akun, atau hak akses.'
        : 'Sensitive request involving account security, status, or role permissions.',
      proposedAction: {
        kind: 'escalate_manual',
        label: isId ? 'Tinjau di User 360' : 'Review in User 360',
        canExecuteDirectly: false,
        blockedReason: isId
          ? 'Perubahan status akun atau hak akses memerlukan persetujuan admin langsung.'
          : 'Account status or permission changes require direct admin approval.',
      },
      escalationReason: isId
        ? 'Tindakan keamanan/hak akses wajib ditangani admin.'
        : 'Security or permission changes must be handled by an admin.',
      draftReply: isId
        ? `Halo ${recipientName}, permintaan Anda terkait keamanan/status akun telah diteruskan ke admin untuk pemeriksaan langsung.`
        : `Hi ${recipientName}, your account security/status request has been escalated to an administrator for direct review.`,
    };
  }

  if (GRADE_DISPUTE_RE.test(fullText)) {
    return {
      ticketRef: input.ticketRef,
      generatedAt: now.toISOString(),
      source: 'rules',
      tier: 'escalate',
      intent: 'grade_dispute',
      confidence: 'high',
      summary: isId
        ? 'Kendala terkait nilai, presensi, atau tenggat tugas — perlu koordinasi dosen/admin.'
        : 'Request involves grades, attendance, or submission deadlines — requires lecturer/admin review.',
      proposedAction: {
        kind: 'escalate_manual',
        label: isId ? 'Eskalasi ke admin / dosen' : 'Escalate to admin / lecturer',
        canExecuteDirectly: false,
        blockedReason: isId
          ? 'AI tidak boleh mengubah nilai, presensi, atau tenggat pengumpulan.'
          : 'AI cannot modify grades, attendance, or submission deadlines.',
      },
      escalationReason: isId
        ? 'Terkait nilai/presensi/tugas (kebijakan akademik).'
        : 'Involves academic grades, attendance, or deadlines.',
      draftReply: isId
        ? `Halo ${recipientName}, terima kasih telah menghubungi kami. Untuk hal terkait nilai, presensi, atau tenggat tugas, silakan hubungi dosen pengampu mata kuliah terkait atau tunggu tindak lanjut dari tim admin.`
        : `Hi ${recipientName}, thank you for reaching out. For matters involving grades, attendance, or assignment deadlines, please coordinate with your course lecturer while our admin team reviews your ticket.`,
    };
  }

  if ((input.linkedErrorsCount ?? 0) > 0 || BUG_RE.test(fullText)) {
    return {
      ticketRef: input.ticketRef,
      generatedAt: now.toISOString(),
      source: 'rules',
      tier: 'escalate',
      intent: 'bug_report',
      confidence: (input.linkedErrorsCount ?? 0) > 0 ? 'high' : 'medium',
      summary: isId
        ? 'Laporan galat teknis atau bug aplikasi — perlu pemeriksaan log galat oleh admin.'
        : 'Technical error or bug report — requires admin inspection of error logs.',
      proposedAction: {
        kind: 'escalate_manual',
        label: isId ? 'Periksa log galat' : 'Inspect error logs',
        canExecuteDirectly: false,
        blockedReason: isId
          ? 'Kendala teknis perlu diselidiki secara manual di halaman Galat.'
          : 'Technical errors require manual investigation in the Errors log.',
      },
      escalationReason: isId
        ? 'Terdapat indikasi bug/galat sistem.'
        : 'Indicates a system bug or runtime error.',
      draftReply: isId
        ? `Halo ${recipientName}, terima kasih telah melaporkan kendala ini. Tim kami sedang memeriksa log teknis untuk menelusuri penyebabnya dan akan segera memberi kabar.`
        : `Hi ${recipientName}, thank you for reporting this issue. Our team is checking the error logs to investigate the cause and will update you shortly.`,
    };
  }

  // Routine Tier: Password reset token to verified registered email ONLY
  if (PASSWORD_RESET_RE.test(fullText)) {
    const verifiedEmail = input.verifiedDeliveryEmail?.trim() || null;
    if (verifiedEmail) {
      const masked = maskEmailAddress(verifiedEmail);
      return {
        ticketRef: input.ticketRef,
        generatedAt: now.toISOString(),
        source: 'rules',
        tier: 'routine',
        intent: 'password_reset',
        confidence: 'high',
        summary: isId
          ? `Permintaan reset kata sandi rutin. Akun terverifikasi ditemukan (${masked}).`
          : `Routine password reset request. Verified account email found (${masked}).`,
        proposedAction: {
          kind: 'send_password_reset_token',
          label: isId
            ? `Kirim tautan reset kata sandi ke ${masked}`
            : `Send password reset link to ${masked}`,
          canExecuteDirectly: true,
          maskedTargetEmail: masked,
        },
        escalationReason: null,
        draftReply: isId
          ? `Halo ${recipientName}, kami telah mengirimkan tautan reset kata sandi baru (berlaku 30 menit) ke email terdaftar Anda (${masked}). Silakan periksa kotak masuk atau folder spam Anda, lalu buat kata sandi baru melalui tautan tersebut.`
          : `Hi ${recipientName}, we've sent a new 30-minute password reset link to your registered email (${masked}). Please check your inbox (and spam folder) to set a new password.`,
      };
    }

    return {
      ticketRef: input.ticketRef,
      generatedAt: now.toISOString(),
      source: 'rules',
      tier: 'escalate',
      intent: 'password_reset',
      confidence: 'high',
      summary: isId
        ? 'Permintaan reset kata sandi, tetapi belum ada akun/email terverifikasi yang tertaut.'
        : 'Password reset requested, but no verified user account is linked to this ticket yet.',
      proposedAction: {
        kind: 'escalate_manual',
        label: isId ? 'Tautkan pengguna terlebih dahulu' : 'Link user account first',
        canExecuteDirectly: false,
        blockedReason: isId
          ? 'Tautkan tiket ke akun pengguna terverifikasi sebelum mengirim tautan reset kata sandi.'
          : 'Link this ticket to a verified user account before issuing a password reset token.',
      },
      escalationReason: isId
        ? 'Identitas akun belum tertaut/terverifikasi.'
        : 'User account is not yet linked or verified.',
      draftReply: isId
        ? `Halo ${recipientName}, untuk membantu reset kata sandi, mohon informasikan nama lengkap, NIM/NIP, dan alamat email kampus yang terdaftar di akun Anda.`
        : `Hi ${recipientName}, to help with your password reset, please share your full name, student/staff ID, and the email address registered on your account.`,
    };
  }

  // Routine Tier: Activation / Enrollment / How-to guidance
  if (ACTIVATION_RE.test(fullText) || ENROLLMENT_RE.test(fullText) || HOWTO_RE.test(fullText)) {
    const intent: TicketCopilotIntent = ACTIVATION_RE.test(fullText)
      ? 'activation_help'
      : ENROLLMENT_RE.test(fullText)
        ? 'enrollment_help'
        : 'general_howto';

    const draftReply =
      intent === 'enrollment_help'
        ? isId
          ? `Halo ${recipientName}, Anda dapat bergabung ke mata kuliah melalui menu Mata Kuliah lalu klik "Gabung Kelas" menggunakan kode pendaftaran yang diberikan dosen pengampu. Jika kelas sudah dipilih namun masih terkendala, silakan balas pesan ini dengan kode mata kuliahnya.`
          : `Hi ${recipientName}, you can join a course from the Courses page by clicking "Join Course" and entering the enrollment code provided by your lecturer. If you still run into trouble, reply here with the course code.`
        : intent === 'activation_help'
          ? isId
            ? `Halo ${recipientName}, silakan buka tautan aktivasi yang dikirim ke email kampus terdaftar Anda (cek juga folder spam/promosi). Jika tautan sudah kedaluwarsa, Anda dapat menggunakan menu "Lupa kata sandi" di halaman login untuk menerima tautan baru.`
            : `Hi ${recipientName}, please open the activation link sent to your registered email (check spam/promotions as well). If the link expired, you can use "Forgot password" on the login page to request a fresh link.`
          : isId
            ? `Halo ${recipientName}, terima kasih atas pertanyaannya. Silakan buka halaman mata kuliah terkait di menu Mata Kuliah untuk mengakses materi, tugas, dan jadwal kelas. Beri tahu kami jika ada langkah tertentu yang masih belum jelas.`
            : `Hi ${recipientName}, thanks for reaching out. You can access materials, assignments, and schedules directly from the Courses page. Let us know if any specific step is still unclear.`;

    return {
      ticketRef: input.ticketRef,
      generatedAt: now.toISOString(),
      source: 'rules',
      tier: 'routine',
      intent,
      confidence: 'medium',
      summary: isId
        ? 'Pertanyaan panduan rutin — AI menyiapkan balasan mandiri.'
        : 'Routine self-service guidance question — AI drafted a direct reply.',
      proposedAction: {
        kind: 'reply_and_wait',
        label: isId
          ? 'Kirim balasan & ubah status ke Menunggu Pengguna'
          : 'Send reply & mark Waiting on User',
        canExecuteDirectly: true,
      },
      escalationReason: null,
      draftReply,
    };
  }

  return {
    ticketRef: input.ticketRef,
    generatedAt: now.toISOString(),
    source: 'rules',
    tier: 'escalate',
    intent: 'other',
    confidence: 'low',
    summary: isId
      ? 'Topik tiket belum cocok dengan kategori rutin — disarankan ditinjau admin.'
      : 'Ticket does not match a standard routine category — recommended for admin review.',
    proposedAction: {
      kind: 'escalate_manual',
      label: isId ? 'Tinjau secara manual' : 'Review manually',
      canExecuteDirectly: false,
      blockedReason: isId
        ? 'Kategori permintaan belum cukup jelas untuk ditangani otomatis.'
        : 'Request intent is ambiguous and should be reviewed by an admin.',
    },
    escalationReason: isId
      ? 'Di luar kategori rutin otomatis.'
      : 'Outside automated routine categories.',
    draftReply: isId
      ? `Halo ${recipientName}, terima kasih telah menghubungi dukungan LarasLernen. Admin kami sedang meninjau pesan Anda dan akan segera membalas.`
      : `Hi ${recipientName}, thank you for contacting LarasLernen support. An administrator is reviewing your message and will respond shortly.`,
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

/**
 * Merges AI-refined summary and reply draft onto the deterministic classification
 * while strictly enforcing hard security invariants:
 * - AI can NEVER downgrade an 'escalate' ticket to 'routine'.
 * - AI can NEVER enable 'send_password_reset_token' unless deterministic DB verification allowed it.
 */
export function mergeAiTicketCopilotResponse(
  rawText: string,
  fallback: TicketCopilotProposalDTO,
  meta: { modelUsed: string; providerName: string }
): TicketCopilotProposalDTO {
  const parsed = extractJsonObject(rawText);
  if (!parsed) return fallback;

  const summary =
    typeof parsed.summary === 'string' && parsed.summary.trim().length > 0
      ? parsed.summary.trim().slice(0, 260)
      : fallback.summary;

  const draftReply =
    typeof parsed.draftReply === 'string' && parsed.draftReply.trim().length > 0
      ? parsed.draftReply.trim().slice(0, 2000)
      : fallback.draftReply;

  // AI may escalate a routine ticket if it detects nuance, but may NEVER bypass an escalation.
  const aiRequestedEscalate = parsed.tier === 'escalate';
  if (aiRequestedEscalate && fallback.tier === 'routine') {
    const escalationReason =
      typeof parsed.escalationReason === 'string' && parsed.escalationReason.trim()
        ? parsed.escalationReason.trim().slice(0, 180)
        : fallback.escalationReason ?? 'Flagged by AI for manual admin review.';
    return {
      ...fallback,
      source: 'ai',
      modelUsed: meta.modelUsed,
      providerName: meta.providerName,
      tier: 'escalate',
      summary,
      draftReply,
      escalationReason,
      proposedAction: {
        kind: 'escalate_manual',
        label: 'Escalate to admin',
        canExecuteDirectly: false,
        blockedReason: escalationReason,
      },
    };
  }

  return {
    ...fallback,
    source: 'ai',
    modelUsed: meta.modelUsed,
    providerName: meta.providerName,
    summary,
    draftReply,
  };
}
