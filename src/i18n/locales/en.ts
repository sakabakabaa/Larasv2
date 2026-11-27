/**
 * Master English (en) translation catalog.
 *
 * Flat dotted keys grouped by feature area (`area.subarea.name`).
 * TypeScript derives `TranslationKey` from this object; every other locale
 * catalog must implement `Record<TranslationKey, string>` with identical keys
 * and `{placeholder}` sets.
 */
export const en = {
  // Common primitives
  'common.save': 'Save',
  'common.saving': 'Saving...',
  'common.cancel': 'Cancel',
  'common.close': 'Close',
  'common.confirm': 'Confirm',
  'common.continue': 'Yes, continue',
  'common.retry': 'Try again',
  'common.retrying': 'Retrying...',
  'common.loading': 'Loading...',
  'common.processing': 'Processing...',
  'common.backToHome': 'Back to Home',
  'common.selected': 'Selected',
  'common.emptyValue': '(Empty)',
  'common.you': 'You',

  // Language switcher & settings
  'language.switcher.label': 'Interface language',
  'language.switcher.title': 'Change interface language',
  'language.settings.title': 'Interface language',
  'language.settings.description':
    'Choose the language for menus, buttons, and labels on this device. This is separate from your preferred instruction language.',

  // Theme toggle
  'theme.switchToLight': 'Switch to light mode',
  'theme.switchToDark': 'Switch to dark mode',
  'theme.lightMode': 'Light Mode',
  'theme.darkMode': 'Dark Mode',
  'theme.lightShort': 'Light',
  'theme.darkShort': 'Dark',

  // Toast
  'toast.dismiss': 'Dismiss notification',
  'toast.saved': 'Saved',

  // Shared state components (src/components/states/)
  'states.loading.default': 'Loading content...',

  'states.forbidden.title': 'Access denied',
  'states.forbidden.description':
    'This page or feature is only available to roles with permission. Go back to the previous page or open Home.',

  'states.notFound.title': 'Page or data not found',
  'states.notFound.description':
    'The content you opened may have been deleted, moved, or its link may have expired.',

  'states.offline.title': 'Connection lost',
  'states.offline.waitingBadge': '{count} pending',
  'states.offline.summaryEmpty':
    'You are offline. Work you have typed stays saved on this device.',
  'states.offline.summaryQueued_one':
    'You are offline. {count} change is saved on this device and waiting to sync.',
  'states.offline.summaryQueued_other':
    'You are offline. {count} changes are saved on this device and waiting to sync.',
  'states.offline.retrying': 'Resending...',
  'states.offline.retryNow': 'Try sending now',

  'states.sessionExpired.title': 'Your sign-in session has expired',
  'states.sessionExpired.withDraft':
    'Drafts and answers you have typed stay safely saved on this device. Sign in again to recover and send your changes.',
  'states.sessionExpired.withoutDraft':
    'Sign in again to continue your activity without losing this page.',
  'states.sessionExpired.draftSavedLocal': 'Draft saved locally',
  'states.sessionExpired.reauthenticating': 'Opening sign-in page...',
  'states.sessionExpired.signInAgain': 'Sign in again',

  'states.conflict.title': 'Conflicting changes found',
  'states.conflict.description':
    'This item was updated in another session or device while you were editing. Choose which version to keep for each section.',
  'states.conflict.closeAria': 'Close conflict dialog',
  'states.conflict.autoMergeable_one':
    '{count} non-conflicting section will be merged automatically.',
  'states.conflict.autoMergeable_other':
    '{count} non-conflicting sections will be merged automatically.',
  'states.conflict.quickChoiceLabel': 'Quick choice for the rest:',
  'states.conflict.pickAllYours': 'Keep all your versions',
  'states.conflict.pickAllTheirs': 'Keep all latest versions',
  'states.conflict.noManualConflicts':
    'All changes can be merged automatically without manual conflicts.',
  'states.conflict.yourVersion': 'Your version',
  'states.conflict.serverVersion': 'Latest server version',
  'states.conflict.mergeAndSave': 'Merge and save',

  'states.retryAfter.moments': 'a moment',
  'states.retryAfter.seconds_one': '{count} second',
  'states.retryAfter.seconds_other': '{count} seconds',
  'states.retryAfter.minutes_one': '{count} minute',
  'states.retryAfter.minutes_other': '{count} minutes',

  'states.error.waitButton': 'Wait {duration}',
  'states.error.waitHint': 'You can try again in {duration}.',
  'states.error.offline.title': 'Internet connection lost',
  'states.error.offline.description':
    'Check your Wi-Fi or mobile network, then try again. Unsent changes remain safe.',
  'states.error.expired.title': 'Your session has expired',
  'states.error.expired.description':
    'Please sign in again to continue. Work you have typed remains saved on this device.',
  'states.error.forbidden.title': 'You do not have access to this page',
  'states.error.forbidden.description':
    'This feature or data can only be opened by an account with the appropriate role. Go back to Home or contact your lecturer.',
  'states.error.notFound.title': 'Data not found',
  'states.error.notFound.titleWithSubject': '{subject} not found',
  'states.error.notFound.description':
    'The content you are looking for may have been deleted, moved, or its link is no longer valid.',
  'states.error.rateLimited.title': 'Too many requests in a short time',
  'states.error.rateLimited.description':
    'Wait {duration} before trying again so the service stays responsive.',
  'states.error.conflict.title': 'Changes conflict with the latest version',
  'states.error.conflict.description':
    'This data was just updated from another device or tab. Compare both versions before saving.',
  'states.error.conflict.action': 'Review differences',
  'states.error.validation.title': 'Please check your entries',
  'states.error.validation.description':
    'Some fields are invalid or exceed the allowed length. Fix the highlighted entries and save again.',
  'states.error.validation.action': 'Fix entries',
  'states.error.server.title': 'Problem loading data',
  'states.error.server.titleWithSubject': 'Failed to load {subject}',
  'states.error.server.description':
    'The service is experiencing a temporary disruption. Wait a moment, then press the button below to try again.',

  'states.saveStatus.saving.label': 'Saving...',
  'states.saveStatus.saving.aria': 'Saving changes',
  'states.saveStatus.offline.label': 'Waiting for connection',
  'states.saveStatus.offline.labelWithCount': 'Waiting for connection ({count})',
  'states.saveStatus.offline.aria': 'Waiting for internet connection',
  'states.saveStatus.offline.ariaWithCount_one':
    'Waiting for internet connection, {count} change queued',
  'states.saveStatus.offline.ariaWithCount_other':
    'Waiting for internet connection, {count} changes queued',
  'states.saveStatus.unsaved.label': 'Unsaved',
  'states.saveStatus.unsaved.aria': 'Unsaved changes',
  'states.saveStatus.error.label': 'Unsaved',
  'states.saveStatus.error.aria': 'Failed to save changes, try again',
  'states.saveStatus.saved.label': 'Saved',
  'states.saveStatus.saved.aria': 'All changes saved',

  // Auth & LoginPage
  'auth.role.lecturer': 'Lecturer',
  'auth.role.student': 'Student',

  'auth.demo.firstLogin': 'First Login',
  'auth.demo.mustChangePassword': 'Password Change Required Account',
  'auth.demo.toggle': 'Demo accounts',
  'auth.demo.selected': 'Selected',
  'auth.demo.fill': 'Fill',

  'auth.backToSignIn': 'Back to sign in',

  'auth.bootstrap.title': 'Set Up LARAS Workspace',
  'auth.bootstrap.subtitle':
    'Create an initial password to activate Lecturer and Student accounts.',
  'auth.bootstrap.initialRoleLabel': 'First sign in as',
  'auth.bootstrap.initialRoleAria': 'Initial role',
  'auth.bootstrap.passwordLabel': 'Workspace password (min. 8 characters)',
  'auth.bootstrap.passwordPlaceholder': 'Minimum 8 characters',
  'auth.bootstrap.submit': 'Save & Sign In',
  'auth.bootstrap.submitting': 'Setting up…',
  'auth.bootstrap.hint':
    'This password is encrypted on the server and activates {email} as well as NIM {nim}.',
  'auth.bootstrap.errorFallback': 'Initial setup failed. Please try again.',

  'auth.login.title': 'Sign in to LARAS',
  'auth.login.subtitle': 'Use your campus email or NIM.',
  'auth.login.identifierLabel': 'Email or NIM',
  'auth.login.identifierPlaceholder': 'name@laraslernen.com or 230610042',
  'auth.login.passwordLabel': 'Password',
  'auth.login.passwordPlaceholder': 'Enter your password',
  'auth.login.showPassword': 'Show password',
  'auth.login.hidePassword': 'Hide password',
  'auth.login.submit': 'Sign In',
  'auth.login.submitting': 'Signing in…',
  'auth.login.forgotLink': 'Forgot password?',
  'auth.login.haveTokenLink': 'Have a reset token?',
  'auth.login.errorFallback': 'Sign in failed. Check your email/NIM and password.',

  'auth.forgot.title': 'Forgot Password',
  'auth.forgot.subtitle': 'Enter your verified campus or recovery email.',
  'auth.forgot.emailLabel': 'Verified email address',
  'auth.forgot.emailPlaceholder': 'name@laraslernen.com',
  'auth.forgot.submit': 'Send Reset Link',
  'auth.forgot.submitting': 'Sending…',
  'auth.forgot.errorFallback': 'Unable to send reset link right now.',

  'auth.reset.title': 'Reset Password',
  'auth.reset.subtitle': 'Enter your 30-minute reset token and new password.',
  'auth.reset.tokenLabel': 'Reset token (valid for 30 minutes)',
  'auth.reset.tokenPlaceholder': 'Paste reset token here',
  'auth.reset.newPasswordLabel': 'New password (min. 8 characters)',
  'auth.reset.submit': 'Update Password',
  'auth.reset.submitting': 'Updating…',
  'auth.reset.successToast':
    'Password updated successfully. Please sign in with your new password.',
  'auth.reset.errorFallback': 'Failed to update password. Please check your token.',

  'auth.footer.crossTabSession': 'Active session across tabs',

  'auth.support.promptBubble': 'Trouble signing in? Contact help.',
  'auth.support.dismissPromptAria': 'Dismiss help message',
  'auth.support.openAria': 'Open help',
  'auth.support.openUnreadAria_one': 'Open help ({count} unread)',
  'auth.support.openUnreadAria_other': 'Open help ({count} unread)',
  'auth.support.dialogAria': 'LARAS Guest Support',
  'auth.support.title': 'Help',
  'auth.support.subtitle': 'Contact support without signing in',
  'auth.support.closeAria': 'Close Help chat',
  'auth.support.nimAria': 'Student ID Number (NIM)',
  'auth.support.nimPlaceholder': 'Enter your NIM (e.g. 230610042)',
  'auth.support.nimLockedAria': 'NIM locked for this session',
  'auth.support.unreadReplies_one': '{count} new reply from support',
  'auth.support.unreadReplies_other': '{count} new replies from support',
  'auth.support.emptyTitleReady': 'Help conversation ready',
  'auth.support.emptyTitleStart': 'Start a help conversation',
  'auth.support.emptyDescReady':
    'Replies from the support team will appear here automatically.',
  'auth.support.emptyDescStart':
    'Enter your NIM and describe your issue. If your account is registered, support can reply directly here.',
  'auth.support.staffBadge': 'Support',
  'auth.support.messageReceivedNotice':
    'Message received. Staff will reply here if the account is registered.',
  'auth.support.pollContext': 'checking support replies',
  'auth.support.messageContext': 'support message',
  'auth.support.pollRetrying':
    'Connection disrupted (attempt #{attempt}). Checking again in {duration}.',
  'auth.support.pollReconnecting': 'Attempting to reconnect (attempt #{attempt})…',
  'auth.support.rateLimitHint':
    'Sending limit reached. Wait {duration} before sending again. Your message stays safe.',
  'auth.support.composerResolvedPlaceholder': 'Conversation resolved',
  'auth.support.composerPlaceholder': 'Write a help message…',
  'auth.support.sendAria': 'Send help message',

  // Batch 1: navigation, user menu, command palette, header, breadcrumbs
  'auth.role.admin': 'Administrator',

  'nav.item.beranda': 'Home',
  'nav.item.kelas': 'Courses',
  'nav.item.jadwal': 'Schedule',
  'nav.item.tugas': 'Assignments',
  'nav.item.berkas': 'Files',
  'nav.item.latihan': 'Practice',
  'nav.item.asisten': 'Assistant',
  'nav.item.analitik': 'Analytics',
  'nav.item.riset': 'Research',
  'nav.item.dukungan': 'Support',
  'nav.item.pengguna': 'Users',
  'nav.item.aiProviders': 'AI & Providers',
  'nav.item.audit': 'Audit',
  'nav.item.galat': 'Errors',
  'nav.item.settings': 'Settings',
  'nav.item.perluDinilai': 'Needs grading',
  'nav.lecturer.teaching': 'Teaching',
  'nav.lecturer.sources': 'Sources',
  'nav.lecturer.insights': 'Insights',
  'nav.student.learning': 'Learning',
  'nav.admin.operations': 'Operations',
  'nav.admin.system': 'System',
  'nav.courseTab.ringkasan': 'Overview',
  'nav.courseTab.jadwal': 'Schedule',
  'nav.courseTab.mahasiswa': 'Students',
  'nav.courseTab.berkas': 'Files',
  'nav.courseTab.nilai': 'Grades',
  'nav.courseTab.audit': 'Activity log',
  'nav.userMenu.label': 'User menu',
  'nav.userMenu.settings': 'Settings',
  'nav.userMenu.settingsDescription': 'Profile, language, and account security',
  'nav.userMenu.audit': 'Global audit log',
  'nav.userMenu.auditDescription': 'History of all platform activity',
  'nav.userMenu.help': 'Help',
  'nav.userMenu.helpDescription': 'Quick guide and issue reports',
  'nav.userMenu.signOut': 'Sign out',
  'nav.sidebar.main': 'Main navigation',
  'nav.sidebar.open': 'Open navigation sidebar',
  'nav.sidebar.openShortcut': 'Open navigation sidebar (⌘\\)',
  'nav.sidebar.collapse': 'Collapse navigation sidebar',
  'nav.sidebar.collapseShortcut': 'Collapse navigation sidebar (⌘\\)',
  'nav.sidebar.brandHome': 'LARAS Academic Workspace home',
  'nav.sidebar.closeMenu': 'Close navigation menu',
  'nav.mobile.label': 'Mobile navigation',
  'nav.mobile.openMenu': 'Open navigation menu',
  'nav.header.homeLaras': 'LARAS home',
  'nav.header.searchAdmin': 'Search admin pages',
  'nav.header.searchCourses': 'Search courses, materials, or students',
  'nav.header.searchHintAdmin': 'Search support, users, audit...',
  'nav.header.searchHint': 'Search courses, assignments, materials...',
  'nav.header.openChat': 'Open chat',
  'nav.header.openChatUnread': 'Open chat ({count} unread)',

  'breadcrumb.aria': 'Breadcrumb',
  'breadcrumb.calendar': 'Calendar',
  'breadcrumb.userProfile': '360° profile',
  'breadcrumb.errorDetail': 'Error details',
  'breadcrumb.insightsResearch': 'Insights · Research',
  'breadcrumb.liveClass': 'Live class',
  'breadcrumb.lesson': 'Lesson',
  'breadcrumb.visualBuilder': 'Visual Builder',
  'breadcrumb.settingsProfile': 'Profile & language',
  'breadcrumb.settingsSecurity': 'Password & security',
  'breadcrumb.settingsSessions': 'Active sessions',

  'palette.placeholder': 'Jump to a course, live class, assignment, lesson, or NIM...',
  'palette.placeholderAdmin': 'Search admin pages: Support, Users, AI, Audit...',
  'palette.empty': 'No matching results.',
  'palette.kind.navigation': 'Navigation',
  'palette.kind.course': 'Course',
  'palette.kind.liveClass': 'Live class',
  'palette.kind.assignment': 'Assignment',
  'palette.kind.lesson': 'Lesson',
  'palette.kind.student': 'Student',
  'palette.item.calendar': 'Schedule calendar',
  'palette.item.assistant': 'AI Assistant',
  'palette.item.insights': 'Insights (Analytics & Research)',
  'palette.item.gradeSummary': 'Grade summary',
  'palette.meta.adminHome': 'Admin operations overview',
  'palette.meta.support': 'Support ticket inbox and guest resets',
  'palette.meta.users': 'NIM roster activation and account directory',
  'palette.meta.aiProviders': 'Provider, model, and AI routing settings',
  'palette.meta.audit': 'Platform-wide audit log',
  'palette.meta.errors': 'Server, client, and AI error monitoring',
  'palette.meta.settings': 'Profile, language, and account security',
  'palette.meta.homeToday': 'Summary for today and assignments',
  'palette.meta.courses': 'Course list',
  'palette.meta.calendarAll': 'Combined schedule for all courses',
  'palette.meta.assignmentsAll': 'Assignments across all courses',
  'palette.meta.needsGrading': 'Lecturer grading queue',
  'palette.meta.files': 'Material library and documents',
  'palette.meta.assistant': 'Open the assistant panel for RPS and assignment drafts',
  'palette.meta.insights': 'Learning outcome analytics and research exports',
  'palette.meta.practice': 'Student self-practice',
  'palette.meta.gradeSummary': 'Assignment grades across all courses',
  'palette.meta.assignment': '{category} · Due {dueDate} · {points} pts',
  'palette.meta.lesson': 'Week {week} · {topic}',
  'palette.meta.student': '{major} · Lang: {language}',

  'app.loading': 'Loading LARAS...',
  'app.focus.started': 'Study timer started',
  'app.focus.paused': 'Focus session paused at {time}',
  'app.reauth.title': 'Sign back in without losing your draft',
  'app.reauth.description': 'Work you have typed stays saved on this device.',
  'app.reauth.missingFields': 'Enter your email or NIM and password.',
  'app.reauth.failed': 'Sign-in failed. Check your account and password, then try again.',
  'app.reauth.restored': 'Session restored. Your draft is ready to send.',
  'app.reauth.submit': 'Sign in and restore',
  'app.reauth.submitting': 'Verifying...',

  'impersonation.bar.aria': 'Account impersonation session bar',
  'impersonation.bar.prefix': 'You are impersonating',
  'impersonation.bar.upgrade': 'Switch to full control',
  'impersonation.bar.exit': 'Exit',
  'impersonation.bar.exiting': 'Exiting…',
  'impersonation.mode.full': 'Full control',
  'impersonation.mode.view': 'View mode',
  'impersonation.countdown': 'Time left {time}',
  'impersonation.announce.start': 'You are impersonating {name} ({role}) in {mode}.',
  'impersonation.announce.oneMinute': 'One minute of impersonation time left.',
  'impersonation.announce.tenSeconds': 'Ten seconds of impersonation time left.',
  'impersonation.change.email': 'Login email change',
  'impersonation.change.password': 'Password reset',
  'impersonation.change.deactivate': 'Account deactivation',
  'impersonation.change.recoveryReset': 'Recovery email reset',
  'impersonation.change.recoveryEmail': 'Recovery email change',
  'impersonation.change.default': 'Account credential change',
  'impersonation.access.fullStarted': 'Impersonating in full control mode',
  'impersonation.access.upgraded': 'Upgraded impersonation to full control',
  'impersonation.access.viewStarted': 'Impersonating in view mode',
  'impersonation.access.stopped': 'Ended impersonation session',
  'impersonation.access.generic': 'Account impersonation access',
  'impersonation.access.reactivated': 'Account reactivation',
  'impersonation.error.fallback': 'The request could not be processed.',
  'impersonation.error.passwordRequired': 'Administrator password is required.',
  'impersonation.error.invalidPassword': 'Administrator password does not match.',
  'impersonation.error.stepUpRateLimited': 'Too many password verification attempts. Try again later.',
  'impersonation.error.stepUpRequired': 'Administrator password must be verified again for this action.',
  'impersonation.error.cannotImpersonateSelf': 'You cannot impersonate your own account.',
  'impersonation.error.cannotImpersonateAdmin': 'Other administrator accounts cannot be impersonated.',
  'impersonation.error.targetDeactivated': 'The target account is deactivated. Confirm first to continue.',
  'impersonation.error.alreadyActive': 'An impersonation session is already active. Exit it before switching targets.',
  'impersonation.error.rateLimited': 'Too many impersonation requests. Try again in a moment.',
  'impersonation.error.disabled': 'Impersonation is disabled by the server configuration.',
  'impersonation.error.ended': 'The impersonation session has ended.',
  'impersonation.error.readOnly': 'View mode: changes are not allowed.',
  'impersonation.error.notActive': 'No impersonation session is active.',
  'impersonation.error.invalidReason': 'The reason must be 5 to 500 characters.',
  'impersonation.error.targetNotFound': 'The target user account was not found.',
  'impersonation.error.emailTaken': 'That email address is already used by another account.',
  'impersonation.error.emailUnchanged': 'The new email is the same as the current email.',
  'impersonation.error.invalidEmail': 'The email address format is not valid.',
  'impersonation.error.invalidRevertToken': 'The recovery link is invalid or incomplete.',
  'impersonation.error.revertTokenInvalid': 'The recovery link is not recognised.',
  'impersonation.error.revertTokenUsed': 'This recovery link has already been used.',
  'impersonation.error.revertTokenExpired': 'This recovery link has expired (valid for 24 hours).',
  'impersonation.error.revertEmailConflict': 'The previous email is now used by another account, so it cannot be restored automatically. Contact an administrator.',
  'impersonation.error.revertRateLimited': 'Too many recovery attempts. Wait a moment.',
  'impersonation.error.adminRateLimited': 'Too many account changes in a short time. Try again later.',
} as const;

export type PluralCategory = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';

export type TranslationKey = keyof typeof en;

export type PluralBaseKey = {
  [K in TranslationKey]: K extends `${infer Base}_${PluralCategory}` ? Base : never;
}[TranslationKey];

/** Keys accepted by `t()`: either an exact catalog key or a plural base key. */
export type TKey = TranslationKey | PluralBaseKey;

export type Catalog = Readonly<Record<TranslationKey, string>>;

export default en;
