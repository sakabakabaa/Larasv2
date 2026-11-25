/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Menu, Search } from 'lucide-react';
import { LMSProvider, useLMS } from './context/LMSContext';
import { PublicLandingPage } from './components/PublicLandingPage';
import { LoginPage } from './components/LoginPage';
import { AccountGuards } from './components/AccountGuards';
import { Sidebar } from './components/Sidebar';
import { HomeDashboard } from './components/HomeDashboard';
import { CoursesDirectoryView } from './components/CoursesDirectoryView';
import { CalendarView } from './components/CalendarView';
import { GlobalGradesView } from './components/GlobalGradesView';
import { CourseWorkspace } from './components/CourseWorkspace';
import { AssignmentDetailView } from './components/AssignmentDetailView';
import { LiveClassView } from './components/LiveClassView';
import { ActivityBuilderView } from './components/ActivityBuilderView';
import { GradingQueueView } from './components/GradingQueueView';
import { CourseFilesView } from './components/CourseFilesView';
import { AIStudioView } from './components/AIStudioView';
import { StudentPracticeView } from './components/StudentPracticeView';
import { AnalyticsResearchView } from './components/AnalyticsResearchView';
import { SupportInboxView } from './components/SupportInboxView';
import {
  AuditLogsView,
  HelpReportView,
  UserSettingsView,
} from './components/SettingsHelpAuditViews';
import { CommandPalette } from './components/CommandPalette';
import { ToastContainer } from './components/Toast';

const AppShell: React.FC = () => {
  const { authUser, authLoading, role, route, setSearchOpen } = useLMS();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#F8F9FA] flex items-center justify-center">
        <div className="flex items-center gap-3 text-sm text-gray-600">
          <span className="w-4 h-4 rounded-full border-2 border-indigo-700 border-t-transparent animate-spin" />
          Loading Alder...
        </div>
      </div>
    );
  }

  // Unauthenticated (Tamu / Guest) routing
  if (!authUser) {
    return (
      <>
        {route.view === 'assignment' && route.viaToken ? (
          <div className="min-h-screen bg-[#F8F9FA]">
            <AssignmentDetailView
              courseId={route.courseId}
              assignmentId={route.assignmentId}
              viaToken
            />
          </div>
        ) : route.view === 'login' ? (
          <LoginPage initialResetToken={route.resetToken} />
        ) : (
          <PublicLandingPage />
        )}
        <ToastContainer />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-[#111827] flex">
      <Sidebar mobileOpen={mobileMenuOpen} onCloseMobile={() => setMobileMenuOpen(false)} />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Mobile Top Bar */}
        <header className="lg:hidden sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-xs border-b border-gray-200 px-4 flex items-center justify-between">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="p-2 -ml-2 rounded-lg text-gray-600 hover:bg-gray-100"
            aria-label="Open navigation menu"
          >
            <Menu className="w-5 h-5" />
          </button>
          <span className="text-sm font-semibold text-gray-900">Alder</span>
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="p-2 -mr-2 rounded-lg text-gray-600 hover:bg-gray-100"
            aria-label="Quick search"
          >
            <Search className="w-4 h-4" />
          </button>
        </header>

        <main className="flex-1 min-w-0">
          {route.view === 'home' && <HomeDashboard />}
          {route.view === 'courses' && <CoursesDirectoryView />}
          {route.view === 'calendar' && <CalendarView />}
          {route.view === 'grades' && <GlobalGradesView />}
          {route.view === 'course' && (
            <CourseWorkspace
              courseId={route.courseId}
              activeTab={route.tab}
              openLessonId={route.openLessonId}
            />
          )}
          {route.view === 'assignment' && (
            <AssignmentDetailView
              courseId={route.courseId}
              assignmentId={route.assignmentId}
              viaToken={route.viaToken}
            />
          )}
          {route.view === 'live_class' && (
            <LiveClassView courseId={route.courseId} sessionId={route.sessionId} />
          )}
          {route.view === 'builder' && role === 'dosen' && (
            <ActivityBuilderView courseId={route.courseId} sessionId={route.sessionId} />
          )}
          {route.view === 'grading' && role === 'dosen' && (
            <GradingQueueView
              initialCourseId={route.courseId}
              initialAssignmentId={route.assignmentId}
              initialSubmissionId={route.submissionId}
            />
          )}
          {route.view === 'files' && <CourseFilesView />}
          {route.view === 'ai_hub' && role === 'dosen' && <AIStudioView />}
          {route.view === 'practice' && (
            <StudentPracticeView initialCourseId={route.courseId} />
          )}
          {route.view === 'analytics' && role === 'dosen' && <AnalyticsResearchView />}
          {route.view === 'support' && role === 'dosen' && <SupportInboxView />}
          {route.view === 'settings' && <UserSettingsView />}
          {route.view === 'help' && <HelpReportView />}
          {route.view === 'audit' && role === 'dosen' && <AuditLogsView />}
        </main>
      </div>

      <AccountGuards />
      <CommandPalette />
      <ToastContainer />
    </div>
  );
};

export default function App() {
  return (
    <LMSProvider>
      <AppShell />
    </LMSProvider>
  );
}
