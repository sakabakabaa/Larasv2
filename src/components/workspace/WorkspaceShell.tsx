import React, { useEffect } from 'react';
import { AnimatedDrawer, AnimatedSheet, CollapsiblePane } from '../motion';
import { PanelHeader } from './WorkspacePanel';
import { useWorkspaceDesktopLg } from './tokens';

export type WorkspacePanelRender =
  | React.ReactNode
  | ((context: { isDrawer: boolean; close: () => void }) => React.ReactNode);

export interface WorkspaceShellProps {
  /** Stable identifier stamped onto `data-workspace-shell` for debugging/tests. */
  workspaceId: string;
  /** Top toolbar slot (should be a `<WorkspaceToolbar />`). */
  toolbar: React.ReactNode;
  /** Optional slim banners stacked directly beneath the toolbar (e.g., offline/autosave/instructions). */
  banners?: React.ReactNode;
  /** Main workspace canvas (can also be passed via `main`). */
  children?: React.ReactNode;
  /** Alternative prop for main canvas so 3-pane views can keep left -> main -> right order. */
  main?: React.ReactNode;
  /** Optional bottom status/path bar. */
  footer?: React.ReactNode;

  /** Optional collapsible left panel (inline on lg+, left slide-over drawer below lg). */
  leftPanel?: WorkspacePanelRender;
  leftPanelOpen?: boolean;
  onLeftPanelClose?: () => void;
  leftPanelTitle?: string;
  leftPanelAriaLabel?: string;
  leftPanelWidthClass?: string;
  leftPanelClassName?: string;
  /** Set true if `leftPanel` renders its own header inside the mobile drawer. */
  hideLeftDrawerHeader?: boolean;

  /** Optional collapsible right inspector (inline on lg+, drawer or sheet below lg). */
  rightPanel?: WorkspacePanelRender;
  rightPanelOpen?: boolean;
  onRightPanelClose?: () => void;
  rightPanelTitle?: string;
  rightPanelAriaLabel?: string;
  rightPanelWidthClass?: string;
  rightPanelClassName?: string;
  /** Presentation below `lg` for the right inspector: slide-over drawer (default) or bottom sheet. */
  rightMobilePresentation?: 'drawer' | 'sheet';
  /** Set true if `rightPanel` renders its own header + close button inside the mobile drawer/sheet. */
  hideRightDrawerHeader?: boolean;

  /** Accessible close label for mobile drawer headers. */
  closePanelLabel?: string;
  /** Framed card container (`framed`) vs edge-to-edge (`flush`). */
  variant?: 'framed' | 'flush';
  className?: string;
  mainClassName?: string;
  shellRef?: React.Ref<HTMLDivElement>;
  tabIndex?: number;
  onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>;
}

function resolvePanelContent(
  panel: WorkspacePanelRender | undefined,
  isDrawer: boolean,
  close: () => void
): React.ReactNode {
  if (!panel) return null;
  return typeof panel === 'function' ? panel({ isDrawer, close }) : panel;
}

/**
 * Shared 3-pane workspace frame:
 *   [WorkspaceToolbar]
 *   [optional banners]
 *   [optional left panel | main canvas | optional right inspector]
 *   [optional footer]
 *
 * On `lg+` viewports, side panels collapse smoothly inline via `CollapsiblePane`.
 * Below `lg`, side panels automatically become slide-over drawers or bottom sheets.
 */
export const WorkspaceShell: React.FC<WorkspaceShellProps> = ({
  workspaceId,
  toolbar,
  banners,
  children,
  main,
  footer,
  leftPanel,
  leftPanelOpen = false,
  onLeftPanelClose,
  leftPanelTitle,
  leftPanelAriaLabel,
  leftPanelWidthClass = 'w-[var(--ws-panel-left-w)]',
  leftPanelClassName = 'border-r border-[var(--border-subtle)] bg-[var(--bg-surface)]',
  hideLeftDrawerHeader = false,
  rightPanel,
  rightPanelOpen = false,
  onRightPanelClose,
  rightPanelTitle,
  rightPanelAriaLabel,
  rightPanelWidthClass = 'w-[var(--ws-panel-right-w)]',
  rightPanelClassName = 'border-l border-[var(--border-subtle)] bg-[var(--bg-surface)]',
  rightMobilePresentation = 'drawer',
  hideRightDrawerHeader = false,
  closePanelLabel = 'Close',
  variant = 'framed',
  className = '',
  mainClassName = '',
  shellRef,
  tabIndex,
  onKeyDown,
}) => {
  const isDesktop = useWorkspaceDesktopLg();
  const closeLeft = onLeftPanelClose ?? (() => {});
  const closeRight = onRightPanelClose ?? (() => {});

  const mobileLeftOpen = !isDesktop && Boolean(leftPanel) && leftPanelOpen;
  const mobileRightOpen = !isDesktop && Boolean(rightPanel) && rightPanelOpen;

  // Close open mobile drawers on Escape
  useEffect(() => {
    if (!mobileLeftOpen && !mobileRightOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (mobileRightOpen) closeRight();
        else if (mobileLeftOpen) closeLeft();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [mobileLeftOpen, mobileRightOpen, closeLeft, closeRight]);

  const frameClass =
    variant === 'framed'
      ? 'bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] shadow-xs overflow-hidden flex flex-col'
      : 'bg-[var(--bg-surface)] overflow-hidden flex flex-col';

  return (
    <div
      ref={shellRef}
      tabIndex={tabIndex}
      onKeyDown={onKeyDown}
      data-workspace-shell={workspaceId}
      className={`${frameClass} ${className}`.trim()}
    >
      {toolbar}

      {banners}

      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Desktop Inline Left Panel (lg+) */}
        {isDesktop && leftPanel && (
          <CollapsiblePane
            open={leftPanelOpen}
            side="left"
            ariaLabel={leftPanelAriaLabel ?? leftPanelTitle}
            className={leftPanelClassName}
            innerClassName={`${leftPanelWidthClass} h-full flex flex-col overflow-hidden`}
          >
            {resolvePanelContent(leftPanel, false, closeLeft)}
          </CollapsiblePane>
        )}

        {/* Center Main Canvas */}
        <div className={`flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden ${mainClassName}`.trim()}>
          {main ?? children}
        </div>

        {/* Desktop Inline Right Inspector (lg+) */}
        {isDesktop && rightPanel && (
          <CollapsiblePane
            open={rightPanelOpen}
            side="right"
            ariaLabel={rightPanelAriaLabel ?? rightPanelTitle}
            className={rightPanelClassName}
            innerClassName={`${rightPanelWidthClass} h-full flex flex-col overflow-hidden`}
          >
            {resolvePanelContent(rightPanel, false, closeRight)}
          </CollapsiblePane>
        )}
      </div>

      {footer}

      {/* Mobile / Tablet Left Slide-Over Drawer (< lg) */}
      {leftPanel && (
        <AnimatedDrawer
          open={mobileLeftOpen}
          side="left"
          onClose={closeLeft}
          ariaLabel={leftPanelAriaLabel ?? leftPanelTitle}
          panelClassName="w-[288px] max-w-[86vw] h-full bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] shadow-2xl flex flex-col overflow-hidden"
        >
          {!hideLeftDrawerHeader && leftPanelTitle && (
            <PanelHeader
              title={leftPanelTitle}
              onClose={closeLeft}
              closeLabel={closePanelLabel}
            />
          )}
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            {resolvePanelContent(leftPanel, true, closeLeft)}
          </div>
        </AnimatedDrawer>
      )}

      {/* Mobile / Tablet Right Inspector (< lg): Drawer or Bottom Sheet */}
      {rightPanel &&
        (rightMobilePresentation === 'sheet' ? (
          <AnimatedSheet
            open={mobileRightOpen}
            onClose={closeRight}
            ariaLabel={rightPanelAriaLabel ?? rightPanelTitle}
            panelClassName="max-w-lg mx-auto rounded-t-2xl bg-[var(--bg-surface)] border-t border-x border-[var(--border-subtle)] shadow-2xl max-h-[84vh] overflow-hidden flex flex-col"
          >
            <div className="w-10 h-1 rounded-full bg-[var(--border-strong)] mx-auto my-2 shrink-0" />
            {!hideRightDrawerHeader && rightPanelTitle && (
              <PanelHeader
                title={rightPanelTitle}
                onClose={closeRight}
                closeLabel={closePanelLabel}
              />
            )}
            <div className="flex-1 min-h-0 overflow-y-auto flex flex-col">
              {resolvePanelContent(rightPanel, true, closeRight)}
            </div>
          </AnimatedSheet>
        ) : (
          <AnimatedDrawer
            open={mobileRightOpen}
            side="right"
            onClose={closeRight}
            ariaLabel={rightPanelAriaLabel ?? rightPanelTitle}
            panelClassName="w-[336px] max-w-[90vw] h-full bg-[var(--bg-surface)] border-l border-[var(--border-subtle)] shadow-2xl flex flex-col overflow-hidden"
          >
            {!hideRightDrawerHeader && rightPanelTitle && (
              <PanelHeader
                title={rightPanelTitle}
                onClose={closeRight}
                closeLabel={closePanelLabel}
              />
            )}
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              {resolvePanelContent(rightPanel, true, closeRight)}
            </div>
          </AnimatedDrawer>
        ))}
    </div>
  );
};
