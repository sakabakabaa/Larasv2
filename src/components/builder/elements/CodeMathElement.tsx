import React, { useEffect, useRef, useState } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { Check, Code2, Copy, Sigma } from 'lucide-react';
import type { ActivityElement } from '../../../types/lms';
import { useI18n } from '../../../i18n';

interface CodeMathElementProps {
  element: ActivityElement;
  value: unknown;
  onChange?: (val: string) => void;
  readOnly?: boolean;
}

export const CodeMathElement: React.FC<CodeMathElementProps> = ({
  element,
  value,
  onChange,
  readOnly = false,
}) => {
  const { t } = useI18n();
  const mode = element.stemMode === 'math' ? 'math' : 'code';
  const [copied, setCopied] = useState(false);
  const mathContainerRef = useRef<HTMLDivElement | null>(null);
  const studentMathPreviewRef = useRef<HTMLDivElement | null>(null);

  const allowResponse = Boolean(element.allowStudentResponse || element.points > 0);
  const answerText = typeof value === 'string' ? value : '';
  const codeText = element.codeSnippet ?? '';
  const latexText = element.formulaLatex ?? '';

  // Render lecturer math formula safely via katex.render (trust: false, zero dangerouslySetInnerHTML)
  useEffect(() => {
    if (mode !== 'math' || !mathContainerRef.current) return;
    if (!latexText.trim()) {
      mathContainerRef.current.textContent = '';
      return;
    }
    try {
      katex.render(latexText, mathContainerRef.current, {
        displayMode: true,
        throwOnError: false,
        trust: false,
        strict: 'ignore',
      });
    } catch {
      mathContainerRef.current.textContent = latexText;
    }
  }, [mode, latexText]);

  // Live preview of student's LaTeX answer when in math response mode
  useEffect(() => {
    if (mode !== 'math' || !allowResponse || !studentMathPreviewRef.current) return;
    if (!answerText.trim()) {
      studentMathPreviewRef.current.textContent = '';
      return;
    }
    try {
      katex.render(answerText, studentMathPreviewRef.current, {
        displayMode: false,
        throwOnError: false,
        trust: false,
        strict: 'ignore',
      });
    } catch {
      studentMathPreviewRef.current.textContent = answerText;
    }
  }, [mode, allowResponse, answerText]);

  const handleCopy = async () => {
    const textToCopy = mode === 'code' ? codeText : latexText;
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in restricted iframe
    }
  };

  const codeLines = codeText ? codeText.split('\n') : [];

  return (
    <div className="space-y-3 min-w-0">
      {mode === 'code' ? (
        codeText.trim() ? (
          <div className="rounded-xl border border-[var(--border-subtle)] overflow-hidden bg-[var(--bg-canvas)]">
            <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-ink-2)]">
                <Code2 className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />
                <span className="font-mono uppercase tracking-wide">
                  {element.codeLanguage?.trim() || 'text'}
                </span>
              </div>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-canvas)] transition-colors"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[var(--status-success-fg)]" aria-hidden="true" />
                    <span className="text-[var(--status-success-fg)]">{t('activity.codeMath.copied')}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('activity.codeMath.copy')}</span>
                  </>
                )}
              </button>
            </div>
            <div className="overflow-x-auto p-3.5">
              <pre className="font-mono text-xs sm:text-[13px] leading-relaxed text-[var(--text-ink)] m-0">
                {codeLines.map((line, idx) => (
                  <div key={idx} className="flex gap-3">
                    <span
                      aria-hidden="true"
                      className="select-none font-mono-tabular text-[var(--text-ink-3)] text-right w-7 shrink-0"
                    >
                      {idx + 1}
                    </span>
                    <code className="whitespace-pre flex-1">{line || ' '}</code>
                  </div>
                ))}
              </pre>
            </div>
          </div>
        ) : null
      ) : latexText.trim() ? (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] overflow-hidden">
          <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-ink-2)]">
              <Sigma className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />
              <span>{t('activity.codeMath.mathFormula')}</span>
            </div>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-canvas)] transition-colors"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[var(--status-success-fg)]" aria-hidden="true" />
                  <span className="text-[var(--status-success-fg)]">{t('activity.codeMath.copied')}</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('activity.codeMath.copyLatex')}</span>
                </>
              )}
            </button>
          </div>
          <div className="p-4 overflow-x-auto text-center text-[var(--text-ink)]">
            <div ref={mathContainerRef} />
          </div>
        </div>
      ) : null}

      {/* Optional student response box when allowStudentResponse or points > 0 */}
      {allowResponse && (
        <div className="space-y-2">
          <label className="block text-xs font-medium text-[var(--text-ink-2)]">
            {t(mode === 'code' ? 'activity.codeMath.studentCodeLabel' : 'activity.codeMath.studentMathLabel')}
          </label>
          <textarea
            value={answerText}
            onChange={(e) => onChange?.(e.target.value)}
            disabled={readOnly}
            rows={mode === 'code' ? 6 : 3}
            spellCheck={false}
            placeholder={t(
              mode === 'code'
                ? 'activity.codeMath.studentCodePlaceholder'
                : 'activity.codeMath.studentMathPlaceholder'
            )}
            className="w-full p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] focus:border-[var(--brand-action)] focus:outline-none font-mono text-base sm:text-sm text-[var(--text-ink)] leading-relaxed disabled:opacity-75"
          />
          {mode === 'math' && answerText.trim() && (
            <div className="px-3.5 py-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-center gap-2 overflow-x-auto">
              <span className="text-[11px] font-medium text-[var(--text-ink-3)] shrink-0">
                {t('activity.codeMath.previewLabel')}
              </span>
              <div ref={studentMathPreviewRef} className="text-sm text-[var(--text-ink)]" />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
