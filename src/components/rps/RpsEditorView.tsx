import React, { useMemo, useState } from 'react';
import { AlertTriangle, Upload } from 'lucide-react';
import type { Course, CourseDetails } from '../../types/lms';
import { useLMS } from '../../context/LMSContext';
import { useI18n } from '../../i18n';
import { computePlanCoverage, validateRpsPlan, type RpsIssue } from '../../shared/rpsPlan';
import { applyOutlineRows, type OutlineRow } from '../../shared/rpsPlanEdit';
import { ConfirmDialog, LogoLoader, NotFoundState } from '../states';
import { BackButton } from '../ui/BackButton';
import {
  InspectorTabs,
  PanelHeader,
  PanelToggle,
  SegmentedControl,
  StatusPill,
  ToolbarSecondaryButton,
  ToolbarTitle,
  WorkspacePanel,
  WorkspaceShell,
  WorkspaceToolbar,
  useWorkspacePanelState,
  type StatusPillTone,
} from '../workspace';
import { RpsAssessmentTab } from './RpsAssessmentTab';
import { RpsChecksPanel } from './RpsChecksPanel';
import { RpsDetailsPanel } from './RpsDetailsPanel';
import { RpsImportDialog } from './RpsImportDialog';
import { RpsOutcomesTab } from './RpsOutcomesTab';
import { RpsPlanTab, type RpsFocusTarget } from './RpsPlanTab';
import { useRpsDraft, type RpsSaveStatus } from './useRpsDraft';

type RpsTab = 'outcomes' | 'plan' | 'assessment';
type PanelTab = 'details' | 'checks';

const STATUS_TONE: Record<RpsSaveStatus, StatusPillTone> = {
  saved: 'success',
  saving: 'info',
  unsaved: 'warning',
  error: 'danger',
};

interface RpsEditorViewProps {
  courseId: string;
}

/** Dedicated RPS page for lecturers: outcomes, weekly plan and assessment on one screen. */
export const RpsEditorView: React.FC<RpsEditorViewProps> = ({ courseId }) => {
  const { getCourseById, navigate, workspaceLoading } = useLMS();
  const { t } = useI18n();
  const course = getCourseById(courseId);

  if (workspaceLoading && !course) {
    return <LogoLoader label={t('states.loading.rps')} />;
  }

  if (!course) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-4">
        <BackButton fallback={{ view: 'kelas' }} variant="link" />
        <NotFoundState
          title={t('rps.notFoundTitle')}
          description={t('rps.notFoundDescription')}
          actionLabel={t('rps.backToCourses')}
          onBack={() => navigate({ view: 'kelas' })}
        />
      </div>
    );
  }
  return <RpsEditor key={course.id} course={course} />;
};

const RpsEditor: React.FC<{ course: Course }> = ({ course }) => {
  const { academicTerms, academicCalendarEvents, setCourseTerm, setCourseCurriculumSemester } = useLMS();
  const { t } = useI18n();
  const { plan, status, update, flush, leaveConfirmOpen, resolveLeaveConfirm } = useRpsDraft(course);
  const [tab, setTab] = useState<RpsTab>('plan');
  const [panelTab, setPanelTab] = useState<PanelTab>('details');
  const [importOpen, setImportOpen] = useState(false);
  const [savingTerm, setSavingTerm] = useState(false);
  const [focusTarget, setFocusTarget] = useState<RpsFocusTarget | null>(null);
  const rightPanel = useWorkspacePanelState({ storageKey: 'rps-right-panel', defaultOpen: false });

  const courseTerm = useMemo(
    () => (course.termId ? academicTerms.find((item) => item.id === course.termId) ?? null : null),
    [academicTerms, course.termId]
  );

  const issues = useMemo(
    () =>
      validateRpsPlan(plan, {
        term: courseTerm,
        events: academicCalendarEvents,
        checkMissingTerm: true,
      }),
    [plan, courseTerm, academicCalendarEvents]
  );
  const coverage = useMemo(() => computePlanCoverage(plan), [plan]);
  const attention = issues.filter((issue) => issue.severity !== 'info').length;

  const goToIssue = (issue: RpsIssue) => {
    setTab(issue.tab === 'details' ? tab : issue.tab);
    if (issue.tab === 'details') {
      setPanelTab('details');
      if (!rightPanel.isOpen) rightPanel.open();
      return;
    }
    if (issue.targetId) setFocusTarget({ id: issue.targetId, nonce: Date.now() });
  };

  const openPanel = (next: PanelTab) => {
    setPanelTab(next);
    if (!rightPanel.isOpen) rightPanel.open();
  };

  const patchDetails = (patch: Partial<CourseDetails>) =>
    update((previous) => ({ ...previous, courseDetails: { ...previous.courseDetails, ...patch } }));

  const handleChangeTerm = async (nextTermId: string | null) => {
    setSavingTerm(true);
    try {
      const ok = await setCourseTerm(course.id, nextTermId);
      if (ok && nextTermId) {
        const nextTerm = academicTerms.find((item) => item.id === nextTermId);
        if (nextTerm) {
          patchDetails({ academicYear: nextTerm.academicYear });
        }
      }
    } finally {
      setSavingTerm(false);
    }
  };

  const handleChangeCurriculumSemester = async (nextSemester: number | null) => {
    setSavingTerm(true);
    try {
      await setCourseCurriculumSemester(course.id, nextSemester);
    } finally {
      setSavingTerm(false);
    }
  };

  const statusLabel = t(`rps.status.${status}` as 'rps.status.saved');

  return (
    <div className="w-full max-w-[1640px] mx-auto px-4 sm:px-6 pb-5 pt-1">
      <WorkspaceShell
        workspaceId="rps"
        variant="framed"
        className="h-[calc(100vh-116px)] min-h-[560px]"
        closePanelLabel={t('workspace.closePanel')}
        rightPanelOpen={rightPanel.isOpen}
        onRightPanelClose={rightPanel.close}
        rightPanelTitle={t('rps.panel.title')}
        rightPanelAriaLabel={t('rps.panel.title')}
        rightPanelWidthClass="w-[340px]"
        hideRightDrawerHeader
        toolbar={
          <WorkspaceToolbar
            density="dense"
            ariaLabel={t('rps.title')}
            leading={
              <>
                <BackButton fallback={{ view: 'course', courseId: course.id, tab: 'materi' }} variant="icon" />
                <span className="hidden 2xl:inline-flex items-center px-2 py-0.5 rounded-lg bg-[var(--brand-tint)] text-[var(--brand-text)] text-[11px] font-semibold whitespace-nowrap shrink-0">
                  {course.code}
                </span>
                <ToolbarTitle as="h1">{t('rps.title')}</ToolbarTitle>
                <StatusPill tone={STATUS_TONE[status]} dot pulse={status === 'saving'} role="status" ariaLive="polite">
                  {statusLabel}
                </StatusPill>
                {status === 'error' && (
                  <button
                    type="button"
                    onClick={() => void flush()}
                    className="text-[11px] font-semibold text-[var(--brand-text)] hover:underline whitespace-nowrap"
                  >
                    {t('rps.status.retry')}
                  </button>
                )}
              </>
            }
            center={
              <SegmentedControl<RpsTab>
                ariaLabel={t('rps.tabsAria')}
                layoutId="rps-tabs"
                value={tab}
                onChange={setTab}
                options={[
                  { id: 'outcomes', label: t('rps.tab.outcomes') },
                  { id: 'plan', label: t('rps.tab.plan') },
                  { id: 'assessment', label: t('rps.tab.assessment') },
                ]}
              />
            }
            trailing={
              <>
                <ToolbarSecondaryButton
                  icon={<Upload className="w-4 h-4" aria-hidden="true" />}
                  label={t('rps.import.button')}
                  collapseLabelBelow="2xl"
                  onClick={() => setImportOpen(true)}
                />
                <ToolbarSecondaryButton
                  icon={<AlertTriangle className="w-4 h-4" aria-hidden="true" />}
                  label={t('rps.checks.button')}
                  collapseLabelBelow="2xl"
                  active={rightPanel.isOpen && panelTab === 'checks'}
                  badge={
                    attention > 0 ? (
                      <span className="text-[10.5px] font-semibold font-mono-tabular text-[var(--semantic-warning)]">
                        {attention}
                      </span>
                    ) : undefined
                  }
                  onClick={() => openPanel('checks')}
                />
                <PanelToggle
                  side="right"
                  open={rightPanel.isOpen}
                  onToggle={() => {
                    if (rightPanel.isOpen && panelTab === 'details') rightPanel.close();
                    else openPanel('details');
                  }}
                  label={t('rps.panel.toggleAria')}
                  title={t('rps.panel.toggleTitle')}
                />
              </>
            }
          />
        }
        main={
          <div className="h-full overflow-y-auto bg-[var(--bg-canvas)]" data-rps-main={tab}>
            {tab === 'outcomes' && <RpsOutcomesTab plan={plan} update={update} />}
            {tab === 'plan' && (
              <RpsPlanTab
                course={course}
                plan={plan}
                update={update}
                focusTarget={focusTarget}
                courseTerm={courseTerm}
                courseMeeting={course.meeting}
                academicEvents={academicCalendarEvents}
                onOpenDetails={() => openPanel('details')}
              />
            )}
            {tab === 'assessment' && <RpsAssessmentTab plan={plan} update={update} />}
          </div>
        }
        rightPanel={({ isDrawer, close }) => (
          <WorkspacePanel>
            <PanelHeader
              title={t('rps.panel.title')}
              subtitle={`${course.code} · ${course.title}`}
              onClose={isDrawer ? close : undefined}
              closeLabel={t('workspace.closePanel')}
            />
            <InspectorTabs<PanelTab>
              ariaLabel={t('rps.panel.title')}
              layoutId="rps-panel-tabs"
              activeTab={panelTab}
              onChange={setPanelTab}
              tabs={[
                { id: 'details', label: t('rps.panel.tabDetails') },
                {
                  id: 'checks',
                  label: t('rps.panel.tabChecks'),
                  badge:
                    attention > 0 ? (
                      <span className="text-[var(--semantic-warning)] font-mono-tabular">({attention})</span>
                    ) : undefined,
                },
              ]}
            />
            <div className="flex-1 overflow-y-auto">
              {panelTab === 'details' ? (
                <RpsDetailsPanel
                  details={plan.courseDetails}
                  instructor={course.instructor}
                  onChange={patchDetails}
                  terms={academicTerms}
                  selectedTermId={course.termId ?? null}
                  savingTerm={savingTerm}
                  onChangeTerm={handleChangeTerm}
                  curriculumSemester={course.curriculumSemester ?? null}
                  onChangeCurriculumSemester={handleChangeCurriculumSemester}
                />
              ) : (
                <RpsChecksPanel issues={issues} coverage={coverage} onGo={goToIssue} />
              )}
            </div>
          </WorkspacePanel>
        )}
      />

      <RpsImportDialog
        open={importOpen}
        courseId={course.id}
        sections={plan.sections}
        onClose={() => setImportOpen(false)}
        onApply={(rows: OutlineRow[]) => {
          update((previous) => applyOutlineRows(previous, rows));
          setTab('plan');
        }}
      />

      <ConfirmDialog
        open={leaveConfirmOpen}
        title={t('rps.leaveGuard.title')}
        itemName={course.title}
        description={t('rps.leaveGuard.description')}
        confirmLabel={t('rps.leaveGuard.confirm')}
        cancelLabel={t('rps.leaveGuard.cancel')}
        destructive={false}
        onCancel={() => resolveLeaveConfirm(false)}
        onConfirm={() => resolveLeaveConfirm(true)}
      />
    </div>
  );
};
