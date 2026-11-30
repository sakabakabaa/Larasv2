export type GuestSupportTopicId =
  | 'forgot_password'
  | 'login_issue'
  | 'course_access'
  | 'other';

export type GuestSupportTopicKeyPrefix =
  | 'auth.support.topic.forgotPassword'
  | 'auth.support.topic.loginIssue'
  | 'auth.support.topic.courseAccess'
  | 'auth.support.topic.other';

export interface GuestSupportTopicDef {
  id: GuestSupportTopicId;
  category: 'akun' | 'masalah_teknis' | 'lainnya';
  labelKey: `${GuestSupportTopicKeyPrefix}.label`;
  descKey: `${GuestSupportTopicKeyPrefix}.desc`;
  subjectEn: string;
  subjectId: string;
  starterPromptKey: `${GuestSupportTopicKeyPrefix}.starter`;
}

export const GUEST_SUPPORT_TOPICS: readonly GuestSupportTopicDef[] = [
  {
    id: 'forgot_password',
    category: 'akun',
    labelKey: 'auth.support.topic.forgotPassword.label',
    descKey: 'auth.support.topic.forgotPassword.desc',
    subjectEn: 'Forgot password or locked account',
    subjectId: 'Lupa kata sandi atau akun terkunci',
    starterPromptKey: 'auth.support.topic.forgotPassword.starter',
  },
  {
    id: 'login_issue',
    category: 'akun',
    labelKey: 'auth.support.topic.loginIssue.label',
    descKey: 'auth.support.topic.loginIssue.desc',
    subjectEn: 'Cannot sign in or login error',
    subjectId: 'Tidak bisa masuk atau kendala login',
    starterPromptKey: 'auth.support.topic.loginIssue.starter',
  },
  {
    id: 'course_access',
    category: 'masalah_teknis',
    labelKey: 'auth.support.topic.courseAccess.label',
    descKey: 'auth.support.topic.courseAccess.desc',
    subjectEn: 'Class or course access issue',
    subjectId: 'Kendala akses kelas atau mata kuliah',
    starterPromptKey: 'auth.support.topic.courseAccess.starter',
  },
  {
    id: 'other',
    category: 'lainnya',
    labelKey: 'auth.support.topic.other.label',
    descKey: 'auth.support.topic.other.desc',
    subjectEn: 'Other account issue',
    subjectId: 'Kendala akun lainnya',
    starterPromptKey: 'auth.support.topic.other.starter',
  },
] as const;

export const GUEST_NAME_VERIFY_MAX_ATTEMPTS = 5;

/**
 * Normalizes a student's full name for verification:
 * trims leading/trailing whitespace, collapses internal whitespace runs to a single space,
 * and lowercases using Unicode case folding.
 */
export function normalizeGuestFullName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Masks every word in a student's full name so only the first character of each word
 * is shown and all remaining characters are replaced with asterisks (e.g. "Alya Putri" -> "A*** P****").
 */
export function maskStudentName(fullName: string): string {
  const words = fullName.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '****';
  return words
    .map((word) => {
      const chars = [...word];
      if (chars.length <= 1) {
        return `${chars[0]}*`;
      }
      return `${chars[0]}${'*'.repeat(chars.length - 1)}`;
    })
    .join(' ');
}
