import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = path.resolve(process.cwd());

function readRel(relPath: string): string {
  const fullPath = path.join(ROOT, relPath);
  assert.ok(fs.existsSync(fullPath), `${relPath} must exist`);
  return fs.readFileSync(fullPath, 'utf8');
}

const WORKSPACE_SCREENS = [
  'src/components/CalendarView.tsx',
  'src/components/CourseFilesView.tsx',
  'src/components/GradingQueueView.tsx',
  'src/components/ActivityBuilderView.tsx',
] as const;

test('src/index.css defines shared workspace layout and control tokens', () => {
  const css = readRel('src/index.css');
  for (const token of [
    '--ws-toolbar-h',
    '--ws-control-h',
    '--ws-control-radius',
    '--ws-panel-left-w',
    '--ws-panel-right-w',
  ]) {
    assert.match(
      css,
      new RegExp(`${token}\\s*:`),
      `src/index.css must define ${token}`
    );
  }
});

test('src/components/workspace exports all shared chrome primitives and honors token/color rules', () => {
  const indexSrc = readRel('src/components/workspace/index.ts');
  for (const symbol of [
    'WorkspaceShell',
    'WorkspaceToolbar',
    'WorkspacePanel',
    'PanelHeader',
    'InspectorTabs',
    'PanelToggle',
    'SegmentedControl',
    'ToolbarIconButton',
    'ToolbarSelect',
    'StatusPill',
    'ToolbarPrimaryButton',
    'ToolbarSecondaryButton',
    'ToolbarTitle',
    'useWorkspacePanelState',
  ]) {
    assert.match(
      indexSrc,
      new RegExp(`\\b${symbol}\\b`),
      `src/components/workspace/index.ts must export ${symbol}`
    );
  }

  const toolbarSrc = readRel('src/components/workspace/WorkspaceToolbar.tsx');
  assert.match(toolbarSrc, /WS_TOOLBAR_H/, 'WorkspaceToolbar must use WS_TOOLBAR_H token');
  assert.match(toolbarSrc, /bg-\[var\(--bg-surface\)\]/, 'WorkspaceToolbar must use bg-surface');
  assert.match(toolbarSrc, /border-b/, 'WorkspaceToolbar must have a bottom border');
  assert.match(toolbarSrc, /overflow-x-auto/, 'WorkspaceToolbar must handle narrow horizontal overflow without wrapping');
  assert.match(toolbarSrc, /data-workspace-toolbar/, 'WorkspaceToolbar must stamp data-workspace-toolbar');

  const controlsSrc = readRel('src/components/workspace/WorkspaceControls.tsx');
  assert.match(controlsSrc, /data-workspace-panel-toggle/, 'PanelToggle must stamp data-workspace-panel-toggle');
  assert.match(controlsSrc, /data-workspace-primary-action/, 'ToolbarPrimaryButton must stamp data-workspace-primary-action');
  assert.match(controlsSrc, /bg-\[var\(--brand-action\)\]/, 'ToolbarPrimaryButton must use brand-action red');
  assert.doesNotMatch(
    controlsSrc,
    /\bbg-black\b|bg-\[var\(--control-dark\)\]|bg-\[var\(--text-ink\)\]/,
    'Shared workspace controls must not use black/dark-ink primary fills'
  );

  const tokensSrc = readRel('src/components/workspace/tokens.ts');
  assert.match(tokensSrc, /try\s*\{[\s\S]*localStorage/, 'Panel state persistence must wrap localStorage in try/catch');
});

test('all four workspace screens use shared WorkspaceShell + WorkspaceToolbar and drop bespoke headers and panel toggles', () => {
  const bespokeToolbarHeaderRe = /<header\b[^>]*className=["'`][^"'`]*border-b/;

  for (const rel of WORKSPACE_SCREENS) {
    const src = readRel(rel);

    const delegatesToFrame = /<GradingWorkspaceFrame\b/.test(src);
    const shellSource = delegatesToFrame
      ? readRel('src/components/grading/GradingWorkspaceFrame.tsx')
      : src;

    assert.match(
      src,
      /from\s*['"]\.\/workspace['"]/,
      `${rel} must import shared primitives from ./workspace`
    );
    assert.match(
      shellSource,
      /<WorkspaceShell\b/,
      `${rel} (or its GradingWorkspaceFrame) must render <WorkspaceShell`
    );
    assert.match(
      shellSource,
      /<WorkspaceToolbar\b/,
      `${rel} (or its GradingWorkspaceFrame) must render <WorkspaceToolbar`
    );
    assert.match(
      shellSource,
      /<PanelToggle\b/,
      `${rel} (or its GradingWorkspaceFrame) must render shared <PanelToggle`
    );
    assert.match(src, /<ToolbarPrimaryButton\b/, `${rel} must render shared <ToolbarPrimaryButton`);

    assert.doesNotMatch(
      src,
      bespokeToolbarHeaderRe,
      `${rel} must not hand-build its own top-level <header className="...border-b...">`
    );
    assert.doesNotMatch(
      src,
      /<PanelLeft\b|<PanelRight\b/,
      `${rel} must use shared <PanelToggle /> instead of ad-hoc <PanelLeft /> or <PanelRight />`
    );
  }
});

test('ActivityBuilderView uses brand-red primary CTA (never black/dark save button) and shared inspector chrome', () => {
  const builderSrc = readRel('src/components/ActivityBuilderView.tsx');

  assert.doesNotMatch(
    builderSrc,
    /\bbg-black\b|bg-\[var\(--text-ink\)\]|bg-\[var\(--control-dark\)\]/,
    'ActivityBuilderView must not use bg-black, bg-[var(--text-ink)], or bg-[var(--control-dark)] for Save/Publish'
  );
  assert.doesNotMatch(
    builderSrc,
    /bg-\[var\(--semantic-success-solid\)\]/,
    'ActivityBuilderView toolbar Publish action must use brand-red ToolbarPrimaryButton instead of solid green'
  );
  assert.match(builderSrc, /<PanelHeader\b/, 'ActivityBuilderView inspector must use shared <PanelHeader');
  assert.match(builderSrc, /<InspectorTabs\b/, 'ActivityBuilderView panels must use shared <InspectorTabs');
  assert.match(builderSrc, /<SegmentedControl\b/, 'ActivityBuilderView must use shared <SegmentedControl');
});

test('Grading studio title lives in WorkspaceToolbar and inspectors use shared panel/tab chrome', () => {
  const gradingSrc = readRel('src/components/GradingQueueView.tsx');
  assert.match(
    gradingSrc,
    /<ToolbarTitle\b[\s\S]*tugas\.gradingStudioTitle/,
    'GradingQueueView must render "Ruang Penilaian" (tugas.gradingStudioTitle) inside WorkspaceToolbar'
  );

  const tugasSrc = readRel('src/components/TugasView.tsx');
  assert.match(
    tugasSrc,
    /!isGradingStudio\s*&&\s*\([\s\S]*<header\b/,
    'TugasView must hide its page-level <header> when the Grading Studio workspace is active'
  );

  const gradingInspectorSrc = readRel('src/components/grading/GradingInspector.tsx');
  assert.match(gradingInspectorSrc, /<WorkspacePanel\b/, 'GradingInspector must use <WorkspacePanel');
  assert.match(gradingInspectorSrc, /<InspectorTabs\b/, 'GradingInspector must use <InspectorTabs');

  const calendarInspectorSrc = readRel('src/components/calendar/CalendarInspector.tsx');
  assert.match(calendarInspectorSrc, /<WorkspacePanel\b/, 'CalendarInspector must use <WorkspacePanel');
  assert.match(calendarInspectorSrc, /<PanelHeader\b/, 'CalendarInspector must use <PanelHeader');
});

test('DevThemePage includes a Workspace Chrome showcase section', () => {
  const devThemeSrc = readRel('src/components/DevThemePage.tsx');
  assert.match(devThemeSrc, /from\s*['"]\.\/workspace['"]/, 'DevThemePage must import workspace primitives');
  assert.match(devThemeSrc, /<WorkspaceToolbar\b/, 'DevThemePage must preview <WorkspaceToolbar');
  assert.match(devThemeSrc, /<ToolbarPrimaryButton\b/, 'DevThemePage must preview <ToolbarPrimaryButton');
});
