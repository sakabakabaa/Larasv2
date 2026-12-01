import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Columns3,
  Info,
  LayoutGrid,
  List,
  Monitor,
  Moon,
  Plus,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { LarasLogo } from './LarasLogo';
import { ThemeToggle } from './ThemeToggle';
import { useTheme, type ThemeMode } from '../context/ThemeContext';
import { useI18n } from '../i18n';
import {
  evaluateThemeContrast,
  THEME_TOKENS,
  type ThemeTokenName,
} from '../utils/contrast';
import {
  InspectorTabs,
  PanelHeader,
  PanelToggle,
  SegmentedControl,
  StatusPill,
  ToolbarPrimaryButton,
  ToolbarSecondaryButton,
  ToolbarSelect,
  ToolbarTitle,
  WorkspaceToolbar,
} from './workspace';

interface TokenGroup {
  title: string;
  tokens: ThemeTokenName[];
}

const TOKEN_GROUPS: TokenGroup[] = [
  {
    title: 'Surfaces & Borders',
    tokens: [
      '--bg-canvas',
      '--bg-surface',
      '--bg-surface-2',
      '--bg-surface-3',
      '--border-subtle',
      '--border-strong',
    ],
  },
  {
    title: 'Text Ink',
    tokens: ['--text-ink', '--text-ink-2', '--text-ink-3'],
  },
  {
    title: 'Brand Crimson',
    tokens: [
      '--brand-900',
      '--brand-700',
      '--brand-600',
      '--brand-action',
      '--brand-action-hover',
      '--brand-500',
      '--brand-text',
      '--brand-tint',
      '--brand-tint-soft',
      '--on-brand',
    ],
  },
  {
    title: 'Semantic Status',
    tokens: [
      '--semantic-success',
      '--semantic-success-tint',
      '--semantic-success-solid',
      '--semantic-warning',
      '--semantic-warning-tint',
      '--semantic-warning-solid',
      '--semantic-danger',
      '--semantic-danger-tint',
      '--semantic-danger-solid',
      '--semantic-info',
      '--semantic-info-tint',
      '--semantic-accent',
      '--semantic-accent-tint',
    ],
  },
  {
    title: 'Controls',
    tokens: ['--control-dark', '--control-dark-hover', '--on-control-dark'],
  },
];

const ThemeShowcasePanel: React.FC<{ mode: 'light' | 'dark' }> = ({ mode }) => {
  const [activeTab, setActiveTab] = useState<'overview' | 'submissions' | 'rubric'>('overview');
  const [toggleOn, setToggleOn] = useState(true);
  const [wsLeftOpen, setWsLeftOpen] = useState(true);
  const [wsRightOpen, setWsRightOpen] = useState(false);
  const [wsView, setWsView] = useState<'icons' | 'list' | 'columns'>('icons');
  const [wsInspectorTab, setWsInspectorTab] = useState<'grade' | 'ai' | 'history'>('grade');
  const paletteVars = THEME_TOKENS[mode] as unknown as React.CSSProperties;

  return (
    <section
      data-theme={mode}
      style={paletteVars}
      className={`${mode === 'dark' ? 'dark' : ''} rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink)] p-4 sm:p-6 space-y-6`}
    >
      <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
        <div className="flex items-center gap-2.5">
          {mode === 'dark' ? (
            <Moon className="w-4 h-4 text-[var(--semantic-warning)] shrink-0" />
          ) : (
            <Sun className="w-4 h-4 text-[var(--brand-text)] shrink-0" />
          )}
          <h3 className="text-base font-semibold text-[var(--text-ink)] capitalize">
            {mode} Theme Preview
          </h3>
        </div>
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink-2)]">
          [data-theme=&quot;{mode}&quot;]
        </span>
      </div>

      {/* Buttons */}
      <div className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 space-y-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
          Buttons
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-[var(--on-brand)] transition-colors"
          >
            Primary Action
          </button>
          <button
            type="button"
            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-[var(--brand-action-hover)] text-[var(--on-brand)]"
          >
            Brand Hover
          </button>
          <button
            type="button"
            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-[var(--control-dark)] hover:bg-[var(--control-dark-hover)] text-[var(--on-control-dark)] transition-colors"
          >
            Dark Control
          </button>
          <button
            type="button"
            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-2)] text-[var(--text-ink)] border border-[var(--border-strong)] transition-colors"
          >
            Secondary Outline
          </button>
          <button
            type="button"
            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-[var(--brand-tint)] text-[var(--brand-text)]"
          >
            Brand Tint
          </button>
          <button
            type="button"
            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)]"
          >
            Success Solid
          </button>
          <button
            type="button"
            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-[var(--semantic-warning-solid)] text-[var(--on-warning-solid)]"
          >
            Warning Solid
          </button>
          <button
            type="button"
            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-[var(--semantic-danger-solid)] text-[var(--on-danger-solid)]"
          >
            Danger Solid
          </button>
          <button
            type="button"
            disabled
            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink-3)] border border-[var(--border-subtle)] opacity-60 cursor-not-allowed"
          >
            Disabled
          </button>
        </div>
      </div>

      {/* Badges */}
      <div className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 space-y-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
          Badges
        </p>
        <div className="flex flex-wrap gap-2">
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-[var(--brand-tint)] text-[var(--brand-text)]">
            Active Course
          </span>
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] border border-[var(--border-subtle)]">
            Neutral
          </span>
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]">
            Released
          </span>
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]">
            Needs Review
          </span>
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]">
            Missing
          </span>
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-[var(--semantic-info-tint)] text-[var(--semantic-info)]">
            Information
          </span>
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-[var(--semantic-accent-tint)] text-[var(--semantic-accent)]">
            AI Assisted
          </span>
        </div>
      </div>

      {/* Alerts & Error rule */}
      <div className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 space-y-2.5">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
          Alerts & States
        </p>
        <div className="flex items-start gap-2.5 rounded-xl px-3.5 py-2.5 bg-[var(--semantic-info-tint)] text-[var(--semantic-info)] text-xs">
          <Info className="w-4 h-4 shrink-0 mt-0.5" />
          <p>Class schedule updated for Week 6 module.</p>
        </div>
        <div className="flex items-start gap-2.5 rounded-xl px-3.5 py-2.5 bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] text-xs">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <p>Grades published to 28 enrolled students.</p>
        </div>
        <div className="flex items-start gap-2.5 rounded-xl px-3.5 py-2.5 bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] text-xs">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <p>2 activity blocks have missing image alt descriptions.</p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] text-xs">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <p>Unable to sync submission. Check connection and try again.</p>
          </div>
          <button
            type="button"
            className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-[var(--bg-surface)] text-[var(--text-ink)] border border-[var(--border-strong)] hover:bg-[var(--bg-surface-2)] shrink-0"
          >
            Retry
          </button>
        </div>
      </div>

      {/* Inputs & Controls */}
      <div className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 space-y-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
          Inputs & Controls
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[var(--text-ink-2)]">Default Input</span>
            <input
              type="text"
              readOnly
              value="DEUTSCH-101 Section A"
              className="w-full px-3 py-2 rounded-xl text-xs bg-[var(--bg-surface)] text-[var(--text-ink)] border border-[var(--border-strong)]"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[var(--text-ink-2)]">Focused Input</span>
            <input
              type="text"
              readOnly
              value="Active search query"
              className="w-full px-3 py-2 rounded-xl text-xs bg-[var(--bg-surface)] text-[var(--text-ink)] border border-[var(--brand-action)] ring-2 ring-[var(--brand-tint)]"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[var(--semantic-danger)]">Error State</span>
            <input
              type="text"
              readOnly
              value="Invalid token"
              className="w-full px-3 py-2 rounded-xl text-xs bg-[var(--bg-surface)] text-[var(--text-ink)] border border-[var(--semantic-danger)]"
            />
            <span className="block text-[11px] text-[var(--semantic-danger)]">
              Enter a valid course code.
            </span>
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[var(--text-ink-3)]">Disabled</span>
            <input
              type="text"
              disabled
              value="Locked semester"
              className="w-full px-3 py-2 rounded-xl text-xs bg-[var(--bg-surface-2)] text-[var(--text-ink-3)] border border-[var(--border-subtle)] cursor-not-allowed"
            />
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <button
            type="button"
            onClick={() => setToggleOn((v) => !v)}
            className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-ink-2)]"
          >
            <span
              className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center ${
                toggleOn
                  ? 'bg-[var(--brand-action)] justify-end'
                  : 'bg-[var(--bg-surface-3)] justify-start'
              }`}
            >
              <span className="w-4 h-4 rounded-full bg-[var(--on-brand)] shadow-sm" />
            </span>
            <span>Auto-release feedback ({toggleOn ? 'On' : 'Off'})</span>
          </button>
          <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-ink-2)]">
            <span className="w-4 h-4 rounded flex items-center justify-center bg-[var(--brand-action)] text-[var(--on-brand)]">
              <Check className="w-3 h-3" />
            </span>
            Published to cohort
          </span>
        </div>
      </div>

      {/* Tabs & Table */}
      <div className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 space-y-3">
        <div className="flex items-center gap-1 border-b border-[var(--border-subtle)] pb-2 overflow-x-auto no-scrollbar">
          {(['overview', 'submissions', 'rubric'] as const).map((tab) => {
            const active = activeTab === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                    : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
                }`}
              >
                {tab}
              </button>
            );
          })}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[var(--text-ink-3)]">
                <th className="py-2 pr-3 font-semibold">Module</th>
                <th className="py-2 pr-3 font-semibold">Status</th>
                <th className="py-2 font-semibold text-right">Score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              <tr>
                <td className="py-2.5 pr-3 font-medium text-[var(--text-ink)]">
                  Woche 4: Alltag
                </td>
                <td className="py-2.5 pr-3">
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]">
                    Graded
                  </span>
                </td>
                <td className="py-2.5 text-right font-mono-tabular text-[var(--text-ink-2)]">
                  92%
                </td>
              </tr>
              <tr>
                <td className="py-2.5 pr-3 font-medium text-[var(--text-ink)]">
                  Woche 5: Modalverben
                </td>
                <td className="py-2.5 pr-3">
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]">
                    Draft
                  </span>
                </td>
                <td className="py-2.5 text-right font-mono-tabular text-[var(--text-ink-3)]">
                  Pending
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      {/* Workspace Chrome */}
      <div className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50 flex items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
            Workspace Chrome
          </p>
          <span className="text-[11px] font-mono-tabular text-[var(--text-ink-3)]">
            52px toolbar · 32px controls
          </span>
        </div>

        <WorkspaceToolbar
          leading={
            <>
              <PanelToggle
                side="left"
                open={wsLeftOpen}
                onToggle={() => setWsLeftOpen((v) => !v)}
                label="Toggle left rail"
              />
              <ToolbarTitle>Workspace Title</ToolbarTitle>
              <ToolbarSelect ariaLabel="Course filter" defaultValue="de101" className="max-w-[118px]">
                <option value="de101">DEUTSCH-101</option>
                <option value="de201">DEUTSCH-201</option>
              </ToolbarSelect>
            </>
          }
          center={
            <SegmentedControl
              ariaLabel="View mode"
              value={wsView}
              onChange={setWsView}
              options={[
                { id: 'icons', label: 'Icons', icon: <LayoutGrid className="w-3.5 h-3.5" />, iconOnlyBelow: 'always' },
                { id: 'list', label: 'List', icon: <List className="w-3.5 h-3.5" />, iconOnlyBelow: 'always' },
                { id: 'columns', label: 'Columns', icon: <Columns3 className="w-3.5 h-3.5" />, iconOnlyBelow: 'always' },
              ]}
            />
          }
          trailing={
            <>
              <StatusPill tone="success" dot>
                Saved
              </StatusPill>
              <ToolbarSecondaryButton collapseLabelBelow="xl">Secondary</ToolbarSecondaryButton>
              <ToolbarPrimaryButton icon={<Plus className="w-3.5 h-3.5" />}>
                Primary
              </ToolbarPrimaryButton>
              <PanelToggle
                side="right"
                open={wsRightOpen}
                onToggle={() => setWsRightOpen((v) => !v)}
                label="Toggle inspector"
              />
            </>
          }
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-subtle)] bg-[var(--bg-canvas)]/40">
          <div className="bg-[var(--bg-surface)]">
            <PanelHeader
              eyebrow="Inspector"
              title="Submission Details"
              subtitle="Shared PanelHeader chrome"
              onClose={() => setWsRightOpen(false)}
              closeLabel="Close panel"
            />
          </div>
          <div className="bg-[var(--bg-surface)]">
            <InspectorTabs
              ariaLabel="Inspector tabs"
              activeTab={wsInspectorTab}
              onChange={setWsInspectorTab}
              tabs={[
                { id: 'grade', label: 'Grade' },
                { id: 'ai', label: 'AI' },
                { id: 'history', label: 'History' },
              ]}
            />
          </div>
        </div>
      </div>
    </section>
  );
};

export const DevThemePage: React.FC = () => {
  const { theme, setTheme , toggleTheme } = useTheme();
  const { locale, setLocale } = useI18n();
  const lightContrast = evaluateThemeContrast('light');
  const darkContrast = evaluateThemeContrast('dark');
  const totalChecks = lightContrast.length + darkContrast.length;
  const passingChecks =
    lightContrast.filter((r) => r.pass).length + darkContrast.filter((r) => r.pass).length;

  const modeButtons: { id: ThemeMode; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'system', label: 'System', icon: Monitor },
    { id: 'light', label: 'Light', icon: Sun },
    { id: 'dark', label: 'Dark', icon: Moon },
  ];

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-ink)]">
      <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <LarasLogo size="sm" showTagline={false} />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-lg font-semibold text-[var(--text-ink)] truncate">
                  LARAS Theme & Token Matrix
                </h1>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-mono-tabular font-semibold bg-[var(--brand-tint)] text-[var(--brand-text)]">
                  /dev/theme
                </span>
              </div>
              <p className="text-xs text-[var(--text-ink-3)] truncate">
                Semantic CSS tokens, components, and WCAG AA contrast checks
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div
              role="group"
              aria-label="Theme mode"
              className="inline-flex items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-0.5"
            >
              {modeButtons.map((item) => {
                const Icon = item.icon;
                const active = theme === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTheme(item.id)}
                    aria-pressed={active}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-sm'
                        : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
            {import.meta.env.DEV && (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    toggleTheme({
                      origin: {
                        x: rect.left + rect.width / 2,
                        y: rect.top + rect.height / 2,
                      },
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
                >
                  Replay theme transition
                </button>
                <button
                  type="button"
                  onClick={() => setLocale(locale === 'id' ? 'en' : 'id')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
                >
                  Replay language transition ({locale.toUpperCase()})
                </button>
              </>
            )}
            <ThemeToggle variant="icon" />
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-8">
        {/* Summary strip */}
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bento-tile p-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-xs text-[var(--text-ink-3)] font-medium">Documented Tokens</p>
              <p className="text-2xl font-bold font-mono-tabular text-[var(--text-ink)] mt-0.5">
                {Object.keys(THEME_TOKENS.light).length}
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-[var(--brand-tint)] text-[var(--brand-text)]">
              Light + Dark
            </span>
          </div>

          <div className="bento-tile p-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-xs text-[var(--text-ink-3)] font-medium">WCAG AA Contrast</p>
              <p className="text-2xl font-bold font-mono-tabular text-[var(--text-ink)] mt-0.5">
                {passingChecks}/{totalChecks}
              </p>
            </div>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]">
              <ShieldCheck className="w-3.5 h-3.5" />
              {passingChecks === totalChecks ? 'All AA Pass' : 'Check Fails'}
            </span>
          </div>

          <div className="bento-tile p-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-xs text-[var(--text-ink-3)] font-medium">Active Theme Mode</p>
              <p className="text-2xl font-bold capitalize text-[var(--text-ink)] mt-0.5">
                {theme}
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] border border-[var(--border-subtle)]">
              localStorage
            </span>
          </div>
        </section>

        {/* Side-by-side Component Showcase */}
        <section className="space-y-4">
          <div>
            <h2 className="text-lg font-semibold text-[var(--text-ink)]">
              Side-by-Side Component States
            </h2>
            <p className="text-xs text-[var(--text-ink-3)]">
              Both themes rendered simultaneously using scoped CSS variable maps.
            </p>
          </div>
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <ThemeShowcasePanel mode="light" />
            <ThemeShowcasePanel mode="dark" />
          </div>
        </section>

        {/* Token Swatches */}
        <section className="space-y-4">
          <div>
            <h2 className="text-lg font-semibold text-[var(--text-ink)]">Token Swatches</h2>
            <p className="text-xs text-[var(--text-ink-3)]">
              Every token defined in src/index.css with Light and Dark values.
            </p>
          </div>
          <div className="space-y-5">
            {TOKEN_GROUPS.map((group) => (
              <div
                key={group.title}
                className="bento-card p-4 sm:p-5 space-y-3"
              >
                <h3 className="text-sm font-semibold text-[var(--text-ink)]">{group.title}</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {group.tokens.map((token) => {
                    const lightVal = THEME_TOKENS.light[token];
                    const darkVal = THEME_TOKENS.dark[token];
                    return (
                      <div
                        key={token}
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-3 space-y-2"
                      >
                        <p className="text-xs font-mono-tabular font-semibold text-[var(--text-ink)] truncate">
                          {token}
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-2 space-y-1.5">
                            <div
                              className="h-6 rounded border border-[var(--border-strong)]"
                              style={{ backgroundColor: lightVal }}
                            />
                            <p className="text-[10px] font-semibold uppercase text-[var(--text-ink-3)]">
                              Light
                            </p>
                            <p className="text-[11px] font-mono-tabular text-[var(--text-ink-2)] truncate">
                              {lightVal}
                            </p>
                          </div>
                          <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-2 space-y-1.5">
                            <div
                              className="h-6 rounded border border-[var(--border-strong)]"
                              style={{ backgroundColor: darkVal }}
                            />
                            <p className="text-[10px] font-semibold uppercase text-[var(--text-ink-3)]">
                              Dark
                            </p>
                            <p className="text-[11px] font-mono-tabular text-[var(--text-ink-2)] truncate">
                              {darkVal}
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* WCAG AA Contrast Table */}
        <section className="bento-card p-4 sm:p-5 space-y-4">
          <div>
            <h2 className="text-lg font-semibold text-[var(--text-ink)]">
              WCAG AA Contrast Verification
            </h2>
            <p className="text-xs text-[var(--text-ink-3)]">
              Minimum 4.5:1 for body text and 3.0:1 for UI/large elements across light and dark palettes.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[var(--text-ink-3)]">
                  <th className="py-2.5 pr-4 font-semibold">Pairing</th>
                  <th className="py-2.5 pr-4 font-semibold">Tokens (FG / BG)</th>
                  <th className="py-2.5 pr-4 font-semibold">Target</th>
                  <th className="py-2.5 pr-4 font-semibold">Light Ratio</th>
                  <th className="py-2.5 font-semibold">Dark Ratio</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {lightContrast.map((lightItem, idx) => {
                  const darkItem = darkContrast[idx];
                  return (
                    <tr key={lightItem.pair.id}>
                      <td className="py-2.5 pr-4 font-medium text-[var(--text-ink)] whitespace-nowrap">
                        {lightItem.pair.label}
                      </td>
                      <td className="py-2.5 pr-4 font-mono-tabular text-[11px] text-[var(--text-ink-2)] whitespace-nowrap">
                        {lightItem.pair.fg} / {lightItem.pair.bg}
                      </td>
                      <td className="py-2.5 pr-4 font-mono-tabular text-[var(--text-ink-3)] whitespace-nowrap">
                        {lightItem.pair.minRatio.toFixed(1)}:1
                      </td>
                      <td className="py-2.5 pr-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono-tabular font-semibold ${
                            lightItem.pass
                              ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                              : 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]'
                          }`}
                        >
                          {lightItem.ratio.toFixed(2)}:1 {lightItem.pass ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="py-2.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono-tabular font-semibold ${
                            darkItem.pass
                              ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                              : 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]'
                          }`}
                        >
                          {darkItem.ratio.toFixed(2)}:1 {darkItem.pass ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
};
