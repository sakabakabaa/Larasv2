import React from 'react';
import { useT } from '../../i18n';
import type { LegacyRoute } from '../../types/lms';
import { DesktopOnlyGate } from '../workspace/DesktopOnlyGate';
import {
  PanelToggle,
  WorkspaceShell,
  WorkspaceToolbar,
  type WorkspacePanelRender,
} from '../workspace';

export interface GradingWorkspaceFrameProps {
  workspaceId: string;
  /** Optional desktop-only gate below 768px. */
  desktopGate?: {
    name: string;
    backFallback: LegacyRoute;
  };
  /** Leading toolbar content (rendered right after the left rail toggle). */
  toolbarLeft: React.ReactNode;
  /** Optional center toolbar slot (e.g. return button). */
  toolbarCenter?: React.ReactNode;
  /** Trailing toolbar content (rendered right before the right inspector toggle). */
  toolbarRight?: React.ReactNode;
  /** Optional slim banners or stats strips directly beneath the toolbar. */
  banners?: React.ReactNode;
  /** Left participant rail slot. */
  rail?: WorkspacePanelRender;
  railTitle?: string;
  railOpen: boolean;
  onRailToggle: () => void;
  onRailClose: () => void;
  railToggleLabel?: string;
  railWidthClass?: string;
  railClassName?: string;
  /** Center main grading canvas slot. */
  center: React.ReactNode;
  /** Right score/feedback inspector slot. */
  inspector?: WorkspacePanelRender;
  inspectorTitle?: string;
  inspectorOpen: boolean;
  onInspectorToggle: () => void;
  onInspectorClose: () => void;
  inspectorToggleLabel?: string;
  inspectorWidthClass?: string;
  inspectorClassName?: string;
  hideInspectorDrawerHeader?: boolean;
  /** Optional bottom status/shortcut bar. */
  footer?: React.ReactNode;
  className?: string;
  mainClassName?: string;
  /** Optional modals rendered alongside the workspace frame. */
  modals?: React.ReactNode;
}

/**
 * Shared 3-pane grading workspace frame reused by Ruang Penilaian (assignments)
 * and the dedicated Live Class Grading workspace.
 */
export const GradingWorkspaceFrame: React.FC<GradingWorkspaceFrameProps> = ({
  workspaceId,
  desktopGate,
  toolbarLeft,
  toolbarCenter,
  toolbarRight,
  banners,
  rail,
  railTitle,
  railOpen,
  onRailToggle,
  onRailClose,
  railToggleLabel,
  railWidthClass = 'w-[272px]',
  railClassName = 'border-r border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70',
  center,
  inspector,
  inspectorTitle,
  inspectorOpen,
  onInspectorToggle,
  onInspectorClose,
  inspectorToggleLabel,
  inspectorWidthClass = 'w-[356px]',
  inspectorClassName = 'border-l border-[var(--border-subtle)] bg-[var(--bg-surface)]',
  hideInspectorDrawerHeader = true,
  footer,
  className = 'lg:h-[calc(100vh-118px)] lg:min-h-[560px]',
  mainClassName = 'lg:min-w-[360px]!',
  modals,
}) => {
  const t = useT();

  const shell = (
    <div className="w-full">
      <WorkspaceShell
        workspaceId={workspaceId}
        variant="framed"
        className={className}
        closePanelLabel={t('workspace.closePanel')}
        toolbar={
          <WorkspaceToolbar
            density="dense"
            fluid
            leading={
              <>
                {rail && (
                  <PanelToggle
                    side="left"
                    open={railOpen}
                    onToggle={onRailToggle}
                    label={
                      railToggleLabel ??
                      (railOpen
                        ? t('gradingQueue.hideParticipants')
                        : t('gradingQueue.showParticipants'))
                    }
                  />
                )}
                {toolbarLeft}
              </>
            }
            center={toolbarCenter}
            trailing={
              <>
                {toolbarRight}
                {inspector && (
                  <PanelToggle
                    side="right"
                    open={inspectorOpen}
                    onToggle={onInspectorToggle}
                    label={
                      inspectorToggleLabel ??
                      (inspectorOpen
                        ? t('gradingQueue.hideInspector')
                        : t('gradingQueue.showInspector'))
                    }
                  />
                )}
              </>
            }
          />
        }
        banners={banners}
        leftPanel={rail}
        leftPanelOpen={railOpen}
        onLeftPanelClose={onRailClose}
        leftPanelTitle={railTitle ?? t('gradingQueue.participantsTitle')}
        leftPanelAriaLabel={railTitle ?? t('gradingQueue.participantsTitle')}
        leftPanelWidthClass={railWidthClass}
        leftPanelClassName={railClassName}
        rightPanel={inspector}
        rightPanelOpen={inspectorOpen}
        onRightPanelClose={onInspectorClose}
        rightPanelTitle={inspectorTitle ?? t('gradingQueue.inspector')}
        rightPanelAriaLabel={inspectorTitle ?? t('gradingQueue.inspector')}
        rightPanelWidthClass={inspectorWidthClass}
        rightPanelClassName={inspectorClassName}
        mainClassName={mainClassName}
        hideRightDrawerHeader={hideInspectorDrawerHeader}
        footer={footer}
      >
        {center}
      </WorkspaceShell>
      {modals}
    </div>
  );

  if (desktopGate) {
    return (
      <DesktopOnlyGate name={desktopGate.name} backFallback={desktopGate.backFallback}>
        {shell}
      </DesktopOnlyGate>
    );
  }

  return shell;
};
