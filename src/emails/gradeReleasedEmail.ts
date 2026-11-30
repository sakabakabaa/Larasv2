import type { GradeNotificationKind } from '../shared/notifications.ts';

export type EmailLocale = 'id' | 'en';

/**
 * Privacy invariant: email templates NEVER receive or render score,
 * rubric results, feedback text, or attachments.
 */
export interface GradeReleasedEmailItem {
  kind: GradeNotificationKind;
  title: string;
  courseCode: string;
  courseTitle?: string;
  url: string;
  releasedAt: string;
  isUpdated?: boolean;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export interface SingleGradeReleasedEmailInput {
  locale: EmailLocale;
  studentFirstName: string;
  item: GradeReleasedEmailItem;
  settingsUrl: string;
  appName?: string;
}

export interface BatchGradeReleasedEmailInput {
  locale: EmailLocale;
  studentFirstName: string;
  items: GradeReleasedEmailItem[];
  notificationsUrl: string;
  settingsUrl: string;
  appName?: string;
  maxListed?: number;
}

export interface ReleaseEmailEvent {
  studentId: string;
  item: GradeReleasedEmailItem;
}

export interface ReleaseEmailBatch {
  studentId: string;
  windowStartAt: string;
  windowEndAt: string;
  items: GradeReleasedEmailItem[];
}

export const DEFAULT_EMAIL_BATCH_WINDOW_MS = 10 * 60 * 1000;

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHref(url: string): string {
  const trimmed = (url ?? '').trim();
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/')
  ) {
    return escapeHtml(trimmed);
  }
  return '#';
}

function cleanFirstName(name: string, locale: EmailLocale): string {
  const first = (name ?? '').trim().split(/\s+/)[0] ?? '';
  if (first) return first;
  return locale === 'id' ? 'Mahasiswa' : 'Student';
}

function describeSingleRelease(
  item: GradeReleasedEmailItem,
  locale: EmailLocale
): { subject: string; headline: string; bodyLine: string; ctaLabel: string } {
  const updated = Boolean(item.isUpdated);
  if (locale === 'id') {
    if (item.kind === 'live_results_released') {
      return {
        subject: updated
          ? `Hasil diperbarui: ${item.title}`
          : `Hasil kelas tersedia: ${item.title}`,
        headline: updated ? 'Hasil kelas telah diperbarui' : 'Hasil kelas telah tersedia',
        bodyLine: updated
          ? `Dosen telah memperbarui hasil untuk "${item.title}" di ${item.courseCode}.`
          : `Dosen telah merilis hasil untuk "${item.title}" di ${item.courseCode}.`,
        ctaLabel: 'Buka nilai',
      };
    }
    if (item.kind === 'gradebook_published') {
      return {
        subject: updated
          ? `Rekap nilai diperbarui: ${item.courseCode}`
          : `Rekap nilai tersedia: ${item.courseCode}`,
        headline: updated ? 'Rekap nilai telah diperbarui' : 'Rekap nilai telah dirilis',
        bodyLine: updated
          ? `Dosen telah memperbarui rekap nilai untuk ${item.courseCode} (${item.title}).`
          : `Dosen telah merilis rekap nilai untuk ${item.courseCode} (${item.title}).`,
        ctaLabel: 'Buka nilai',
      };
    }
    return {
      subject: updated ? `Nilai diperbarui: ${item.title}` : `Nilai baru: ${item.title}`,
      headline: updated ? 'Nilai tugas telah diperbarui' : 'Nilai baru telah tersedia',
      bodyLine: updated
        ? `Dosen telah memperbarui nilai untuk "${item.title}" di ${item.courseCode}.`
        : `Dosen telah merilis nilai untuk "${item.title}" di ${item.courseCode}.`,
      ctaLabel: 'Buka nilai',
    };
  }

  if (item.kind === 'live_results_released') {
    return {
      subject: updated
        ? `Updated results: ${item.title}`
        : `Class results ready: ${item.title}`,
      headline: updated ? 'Class results have been updated' : 'Class results are ready',
      bodyLine: updated
        ? `Your lecturer updated the results for "${item.title}" in ${item.courseCode}.`
        : `Your lecturer released the results for "${item.title}" in ${item.courseCode}.`,
      ctaLabel: 'Open grade',
    };
  }
  if (item.kind === 'gradebook_published') {
    return {
      subject: updated
        ? `Updated gradebook: ${item.courseCode}`
        : `Gradebook published: ${item.courseCode}`,
      headline: updated ? 'Course grades have been updated' : 'Course grades are ready',
      bodyLine: updated
        ? `Your lecturer updated the published grades for ${item.courseCode} (${item.title}).`
        : `Your lecturer published the grades for ${item.courseCode} (${item.title}).`,
      ctaLabel: 'Open grade',
    };
  }
  return {
    subject: updated ? `Updated grade: ${item.title}` : `New grade: ${item.title}`,
    headline: updated ? 'An assignment grade was updated' : 'A new grade is ready',
    bodyLine: updated
      ? `Your lecturer updated the grade for "${item.title}" in ${item.courseCode}.`
      : `Your lecturer released the grade for "${item.title}" in ${item.courseCode}.`,
    ctaLabel: 'Open grade',
  };
}

function wrapEmailHtml(params: {
  lang: EmailLocale;
  appName: string;
  preheader: string;
  bodyInnerHtml: string;
  footerReason: string;
  footerManageLabel: string;
  settingsUrl: string;
}): string {
  const safeApp = escapeHtml(params.appName);
  const safePreheader = escapeHtml(params.preheader);
  const safeFooterReason = escapeHtml(params.footerReason);
  const safeFooterManage = escapeHtml(params.footerManageLabel);
  const safeSettingsHref = sanitizeHref(params.settingsUrl);

  return `<!doctype html>
<html lang="${params.lang}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="color-scheme" content="light dark" />
  <meta name="supported-color-schemes" content="light dark" />
  <title>${safeApp}</title>
  <style>
    :root { color-scheme: light dark; supported-color-schemes: light dark; }
    body { margin: 0; padding: 0; background-color: #f6f7f9; color: #18181b; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; }
    .card { background-color: #ffffff; border: 1px solid #e4e4e7; border-radius: 16px; }
    .muted { color: #52525b; }
    .subtle { color: #71717a; }
    .item-row { border-bottom: 1px solid #eceef2; }
    .cta { display: inline-block; background-color: #b3261e; color: #ffffff !important; text-decoration: none; font-weight: 600; font-size: 14px; line-height: 20px; padding: 11px 20px; border-radius: 10px; }
    .link { color: #b3261e; text-decoration: underline; }
    @media (prefers-color-scheme: dark) {
      body { background-color: #111215 !important; color: #f4f4f5 !important; }
      .card { background-color: #1a1c20 !important; border-color: #2e3138 !important; }
      .muted { color: #d4d4d8 !important; }
      .subtle { color: #a1a1aa !important; }
      .item-row { border-color: #2a2d34 !important; }
      .cta { background-color: #d9433a !important; color: #ffffff !important; }
      .link { color: #f28b82 !important; }
    }
  </style>
</head>
<body>
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${safePreheader}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" class="card" style="max-width:560px;padding:28px 28px 24px 28px;">
          <tr>
            <td style="padding-bottom:18px;font-size:15px;font-weight:700;letter-spacing:-0.01em;color:#b3261e;">
              ${safeApp}
            </td>
          </tr>
          ${params.bodyInnerHtml}
          <tr>
            <td style="padding-top:24px;border-top:1px solid #eceef2;font-size:12px;line-height:18px;" class="subtle">
              <p style="margin:0 0 6px 0;">${safeFooterReason}</p>
              <p style="margin:0;"><a href="${safeSettingsHref}" class="link">${safeFooterManage}</a></p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Pure renderer for a single grade-release notification email.
 * Never includes score, rubric, feedback text, or attachments.
 */
export function renderGradeReleasedEmail(
  input: SingleGradeReleasedEmailInput
): RenderedEmail {
  const appName = input.appName ?? 'Laras';
  const firstName = cleanFirstName(input.studentFirstName, input.locale);
  const copy = describeSingleRelease(input.item, input.locale);
  const greeting = input.locale === 'id' ? `Halo ${firstName},` : `Hi ${firstName},`;
  const privacyNote =
    input.locale === 'id'
      ? `Buka ${appName} untuk melihat detail nilai dan catatan dari dosen.`
      : `Open ${appName} to view your grade details and lecturer feedback.`;
  const footerReason =
    input.locale === 'id'
      ? `Anda menerima email ini karena pemberitahuan nilai melalui email aktif di akun ${appName} Anda.`
      : `You received this email because grade-release email notifications are enabled on your ${appName} account.`;
  const footerManageLabel =
    input.locale === 'id' ? 'Atur preferensi pemberitahuan' : 'Manage notification settings';

  const safeGreeting = escapeHtml(greeting);
  const safeBody = escapeHtml(copy.bodyLine);
  const safePrivacyNote = escapeHtml(privacyNote);
  const safeCta = escapeHtml(copy.ctaLabel);
  const safeHref = sanitizeHref(input.item.url);

  const bodyInnerHtml = `
          <tr>
            <td style="padding-bottom:12px;font-size:15px;line-height:22px;font-weight:600;">
              ${safeGreeting}
            </td>
          </tr>
          <tr>
            <td style="padding-bottom:10px;font-size:15px;line-height:23px;">
              ${safeBody}
            </td>
          </tr>
          <tr>
            <td style="padding-bottom:22px;font-size:13px;line-height:20px;" class="muted">
              ${safePrivacyNote}
            </td>
          </tr>
          <tr>
            <td style="padding-bottom:24px;">
              <a href="${safeHref}" class="cta">${safeCta}</a>
            </td>
          </tr>`;

  const html = wrapEmailHtml({
    lang: input.locale,
    appName,
    preheader: copy.bodyLine,
    bodyInnerHtml,
    footerReason,
    footerManageLabel,
    settingsUrl: input.settingsUrl,
  });

  const text = [
    `${appName}`,
    '',
    greeting,
    '',
    copy.bodyLine,
    privacyNote,
    '',
    `${copy.ctaLabel}: ${input.item.url}`,
    '',
    footerReason,
    `${footerManageLabel}: ${input.settingsUrl}`,
  ].join('\n');

  return {
    subject: copy.subject,
    html,
    text,
  };
}

/**
 * Groups release events per student into 10-minute batch windows so rapid grading
 * bursts produce one clean digest email instead of multiple emails.
 */
export function groupReleasesIntoEmailBatches(
  events: ReleaseEmailEvent[],
  windowMs: number = DEFAULT_EMAIL_BATCH_WINDOW_MS
): ReleaseEmailBatch[] {
  const byStudent = new Map<string, GradeReleasedEmailItem[]>();
  for (const ev of events) {
    const list = byStudent.get(ev.studentId) ?? [];
    list.push(ev.item);
    byStudent.set(ev.studentId, list);
  }

  const batches: ReleaseEmailBatch[] = [];
  const safeWindow = Math.max(1000, windowMs);

  for (const [studentId, items] of byStudent.entries()) {
    const sorted = [...items].sort(
      (a, b) => Date.parse(a.releasedAt) - Date.parse(b.releasedAt)
    );
    let current: ReleaseEmailBatch | null = null;
    let windowStartMs = 0;

    for (const item of sorted) {
      const ts = Date.parse(item.releasedAt);
      const validTs = Number.isFinite(ts) ? ts : 0;
      if (!current || validTs - windowStartMs > safeWindow) {
        current = {
          studentId,
          windowStartAt: item.releasedAt,
          windowEndAt: item.releasedAt,
          items: [item],
        };
        windowStartMs = validTs;
        batches.push(current);
      } else {
        current.items.push(item);
        current.windowEndAt = item.releasedAt;
      }
    }
  }

  return batches;
}

/**
 * Pure renderer for a batched (10-minute window) grade-release email.
 * Lists at most `maxListed` (default 5) items plus "dan N lainnya" / "and N more".
 * Never includes score, rubric, feedback text, or attachments.
 */
export function renderGradeReleasedBatchEmail(
  input: BatchGradeReleasedEmailInput
): RenderedEmail {
  if (input.items.length === 1) {
    return renderGradeReleasedEmail({
      locale: input.locale,
      studentFirstName: input.studentFirstName,
      item: input.items[0],
      settingsUrl: input.settingsUrl,
      appName: input.appName,
    });
  }

  const appName = input.appName ?? 'Laras';
  const firstName = cleanFirstName(input.studentFirstName, input.locale);
  const maxListed = Math.max(1, input.maxListed ?? 5);
  const total = input.items.length;
  const listed = input.items.slice(0, maxListed);
  const overflow = Math.max(0, total - listed.length);

  const subject =
    input.locale === 'id'
      ? `Nilai baru tersedia (${total} item)`
      : `New grades ready (${total} items)`;
  const greeting = input.locale === 'id' ? `Halo ${firstName},` : `Hi ${firstName},`;
  const intro =
    input.locale === 'id'
      ? `Dosen telah merilis ${total} penilaian baru di ${appName}:`
      : `Your lecturer released ${total} new graded items in ${appName}:`;
  const overflowLabel =
    overflow > 0
      ? input.locale === 'id'
        ? `dan ${overflow} lainnya`
        : `and ${overflow} more`
      : '';
  const ctaLabel =
    input.locale === 'id' ? 'Buka semua nilai' : 'Open notifications';
  const footerReason =
    input.locale === 'id'
      ? `Beberapa rilis nilai dalam 10 menit digabung menjadi satu email. Anda menerima email ini karena pemberitahuan email aktif di akun ${appName} Anda.`
      : `Releases within 10 minutes are grouped into one email. You received this email because grade-release email notifications are enabled on your ${appName} account.`;
  const footerManageLabel =
    input.locale === 'id' ? 'Atur preferensi pemberitahuan' : 'Manage notification settings';

  const rowsHtml = listed
    .map((item) => {
      const safeTitle = escapeHtml(item.title);
      const safeCode = escapeHtml(item.courseCode);
      const safeUrl = sanitizeHref(item.url);
      const updatedTag = item.isUpdated
        ? input.locale === 'id'
          ? ' (Diperbarui)'
          : ' (Updated)'
        : '';
      return `
          <tr>
            <td class="item-row" style="padding:10px 0;font-size:14px;line-height:20px;">
              <a href="${safeUrl}" class="link" style="font-weight:600;text-decoration:none;">${safeTitle}${escapeHtml(updatedTag)}</a>
              <div class="subtle" style="font-size:12px;margin-top:2px;">${safeCode}</div>
            </td>
          </tr>`;
    })
    .join('');

  const overflowHtml =
    overflow > 0
      ? `
          <tr>
            <td style="padding:10px 0 4px 0;font-size:13px;font-weight:600;" class="muted">
              ${escapeHtml(overflowLabel)}
            </td>
          </tr>`
      : '';

  const bodyInnerHtml = `
          <tr>
            <td style="padding-bottom:10px;font-size:15px;line-height:22px;font-weight:600;">
              ${escapeHtml(greeting)}
            </td>
          </tr>
          <tr>
            <td style="padding-bottom:12px;font-size:15px;line-height:22px;">
              ${escapeHtml(intro)}
            </td>
          </tr>
          <tr>
            <td style="padding-bottom:18px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                ${rowsHtml}
                ${overflowHtml}
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding-bottom:24px;">
              <a href="${sanitizeHref(input.notificationsUrl)}" class="cta">${escapeHtml(ctaLabel)}</a>
            </td>
          </tr>`;

  const html = wrapEmailHtml({
    lang: input.locale,
    appName,
    preheader: intro,
    bodyInnerHtml,
    footerReason,
    footerManageLabel,
    settingsUrl: input.settingsUrl,
  });

  const textLines = [
    appName,
    '',
    greeting,
    '',
    intro,
    '',
    ...listed.map((item) => {
      const updatedTag = item.isUpdated
        ? input.locale === 'id'
          ? ' (Diperbarui)'
          : ' (Updated)'
        : '';
      return `- ${item.title}${updatedTag} [${item.courseCode}] (${item.url})`;
    }),
  ];
  if (overflowLabel) {
    textLines.push(`- ${overflowLabel}`);
  }
  textLines.push(
    '',
    `${ctaLabel}: ${input.notificationsUrl}`,
    '',
    footerReason,
    `${footerManageLabel}: ${input.settingsUrl}`
  );

  return {
    subject,
    html,
    text: textLines.join('\n'),
  };
}
