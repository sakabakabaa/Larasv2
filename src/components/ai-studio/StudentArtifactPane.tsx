import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Check,
  ChevronDown,
  Copy,
  Download,
  Layers,
  Maximize2,
  Minimize2,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import { VisualBlocksPreviewStage } from '../ai/VisualBlocksPreviewStage';
import { AnimatedPopover } from '../motion';
import { useI18n } from '../../i18n';
import { StudioChartRenderer } from './StudioChartRenderer';
import {
  extractStudentThreadArtifacts,
  type StudentInteractivePracticeArtifact,
  type StudentStudioArtifact,
} from './studioArtifacts';

export { extractStudentThreadArtifacts };
export type { StudentInteractivePracticeArtifact, StudentStudioArtifact };

interface StudentArtifactPaneProps {
  artifacts: StudentStudioArtifact[];
  activeArtifact: StudentStudioArtifact;
  onSelectArtifact: (artifactId: string) => void;
  onClose: () => void;
  wide: boolean;
  onToggleWide: () => void;
  showWidthToggle?: boolean;
  onAskFollowUp: (prompt: string) => void;
  onGenerateFreshPractice?: () => void;
  freshPracticeBusy?: boolean;
}

function getBadge(artifact: StudentStudioArtifact, isEn: boolean) {
  if (artifact.kind === 'chart') {
    return { label: isEn ? 'Chart' : 'Grafik', icon: BarChart3 };
  }
  if (artifact.kind === 'svg') {
    return { label: isEn ? 'Diagram' : 'Diagram', icon: Sparkles };
  }
  return {
    label: isEn ? 'Interactive Practice' : 'Latihan Interaktif',
    icon: Layers,
  };
}

export const StudentArtifactPane: React.FC<StudentArtifactPaneProps> = ({
  artifacts,
  activeArtifact,
  onSelectArtifact,
  onClose,
  wide,
  onToggleWide,
  showWidthToggle = true,
  onAskFollowUp,
  onGenerateFreshPractice,
  freshPracticeBusy = false,
}) => {
  const { locale } = useI18n();
  const isEn = locale === 'en';

  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [copiedSvg, setCopiedSvg] = useState(false);
  const switcherRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!switcherOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setSwitcherOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [switcherOpen]);

  const badge = getBadge(activeArtifact, isEn);
  const BadgeIcon = badge.icon;

  const handleCopySvg = async (svg: string) => {
    try {
      await navigator.clipboard.writeText(svg);
      setCopiedSvg(true);
      setTimeout(() => setCopiedSvg(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadSvg = (svg: string, title: string) => {
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48) || 'diagram'}.svg`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="h-full flex flex-col bg-[var(--bg-surface)] overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0 flex-1 flex items-center gap-2">
          <span className="w-7 h-7 rounded-lg bg-[var(--brand-tint)] text-[var(--brand-text)] inline-flex items-center justify-center shrink-0">
            <BadgeIcon className="w-3.5 h-3.5" aria-hidden="true" />
          </span>

          <div ref={switcherRef} className="min-w-0 flex-1 relative">
            {artifacts.length > 1 ? (
              <button
                type="button"
                onClick={() => setSwitcherOpen((v) => !v)}
                className="max-w-full inline-flex items-center gap-1.5 text-left"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-xs sm:text-sm font-bold text-[var(--text-ink)] truncate">
                      {activeArtifact.title}
                    </h2>
                    <ChevronDown
                      className={`w-3.5 h-3.5 text-[var(--text-ink-3)] shrink-0 transition-transform ${
                        switcherOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </div>
                  <p className="text-[11px] text-[var(--text-ink-3)] truncate">
                    {badge.label} · {artifacts.findIndex((a) => a.id === activeArtifact.id) + 1}/
                    {artifacts.length}
                  </p>
                </div>
              </button>
            ) : (
              <div className="min-w-0">
                <h2 className="text-xs sm:text-sm font-bold text-[var(--text-ink)] truncate">
                  {activeArtifact.title}
                </h2>
                <p className="text-[11px] text-[var(--text-ink-3)] truncate">
                  {badge.label}
                  {activeArtifact.subtitle ? ` · ${activeArtifact.subtitle}` : ''}
                </p>
              </div>
            )}

            <AnimatedPopover
              open={switcherOpen}
              placement="bottom-left"
              role="menu"
              className="absolute top-full left-0 mt-1.5 w-72 max-w-[80vw] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl p-1.5 z-40 space-y-0.5 max-h-64 overflow-y-auto"
            >
              {artifacts.map((art, idx) => {
                const b = getBadge(art, isEn);
                const ArtIcon = b.icon;
                const active = art.id === activeArtifact.id;
                return (
                  <button
                    key={art.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onSelectArtifact(art.id);
                      setSwitcherOpen(false);
                    }}
                    className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-left text-xs transition-colors ${
                      active
                        ? 'bg-[var(--brand-tint)] text-[var(--brand-text)] font-semibold'
                        : 'text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
                    }`}
                  >
                    <ArtIcon className="w-3.5 h-3.5 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate">{art.title}</p>
                      <p className="text-[10px] text-[var(--text-ink-3)]">
                        #{idx + 1} · {b.label}
                      </p>
                    </div>
                  </button>
                );
              })}
            </AnimatedPopover>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {showWidthToggle && (
            <button
              type="button"
              onClick={onToggleWide}
              aria-label={
                wide
                  ? isEn
                    ? 'Narrow panel'
                    : 'Perkecil panel'
                  : isEn
                    ? 'Expand panel'
                    : 'Perlebar panel'
              }
              className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
            >
              {wide ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={isEn ? 'Close panel' : 'Tutup panel'}
            className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 bg-[var(--bg-canvas)] space-y-4">
        {activeArtifact.kind === 'practice' && (
          <VisualBlocksPreviewStage
            elements={activeArtifact.elements}
            activities={activeArtifact.activities}
            courseId={activeArtifact.courseId}
            compact={false}
          />
        )}

        {activeArtifact.kind === 'chart' && <StudioChartRenderer spec={activeArtifact.spec} />}

        {activeArtifact.kind === 'svg' && (
          <div className="space-y-3">
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => void handleCopySvg(activeArtifact.svg)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
              >
                {copiedSvg ? (
                  <>
                    <Check className="w-3 h-3 text-[var(--semantic-success)]" />
                    <span>{isEn ? 'Copied' : 'Disalin'}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>SVG</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => handleDownloadSvg(activeArtifact.svg, activeArtifact.title)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
              >
                <Download className="w-3 h-3" />
                <span>{isEn ? 'Download' : 'Unduh'}</span>
              </button>
            </div>
            <div
              className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex items-center justify-center overflow-auto"
              dangerouslySetInnerHTML={{ __html: activeArtifact.svg }}
            />
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="px-4 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={() =>
            onAskFollowUp(
              activeArtifact.kind === 'practice'
                ? isEn
                  ? `Explain any tricky concepts from "${activeArtifact.title}" step by step: `
                  : `Jelaskan konsep sulit dari "${activeArtifact.title}" langkah demi langkah: `
                : isEn
                  ? `Explain "${activeArtifact.title}" step by step: `
                  : `Jelaskan "${activeArtifact.title}" langkah demi langkah: `
            )
          }
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:border-[var(--border-strong)] transition-colors"
        >
          <Sparkles className="w-3.5 h-3.5 text-[var(--brand-text)]" />
          <span>
            {activeArtifact.kind === 'practice'
              ? isEn
                ? 'Ask AI about this'
                : 'Tanya AI tentang ini'
              : isEn
                ? 'Ask about this'
                : 'Tanya tentang ini'}
          </span>
        </button>

        {activeArtifact.kind === 'practice' && onGenerateFreshPractice && (
          <button
            type="button"
            disabled={freshPracticeBusy}
            onClick={onGenerateFreshPractice}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--brand-action)] text-white text-xs font-semibold hover:bg-[var(--brand-action-hover)] disabled:opacity-50 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${freshPracticeBusy ? 'animate-spin' : ''}`} />
            <span>
              {freshPracticeBusy
                ? isEn
                  ? 'Generating…'
                  : 'Membuat…'
                : isEn
                  ? 'New 5 Exercises'
                  : '5 Soal Baru'}
            </span>
          </button>
        )}
      </div>
    </div>
  );
};
