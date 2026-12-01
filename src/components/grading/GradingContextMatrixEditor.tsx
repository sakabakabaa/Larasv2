import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  FileText,
  GitBranch,
  GripVertical,
  LayoutGrid,
  Loader2,
  NotebookPen,
  Plus,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  Target,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import { api } from '../../data/api';
import { useI18n } from '../../i18n';
import type {
  Assignment,
  AssignmentGradingRule,
  ContextLinkRole,
  ContextMaterialScope,
  ContextMatrixPayload,
  ContextSourceItem,
  ContextSourceType,
  Course,
  GradingContextLink,
  GradingLecturerNotes,
  GradingRuleType,
} from '../../types/lms';
import {
  DEFAULT_CRITERION_TOKEN_LIMIT,
  computeCriterionBudgets,
  estimateTokens,
  extractScopedMaterialExcerpt,
  findUnassessedRpsOutcomes,
  nextLinkRole,
} from '../../shared/gradingContextMatrix';
import { Select } from '../ui/controls';

interface GradingContextMatrixEditorProps {
  course: Course;
  assignment: Assignment;
  onApproved?: (payload: ContextMatrixPayload) => void;
}

const ROLE_STYLE: Record<
  ContextLinkRole,
  { stroke: string; dash: string; badgeClass: string; short: string }
> = {
  judge_against: {
    stroke: '#2563eb',
    dash: '',
    badgeClass: 'border-blue-500/40 bg-blue-500/10 text-blue-600 dark:text-blue-400',
    short: 'J',
  },
  check_content: {
    stroke: '#16a34a',
    dash: '8 5',
    badgeClass: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
    short: 'C',
  },
  align_to: {
    stroke: '#9333ea',
    dash: '2 5',
    badgeClass: 'border-purple-500/40 bg-purple-500/10 text-purple-700 dark:text-purple-400',
    short: 'A',
  },
};

const SOURCE_GROUP_ORDER: ContextSourceType[] = [
  'rps_outcome',
  'course_material',
  'standard',
  'lecturer_note',
];

function defaultRoleForSourceType(type: ContextSourceType): ContextLinkRole {
  if (type === 'rps_outcome') return 'align_to';
  if (type === 'course_material') return 'check_content';
  return 'judge_against';
}

interface EdgePathSpec {
  id: string;
  link: GradingContextLink;
  d: string;
  midX: number;
  midY: number;
}

export const GradingContextMatrixEditor: React.FC<GradingContextMatrixEditorProps> = ({
  course,
  assignment,
  onApproved,
}) => {
  const { pushToast } = useLMS();
  const { t, locale } = useI18n();

  const [loading, setLoading] = useState(true);
  const [payload, setPayload] = useState<ContextMatrixPayload | null>(null);
  const [links, setLinks] = useState<GradingContextLink[]>([]);
  const [rules, setRules] = useState<AssignmentGradingRule[]>([]);
  const [lecturerNotes, setLecturerNotes] = useState<GradingLecturerNotes>({
    modelAnswer: '',
    sampleResponses: [],
    includeCommonErrors: true,
  });
  const [thresholdOverride, setThresholdOverride] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);

  const [viewMode, setViewMode] = useState<'graph' | 'matrix'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'matrix' : 'graph'
  );
  const [selectedCriterionId, setSelectedCriterionId] = useState<string>(
    assignment.rubric[0]?.id ?? ''
  );
  const [selectedLinkId, setSelectedLinkId] = useState<string | null>(null);
  const [draggingSource, setDraggingSource] = useState<ContextSourceItem | null>(null);
  const [dropTargetCriterionId, setDropTargetCriterionId] = useState<string | null>(null);

  // Filters for CEFR / Standards
  const [stdLevelFilter, setStdLevelFilter] = useState<string>('B1');
  const [stdSkillFilter, setStdSkillFilter] = useState<string>('all');

  // Source search / "linked only" filter shared by the Graph list and the Matrix table
  const [sourceQuery, setSourceQuery] = useState('');
  const [linkedOnly, setLinkedOnly] = useState(false);

  // Inspector "Add a source" dropdown
  const [addSourceQuery, setAddSourceQuery] = useState('');
  const [addSourceId, setAddSourceId] = useState<string>('');
  const [addSourceRole, setAddSourceRole] = useState<ContextLinkRole>('judge_against');

  // Modals / Drawers
  const [showCustomStandardModal, setShowCustomStandardModal] = useState(false);
  const [customStdForm, setCustomStdForm] = useState({
    code: '',
    title: '',
    framework: 'Custom',
    level: '',
    skill: '',
    descriptorsText: '',
  });
  const [savingCustomStd, setSavingCustomStd] = useState(false);
  const [showNotesEditor, setShowNotesEditor] = useState(false);

  // Action busy states
  const [saving, setSaving] = useState(false);
  const [proposing, setProposing] = useState(false);
  const [approvingMode, setApprovingMode] = useState<'matrix' | 'rubric_only' | null>(null);

  // Graph SVG measurement refs
  const graphContainerRef = useRef<HTMLDivElement | null>(null);
  const sourceNodeRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const criterionNodeRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const [edgePaths, setEdgePaths] = useState<EdgePathSpec[]>([]);
  const [svgSize, setSvgSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  // Refs keep the loader independent of values that change while the lecturer works. If the loader
  // depended on selectedCriterionId (set on every drop or click) or on pushToast, each selection would
  // re-run the fetch and overwrite the unsaved links with the server copy, so dragged links vanished.
  const rubricRef = useRef(assignment.rubric);
  rubricRef.current = assignment.rubric;
  const pushToastRef = useRef(pushToast);
  pushToastRef.current = pushToast;

  const hydratePayload = useCallback((data: ContextMatrixPayload) => {
    setPayload(data);
    setLinks(data.links);
    setRules(data.rules);
    setLecturerNotes(data.matrix.lecturerNotes);
    setThresholdOverride(data.matrix.confidenceThresholdOverride);
    setDirty(false);
    setSelectedCriterionId((prev) => prev || rubricRef.current[0]?.id || '');
  }, []);

  const courseId = course.id;
  const assignmentId = assignment.id;
  const fetchMatrix = useCallback(async () => {
    setLoading(true);
    const res = await api.gradingContextMatrix.get(courseId, assignmentId);
    setLoading(false);
    if (!res.ok) {
      pushToastRef.current(res.error.message, 'error');
      return;
    }
    hydratePayload(res.data);
  }, [courseId, assignmentId, hydratePayload]);

  useEffect(() => {
    void fetchMatrix();
  }, [fetchMatrix]);

  // Keep selectedCriterionId valid when assignment changes
  useEffect(() => {
    if (assignment.rubric.length > 0 && !assignment.rubric.some((c) => c.id === selectedCriterionId)) {
      setSelectedCriterionId(assignment.rubric[0].id);
    }
  }, [assignment.rubric, selectedCriterionId]);

  // Build live source list including local unsaved lecturerNotes edits
  const sources = useMemo<ContextSourceItem[]>(() => {
    const base = (payload?.sources ?? []).filter((s) => s.sourceType !== 'lecturer_note');
    const noteItems: ContextSourceItem[] = [];
    if (lecturerNotes.modelAnswer.trim()) {
      noteItems.push({
        id: 'note:model_answer',
        sourceType: 'lecturer_note',
        code: 'MODEL',
        title: locale === 'id' ? 'Jawaban Model' : 'Model Answer',
        subtitle: lecturerNotes.modelAnswer.slice(0, 70),
        categoryGroup: 'notes',
        contentPreview: lecturerNotes.modelAnswer,
        fullTextLength: lecturerNotes.modelAnswer.length,
        estimatedTokens: estimateTokens(lecturerNotes.modelAnswer),
      });
    }
    for (const sample of lecturerNotes.sampleResponses) {
      if (!sample.text.trim()) continue;
      const body = `${sample.label}${sample.levelLabel ? ` (${sample.levelLabel})` : ''}\n${sample.text}`;
      noteItems.push({
        id: `note:sample:${sample.id}`,
        sourceType: 'lecturer_note',
        code: 'SAMPLE',
        title: sample.label || 'Sample',
        subtitle: sample.levelLabel || undefined,
        categoryGroup: 'notes',
        contentPreview: body,
        fullTextLength: body.length,
        estimatedTokens: estimateTokens(body),
      });
    }
    if (lecturerNotes.includeCommonErrors && (assignment.commonErrors ?? []).length > 0) {
      const body = (assignment.commonErrors ?? []).map((e, i) => `${i + 1}. ${e}`).join('\n');
      noteItems.push({
        id: 'note:common_errors',
        sourceType: 'lecturer_note',
        code: 'ERRORS',
        title: locale === 'id' ? 'Kesalahan Umum Tugas' : 'Common Errors List',
        subtitle: `${assignment.commonErrors?.length ?? 0} items`,
        categoryGroup: 'notes',
        contentPreview: body,
        fullTextLength: body.length,
        estimatedTokens: estimateTokens(body),
      });
    }
    return [...base, ...noteItems];
  }, [payload?.sources, lecturerNotes, assignment.commonErrors, locale]);

  const sourceById = useMemo(() => new Map(sources.map((s) => [s.id, s])), [sources]);

  // Visible sources in Graph left column (standards filtered by level/skill, but always include any linked standards)
  const linkedSourceIds = useMemo(() => new Set(links.map((l) => l.sourceId)), [links]);

  const visibleSourcesByGroup = useMemo(() => {
    const grouped: Record<ContextSourceType, ContextSourceItem[]> = {
      rps_outcome: [],
      course_material: [],
      standard: [],
      lecturer_note: [],
    };
    const q = sourceQuery.trim().toLowerCase();
    for (const src of sources) {
      if (q && !src.title.toLowerCase().includes(q)) continue;
      if (linkedOnly && !linkedSourceIds.has(src.id)) continue;
      if (src.sourceType === 'standard') {
        const isLinked = linkedSourceIds.has(src.id);
        const level = typeof src.metadata?.level === 'string' ? src.metadata.level : '';
        const skill = typeof src.metadata?.skill === 'string' ? src.metadata.skill : '';
        const isCustom = src.metadata?.isBuiltin === false;
        const levelOk =
          stdLevelFilter === 'all' ||
          (stdLevelFilter === 'custom' ? isCustom : level === stdLevelFilter);
        const skillOk = stdSkillFilter === 'all' || skill === stdSkillFilter || isCustom;
        if (isLinked || (levelOk && skillOk)) {
          grouped.standard.push(src);
        }
      } else {
        grouped[src.sourceType].push(src);
      }
    }
    return grouped;
  }, [sources, linkedSourceIds, stdLevelFilter, stdSkillFilter, sourceQuery, linkedOnly]);

  const visibleSourceCount = SOURCE_GROUP_ORDER.reduce(
    (n, g) => n + visibleSourcesByGroup[g].length,
    0
  );

  const sourceFilterBar = (
    <div className="flex flex-wrap items-center gap-2">
      <input
        type="search"
        value={sourceQuery}
        onChange={(e) => setSourceQuery(e.target.value)}
        placeholder={t('contextMatrix.sourceSearch.placeholder')}
        aria-label={t('contextMatrix.sourceSearch.placeholder')}
        className="flex-1 min-w-[140px] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-ink)]"
      />
      <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-ink)]">
        <input
          type="checkbox"
          checked={linkedOnly}
          onChange={(e) => setLinkedOnly(e.target.checked)}
        />
        {t('contextMatrix.sourceSearch.linkedOnly')}
      </label>
      <span className="text-[11px] text-[var(--text-muted)] tabular-nums" aria-live="polite">
        {t('contextMatrix.sourceSearch.count', { shown: visibleSourceCount, total: sources.length })}
      </span>
    </div>
  );

  const criterionBudgets = useMemo(
    () =>
      computeCriterionBudgets({
        rubric: assignment.rubric,
        links,
        sourceById,
      }),
    [assignment.rubric, links, sourceById]
  );

  const unassessedOutcomes = useMemo(
    () =>
      findUnassessedRpsOutcomes({
        cpmkOutcomes: course.cpmkOutcomes ?? [],
        subCpmkOutcomes: course.subCpmkOutcomes ?? [],
        links,
      }),
    [course.cpmkOutcomes, course.subCpmkOutcomes, links]
  );

  // Link manipulation helpers (synchronized across Graph, Matrix, and Inspector)
  const upsertLink = useCallback(
    (criterionId: string, source: ContextSourceItem, role?: ContextLinkRole) => {
      const resolvedRole = role ?? defaultRoleForSourceType(source.sourceType);
      setLinks((prev) => {
        const existingIdx = prev.findIndex(
          (l) => l.criterionId === criterionId && l.sourceId === source.id
        );
        if (existingIdx >= 0) {
          const next = [...prev];
          next[existingIdx] = { ...next[existingIdx], role: resolvedRole };
          return next;
        }
        return [
          ...prev,
          {
            id: `local-${criterionId}-${source.id}-${Date.now()}`,
            criterionId,
            sourceType: source.sourceType,
            sourceId: source.id,
            role: resolvedRole,
            scope: null,
          },
        ];
      });
      setDirty(true);
    },
    []
  );

  const removeLinkById = useCallback((linkId: string) => {
    setLinks((prev) => prev.filter((l) => l.id !== linkId));
    setSelectedLinkId((prev) => (prev === linkId ? null : prev));
    setDirty(true);
  }, []);

  const updateLinkRole = useCallback((linkId: string, role: ContextLinkRole) => {
    setLinks((prev) => prev.map((l) => (l.id === linkId ? { ...l, role } : l)));
    setDirty(true);
  }, []);

  const updateLinkScope = useCallback((linkId: string, scope: ContextMaterialScope) => {
    setLinks((prev) => prev.map((l) => (l.id === linkId ? { ...l, scope } : l)));
    setDirty(true);
  }, []);

  const cycleMatrixCell = useCallback(
    (criterionId: string, source: ContextSourceItem) => {
      setLinks((prev) => {
        const existing = prev.find(
          (l) => l.criterionId === criterionId && l.sourceId === source.id
        );
        const nextRole = nextLinkRole(existing?.role ?? null);
        if (!nextRole) {
          return prev.filter(
            (l) => !(l.criterionId === criterionId && l.sourceId === source.id)
          );
        }
        if (existing) {
          return prev.map((l) =>
            l.id === existing.id ? { ...l, role: nextRole } : l
          );
        }
        return [
          ...prev,
          {
            id: `local-${criterionId}-${source.id}-${Date.now()}`,
            criterionId,
            sourceType: source.sourceType,
            sourceId: source.id,
            role: nextRole,
            scope: null,
          },
        ];
      });
      setDirty(true);
    },
    []
  );

  // Delete / Backspace keyboard handler for selected graph line
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!selectedLinkId) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        removeLinkById(selectedLinkId);
      } else if (e.key === 'Escape') {
        setSelectedLinkId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedLinkId, removeLinkById]);

  // Measure SVG bezier edges in Graph view
  const recomputeEdgePaths = useCallback(() => {
    const container = graphContainerRef.current;
    if (!container || viewMode !== 'graph') return;
    const containerRect = container.getBoundingClientRect();
    setSvgSize({
      width: container.scrollWidth,
      height: container.scrollHeight,
    });

    const computed: EdgePathSpec[] = [];
    for (const link of links) {
      const srcEl = sourceNodeRefs.current.get(link.sourceId);
      const critEl = criterionNodeRefs.current.get(link.criterionId);
      if (!srcEl || !critEl) continue;
      const sRect = srcEl.getBoundingClientRect();
      const cRect = critEl.getBoundingClientRect();
      const x1 = sRect.right - containerRect.left;
      // Sources live in a scrollable list; when one is scrolled out of view, pin the line to the list edge
      // instead of drawing it into empty space.
      const listRect = srcEl.parentElement?.getBoundingClientRect();
      const rawY1 = sRect.top + sRect.height / 2;
      const clampedY1 = listRect
        ? Math.min(Math.max(rawY1, listRect.top + 6), listRect.bottom - 6)
        : rawY1;
      const y1 = clampedY1 - containerRect.top;
      const x2 = cRect.left - containerRect.left;
      const y2 = cRect.top + cRect.height / 2 - containerRect.top;
      const dx = Math.max(40, Math.abs(x2 - x1) * 0.45);
      const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
      computed.push({
        id: link.id,
        link,
        d,
        midX: (x1 + x2) / 2,
        midY: (y1 + y2) / 2,
      });
    }
    setEdgePaths(computed);
  }, [links, viewMode]);

  useLayoutEffect(() => {
    recomputeEdgePaths();
  }, [recomputeEdgePaths, visibleSourcesByGroup, rules, showNotesEditor]);

  useEffect(() => {
    if (viewMode !== 'graph') return;
    const container = graphContainerRef.current;
    if (!container) return;
    const observer = new ResizeObserver(() => recomputeEdgePaths());
    observer.observe(container);
    const onResize = () => recomputeEdgePaths();
    window.addEventListener('resize', onResize);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, [viewMode, recomputeEdgePaths]);

  // Save, Propose, Approve handlers
  const persistMatrix = async (): Promise<ContextMatrixPayload | null> => {
    setSaving(true);
    const res = await api.gradingContextMatrix.save(course.id, assignment.id, {
      links: links.map((l) => ({
        criterionId: l.criterionId,
        sourceType: l.sourceType,
        sourceId: l.sourceId,
        role: l.role,
        scope: l.scope ?? null,
      })),
      rules: rules.map((r) => ({
        id: r.id,
        ruleType: r.ruleType,
        criterionId: r.criterionId ?? null,
        enabled: r.enabled,
        label: r.label,
        params: r.params,
      })),
      lecturerNotes,
      confidenceThresholdOverride: thresholdOverride,
    });
    setSaving(false);
    if (!res.ok) {
      pushToast(res.error.message, 'error');
      return null;
    }
    hydratePayload(res.data);
    return res.data;
  };

  const handleSaveDraft = async () => {
    const saved = await persistMatrix();
    if (saved) pushToast(t('contextMatrix.savedToast'), 'success');
  };

  const handleProposeFromRps = async () => {
    setProposing(true);
    const res = await api.gradingContextMatrix.propose(course.id, assignment.id);
    setProposing(false);
    if (!res.ok) {
      pushToast(res.error.message, 'error');
      return;
    }
    hydratePayload(res.data.payload);
    pushToast(t('contextMatrix.proposedToast'), 'info');
  };

  const handleApprove = async (mode: 'matrix' | 'rubric_only') => {
    setApprovingMode(mode);
    if (dirty) {
      const saved = await persistMatrix();
      if (!saved) {
        setApprovingMode(null);
        return;
      }
    }
    const res = await api.gradingContextMatrix.approve(course.id, assignment.id, mode);
    setApprovingMode(null);
    if (!res.ok) {
      pushToast(res.error.message, 'error');
      return;
    }
    hydratePayload(res.data);
    pushToast(
      mode === 'rubric_only'
        ? t('contextMatrix.approvedRubricOnlyToast')
        : t('contextMatrix.approvedToast'),
      'success'
    );
    onApproved?.(res.data);
  };

  const handleCreateCustomStandard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customStdForm.title.trim() || !customStdForm.descriptorsText.trim()) return;
    setSavingCustomStd(true);
    const res = await api.gradingContextMatrix.createStandard(course.id, {
      code: customStdForm.code.trim() || undefined,
      title: customStdForm.title.trim(),
      framework: customStdForm.framework.trim() || 'Custom',
      level: customStdForm.level.trim() || undefined,
      skill: customStdForm.skill.trim() || undefined,
      descriptorsText: customStdForm.descriptorsText.trim(),
    });
    setSavingCustomStd(false);
    if (!res.ok) {
      pushToast(res.error.message, 'error');
      return;
    }
    pushToast(t('contextMatrix.standards.createdToast'), 'success');
    setCustomStdForm({
      code: '',
      title: '',
      framework: 'Custom',
      level: '',
      skill: '',
      descriptorsText: '',
    });
    setShowCustomStandardModal(false);
    setStdLevelFilter('custom');
    await fetchMatrix();
  };

  const handleAddRule = (ruleType: GradingRuleType) => {
    const defaultParams: AssignmentGradingRule['params'] =
      ruleType === 'late_penalty_per_day'
        ? { penaltyPointsPerDay: 5, maxPenaltyPoints: 25 }
        : ruleType === 'cap_level_on_condition'
          ? {
              condition: 'word_count_lt',
              minWords: 120,
              maxLevelLabel: assignment.rubric[0]?.levels[1]?.label ?? 'Developing',
            }
          : ruleType === 'require_elements'
            ? { requiredElements: [], missingAction: 'flag_review' }
            : ruleType === 'force_review_on_condition'
              ? { condition: 'word_count_lt', minWords: 80 }
              : { blockConditions: ['off_topic', 'wrong_language', 'prompt_injection'] };

    setRules((prev) => [
      ...prev,
      {
        id: `rule-${Date.now()}-${prev.length}`,
        ruleType,
        criterionId: ruleType === 'cap_level_on_condition' ? selectedCriterionId || null : null,
        enabled: true,
        label: t(`contextMatrix.rules.type.${ruleType}`),
        params: defaultParams,
      },
    ]);
    setDirty(true);
  };

  const selectedCriterion = assignment.rubric.find((c) => c.id === selectedCriterionId) ?? null;
  const selectedCriterionLinks = useMemo(
    () => links.filter((l) => l.criterionId === selectedCriterionId),
    [links, selectedCriterionId]
  );
  const selectedLink = useMemo(
    () => links.find((l) => l.id === selectedLinkId) ?? null,
    [links, selectedLinkId]
  );

  const effectiveThreshold =
    thresholdOverride ?? payload?.matrix.courseDefaultConfidenceThreshold ?? 70;

  const statusBadgeClass = (status: ContextMatrixPayload['matrix']['status']) => {
    if (status === 'approved' || status === 'approved_rubric_only') {
      return 'border-[var(--semantic-success)]/40 bg-[var(--semantic-success)]/10 text-[var(--semantic-success)]';
    }
    if (status === 'proposed') {
      return 'border-[var(--brand-action)]/40 bg-[var(--brand-action)]/10 text-[var(--brand-action)]';
    }
    return 'border-[var(--semantic-warning)]/40 bg-[var(--semantic-warning)]/10 text-[var(--semantic-warning)]';
  };

  if (loading && !payload) {
    return (
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-10 flex items-center justify-center gap-2 text-sm text-[var(--text-muted)]">
        <Loader2 className="w-5 h-5 animate-spin text-[var(--brand-action)]" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Toolbar */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold text-[var(--text-ink)]">
                {t('contextMatrix.title')}
              </h2>
              {payload && (
                <span
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium ${statusBadgeClass(
                    dirty ? 'draft' : payload.matrix.status
                  )}`}
                >
                  {!dirty &&
                  (payload.matrix.status === 'approved' ||
                    payload.matrix.status === 'approved_rubric_only') ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5" />
                  )}
                  {dirty
                    ? t('contextMatrix.unsavedChanges')
                    : t(`contextMatrix.status.${payload.matrix.status}`)}
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--text-muted)] max-w-3xl">
              {t('contextMatrix.subtitle')}
            </p>
          </div>

          {/* View toggle + primary actions */}
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-0.5"
              role="group"
            >
              <button
                type="button"
                onClick={() => setViewMode('graph')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors min-h-[36px] ${
                  viewMode === 'graph'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-ink)]'
                }`}
              >
                <GitBranch className="w-3.5 h-3.5" />
                <span>{t('contextMatrix.viewGraph')}</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('matrix')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors min-h-[36px] ${
                  viewMode === 'matrix'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-ink)]'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>{t('contextMatrix.viewMatrix')}</span>
              </button>
            </div>

            <button
              type="button"
              disabled={proposing}
              onClick={() => void handleProposeFromRps()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-xs font-medium text-[var(--text-ink)] hover:bg-[var(--bg-canvas)] disabled:opacity-50 min-h-[38px]"
            >
              {proposing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 text-[var(--brand-action)]" />
              )}
              <span>{proposing ? t('contextMatrix.proposing') : t('contextMatrix.proposeFromRps')}</span>
            </button>

            <button
              type="button"
              disabled={saving || !dirty}
              onClick={() => void handleSaveDraft()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-ink)] hover:bg-[var(--bg-canvas)] disabled:opacity-45 min-h-[38px]"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>{saving ? t('contextMatrix.saving') : t('contextMatrix.saveDraft')}</span>
            </button>

            <button
              type="button"
              disabled={approvingMode !== null}
              onClick={() => void handleApprove('rubric_only')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-canvas)] disabled:opacity-50 min-h-[38px]"
            >
              {approvingMode === 'rubric_only' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{t('contextMatrix.approveRubricOnly')}</span>
            </button>

            <button
              type="button"
              disabled={approvingMode !== null}
              onClick={() => void handleApprove('matrix')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-action)] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50 min-h-[38px]"
            >
              {approvingMode === 'matrix' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5" />
              )}
              <span>{t('contextMatrix.approveMatrix')}</span>
            </button>
          </div>
        </div>

        {/* Role Legend (Color + Stroke Style) & Active Provider Notice */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-3">
          <div className="flex flex-wrap items-center gap-4 text-xs">
            {(['judge_against', 'check_content', 'align_to'] as ContextLinkRole[]).map((role) => (
              <div key={role} className="inline-flex items-center gap-2">
                <svg width="28" height="8" aria-hidden="true">
                  <line
                    x1="0"
                    y1="4"
                    x2="28"
                    y2="4"
                    stroke={ROLE_STYLE[role].stroke}
                    strokeWidth="2.5"
                    strokeDasharray={ROLE_STYLE[role].dash}
                    strokeLinecap="round"
                  />
                </svg>
                <span className="font-medium text-[var(--text-ink)]">
                  {t(`contextMatrix.role.${role}`)}
                </span>
              </div>
            ))}
          </div>

          {payload && (
            <span className="text-[11px] text-[var(--text-muted)]">
              {t('contextMatrix.providerNotice', {
                provider: payload.activeProvider.providerName,
                model: payload.activeProvider.model,
              })}
            </span>
          )}
        </div>
      </div>

      {/* Unassessed RPS Outcomes Warning */}
      {unassessedOutcomes.length > 0 && (
        <div className="rounded-xl border border-[var(--semantic-warning)]/35 bg-[var(--semantic-warning)]/10 px-4 py-3 flex items-start gap-2.5 text-xs">
          <AlertTriangle className="w-4 h-4 text-[var(--semantic-warning)] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-semibold text-[var(--text-ink)]">
              {t('contextMatrix.unassessed.title', { count: unassessedOutcomes.length })}
            </div>
            <p className="text-[var(--text-muted)]">{t('contextMatrix.unassessed.desc')}</p>
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {unassessedOutcomes.map((o) => (
                <span
                  key={`${o.kind}-${o.code}`}
                  className="inline-flex items-center rounded-md border border-[var(--semantic-warning)]/40 bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-ink)]"
                  title={o.description}
                >
                  {o.code}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Selected Edge Action Bar (Graph View) */}
      {viewMode === 'graph' && selectedLink && (
        <div className="rounded-xl border border-[var(--brand-action)]/40 bg-[var(--bg-surface)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
          <div className="text-xs text-[var(--text-ink)] flex flex-wrap items-center gap-2">
            <span className="font-semibold">{t('contextMatrix.edge.selected')}:</span>
            <span>{sourceById.get(selectedLink.sourceId)?.title ?? selectedLink.sourceId}</span>
            <span className="text-[var(--text-muted)]">→</span>
            <span>
              {assignment.rubric.find((c) => c.id === selectedLink.criterionId)?.title ??
                selectedLink.criterionId}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(['judge_against', 'check_content', 'align_to'] as ContextLinkRole[]).map((role) => (
              <button
                key={role}
                type="button"
                onClick={() => updateLinkRole(selectedLink.id, role)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                  selectedLink.role === role
                    ? ROLE_STYLE[role].badgeClass
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-muted)] hover:text-[var(--text-ink)]'
                }`}
              >
                {t(`contextMatrix.role.${role}`)}
              </button>
            ))}
            <button
              type="button"
              onClick={() => removeLinkById(selectedLink.id)}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--semantic-danger)]/40 bg-[var(--semantic-danger)]/10 px-2.5 py-1 text-xs font-medium text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger)]/15"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{t('contextMatrix.inspector.removeLink')}</span>
            </button>
          </div>
        </div>
      )}

      {/* ================= VIEW 1: GRAPH VIEW (3 COLUMNS + SVG BEZIERS) ================= */}
      {viewMode === 'graph' && (
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3 overflow-x-auto">
          <p className="text-xs text-[var(--text-muted)]">{t('contextMatrix.viewHintGraph')}</p>

          <div
            ref={graphContainerRef}
            className="relative grid grid-cols-1 lg:grid-cols-[minmax(250px,1.1fr)_minmax(260px,1.15fr)_minmax(260px,1fr)] gap-8 min-w-[760px]"
          >
            {/* Dynamic SVG Bezier Lines Overlay */}
            <svg
              className="pointer-events-none absolute inset-0 z-10 hidden lg:block"
              width={svgSize.width}
              height={svgSize.height}
            >
              {edgePaths.map((edge) => {
                const style = ROLE_STYLE[edge.link.role];
                const isSelected = selectedLinkId === edge.id;
                const isRelatedToSelectedCriterion =
                  edge.link.criterionId === selectedCriterionId;
                return (
                  <g key={edge.id} className="pointer-events-auto cursor-pointer">
                    {/* Invisible wide hit target */}
                    <path
                      d={edge.d}
                      fill="none"
                      stroke="transparent"
                      strokeWidth="14"
                      onClick={() => setSelectedLinkId(isSelected ? null : edge.id)}
                    />
                    <path
                      d={edge.d}
                      fill="none"
                      stroke={style.stroke}
                      strokeWidth={isSelected ? 3.5 : isRelatedToSelectedCriterion ? 2.5 : 1.75}
                      strokeDasharray={style.dash}
                      strokeLinecap="round"
                      opacity={isSelected || isRelatedToSelectedCriterion ? 0.95 : 0.45}
                      onClick={() => setSelectedLinkId(isSelected ? null : edge.id)}
                    />
                  </g>
                );
              })}
            </svg>

            {/* COLUMN 1: CONTEXT SOURCES GROUPED BY TYPE */}
            <div className="relative z-20 space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {t('contextMatrix.col.sources')}
              </h3>
              {sourceFilterBar}

              {SOURCE_GROUP_ORDER.map((group) => {
                const items = visibleSourcesByGroup[group];
                const GroupIcon =
                  group === 'rps_outcome'
                    ? Target
                    : group === 'course_material'
                      ? BookOpen
                      : group === 'standard'
                        ? FileText
                        : NotebookPen;

                return (
                  <div
                    key={group}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-ink)]">
                        <GroupIcon className="w-3.5 h-3.5 text-[var(--brand-action)]" />
                        <span>{t(`contextMatrix.sourceGroup.${group}`)}</span>
                      </div>

                      {group === 'standard' && (
                        <button
                          type="button"
                          onClick={() => setShowCustomStandardModal(true)}
                          className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
                        >
                          <Upload className="w-3 h-3" />
                          <span>{t('contextMatrix.standards.uploadButton')}</span>
                        </button>
                      )}
                      {group === 'lecturer_note' && (
                        <button
                          type="button"
                          onClick={() => setShowNotesEditor((v) => !v)}
                          className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
                        >
                          <span>{t('contextMatrix.notes.editButton')}</span>
                        </button>
                      )}
                    </div>

                    {/* CEFR filters */}
                    {group === 'standard' && (
                      <div className="grid grid-cols-2 gap-1.5">
                        <Select
                          aria-label={t('contextMatrix.standards.filterLevel')}
                          value={stdLevelFilter}
                          onChange={(e) => setStdLevelFilter(e.target.value)}
                          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-ink)]"
                        >
                          <option value="all">{t('contextMatrix.standards.allLevels')}</option>
                          {['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].map((lvl) => (
                            <option key={lvl} value={lvl}>
                              CEFR {lvl}
                            </option>
                          ))}
                          <option value="custom">Custom</option>
                        </Select>
                        <Select
                          aria-label={t('contextMatrix.standards.filterSkill')}
                          value={stdSkillFilter}
                          onChange={(e) => setStdSkillFilter(e.target.value)}
                          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-ink)]"
                        >
                          <option value="all">{t('contextMatrix.standards.allSkills')}</option>
                          <option value="reading">Reading</option>
                          <option value="writing">Writing</option>
                          <option value="listening">Listening</option>
                          <option value="speaking">Speaking</option>
                        </Select>
                      </div>
                    )}

                    {/* Inline Lecturer Notes editor */}
                    {group === 'lecturer_note' && showNotesEditor && (
                      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 space-y-2.5 text-xs">
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {t('contextMatrix.notes.neverShownToStudents')}
                        </p>
                        <label className="block space-y-1">
                          <span className="text-[11px] font-medium text-[var(--text-ink)]">
                            {t('contextMatrix.notes.modelAnswer')}
                          </span>
                          <textarea
                            rows={3}
                            value={lecturerNotes.modelAnswer}
                            onChange={(e) => {
                              setLecturerNotes((prev) => ({
                                ...prev,
                                modelAnswer: e.target.value,
                              }));
                              setDirty(true);
                            }}
                            placeholder={t('contextMatrix.notes.modelAnswerPlaceholder')}
                            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-ink)]"
                          />
                        </label>
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-medium text-[var(--text-ink)]">
                              {t('contextMatrix.notes.samples')}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setLecturerNotes((prev) => ({
                                  ...prev,
                                  sampleResponses: [
                                    ...prev.sampleResponses,
                                    {
                                      id: `sample-${Date.now()}`,
                                      label: `Sample ${prev.sampleResponses.length + 1}`,
                                      levelLabel: assignment.rubric[0]?.levels[0]?.label ?? '',
                                      text: '',
                                    },
                                  ],
                                }));
                                setDirty(true);
                              }}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--brand-action)] hover:underline"
                            >
                              <Plus className="w-3 h-3" />
                              {t('contextMatrix.notes.addSample')}
                            </button>
                          </div>
                          {lecturerNotes.sampleResponses.map((smp, sIdx) => (
                            <div
                              key={smp.id}
                              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2 space-y-1.5"
                            >
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  value={smp.label}
                                  placeholder={t('contextMatrix.notes.sampleLabel')}
                                  onChange={(e) => {
                                    const next = [...lecturerNotes.sampleResponses];
                                    next[sIdx] = { ...smp, label: e.target.value };
                                    setLecturerNotes((prev) => ({ ...prev, sampleResponses: next }));
                                    setDirty(true);
                                  }}
                                  className="flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px]"
                                />
                                <input
                                  type="text"
                                  value={smp.levelLabel ?? ''}
                                  placeholder={t('contextMatrix.notes.sampleLevel')}
                                  onChange={(e) => {
                                    const next = [...lecturerNotes.sampleResponses];
                                    next[sIdx] = { ...smp, levelLabel: e.target.value };
                                    setLecturerNotes((prev) => ({ ...prev, sampleResponses: next }));
                                    setDirty(true);
                                  }}
                                  className="w-24 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px]"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    setLecturerNotes((prev) => ({
                                      ...prev,
                                      sampleResponses: prev.sampleResponses.filter((x) => x.id !== smp.id),
                                    }));
                                    setDirty(true);
                                  }}
                                  className="p-1 text-[var(--text-muted)] hover:text-[var(--semantic-danger)]"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                              <textarea
                                rows={2}
                                value={smp.text}
                                placeholder={t('contextMatrix.notes.sampleText')}
                                onChange={(e) => {
                                  const next = [...lecturerNotes.sampleResponses];
                                  next[sIdx] = { ...smp, text: e.target.value };
                                  setLecturerNotes((prev) => ({ ...prev, sampleResponses: next }));
                                  setDirty(true);
                                }}
                                className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px]"
                              />
                            </div>
                          ))}
                        </div>
                        <label className="flex items-center gap-2 text-[11px] text-[var(--text-ink)]">
                          <input
                            type="checkbox"
                            checked={lecturerNotes.includeCommonErrors}
                            onChange={(e) => {
                              setLecturerNotes((prev) => ({
                                ...prev,
                                includeCommonErrors: e.target.checked,
                              }));
                              setDirty(true);
                            }}
                          />
                          <span>{t('contextMatrix.notes.includeCommonErrors')}</span>
                        </label>
                      </div>
                    )}

                    {/* Source Items */}
                    <div
                      className="space-y-1.5 max-h-52 overflow-y-auto pr-0.5"
                      onScroll={recomputeEdgePaths}
                    >
                      {items.length === 0 ? (
                        <div className="text-[11px] text-[var(--text-muted)] py-1">—</div>
                      ) : (
                        items.map((src) => {
                          const isLinked = linkedSourceIds.has(src.id);
                          return (
                            <div
                              key={src.id}
                              ref={(el) => {
                                if (el) sourceNodeRefs.current.set(src.id, el);
                                else sourceNodeRefs.current.delete(src.id);
                              }}
                              draggable
                              onDragStart={(e) => {
                                setDraggingSource(src);
                                e.dataTransfer.setData('text/plain', src.id);
                                e.dataTransfer.effectAllowed = 'link';
                              }}
                              onDragEnd={() => {
                                setDraggingSource(null);
                                setDropTargetCriterionId(null);
                              }}
                              className={`group flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs cursor-grab active:cursor-grabbing transition-colors ${
                                isLinked
                                  ? 'border-[var(--brand-action)]/45 bg-[var(--bg-surface)]'
                                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--brand-action)]/40'
                              }`}
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                <GripVertical className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                                <div className="min-w-0">
                                  <div className="font-medium text-[var(--text-ink)] truncate">
                                    {src.title}
                                  </div>
                                  {src.subtitle && (
                                    <div className="text-[11px] text-[var(--text-muted)] truncate">
                                      {src.subtitle}
                                    </div>
                                  )}
                                </div>
                              </div>
                              <span className="shrink-0 text-[10px] text-[var(--text-muted)] tabular-nums">
                                {t('contextMatrix.inspector.estTokens', {
                                  tokens: src.estimatedTokens,
                                })}
                              </span>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* COLUMN 2: RUBRIC CRITERIA (DROP TARGETS + CONTEXT BUDGET) */}
            <div className="relative z-20 space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {t('contextMatrix.col.criteria')}
              </h3>

              <div className="space-y-3">
                {assignment.rubric.map((crit) => {
                  const budget = criterionBudgets[crit.id];
                  const critLinks = links.filter((l) => l.criterionId === crit.id);
                  const isSelected = selectedCriterionId === crit.id;
                  const isDropOver = dropTargetCriterionId === crit.id;
                  const isOver = budget?.status === 'over_limit';
                  const isNear = budget?.status === 'warning';
                  const pct = budget
                    ? Math.min(100, Math.round((budget.estimatedTokens / budget.tokenLimit) * 100))
                    : 0;

                  return (
                    <div
                      key={crit.id}
                      ref={(el) => {
                        if (el) criterionNodeRefs.current.set(crit.id, el);
                        else criterionNodeRefs.current.delete(crit.id);
                      }}
                      onClick={() => setSelectedCriterionId(crit.id)}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'link';
                        setDropTargetCriterionId(crit.id);
                      }}
                      onDragLeave={() => {
                        if (dropTargetCriterionId === crit.id) setDropTargetCriterionId(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDropTargetCriterionId(null);
                        const sid = e.dataTransfer.getData('text/plain');
                        const src = draggingSource ?? sourceById.get(sid);
                        if (src) {
                          upsertLink(crit.id, src);
                          setSelectedCriterionId(crit.id);
                        }
                        setDraggingSource(null);
                      }}
                      className={`rounded-xl border p-3.5 cursor-pointer transition-all space-y-2.5 ${
                        isDropOver
                          ? 'border-[var(--brand-action)] bg-[var(--brand-action)]/10 ring-2 ring-[var(--brand-action)]/30'
                          : isSelected
                            ? 'border-[var(--brand-action)] bg-[var(--bg-canvas)] shadow-xs'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--brand-action)]/50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[var(--text-ink)]">
                            {crit.title}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                            Max {crit.maxPoints} pts · {crit.levels.length} levels
                          </div>
                        </div>
                        <span className="shrink-0 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[var(--text-ink)]">
                          {critLinks.length}
                        </span>
                      </div>

                      {/* Linked source chips */}
                      {critLinks.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {critLinks.map((lnk) => {
                            const src = sourceById.get(lnk.sourceId);
                            return (
                              <button
                                key={lnk.id}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedLinkId(lnk.id);
                                }}
                                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${ROLE_STYLE[lnk.role].badgeClass}`}
                              >
                                <span>{ROLE_STYLE[lnk.role].short}</span>
                                <span className="truncate max-w-[120px]">
                                  {src?.title ?? lnk.sourceId}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* Token budget indicator */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] tabular-nums">
                          <span className="text-[var(--text-muted)]">
                            {t('contextMatrix.budget.tokens', {
                              used: budget?.estimatedTokens ?? 0,
                              limit: budget?.tokenLimit ?? DEFAULT_CRITERION_TOKEN_LIMIT,
                            })}
                          </span>
                          <span
                            className={
                              isOver
                                ? 'text-[var(--semantic-danger)] font-semibold'
                                : isNear
                                  ? 'text-[var(--semantic-warning)] font-semibold'
                                  : 'text-[var(--text-muted)]'
                            }
                          >
                            {pct}%
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${
                              isOver
                                ? 'bg-[var(--semantic-danger)]'
                                : isNear
                                  ? 'bg-[var(--semantic-warning)]'
                                  : 'bg-[var(--brand-action)]'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        {(isOver || isNear) && (
                          <p
                            className={`text-[11px] ${
                              isOver
                                ? 'text-[var(--semantic-danger)]'
                                : 'text-[var(--semantic-warning)]'
                            }`}
                          >
                            {isOver
                              ? t('contextMatrix.budget.overLimit')
                              : t('contextMatrix.budget.nearLimit')}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* COLUMN 3: STRUCTURED RULES, CONFIDENCE THRESHOLD & 3 ROUTING OUTCOMES */}
            <div className="relative z-20 space-y-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {t('contextMatrix.col.rulesAndRouting')}
              </h3>

              {/* Rules + Threshold card */}
              <RulesAndThresholdCard
                assignment={assignment}
                rules={rules}
                thresholdOverride={thresholdOverride}
                courseDefaultThreshold={payload?.matrix.courseDefaultConfidenceThreshold ?? 70}
                onThresholdChange={(val) => {
                  setThresholdOverride(val);
                  setDirty(true);
                }}
                onAddRule={handleAddRule}
                onUpdateRules={(next) => {
                  setRules(next);
                  setDirty(true);
                }}
              />

              {/* Three Routing Buckets */}
              <div className="space-y-2">
                <div className="rounded-xl border border-[var(--semantic-success)]/35 bg-[var(--semantic-success)]/10 p-3 space-y-0.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-[var(--semantic-success)]">
                    <span>{t('contextMatrix.routing.aiSuggested')}</span>
                    <span className="tabular-nums">≥ {effectiveThreshold}%</span>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {t('contextMatrix.routing.aiSuggestedDesc')}
                  </p>
                </div>

                <div className="rounded-xl border border-[var(--semantic-warning)]/35 bg-[var(--semantic-warning)]/10 p-3 space-y-0.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-[var(--semantic-warning)]">
                    <span>{t('contextMatrix.routing.needsReview')}</span>
                    <span className="tabular-nums">&lt; {effectiveThreshold}%</span>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {t('contextMatrix.routing.needsReviewDesc')}
                  </p>
                </div>

                <div className="rounded-xl border border-[var(--semantic-danger)]/35 bg-[var(--semantic-danger)]/10 p-3 space-y-0.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-[var(--semantic-danger)]">
                    <span className="flex items-center gap-1">
                      <ShieldAlert className="w-3.5 h-3.5" />
                      {t('contextMatrix.routing.blocked')}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {t('contextMatrix.routing.blockedDesc')}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= VIEW 2: MATRIX VIEW (KEYBOARD ACCESSIBLE + MOBILE DEFAULT) ================= */}
      {viewMode === 'matrix' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-[var(--text-muted)]">
                {t('contextMatrix.viewHintMatrix')}
              </p>
              <div className="w-full">{sourceFilterBar}</div>
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  aria-label={t('contextMatrix.standards.filterLevel')}
                  value={stdLevelFilter}
                  onChange={(e) => setStdLevelFilter(e.target.value)}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-ink)]"
                >
                  <option value="all">{t('contextMatrix.standards.allLevels')}</option>
                  {['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].map((lvl) => (
                    <option key={lvl} value={lvl}>
                      CEFR {lvl}
                    </option>
                  ))}
                  <option value="custom">Custom</option>
                </Select>
                <button
                  type="button"
                  onClick={() => setShowCustomStandardModal(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-ink)]"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{t('contextMatrix.standards.uploadButton')}</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)]">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)]">
                  <tr>
                    <th className="sticky left-0 z-10 bg-[var(--bg-surface-2)] px-3 py-2.5 font-semibold text-[var(--text-ink)] min-w-[200px]">
                      {t('contextMatrix.col.sources')}
                    </th>
                    {assignment.rubric.map((crit) => {
                      const budget = criterionBudgets[crit.id];
                      return (
                        <th
                          key={crit.id}
                          onClick={() => setSelectedCriterionId(crit.id)}
                          className={`px-3 py-2.5 font-semibold cursor-pointer min-w-[140px] border-l border-[var(--border-subtle)] ${
                            selectedCriterionId === crit.id
                              ? 'bg-[var(--brand-action)]/10 text-[var(--brand-action)]'
                              : 'text-[var(--text-ink)]'
                          }`}
                        >
                          <div className="truncate max-w-[180px]">{crit.title}</div>
                          <div
                            className={`text-[10px] font-normal tabular-nums ${
                              budget?.status === 'over_limit'
                                ? 'text-[var(--semantic-danger)]'
                                : budget?.status === 'warning'
                                  ? 'text-[var(--semantic-warning)]'
                                  : 'text-[var(--text-muted)]'
                            }`}
                          >
                            {budget?.estimatedTokens ?? 0} / {budget?.tokenLimit ?? DEFAULT_CRITERION_TOKEN_LIMIT} tok
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {SOURCE_GROUP_ORDER.map((group) => {
                    const groupItems = visibleSourcesByGroup[group];
                    if (groupItems.length === 0) return null;
                    return (
                      <React.Fragment key={group}>
                        <tr className="bg-[var(--bg-surface-2)]/60 border-t border-[var(--border-subtle)]">
                          <td
                            colSpan={assignment.rubric.length + 1}
                            className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]"
                          >
                            {t(`contextMatrix.sourceGroup.${group}`)}
                          </td>
                        </tr>
                        {groupItems.map((src) => (
                          <tr
                            key={src.id}
                            className="border-t border-[var(--border-subtle)] hover:bg-[var(--bg-canvas)]/50"
                          >
                            <td className="sticky left-0 z-10 bg-[var(--bg-surface)] px-3 py-2 border-r border-[var(--border-subtle)]">
                              <div className="font-medium text-[var(--text-ink)] truncate max-w-[220px]">
                                {src.title}
                              </div>
                              <div className="text-[10px] text-[var(--text-muted)] tabular-nums">
                                {t('contextMatrix.inspector.estTokens', {
                                  tokens: src.estimatedTokens,
                                })}
                              </div>
                            </td>
                            {assignment.rubric.map((crit) => {
                              const lnk = links.find(
                                (l) =>
                                  l.criterionId === crit.id && l.sourceId === src.id
                              );
                              const role = lnk?.role ?? null;
                              return (
                                <td
                                  key={`${src.id}-${crit.id}`}
                                  className="p-1.5 border-l border-[var(--border-subtle)] text-center"
                                >
                                  <button
                                    type="button"
                                    onClick={() => {
                                      cycleMatrixCell(crit.id, src);
                                      setSelectedCriterionId(crit.id);
                                    }}
                                    aria-label={`${crit.title} × ${src.title}: ${
                                      role
                                        ? t(`contextMatrix.role.${role}`)
                                        : t('contextMatrix.role.empty')
                                    }`}
                                    className={`w-full min-h-[44px] rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors flex flex-col items-center justify-center gap-1 ${
                                      role
                                        ? ROLE_STYLE[role].badgeClass
                                        : 'border-dashed border-[var(--border-subtle)] text-[var(--text-muted)] hover:bg-[var(--bg-surface-2)]'
                                    }`}
                                  >
                                    {role ? (
                                      <>
                                        <svg width="24" height="6" aria-hidden="true">
                                          <line
                                            x1="0"
                                            y1="3"
                                            x2="24"
                                            y2="3"
                                            stroke={ROLE_STYLE[role].stroke}
                                            strokeWidth="2.5"
                                            strokeDasharray={ROLE_STYLE[role].dash}
                                            strokeLinecap="round"
                                          />
                                        </svg>
                                        <span className="truncate max-w-[120px]">
                                          {t(`contextMatrix.role.${role}`)}
                                        </span>
                                      </>
                                    ) : (
                                      <span>—</span>
                                    )}
                                  </button>
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <RulesAndThresholdCard
            assignment={assignment}
            rules={rules}
            thresholdOverride={thresholdOverride}
            courseDefaultThreshold={payload?.matrix.courseDefaultConfidenceThreshold ?? 70}
            onThresholdChange={(val) => {
              setThresholdOverride(val);
              setDirty(true);
            }}
            onAddRule={handleAddRule}
            onUpdateRules={(next) => {
              setRules(next);
              setDirty(true);
            }}
          />
        </div>
      )}

      {/* ================= CRITERION INSPECTOR PANEL ================= */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-ink)]">
              {t('contextMatrix.inspector.title')}
              {selectedCriterion ? ` — ${selectedCriterion.title}` : ''}
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              {selectedCriterion
                ? t('contextMatrix.inspector.aiReceives')
                : t('contextMatrix.inspector.selectHint')}
            </p>
          </div>
          {selectedCriterion && (
            <div className="text-xs font-medium tabular-nums text-[var(--text-ink)]">
              {t('contextMatrix.budget.tokens', {
                used: criterionBudgets[selectedCriterion.id]?.estimatedTokens ?? 0,
                limit: criterionBudgets[selectedCriterion.id]?.tokenLimit ?? DEFAULT_CRITERION_TOKEN_LIMIT,
              })}
            </div>
          )}
        </div>

        {selectedCriterion && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Left: Rubric level descriptors that AI will receive */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[var(--text-ink)]">
                {t('contextMatrix.inspector.rubricLevels')}
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] divide-y divide-[var(--border-subtle)]">
                {selectedCriterion.levels.map((lvl) => (
                  <div key={lvl.label} className="px-3 py-2 text-xs space-y-0.5">
                    <div className="flex items-center justify-between font-semibold text-[var(--text-ink)]">
                      <span>{lvl.label}</span>
                      <span className="tabular-nums text-[var(--text-muted)]">
                        {lvl.points} pts
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)]">{lvl.description}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Right: Linked sources with role & material scoping + Add a source dropdown */}
            <div className="space-y-3">
              <div className="text-xs font-semibold text-[var(--text-ink)]">
                {t('contextMatrix.inspector.linkedSources', {
                  count: selectedCriterionLinks.length,
                })}
              </div>

              {/* Add a source dropdown (non-drag alternative) */}
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-2.5">
                <input
                  type="search"
                  value={addSourceQuery}
                  onChange={(e) => setAddSourceQuery(e.target.value)}
                  placeholder={t('contextMatrix.sourceSearch.placeholder')}
                  aria-label={t('contextMatrix.sourceSearch.placeholder')}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-ink)]"
                />
                <Select
                  aria-label={t('contextMatrix.inspector.addSource')}
                  value={addSourceId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setAddSourceId(nextId);
                    const found = sourceById.get(nextId);
                    if (found) setAddSourceRole(defaultRoleForSourceType(found.sourceType));
                  }}
                  className="flex-1 min-w-[170px] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-ink)]"
                >
                  <option value="">{t('contextMatrix.inspector.selectSourcePlaceholder')}</option>
                  {SOURCE_GROUP_ORDER.map((group) => {
                    const aq = addSourceQuery.trim().toLowerCase();
                    const groupSources = sources.filter(
                      (s) =>
                        s.sourceType === group &&
                        (!aq || s.title.toLowerCase().includes(aq) || s.id === addSourceId) &&
                        !selectedCriterionLinks.some((l) => l.sourceId === s.id)
                    );
                    if (groupSources.length === 0) return null;
                    return (
                      <optgroup key={group} label={t(`contextMatrix.sourceGroup.${group}`)}>
                        {groupSources.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.title} (~{s.estimatedTokens} tok)
                          </option>
                        ))}
                      </optgroup>
                    );
                  })}
                </Select>

                <Select
                  aria-label={t('contextMatrix.edge.changeRole')}
                  value={addSourceRole}
                  onChange={(e) => setAddSourceRole(e.target.value as ContextLinkRole)}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-ink)]"
                >
                  <option value="judge_against">{t('contextMatrix.role.judge_against')}</option>
                  <option value="check_content">{t('contextMatrix.role.check_content')}</option>
                  <option value="align_to">{t('contextMatrix.role.align_to')}</option>
                </Select>

                <button
                  type="button"
                  disabled={!addSourceId}
                  onClick={() => {
                    const src = sourceById.get(addSourceId);
                    if (src) {
                      upsertLink(selectedCriterion.id, src, addSourceRole);
                      setAddSourceId('');
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-[var(--brand-action)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t('contextMatrix.inspector.addButton')}</span>
                </button>
              </div>

              {selectedCriterionLinks.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-2">
                  {t('contextMatrix.inspector.noLinks')}
                </p>
              ) : (
                <div className="space-y-2">
                  {selectedCriterionLinks.map((lnk) => {
                    const src = sourceById.get(lnk.sourceId);
                    const supportsScoping = src?.sourceType === 'course_material';
                    const scopedPreview =
                      src && supportsScoping
                        ? extractScopedMaterialExcerpt(src.contentPreview, lnk.scope)
                        : src?.contentPreview ?? '';
                    const estTokens =
                      src && !supportsScoping
                        ? src.estimatedTokens
                        : estimateTokens(scopedPreview);

                    return (
                      <div
                        key={lnk.id}
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[var(--text-ink)] truncate">
                              {src?.title ?? lnk.sourceId}
                            </div>
                            <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                              {t(`contextMatrix.sourceGroup.${lnk.sourceType}`)} ·{' '}
                              {t('contextMatrix.inspector.estTokens', { tokens: estTokens })}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <Select
                              value={lnk.role}
                              onChange={(e) =>
                                updateLinkRole(lnk.id, e.target.value as ContextLinkRole)
                              }
                              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-ink)]"
                            >
                              <option value="judge_against">
                                {t('contextMatrix.role.judge_against')}
                              </option>
                              <option value="check_content">
                                {t('contextMatrix.role.check_content')}
                              </option>
                              <option value="align_to">{t('contextMatrix.role.align_to')}</option>
                            </Select>
                            <button
                              type="button"
                              onClick={() => removeLinkById(lnk.id)}
                              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--semantic-danger)] hover:bg-[var(--bg-surface)]"
                              aria-label={t('contextMatrix.inspector.removeLink')}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Material chapter / page range / tag scoping */}
                        {supportsScoping && (
                          <div className="pt-1 border-t border-[var(--border-subtle)] space-y-1.5">
                            <div className="text-[11px] font-medium text-[var(--text-muted)]">
                              {t('contextMatrix.inspector.scopeHeading')}
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                              <input
                                type="text"
                                value={lnk.scope?.chapter ?? ''}
                                onChange={(e) =>
                                  updateLinkScope(lnk.id, {
                                    ...lnk.scope,
                                    chapter: e.target.value || undefined,
                                  })
                                }
                                placeholder={t('contextMatrix.inspector.scopeChapter')}
                                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-ink)]"
                              />
                              <input
                                type="text"
                                value={lnk.scope?.pageRange ?? ''}
                                onChange={(e) =>
                                  updateLinkScope(lnk.id, {
                                    ...lnk.scope,
                                    pageRange: e.target.value || undefined,
                                  })
                                }
                                placeholder={t('contextMatrix.inspector.scopePages')}
                                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-ink)]"
                              />
                              <input
                                type="text"
                                value={lnk.scope?.tag ?? ''}
                                onChange={(e) =>
                                  updateLinkScope(lnk.id, {
                                    ...lnk.scope,
                                    tag: e.target.value || undefined,
                                  })
                                }
                                placeholder={t('contextMatrix.inspector.scopeTag')}
                                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-ink)]"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Custom Standard Upload Modal */}
      {showCustomStandardModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleCreateCustomStandard}
            className="w-full max-w-lg rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
              <h3 className="text-sm font-semibold text-[var(--text-ink)]">
                {t('contextMatrix.standards.modalTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setShowCustomStandardModal(false)}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-ink)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="font-medium text-[var(--text-ink)]">
                    {t('contextMatrix.standards.codeLabel')}
                  </span>
                  <input
                    type="text"
                    value={customStdForm.code}
                    onChange={(e) => setCustomStdForm((f) => ({ ...f, code: e.target.value }))}
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[var(--text-ink)]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-[var(--text-ink)]">
                    {t('contextMatrix.standards.frameworkLabel')}
                  </span>
                  <input
                    type="text"
                    value={customStdForm.framework}
                    onChange={(e) =>
                      setCustomStdForm((f) => ({ ...f, framework: e.target.value }))
                    }
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[var(--text-ink)]"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="font-medium text-[var(--text-ink)]">
                  {t('contextMatrix.standards.titleLabel')} *
                </span>
                <input
                  type="text"
                  required
                  value={customStdForm.title}
                  onChange={(e) => setCustomStdForm((f) => ({ ...f, title: e.target.value }))}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[var(--text-ink)]"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-[var(--text-ink)]">
                  {t('contextMatrix.standards.descriptorsLabel')} *
                </span>
                <textarea
                  rows={5}
                  required
                  value={customStdForm.descriptorsText}
                  onChange={(e) =>
                    setCustomStdForm((f) => ({ ...f, descriptorsText: e.target.value }))
                  }
                  placeholder={t('contextMatrix.standards.descriptorsPlaceholder')}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[var(--text-ink)]"
                />
              </label>
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-5 py-3">
              <button
                type="button"
                onClick={() => setShowCustomStandardModal(false)}
                className="rounded-xl px-3 py-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-ink)]"
              >
                {t('contextMatrix.gate.cancel')}
              </button>
              <button
                type="submit"
                disabled={savingCustomStd}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-action)] px-4 py-1.5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50"
              >
                {savingCustomStd && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{t('contextMatrix.standards.create')}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * Structured Rules & Confidence Threshold Sub-Component (No Free-Text Code)
 * ========================================================================== */

interface RulesAndThresholdCardProps {
  assignment: Assignment;
  rules: AssignmentGradingRule[];
  thresholdOverride: number | null;
  courseDefaultThreshold: number;
  onThresholdChange: (next: number | null) => void;
  onAddRule: (ruleType: GradingRuleType) => void;
  onUpdateRules: (next: AssignmentGradingRule[]) => void;
}

const RulesAndThresholdCard: React.FC<RulesAndThresholdCardProps> = ({
  assignment,
  rules,
  thresholdOverride,
  courseDefaultThreshold,
  onThresholdChange,
  onAddRule,
  onUpdateRules,
}) => {
  const { t } = useI18n();
  const [newRuleType, setNewRuleType] = useState<GradingRuleType>('cap_level_on_condition');

  const updateRule = (idx: number, patch: Partial<AssignmentGradingRule>) => {
    const next = [...rules];
    next[idx] = { ...next[idx], ...patch };
    onUpdateRules(next);
  };

  const removeRule = (idx: number) => {
    onUpdateRules(rules.filter((_, i) => i !== idx));
  };

  return (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 space-y-3">
      <div className="space-y-0.5">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-ink)]">
          <Sliders className="w-3.5 h-3.5 text-[var(--brand-action)]" />
          <span>{t('contextMatrix.rules.heading')}</span>
        </div>
        <p className="text-[11px] text-[var(--text-muted)]">
          {t('contextMatrix.rules.subtitle')}
        </p>
      </div>

      {/* Confidence threshold */}
      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 space-y-1.5">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-medium text-[var(--text-ink)]">
            {t('contextMatrix.rules.thresholdLabel')}
          </span>
          <span className="text-[var(--text-muted)] tabular-nums">
            {t('contextMatrix.rules.thresholdCourseDefault', {
              threshold: courseDefaultThreshold,
            })}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="number"
            min={0}
            max={100}
            value={thresholdOverride ?? ''}
            placeholder={t('contextMatrix.rules.thresholdOverridePlaceholder')}
            onChange={(e) => {
              const raw = e.target.value.trim();
              if (!raw) onThresholdChange(null);
              else onThresholdChange(Math.max(0, Math.min(100, Number(raw) || 0)));
            }}
            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs tabular-nums text-[var(--text-ink)]"
          />
          {thresholdOverride !== null && (
            <button
              type="button"
              onClick={() => onThresholdChange(null)}
              className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-ink)] whitespace-nowrap"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Add structured rule */}
      <div className="flex items-center gap-1.5">
        <Select
          value={newRuleType}
          onChange={(e) => setNewRuleType(e.target.value as GradingRuleType)}
          className="flex-1 min-w-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1.5 text-[11px] text-[var(--text-ink)]"
        >
          <option value="late_penalty_per_day">
            {t('contextMatrix.rules.type.late_penalty_per_day')}
          </option>
          <option value="cap_level_on_condition">
            {t('contextMatrix.rules.type.cap_level_on_condition')}
          </option>
          <option value="require_elements">
            {t('contextMatrix.rules.type.require_elements')}
          </option>
          <option value="force_review_on_condition">
            {t('contextMatrix.rules.type.force_review_on_condition')}
          </option>
          <option value="block_on_condition">
            {t('contextMatrix.rules.type.block_on_condition')}
          </option>
        </Select>
        <button
          type="button"
          onClick={() => onAddRule(newRuleType)}
          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{t('contextMatrix.rules.addRule')}</span>
        </button>
      </div>

      {/* Rule List */}
      {rules.length === 0 ? (
        <p className="text-[11px] text-[var(--text-muted)]">{t('contextMatrix.rules.empty')}</p>
      ) : (
        <div className="space-y-2">
          {rules.map((rule, idx) => (
            <div
              key={rule.id}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 space-y-2 text-[11px]"
            >
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 font-medium text-[var(--text-ink)] min-w-0">
                  <input
                    type="checkbox"
                    checked={rule.enabled}
                    onChange={(e) => updateRule(idx, { enabled: e.target.checked })}
                  />
                  <span className="truncate">{t(`contextMatrix.rules.type.${rule.ruleType}`)}</span>
                </label>
                <button
                  type="button"
                  onClick={() => removeRule(idx)}
                  className="p-0.5 text-[var(--text-muted)] hover:text-[var(--semantic-danger)]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              {rule.ruleType === 'late_penalty_per_day' && (
                <div className="grid grid-cols-2 gap-1.5">
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-[var(--text-muted)]">
                      {t('contextMatrix.rules.param.penaltyPerDay')}
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={rule.params.penaltyPointsPerDay ?? 5}
                      onChange={(e) =>
                        updateRule(idx, {
                          params: {
                            ...rule.params,
                            penaltyPointsPerDay: Number(e.target.value) || 0,
                          },
                        })
                      }
                      className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 tabular-nums"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-[var(--text-muted)]">
                      {t('contextMatrix.rules.param.maxPenalty')}
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={rule.params.maxPenaltyPoints ?? 25}
                      onChange={(e) =>
                        updateRule(idx, {
                          params: {
                            ...rule.params,
                            maxPenaltyPoints: Number(e.target.value) || 0,
                          },
                        })
                      }
                      className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 tabular-nums"
                    />
                  </label>
                </div>
              )}

              {rule.ruleType === 'cap_level_on_condition' && (
                <div className="space-y-1.5">
                  <Select
                    value={rule.criterionId ?? ''}
                    onChange={(e) => updateRule(idx, { criterionId: e.target.value || null })}
                    className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1"
                  >
                    <option value="">{t('contextMatrix.rules.allCriteria')}</option>
                    {assignment.rubric.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </Select>
                  <div className="grid grid-cols-2 gap-1.5">
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-[var(--text-muted)]">
                        {t('contextMatrix.rules.param.minWords')}
                      </span>
                      <input
                        type="number"
                        min={1}
                        value={rule.params.minWords ?? 100}
                        onChange={(e) =>
                          updateRule(idx, {
                            params: {
                              ...rule.params,
                              condition: 'word_count_lt',
                              minWords: Number(e.target.value) || 1,
                            },
                          })
                        }
                        className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 tabular-nums"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-[var(--text-muted)]">
                        {t('contextMatrix.rules.param.capLevel')}
                      </span>
                      <input
                        type="text"
                        value={rule.params.maxLevelLabel ?? ''}
                        onChange={(e) =>
                          updateRule(idx, {
                            params: { ...rule.params, maxLevelLabel: e.target.value },
                          })
                        }
                        className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1"
                      />
                    </label>
                  </div>
                </div>
              )}

              {rule.ruleType === 'require_elements' && (
                <div className="space-y-1.5">
                  <input
                    type="text"
                    value={(rule.params.requiredElements ?? []).join(', ')}
                    placeholder={t('contextMatrix.rules.param.requiredTerms')}
                    onChange={(e) =>
                      updateRule(idx, {
                        params: {
                          ...rule.params,
                          requiredElements: e.target.value
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        },
                      })
                    }
                    className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1"
                  />
                  <Select
                    value={rule.params.missingAction ?? 'flag_review'}
                    onChange={(e) =>
                      updateRule(idx, {
                        params: {
                          ...rule.params,
                          missingAction: e.target.value as 'lower_level' | 'flag_review',
                        },
                      })
                    }
                    className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1"
                  >
                    <option value="flag_review">{t('contextMatrix.routing.needsReview')}</option>
                    <option value="lower_level">{t('contextMatrix.rules.param.capLevel')}</option>
                  </Select>
                </div>
              )}

              {rule.ruleType === 'force_review_on_condition' && (
                <div className="grid grid-cols-2 gap-1.5">
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-[var(--text-muted)]">
                      {t('contextMatrix.rules.param.minWords')}
                    </span>
                    <input
                      type="number"
                      min={1}
                      value={rule.params.minWords ?? 80}
                      onChange={(e) =>
                        updateRule(idx, {
                          params: {
                            ...rule.params,
                            condition: 'word_count_lt',
                            minWords: Number(e.target.value) || 1,
                          },
                        })
                      }
                      className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 tabular-nums"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-[var(--text-muted)]">
                      {t('contextMatrix.rules.thresholdLabel')}
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={rule.params.confidenceThreshold ?? ''}
                      placeholder="70"
                      onChange={(e) =>
                        updateRule(idx, {
                          params: {
                            ...rule.params,
                            condition: e.target.value ? 'confidence_lt' : 'word_count_lt',
                            confidenceThreshold: e.target.value
                              ? Number(e.target.value)
                              : undefined,
                          },
                        })
                      }
                      className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 tabular-nums"
                    />
                  </label>
                </div>
              )}

              {rule.ruleType === 'block_on_condition' && (
                <div className="flex flex-wrap gap-2">
                  {(
                    ['off_topic', 'wrong_language', 'prompt_injection'] as Array<
                      'off_topic' | 'wrong_language' | 'prompt_injection'
                    >
                  ).map((flag) => {
                    const active = (rule.params.blockConditions ?? []).includes(flag);
                    return (
                      <label key={flag} className="inline-flex items-center gap-1">
                        <input
                          type="checkbox"
                          checked={active}
                          onChange={(e) => {
                            const prevFlags = rule.params.blockConditions ?? [];
                            const nextFlags = e.target.checked
                              ? Array.from(new Set([...prevFlags, flag]))
                              : prevFlags.filter((f) => f !== flag);
                            updateRule(idx, {
                              params: { ...rule.params, blockConditions: nextFlags },
                            });
                          }}
                        />
                        <span>{t(`contextMatrix.traces.flag.${flag}`)}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
