import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FlaskConical,
  GitCompareArrows,
  Search,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { api, unwrapResult } from '../data/api';
import type { AIDraftFinding, CriterionAiTrace, Submission } from '../types/lms';
import { downloadTextFile, getEffectiveScore } from '../utils/formatters';
import { ForbiddenState, LogoLoader } from './states';
import { useT } from '../i18n';
import { Select } from './ui/controls';

type WawasanRouteTab = 'analitik' | 'latihan' | 'riset';
type AnalyticsInternalTab = 'course' | 'personalization' | 'research';
type AiCompareFilter = 'all' | 'score_changed' | 'feedback_edited' | 'ai_missed' | 'agreed';
type PracticeSortKey = 'name' | 'practice' | 'uptake' | 'score';

const mapInitialTab = (initialTab?: WawasanRouteTab): AnalyticsInternalTab => {
  if (initialTab === 'riset') return 'research';
  if (initialTab === 'latihan') return 'personalization';
  return 'course';
};

const ROUTE_TAB_BY_INTERNAL: Record<AnalyticsInternalTab, WawasanRouteTab> = {
  course: 'analitik',
  personalization: 'latihan',
  research: 'riset',
};

const scoreToneBar = (pct: number): string => {
  if (pct >= 80) return 'bg-[var(--semantic-success)]';
  if (pct >= 60) return 'bg-[var(--semantic-warning)]';
  return 'bg-[var(--semantic-danger)]';
};

const scoreToneText = (pct: number): string => {
  if (pct >= 80) return 'text-[var(--semantic-success)]';
  if (pct >= 60) return 'text-[var(--semantic-warning)]';
  return 'text-[var(--semantic-danger)]';
};

const normalizeText = (value?: string | null): string =>
  (value ?? '').replace(/\s+/g, ' ').trim();

interface AiComparisonRow {
  submission: Submission;
  studentName: string;
  studentNim: string;
  courseId: string;
  courseCode: string;
  assignmentId: string;
  assignmentTitle: string;
  maxPoints: number;
  aiScore?: number;
  lecturerScore?: number;
  scoreDeltaPts: number | null;
  scoreDeltaPct: number | null;
  scoreAgreed: boolean | null;
  exactScoreMatch: boolean;
  aiFeedback: string;
  lecturerFeedback: string;
  feedbackEdited: boolean;
  editedFindings: AIDraftFinding[];
  rejectedFindings: AIDraftFinding[];
  approvedFindingsCount: number;
  changedTraces: CriterionAiTrace[];
  missedErrors: string[];
  isDisagreement: boolean;
}

interface AnalyticsResearchViewProps {
  initialTab?: WawasanRouteTab;
}

export const AnalyticsResearchView: React.FC<AnalyticsResearchViewProps> = ({ initialTab }) => {
  const {
    role,
    courses,
    assignments,
    submissions,
    students,
    liveSessions,
    studentSectionsByCourse,
    workspaceLoading,
    navigate,
    pushToast,
  } = useLMS();
  const t = useT();
  const [tab, setTab] = useState<AnalyticsInternalTab>(() => mapInitialTab(initialTab));
  const [selectedCourseId, setSelectedCourseId] = useState<string>('all');
  const [exporting, setExporting] = useState(false);
  const [aiFilter, setAiFilter] = useState<AiCompareFilter>('all');
  const [expandedSubIds, setExpandedSubIds] = useState<Record<string, boolean>>({});
  const [practiceQuery, setPracticeQuery] = useState('');
  const [practiceSort, setPracticeSort] = useState<PracticeSortKey>('uptake');

  useEffect(() => {
    setTab(mapInitialTab(initialTab));
  }, [initialTab]);

  const selectedCourse = useMemo(
    () => (selectedCourseId === 'all' ? null : courses.find((c) => c.id === selectedCourseId) ?? null),
    [courses, selectedCourseId]
  );

  const courseById = useMemo(
    () => new Map(courses.map((c) => [c.id, c])),
    [courses]
  );

  const assignmentById = useMemo(
    () => new Map(assignments.map((a) => [a.id, a])),
    [assignments]
  );

  const studentById = useMemo(
    () => new Map(students.map((s) => [s.id, s])),
    [students]
  );

  const filteredSubs = useMemo(
    () =>
      submissions.filter((s) => selectedCourseId === 'all' || s.courseId === selectedCourseId),
    [submissions, selectedCourseId]
  );

  const scopedStudents = useMemo(() => {
    if (selectedCourseId === 'all') return students;
    const sectionMap = studentSectionsByCourse[selectedCourseId];
    const enrolledIds = new Set<string>();
    if (sectionMap) {
      for (const sid of Object.keys(sectionMap)) enrolledIds.add(sid);
    }
    for (const sub of filteredSubs) {
      enrolledIds.add(sub.studentId);
    }
    for (const ls of liveSessions) {
      if (ls.courseId === selectedCourseId) {
        for (const sid of Object.keys(ls.attempts)) enrolledIds.add(sid);
      }
    }
    if (enrolledIds.size === 0) return students;
    return students.filter((s) => enrolledIds.has(s.id));
  }, [students, selectedCourseId, studentSectionsByCourse, filteredSubs, liveSessions]);

  const gradedSubs = useMemo(
    () => filteredSubs.filter((s) => s.status === 'graded' && getEffectiveScore(s) !== undefined),
    [filteredSubs]
  );

  const submittedCount = useMemo(
    () => filteredSubs.filter((s) => s.status === 'submitted' || s.status === 'graded').length,
    [filteredSubs]
  );

  const lateCount = useMemo(
    () => filteredSubs.filter((s) => Boolean(s.isLate)).length,
    [filteredSubs]
  );

  const participationPct = useMemo(() => {
    if (filteredSubs.length === 0) return 0;
    return Math.round((submittedCount / filteredSubs.length) * 100);
  }, [filteredSubs.length, submittedCount]);

  const avgScorePct = useMemo(() => {
    if (gradedSubs.length === 0) return 0;
    let sumPct = 0;
    for (const s of gradedSubs) {
      const asg = assignmentById.get(s.assignmentId);
      const eff = getEffectiveScore(s) ?? 0;
      const maxPts = asg && asg.points > 0 ? asg.points : 100;
      sumPct += (eff / maxPts) * 100;
    }
    return Math.round(sumPct / gradedSubs.length);
  }, [gradedSubs, assignmentById]);

  const feedbackStats = useMemo(() => {
    const released = filteredSubs.filter((s) => s.released);
    const read = released.filter((s) => Boolean(s.feedbackReadAt)).length;
    const acted = released.filter((s) => Boolean(s.feedbackActedOn)).length;
    const pct = released.length > 0 ? Math.round((read / released.length) * 100) : 0;
    return { releasedCount: released.length, readCount: read, actedCount: acted, pct };
  }, [filteredSubs]);

  // AI vs. Lecturer Agreement & Disagreement Analytics (hydrated directly from submissions)
  const aiComparison = useMemo(() => {
    const rows: AiComparisonRow[] = [];
    let findingsApproved = 0;
    let findingsEdited = 0;
    let findingsRejected = 0;
    let tracesAccepted = 0;
    let tracesEdited = 0;
    let tracesDiscarded = 0;
    let scorePairsCount = 0;
    let exactMatchCount = 0;
    let within5Count = 0;
    let deltaPtsSum = 0;

    for (const sub of filteredSubs) {
      const draft = sub.aiDraft;
      const traces = sub.criterionTraces ?? draft?.criterionTraces ?? [];
      if (!draft && traces.length === 0) continue;

      const asg = assignmentById.get(sub.assignmentId);
      const course = courseById.get(sub.courseId);
      const student = studentById.get(sub.studentId);
      const maxPoints = asg && asg.points > 0 ? asg.points : 100;

      const aiScore = draft?.suggestedScore;
      const lecturerScore = sub.status === 'graded' ? getEffectiveScore(sub) : undefined;
      let scoreDeltaPts: number | null = null;
      let scoreDeltaPct: number | null = null;
      let scoreAgreed: boolean | null = null;
      let exactScoreMatch = false;

      if (aiScore !== undefined && lecturerScore !== undefined) {
        scorePairsCount += 1;
        // Positive delta means AI scored higher than lecturer; negative means AI scored lower
        scoreDeltaPts = Math.round((aiScore - lecturerScore) * 10) / 10;
        scoreDeltaPct = Math.round((Math.abs(aiScore - lecturerScore) / maxPoints) * 100);
        deltaPtsSum += aiScore - lecturerScore;
        exactScoreMatch = aiScore === lecturerScore;
        if (exactScoreMatch) exactMatchCount += 1;
        scoreAgreed = scoreDeltaPct <= 5;
        if (scoreAgreed) within5Count += 1;
      }

      const aiFeedback = normalizeText(draft?.summaryFeedback);
      const lecturerFeedback = normalizeText(sub.feedback);
      const feedbackEdited =
        Boolean(aiFeedback) &&
        Boolean(lecturerFeedback) &&
        aiFeedback.toLowerCase() !== lecturerFeedback.toLowerCase() &&
        !sub.gradedByAi;

      const findings = draft?.findings ?? [];
      const editedFindings: AIDraftFinding[] = [];
      const rejectedFindings: AIDraftFinding[] = [];
      let approvedFindingsCount = 0;

      for (const f of findings) {
        if (f.status === 'approved') {
          findingsApproved += 1;
          approvedFindingsCount += 1;
        } else if (f.status === 'edited') {
          findingsEdited += 1;
          editedFindings.push(f);
        } else if (f.status === 'rejected') {
          findingsRejected += 1;
          rejectedFindings.push(f);
        }
      }

      const changedTraces: CriterionAiTrace[] = [];
      for (const tr of traces) {
        if (tr.reviewStatus === 'accepted') {
          tracesAccepted += 1;
        } else if (tr.reviewStatus === 'edited') {
          tracesEdited += 1;
          changedTraces.push(tr);
        } else if (tr.reviewStatus === 'discarded') {
          tracesDiscarded += 1;
          changedTraces.push(tr);
        }
      }

      const missedErrors = (draft?.missedErrors ?? []).filter((m) => m.trim().length > 0);
      const isDisagreement =
        scoreAgreed === false ||
        feedbackEdited ||
        editedFindings.length > 0 ||
        rejectedFindings.length > 0 ||
        changedTraces.length > 0 ||
        missedErrors.length > 0 ||
        Boolean(sub.overrideScore !== undefined && sub.overrideReason);

      rows.push({
        submission: sub,
        studentName: student?.name ?? sub.studentId,
        studentNim: student?.nim ?? '',
        courseId: sub.courseId,
        courseCode: course?.code ?? '',
        assignmentId: sub.assignmentId,
        assignmentTitle: asg?.title ?? sub.assignmentId,
        maxPoints,
        aiScore,
        lecturerScore,
        scoreDeltaPts,
        scoreDeltaPct,
        scoreAgreed,
        exactScoreMatch,
        aiFeedback,
        lecturerFeedback,
        feedbackEdited,
        editedFindings,
        rejectedFindings,
        approvedFindingsCount,
        changedTraces,
        missedErrors,
        isDisagreement,
      });
    }

    // Sort disagreements first, then largest score gap
    rows.sort((a, b) => {
      if (a.isDisagreement !== b.isDisagreement) return a.isDisagreement ? -1 : 1;
      return Math.abs(b.scoreDeltaPts ?? 0) - Math.abs(a.scoreDeltaPts ?? 0);
    });

    const agreementPct =
      scorePairsCount > 0
        ? Math.round((within5Count / scorePairsCount) * 100)
        : findingsApproved + findingsEdited + findingsRejected > 0
        ? Math.round(
            (findingsApproved / (findingsApproved + findingsEdited + findingsRejected)) * 100
          )
        : null;

    const exactPct =
      scorePairsCount > 0 ? Math.round((exactMatchCount / scorePairsCount) * 100) : null;

    const meanDeltaPts =
      scorePairsCount > 0 ? Math.round((deltaPtsSum / scorePairsCount) * 10) / 10 : null;

    return {
      rows,
      totalReviewed: rows.length,
      scorePairsCount,
      exactMatchCount,
      exactPct,
      within5Count,
      agreementPct,
      meanDeltaPts,
      findingsApproved,
      findingsEdited,
      findingsRejected,
      findingsTotal: findingsApproved + findingsEdited + findingsRejected,
      tracesAccepted,
      tracesEdited,
      tracesDiscarded,
      tracesTotal: tracesAccepted + tracesEdited + tracesDiscarded,
    };
  }, [filteredSubs, assignmentById, courseById, studentById]);

  const filteredAiRows = useMemo(() => {
    switch (aiFilter) {
      case 'score_changed':
        return aiComparison.rows.filter((r) => r.scoreAgreed === false);
      case 'feedback_edited':
        return aiComparison.rows.filter(
          (r) =>
            r.feedbackEdited ||
            r.editedFindings.length > 0 ||
            r.rejectedFindings.length > 0 ||
            r.changedTraces.length > 0
        );
      case 'ai_missed':
        return aiComparison.rows.filter((r) => r.missedErrors.length > 0);
      case 'agreed':
        return aiComparison.rows.filter((r) => !r.isDisagreement);
      default:
        return aiComparison.rows;
    }
  }, [aiComparison.rows, aiFilter]);

  // Score distribution across 4 bands (<50, 50-69, 70-89, 90+)
  const scoreBands = useMemo(() => {
    const bands = [
      { id: 'low', label: '<50%', count: 0, tone: 'bg-[var(--semantic-danger)]' },
      { id: 'mid', label: '50–69%', count: 0, tone: 'bg-[var(--semantic-warning)]' },
      { id: 'good', label: '70–89%', count: 0, tone: 'bg-[var(--semantic-info)]' },
      { id: 'top', label: '90%+', count: 0, tone: 'bg-[var(--semantic-success)]' },
    ];
    for (const s of gradedSubs) {
      const asg = assignmentById.get(s.assignmentId);
      const maxPts = asg && asg.points > 0 ? asg.points : 100;
      const pct = ((getEffectiveScore(s) ?? 0) / maxPts) * 100;
      if (pct < 50) bands[0].count += 1;
      else if (pct < 70) bands[1].count += 1;
      else if (pct < 90) bands[2].count += 1;
      else bands[3].count += 1;
    }
    return bands;
  }, [gradedSubs, assignmentById]);

  // Assignment-level trend (when single course selected)
  const assignmentTrends = useMemo(() => {
    if (!selectedCourse) return [];
    return assignments
      .filter((a) => a.courseId === selectedCourse.id)
      .map((a) => {
        const aGraded = gradedSubs.filter((s) => s.assignmentId === a.id);
        const maxPts = a.points > 0 ? a.points : 100;
        const mean = aGraded.length
          ? Math.round(
              aGraded.reduce((acc, s) => acc + ((getEffectiveScore(s) ?? 0) / maxPts) * 100, 0) /
                aGraded.length
            )
          : null;
        return { assignment: a, gradedCount: aGraded.length, mean };
      })
      .filter((item) => item.gradedCount > 0);
  }, [selectedCourse, assignments, gradedSubs]);

  // Course-level breakdown (when All courses selected)
  const courseScoreRows = useMemo(() => {
    return courses.map((c) => {
      const cGraded = submissions.filter(
        (s) => s.courseId === c.id && s.status === 'graded' && getEffectiveScore(s) !== undefined
      );
      const mean = cGraded.length
        ? Math.round(
            cGraded.reduce((acc, s) => {
              const a = assignmentById.get(s.assignmentId);
              const maxPts = a && a.points > 0 ? a.points : 100;
              return acc + ((getEffectiveScore(s) ?? 0) / maxPts) * 100;
            }, 0) / cGraded.length
          )
        : null;
      return { course: c, gradedCount: cGraded.length, mean };
    });
  }, [courses, submissions, assignmentById]);

  // Struggling topics combining assignment.commonErrors + lecturer-flagged aiDraft.missedErrors
  const strugglingTopics = useMemo(() => {
    const out: {
      key: string;
      courseId: string;
      courseCode: string;
      assignmentId: string;
      assignmentTitle: string;
      error: string;
      source: 'common' | 'ai_missed';
    }[] = [];

    for (const asg of assignments) {
      if (selectedCourseId !== 'all' && asg.courseId !== selectedCourseId) continue;
      const c = courseById.get(asg.courseId);
      for (const err of asg.commonErrors ?? []) {
        if (!err.trim()) continue;
        out.push({
          key: `common-${asg.id}-${err}`,
          courseId: asg.courseId,
          courseCode: c?.code ?? '',
          assignmentId: asg.id,
          assignmentTitle: asg.title,
          error: err,
          source: 'common',
        });
      }
    }

    const seenMissed = new Set<string>();
    for (const sub of filteredSubs) {
      const missed = sub.aiDraft?.missedErrors ?? [];
      if (missed.length === 0) continue;
      const asg = assignmentById.get(sub.assignmentId);
      const c = courseById.get(sub.courseId);
      for (const err of missed) {
        const clean = err.trim();
        if (!clean) continue;
        const dedupeKey = `${sub.assignmentId}::${clean.toLowerCase()}`;
        if (seenMissed.has(dedupeKey)) continue;
        seenMissed.add(dedupeKey);
        out.push({
          key: `missed-${sub.id}-${clean}`,
          courseId: sub.courseId,
          courseCode: c?.code ?? '',
          assignmentId: sub.assignmentId,
          assignmentTitle: asg?.title ?? sub.assignmentId,
          error: clean,
          source: 'ai_missed',
        });
      }
    }

    return out;
  }, [assignments, filteredSubs, selectedCourseId, courseById, assignmentById]);

  // Practice & uptake rows with search, sort, and mean score
  const practiceRows = useMemo(() => {
    const q = practiceQuery.trim().toLowerCase();
    const mapped = scopedStudents
      .filter((s) => !q || s.name.toLowerCase().includes(q) || s.nim.toLowerCase().includes(q))
      .map((stu) => {
        const stuGraded = gradedSubs.filter((s) => s.studentId === stu.id);
        const meanPct = stuGraded.length
          ? Math.round(
              stuGraded.reduce((acc, s) => {
                const asg = assignmentById.get(s.assignmentId);
                const maxPts = asg && asg.points > 0 ? asg.points : 100;
                return acc + ((getEffectiveScore(s) ?? 0) / maxPts) * 100;
              }, 0) / stuGraded.length
            )
          : null;
        return { student: stu, meanPct };
      });

    mapped.sort((a, b) => {
      if (practiceSort === 'name') return a.student.name.localeCompare(b.student.name);
      if (practiceSort === 'practice') {
        return b.student.practiceSessionsCount - a.student.practiceSessionsCount;
      }
      if (practiceSort === 'score') return (b.meanPct ?? -1) - (a.meanPct ?? -1);
      return b.student.feedbackUptakeRate - a.student.feedbackUptakeRate;
    });
    return mapped;
  }, [scopedStudents, practiceQuery, practiceSort, gradedSubs, assignmentById]);

  // Anonymized Research Dataset (strips direct names & raw NIM)
  const anonymizedRows = useMemo(() => {
    return scopedStudents.map((stu, idx) => {
      const stuSubs = filteredSubs.filter((s) => s.studentId === stu.id);
      const stuGraded = stuSubs.filter(
        (s) => s.status === 'graded' && getEffectiveScore(s) !== undefined
      );
      const meanPct = stuGraded.length
        ? Math.round(
            stuGraded.reduce((acc, s) => {
              const asg = assignmentById.get(s.assignmentId);
              const maxPts = asg && asg.points > 0 ? asg.points : 100;
              return acc + ((getEffectiveScore(s) ?? 0) / maxPts) * 100;
            }, 0) / stuGraded.length
          )
        : null;
      const liveCheckIns = liveSessions.filter(
        (ls) =>
          (selectedCourseId === 'all' || ls.courseId === selectedCourseId) &&
          Boolean(ls.attempts[stu.id])
      ).length;
      return {
        participantId: `ANON-${String(idx + 1).padStart(3, '0')}`,
        language: stu.language.toUpperCase(),
        liveCheckIns,
        submissionsCount: stuSubs.filter((s) => s.status === 'submitted' || s.status === 'graded')
          .length,
        meanScorePct: meanPct,
        practiceSessions: stu.practiceSessionsCount,
        feedbackUptakePct: stu.feedbackUptakeRate,
      };
    });
  }, [scopedStudents, filteredSubs, assignmentById, liveSessions, selectedCourseId]);

  const exportTargetCourse = useMemo(() => {
    if (selectedCourse) return selectedCourse;
    if (courses.length === 1) return courses[0];
    return null;
  }, [selectedCourse, courses]);

  const resolveExportCourseId = (): string | null => {
    if (exportTargetCourse) return exportTargetCourse.id;
    pushToast(
      courses.length === 0 ? t('analytics.noCoursesExport') : t('analytics.selectCourseExport'),
      'info'
    );
    return null;
  };

  const parseCsvRows = (csv: string): Array<Record<string, string>> => {
    const parseLine = (line: string): string[] => {
      const cells: string[] = [];
      let current = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i += 1) {
        const ch = line[i];
        if (inQuotes) {
          if (ch === '"' && line[i + 1] === '"') {
            current += '"';
            i += 1;
          } else if (ch === '"') {
            inQuotes = false;
          } else {
            current += ch;
          }
        } else if (ch === '"') {
          inQuotes = true;
        } else if (ch === ',') {
          cells.push(current);
          current = '';
        } else {
          current += ch;
        }
      }
      cells.push(current);
      return cells;
    };
    const lines = csv.split(/\r?\n/).filter((line) => line.length > 0);
    if (lines.length === 0) return [];
    const headers = parseLine(lines[0]);
    return lines.slice(1).map((line) => {
      const values = parseLine(line);
      const record: Record<string, string> = {};
      headers.forEach((header, index) => {
        record[header] = values[index] ?? '';
      });
      return record;
    });
  };

  const exportCSV = async () => {
    const targetCourseId = resolveExportCourseId();
    if (!targetCourseId || exporting) return;
    setExporting(true);
    try {
      const csv = unwrapResult(await api.analytics.exportResearchCsv(targetCourseId));
      downloadTextFile(`research-${targetCourseId}.csv`, csv, 'text/csv;charset=utf-8');
      pushToast(t('analytics.exportedCsv'), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('analytics.exportCsvFailed'), 'error');
    } finally {
      setExporting(false);
    }
  };

  const exportJSON = async () => {
    const targetCourseId = resolveExportCourseId();
    if (!targetCourseId || exporting) return;
    setExporting(true);
    try {
      const csv = unwrapResult(await api.analytics.exportResearchCsv(targetCourseId));
      const rows = parseCsvRows(csv);
      downloadTextFile(
        `research-${targetCourseId}.json`,
        JSON.stringify(
          {
            exportedAt: new Date().toISOString(),
            courseId: targetCourseId,
            cohortSize: rows.length,
            data: rows,
          },
          null,
          2
        ),
        'application/json'
      );
      pushToast(t('analytics.exportedJson'), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('analytics.exportJsonFailed'), 'error');
    } finally {
      setExporting(false);
    }
  };

  const toggleExpandRow = (id: string) => {
    setExpandedSubIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  if (role !== 'dosen') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

  if (workspaceLoading && courses.length === 0) {
    return <LogoLoader label={t('states.loading.analytics')} />;
  }

  const aiCounts = {
    all: aiComparison.rows.length,
    score_changed: aiComparison.rows.filter((r) => r.scoreAgreed === false).length,
    feedback_edited: aiComparison.rows.filter(
      (r) =>
        r.feedbackEdited ||
        r.editedFindings.length > 0 ||
        r.rejectedFindings.length > 0 ||
        r.changedTraces.length > 0
    ).length,
    ai_missed: aiComparison.rows.filter((r) => r.missedErrors.length > 0).length,
    agreed: aiComparison.rows.filter((r) => !r.isDisagreement).length,
  };

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 py-8 space-y-6">
      {/* Header */}
      <header className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-ink-3)]">
              {t('analytics.eyebrow')}
            </p>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]">
              {selectedCourse
                ? `${selectedCourse.code} · ${t('analytics.scopeSingleSummary', {
                    students: scopedStudents.length,
                    submissions: filteredSubs.length,
                  })}`
                : t('analytics.scopeSummary', {
                    courses: courses.length,
                    students: scopedStudents.length,
                  })}
            </span>
          </div>
          <h1 className="text-2xl font-semibold text-[var(--text-ink)] tracking-tight">
            {t('analytics.heading')}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Select
            value={selectedCourseId}
            onChange={(e) => setSelectedCourseId(e.target.value)}
            className="h-9 px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)] shadow-[var(--pill-shadow)]"
          >
            <option value="all">{t('analytics.allCourses')}</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} · {c.title}
              </option>
            ))}
          </Select>

          <div className="bento-pill inline-flex items-center rounded-xl p-1 text-xs h-9 max-w-full overflow-x-auto no-scrollbar">
            {(
              [
                { id: 'course', labelKey: 'analytics.tab.course', icon: BarChart3 },
                { id: 'personalization', labelKey: 'analytics.tab.practice', icon: TrendingUp },
                { id: 'research', labelKey: 'analytics.tab.research', icon: FlaskConical },
              ] as const
            ).map((def) => {
              const Icon = def.icon;
              const active = tab === def.id;
              return (
                <button
                  key={def.id}
                  type="button"
                  onClick={() => {
                    setTab(def.id);
                    navigate(
                      { view: 'wawasan', tab: ROUTE_TAB_BY_INTERNAL[def.id] },
                      { replace: true }
                    );
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 h-7 rounded-lg font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[var(--brand-action)] text-white'
                      : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {t(def.labelKey)}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Top 4-Card Bento KPI Strip (shown on Analitik & Latihan tabs) */}
      {tab !== 'research' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* KPI 1: Submission participation */}
          <div className="bento-card p-5 flex flex-col justify-between">
            <div>
              <p className="text-xs font-medium text-[var(--text-ink-3)]">
                {t('analytics.kpi.participation')}
              </p>
              <div className="flex items-baseline justify-between gap-2 mt-1.5">
                <p className="text-3xl font-semibold text-[var(--text-ink)] tabular-nums tracking-tight">
                  {participationPct}%
                </p>
                {lateCount > 0 && (
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]">
                    {t('analytics.kpi.participationLate', { count: lateCount })}
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--text-ink-3)] mt-1 tabular-nums">
                {t('analytics.kpi.participationSub', {
                  submitted: submittedCount,
                  total: filteredSubs.length,
                })}
              </p>
            </div>
            <div className="mt-3 h-1.5 rounded-full bg-[var(--bg-surface-3)] overflow-hidden">
              <div
                className="h-full bg-[var(--brand-action)] rounded-full transition-all"
                style={{ width: `${participationPct}%` }}
              />
            </div>
          </div>

          {/* KPI 2: Average graded score */}
          <div className="bento-card p-5 flex flex-col justify-between">
            <div>
              <p className="text-xs font-medium text-[var(--text-ink-3)]">
                {t('analytics.kpi.avgScore')}
              </p>
              <p
                className={`text-3xl font-semibold tabular-nums tracking-tight mt-1.5 ${
                  gradedSubs.length > 0 ? scoreToneText(avgScorePct) : 'text-[var(--text-ink-3)]'
                }`}
              >
                {gradedSubs.length > 0 ? `${avgScorePct}%` : '—'}
              </p>
              <p className="text-xs text-[var(--text-ink-3)] mt-1 tabular-nums">
                {gradedSubs.length > 0
                  ? t('analytics.kpi.avgScoreSub', { graded: gradedSubs.length })
                  : t('analytics.kpi.avgScoreEmpty')}
              </p>
            </div>
            <div className="mt-3 h-1.5 rounded-full bg-[var(--bg-surface-3)] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  gradedSubs.length > 0 ? scoreToneBar(avgScorePct) : 'bg-[var(--border-strong)]'
                }`}
                style={{ width: `${gradedSubs.length > 0 ? avgScorePct : 0}%` }}
              />
            </div>
          </div>

          {/* KPI 3: Feedback uptake */}
          <div className="bento-card p-5 flex flex-col justify-between">
            <div>
              <p className="text-xs font-medium text-[var(--text-ink-3)]">
                {t('analytics.kpi.feedbackUptake')}
              </p>
              <div className="flex items-baseline justify-between gap-2 mt-1.5">
                <p className="text-3xl font-semibold text-[var(--text-ink)] tabular-nums tracking-tight">
                  {feedbackStats.releasedCount > 0 ? `${feedbackStats.pct}%` : '—'}
                </p>
                {feedbackStats.actedCount > 0 && (
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]">
                    {t('analytics.kpi.feedbackActed', { count: feedbackStats.actedCount })}
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--text-ink-3)] mt-1 tabular-nums">
                {t('analytics.kpi.feedbackUptakeSub', {
                  read: feedbackStats.readCount,
                  released: feedbackStats.releasedCount,
                })}
              </p>
            </div>
            <div className="mt-3 h-1.5 rounded-full bg-[var(--bg-surface-3)] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  feedbackStats.releasedCount > 0
                    ? scoreToneBar(feedbackStats.pct)
                    : 'bg-[var(--border-strong)]'
                }`}
                style={{ width: `${feedbackStats.pct}%` }}
              />
            </div>
          </div>

          {/* KPI 4: AI-Lecturer agreement */}
          <div className="bento-card p-5 flex flex-col justify-between">
            <div>
              <p className="text-xs font-medium text-[var(--text-ink-3)] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[var(--brand-action)]" />
                {t('analytics.kpi.aiAgreement')}
              </p>
              <div className="flex items-baseline justify-between gap-2 mt-1.5">
                <p
                  className={`text-3xl font-semibold tabular-nums tracking-tight ${
                    aiComparison.agreementPct !== null
                      ? scoreToneText(aiComparison.agreementPct)
                      : 'text-[var(--text-ink-3)]'
                  }`}
                >
                  {aiComparison.agreementPct !== null ? `${aiComparison.agreementPct}%` : '—'}
                </p>
                {aiComparison.meanDeltaPts !== null && (
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] tabular-nums">
                    {t('analytics.kpi.aiMeanDelta', {
                      delta:
                        aiComparison.meanDeltaPts > 0
                          ? `+${aiComparison.meanDeltaPts}`
                          : String(aiComparison.meanDeltaPts),
                    })}
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--text-ink-3)] mt-1 tabular-nums">
                {aiComparison.scorePairsCount > 0
                  ? t('analytics.kpi.aiAgreementSub', {
                      matched: aiComparison.within5Count,
                      total: aiComparison.scorePairsCount,
                    })
                  : t('analytics.kpi.aiAgreementEmpty')}
              </p>
            </div>
            <div className="mt-3 h-1.5 rounded-full bg-[var(--bg-surface-3)] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  aiComparison.agreementPct !== null
                    ? scoreToneBar(aiComparison.agreementPct)
                    : 'bg-[var(--border-strong)]'
                }`}
                style={{ width: `${aiComparison.agreementPct ?? 0}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* TAB 1: Course Analytics */}
      {tab === 'course' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Score Trends & Distribution (7 cols) */}
            <section className="bento-card p-6 lg:col-span-7 flex flex-col justify-between space-y-5">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-[var(--text-ink)]">
                      {selectedCourse ? t('analytics.scoreByAssignment') : t('analytics.scoreTrends')}
                    </h2>
                    {!selectedCourse && courses.length > 1 && (
                      <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                        {t('analytics.clickCourseHint')}
                      </p>
                    )}
                  </div>
                  {selectedCourse && assignmentTrends.length > 0 && (
                    <span className="text-[11px] font-medium text-[var(--text-ink-3)]">
                      {t('analytics.benchmark75')}
                    </span>
                  )}
                </div>

                {/* Single course -> SVG vertical bar chart per assignment */}
                {selectedCourse ? (
                  assignmentTrends.length === 0 ? (
                    <p className="text-xs text-[var(--text-ink-3)] py-6">
                      {t('analytics.noAssignmentsYet')}
                    </p>
                  ) : (
                    <div className="pt-2">
                      <div className="relative h-44 flex items-end gap-3 px-2 pt-6 pb-2 border-b border-[var(--border-subtle)]">
                        {/* 75% benchmark dashed line */}
                        <div
                          className="absolute left-0 right-0 border-t border-dashed border-[var(--border-strong)] pointer-events-none"
                          style={{ bottom: 'calc(75% * 0.82 + 8px)' }}
                        />
                        {assignmentTrends.map(({ assignment, gradedCount, mean }) => {
                          const pct = mean ?? 0;
                          return (
                            <button
                              key={assignment.id}
                              type="button"
                              onClick={() =>
                                navigate({
                                  view: 'tugas',
                                  tab: 'perlu_dinilai',
                                  courseId: selectedCourse.id,
                                  assignmentId: assignment.id,
                                })
                              }
                              title={`${assignment.title}: ${pct}% (${gradedCount})`}
                              className="group flex-1 min-w-[44px] h-full flex flex-col items-center justify-end gap-1.5 focus:outline-none"
                            >
                              <span className="text-[11px] font-semibold tabular-nums text-[var(--text-ink-2)] group-hover:text-[var(--brand-action)]">
                                {pct}%
                              </span>
                              <div className="w-full max-w-[44px] flex-1 flex items-end">
                                <div
                                  className={`w-full rounded-t-lg transition-all group-hover:opacity-90 ${scoreToneBar(
                                    pct
                                  )}`}
                                  style={{ height: `${Math.max(pct, 6)}%` }}
                                />
                              </div>
                            </button>
                          );
                        })}
                      </div>
                      <div className="flex items-start gap-3 px-2 pt-2">
                        {assignmentTrends.map(({ assignment, gradedCount }) => (
                          <div key={assignment.id} className="flex-1 min-w-[44px] text-center">
                            <p className="text-[11px] font-medium text-[var(--text-ink)] truncate">
                              {assignment.title}
                            </p>
                            <p className="text-[10px] text-[var(--text-ink-3)] tabular-nums">
                              {t('analytics.gradedCount', { count: gradedCount })}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                ) : (
                  /* All courses -> clickable course bars */
                  <div className="space-y-3">
                    {courseScoreRows.map(({ course, gradedCount, mean }) => (
                      <button
                        key={course.id}
                        type="button"
                        onClick={() => setSelectedCourseId(course.id)}
                        className="w-full text-left group space-y-1.5 py-1 rounded-lg hover:bg-[var(--bg-surface-2)]/60 px-2 -mx-2 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-[var(--text-ink)] group-hover:text-[var(--brand-action)] truncate">
                            {course.code} · {course.title}
                          </span>
                          <span className="shrink-0 font-medium tabular-nums text-[var(--text-ink-2)]">
                            {mean !== null
                              ? `${mean}% · ${t('analytics.gradedCount', { count: gradedCount })}`
                              : t('analytics.noGrades')}
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-[var(--bg-surface-3)] overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${mean ?? 0}%`,
                              backgroundColor: course.accentColor || 'var(--brand-action)',
                            }}
                          />
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Compact 4-band score distribution strip */}
              {gradedSubs.length > 0 && (
                <div className="pt-4 border-t border-[var(--border-subtle)] space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[var(--text-ink-2)]">
                      {t('analytics.scoreDistribution')}
                    </span>
                    <span className="text-[var(--text-ink-3)] tabular-nums">
                      {t('analytics.gradedCount', { count: gradedSubs.length })}
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-[var(--bg-surface-3)] overflow-hidden flex">
                    {scoreBands.map((band) => {
                      if (band.count === 0) return null;
                      const widthPct = (band.count / gradedSubs.length) * 100;
                      return (
                        <div
                          key={band.id}
                          className={`${band.tone} h-full`}
                          style={{ width: `${widthPct}%` }}
                          title={`${band.label}: ${band.count}`}
                        />
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[var(--text-ink-3)]">
                    {scoreBands.map((band) => (
                      <span key={band.id} className="inline-flex items-center gap-1.5 tabular-nums">
                        <span className={`w-2 h-2 rounded-full ${band.tone}`} />
                        <span>{band.label}</span>
                        <span className="font-semibold text-[var(--text-ink-2)]">{band.count}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* Struggling Topics & Common Errors (5 cols, flat divide-y, max 2 layers) */}
            <section className="bento-card p-6 lg:col-span-5 flex flex-col">
              <div className="mb-3">
                <h2 className="text-base font-semibold text-[var(--text-ink)]">
                  {t('analytics.strugglingTitle')}
                </h2>
                <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                  {t('analytics.strugglingSub')}
                </p>
              </div>

              {strugglingTopics.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center py-8">
                  <CheckCircle2 className="w-7 h-7 text-[var(--semantic-success)]/70 mb-2" />
                  <p className="text-xs text-[var(--text-ink-3)]">
                    {t('analytics.strugglingEmpty')}
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-[var(--border-subtle)] -mx-2">
                  {strugglingTopics.slice(0, 8).map((item) => (
                    <li
                      key={item.key}
                      className="py-3 px-2 flex items-start justify-between gap-3 hover:bg-[var(--bg-surface-2)]/50 rounded-lg transition-colors"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]">
                            {item.courseCode}
                          </span>
                          <span
                            className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                              item.source === 'ai_missed'
                                ? 'bg-[var(--brand-tint)] text-[var(--brand-action)]'
                                : 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
                            }`}
                          >
                            {item.source === 'ai_missed'
                              ? t('analytics.sourceAiMissed')
                              : t('analytics.sourceCommonError')}
                          </span>
                          <span className="text-xs font-medium text-[var(--text-ink)] truncate">
                            {item.assignmentTitle}
                          </span>
                        </div>
                        <p className="text-xs text-[var(--text-ink-2)] leading-relaxed">
                          {item.error}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          navigate({
                            view: 'tugas',
                            tab: 'perlu_dinilai',
                            courseId: item.courseId,
                            assignmentId: item.assignmentId,
                          })
                        }
                        className="shrink-0 inline-flex items-center gap-1 text-[11px] font-medium text-[var(--brand-action)] hover:underline pt-0.5"
                      >
                        {t('analytics.openGrading')}
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* Full-Width Bento Card: AI vs. Lecturer Feedback & Grading Agreement/Disagreement */}
          <section className="bento-card overflow-hidden">
            <div className="p-6 border-b border-[var(--border-subtle)] space-y-4">
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <GitCompareArrows className="w-4 h-4 text-[var(--brand-action)]" />
                    <h2 className="text-base font-semibold text-[var(--text-ink)]">
                      {t('analytics.aiCompare.title')}
                    </h2>
                  </div>
                  <p className="text-xs text-[var(--text-ink-3)] mt-1">
                    {t('analytics.aiCompare.subtitle')}
                  </p>
                </div>

                {/* Filter pills */}
                {aiComparison.totalReviewed > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    {(
                      [
                        { id: 'all', label: t('analytics.aiCompare.filterAll', { count: aiCounts.all }) },
                        {
                          id: 'score_changed',
                          label: t('analytics.aiCompare.filterDisagree', {
                            count: aiCounts.score_changed,
                          }),
                        },
                        {
                          id: 'feedback_edited',
                          label: t('analytics.aiCompare.filterFeedbackEdited', {
                            count: aiCounts.feedback_edited,
                          }),
                        },
                        {
                          id: 'ai_missed',
                          label: t('analytics.aiCompare.filterMissed', {
                            count: aiCounts.ai_missed,
                          }),
                        },
                        {
                          id: 'agreed',
                          label: t('analytics.aiCompare.filterAgreed', {
                            count: aiCounts.agreed,
                          }),
                        },
                      ] as const
                    ).map((pill) => {
                      const active = aiFilter === pill.id;
                      return (
                        <button
                          key={pill.id}
                          type="button"
                          onClick={() => setAiFilter(pill.id)}
                          className={`px-2.5 py-1 rounded-full font-medium transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-[var(--brand-action)] text-white'
                              : 'bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                          }`}
                        >
                          {pill.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Compact metric summary strip */}
              {aiComparison.totalReviewed > 0 && (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-1">
                  <div className="rounded-xl bg-[var(--bg-surface-2)] px-3.5 py-2.5">
                    <p className="text-[11px] text-[var(--text-ink-3)]">
                      {t('analytics.aiCompare.statReviewed')}
                    </p>
                    <p className="text-lg font-semibold text-[var(--text-ink)] tabular-nums mt-0.5">
                      {aiComparison.totalReviewed}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[var(--bg-surface-2)] px-3.5 py-2.5">
                    <p className="text-[11px] text-[var(--text-ink-3)]">
                      {t('analytics.aiCompare.statExactScore')}
                    </p>
                    <p className="text-lg font-semibold text-[var(--text-ink)] tabular-nums mt-0.5">
                      {aiComparison.exactPct !== null
                        ? `${aiComparison.exactPct}%`
                        : '—'}
                      {aiComparison.scorePairsCount > 0 && (
                        <span className="text-xs font-normal text-[var(--text-ink-3)] ml-1.5">
                          ({aiComparison.exactMatchCount}/{aiComparison.scorePairsCount})
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[var(--bg-surface-2)] px-3.5 py-2.5">
                    <p className="text-[11px] text-[var(--text-ink-3)]">
                      {t('analytics.aiCompare.statFindings')}
                    </p>
                    <p className="text-xs font-medium text-[var(--text-ink)] tabular-nums mt-1 flex flex-wrap gap-x-2 gap-y-0.5">
                      <span className="text-[var(--semantic-success)]">
                        {aiComparison.findingsApproved} {t('analytics.aiCompare.approved')}
                      </span>
                      <span className="text-[var(--semantic-warning)]">
                        {aiComparison.findingsEdited} {t('analytics.aiCompare.edited')}
                      </span>
                      <span className="text-[var(--semantic-danger)]">
                        {aiComparison.findingsRejected} {t('analytics.aiCompare.rejected')}
                      </span>
                    </p>
                  </div>
                  <div className="rounded-xl bg-[var(--bg-surface-2)] px-3.5 py-2.5">
                    <p className="text-[11px] text-[var(--text-ink-3)]">
                      {t('analytics.aiCompare.statTraces')}
                    </p>
                    <p className="text-xs font-medium text-[var(--text-ink)] tabular-nums mt-1 flex flex-wrap gap-x-2 gap-y-0.5">
                      {aiComparison.tracesTotal > 0 ? (
                        <>
                          <span className="text-[var(--semantic-success)]">
                            {aiComparison.tracesAccepted} {t('analytics.aiCompare.accepted')}
                          </span>
                          <span className="text-[var(--semantic-warning)]">
                            {aiComparison.tracesEdited} {t('analytics.aiCompare.edited')}
                          </span>
                          <span className="text-[var(--semantic-danger)]">
                            {aiComparison.tracesDiscarded} {t('analytics.aiCompare.discarded')}
                          </span>
                        </>
                      ) : (
                        <span className="text-[var(--text-ink-3)]">—</span>
                      )}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {aiComparison.totalReviewed === 0 ? (
              <div className="px-6 py-10 text-center space-y-2">
                <Sparkles className="w-7 h-7 text-[var(--text-ink-3)] mx-auto" />
                <p className="text-sm font-semibold text-[var(--text-ink)]">
                  {t('analytics.aiCompare.emptyTitle')}
                </p>
                <p className="text-xs text-[var(--text-ink-3)] max-w-md mx-auto">
                  {t('analytics.aiCompare.emptyDesc')}
                </p>
              </div>
            ) : filteredAiRows.length === 0 ? (
              <div className="px-6 py-8 text-center">
                <p className="text-xs text-[var(--text-ink-3)]">
                  {t('analytics.aiCompare.noFilterMatch')}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {filteredAiRows.slice(0, 20).map((row) => {
                  const isOpen = Boolean(expandedSubIds[row.submission.id]);
                  const hasDiffDetails =
                    Boolean(row.aiFeedback) ||
                    Boolean(row.lecturerFeedback) ||
                    row.editedFindings.length > 0 ||
                    row.rejectedFindings.length > 0 ||
                    row.changedTraces.length > 0 ||
                    row.missedErrors.length > 0 ||
                    Boolean(row.submission.overrideReason);

                  return (
                    <div key={row.submission.id} className="px-6 py-4 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-[var(--text-ink)]">
                              {row.studentName}
                            </span>
                            {row.studentNim && (
                              <span className="text-xs font-mono text-[var(--text-ink-3)]">
                                {row.studentNim}
                              </span>
                            )}
                            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]">
                              {row.courseCode} · {row.assignmentTitle}
                            </span>
                          </div>

                          {/* Status badges */}
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            {!row.isDisagreement && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] font-medium">
                                <CheckCircle2 className="w-3 h-3" />
                                {t('analytics.aiCompare.badgeAgreed')}
                              </span>
                            )}
                            {row.scoreAgreed === false && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] font-medium">
                                <AlertTriangle className="w-3 h-3" />
                                {t('analytics.aiCompare.badgeScoreChanged')}
                              </span>
                            )}
                            {row.feedbackEdited && (
                              <span className="px-2 py-0.5 rounded-full bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] font-medium">
                                {t('analytics.aiCompare.badgeFeedbackEdited')}
                              </span>
                            )}
                            {row.missedErrors.length > 0 && (
                              <span className="px-2 py-0.5 rounded-full bg-[var(--brand-tint)] text-[var(--brand-action)] font-medium">
                                {t('analytics.aiCompare.badgeAiMissed', {
                                  count: row.missedErrors.length,
                                })}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Right: Score comparison + expand + jump */}
                        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                          {row.aiScore !== undefined && (
                            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[var(--bg-surface-2)] text-xs tabular-nums">
                              <span className="text-[var(--text-ink-3)]">
                                {t('analytics.aiCompare.aiScore')}{' '}
                                <strong className="text-[var(--text-ink)]">{row.aiScore}</strong>
                              </span>
                              <span className="text-[var(--text-ink-3)]">→</span>
                              <span className="text-[var(--text-ink-3)]">
                                {t('analytics.aiCompare.lecturerScore')}{' '}
                                <strong className="text-[var(--text-ink)]">
                                  {row.lecturerScore !== undefined ? row.lecturerScore : '—'}
                                </strong>
                              </span>
                              {row.scoreDeltaPts !== null && row.scoreDeltaPts !== 0 && (
                                <span
                                  className={`font-semibold ${
                                    Math.abs(row.scoreDeltaPct ?? 0) > 5
                                      ? 'text-[var(--semantic-warning)]'
                                      : 'text-[var(--text-ink-2)]'
                                  }`}
                                >
                                  ({row.scoreDeltaPts > 0 ? `-${row.scoreDeltaPts}` : `+${Math.abs(row.scoreDeltaPts)}`})
                                </span>
                              )}
                            </div>
                          )}

                          {hasDiffDetails && (
                            <button
                              type="button"
                              onClick={() => toggleExpandRow(row.submission.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] transition-colors"
                            >
                              {isOpen
                                ? t('analytics.aiCompare.hideDetails')
                                : t('analytics.aiCompare.showDetails')}
                              {isOpen ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              navigate({
                                view: 'tugas',
                                tab: 'perlu_dinilai',
                                courseId: row.courseId,
                                assignmentId: row.assignmentId,
                                submissionId: row.submission.id,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[var(--brand-action)] hover:bg-[var(--brand-tint)] transition-colors"
                          >
                            {t('analytics.aiCompare.openSubmission')}
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Expanded side-by-side comparison */}
                      {isOpen && (
                        <div className="pt-2 space-y-3">
                          {row.submission.overrideReason && (
                            <div className="rounded-xl bg-[var(--semantic-warning-tint)] px-3.5 py-2.5 text-xs">
                              <span className="font-semibold text-[var(--semantic-warning)]">
                                {t('analytics.aiCompare.overrideReason')}:
                              </span>{' '}
                              <span className="text-[var(--text-ink)]">
                                {row.submission.overrideReason}
                              </span>
                            </div>
                          )}

                          {(row.aiFeedback || row.lecturerFeedback) && (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                              <div className="rounded-xl bg-[var(--bg-surface-2)] p-3.5 space-y-1">
                                <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-ink-3)]">
                                  {t('analytics.aiCompare.aiDraftFeedback')}
                                </p>
                                <p className="text-xs text-[var(--text-ink-2)] leading-relaxed whitespace-pre-wrap">
                                  {row.aiFeedback || t('analytics.aiCompare.noFeedback')}
                                </p>
                              </div>
                              <div className="rounded-xl bg-[var(--bg-surface-2)] p-3.5 space-y-1">
                                <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-ink-3)]">
                                  {t('analytics.aiCompare.lecturerFinalFeedback')}
                                </p>
                                <p className="text-xs text-[var(--text-ink)] leading-relaxed whitespace-pre-wrap">
                                  {row.lecturerFeedback || t('analytics.aiCompare.noFeedback')}
                                </p>
                              </div>
                            </div>
                          )}

                          {(row.editedFindings.length > 0 || row.rejectedFindings.length > 0) && (
                            <div className="space-y-1.5">
                              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-ink-3)]">
                                {t('analytics.aiCompare.findingsDiff')}
                              </p>
                              <ul className="space-y-1.5 text-xs">
                                {row.editedFindings.map((f) => (
                                  <li
                                    key={f.id}
                                    className="rounded-xl bg-[var(--bg-surface-2)] px-3.5 py-2 space-y-0.5"
                                  >
                                    <span className="text-[11px] font-semibold text-[var(--semantic-warning)]">
                                      {t('analytics.aiCompare.edited')}
                                    </span>
                                    {f.quote && (
                                      <p className="text-[11px] italic text-[var(--text-ink-3)]">
                                        “{f.quote}”
                                      </p>
                                    )}
                                    <p className="text-[var(--text-ink-3)] line-through">
                                      {f.comment}
                                    </p>
                                    {f.editedComment && (
                                      <p className="text-[var(--text-ink)] font-medium">
                                        {f.editedComment}
                                      </p>
                                    )}
                                  </li>
                                ))}
                                {row.rejectedFindings.map((f) => (
                                  <li
                                    key={f.id}
                                    className="rounded-xl bg-[var(--bg-surface-2)] px-3.5 py-2 space-y-0.5"
                                  >
                                    <span className="text-[11px] font-semibold text-[var(--semantic-danger)]">
                                      {t('analytics.aiCompare.rejected')}
                                    </span>
                                    {f.quote && (
                                      <p className="text-[11px] italic text-[var(--text-ink-3)]">
                                        “{f.quote}”
                                      </p>
                                    )}
                                    <p className="text-[var(--text-ink-2)]">{f.comment}</p>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {row.changedTraces.length > 0 && (
                            <div className="space-y-1.5">
                              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-ink-3)]">
                                {t('analytics.aiCompare.criteriaDiff')}
                              </p>
                              <div className="flex flex-wrap gap-2">
                                {row.changedTraces.map((tr) => (
                                  <div
                                    key={tr.id}
                                    className="rounded-xl bg-[var(--bg-surface-2)] px-3 py-2 text-xs space-y-0.5"
                                  >
                                    <p className="font-semibold text-[var(--text-ink)]">
                                      {tr.criterionTitle}
                                    </p>
                                    <p className="text-[var(--text-ink-2)] tabular-nums">
                                      AI: {tr.chosenLevel} ({tr.finalPoints}/{tr.maxPoints}) →{' '}
                                      {t('analytics.aiCompare.lecturerScore')}:{' '}
                                      {tr.lecturerFinalLevel ?? '—'} (
                                      {tr.lecturerFinalPoints ?? '—'}/{tr.maxPoints})
                                    </p>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {row.missedErrors.length > 0 && (
                            <div className="space-y-1">
                              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--brand-action)]">
                                {t('analytics.aiCompare.missedByAi')}
                              </p>
                              <ul className="list-disc list-inside text-xs text-[var(--text-ink-2)] space-y-0.5">
                                {row.missedErrors.map((err, idx) => (
                                  <li key={idx}>{err}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: Practice & Feedback Uptake */}
      {tab === 'personalization' && (
        <section className="bento-card overflow-hidden">
          <div className="px-6 py-4 border-b border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-[var(--text-ink)]">
              {t('analytics.practiceByStudent')}
            </h2>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={practiceQuery}
                  onChange={(e) => setPracticeQuery(e.target.value)}
                  placeholder={t('analytics.practice.searchPlaceholder')}
                  className="h-8 pl-8 pr-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 text-xs text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:border-[var(--brand-action)] w-56"
                />
              </div>
              <Select
                value={practiceSort}
                onChange={(e) => setPracticeSort(e.target.value as PracticeSortKey)}
                aria-label={t('analytics.practice.sortLabel')}
                className="h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)]"
              >
                <option value="uptake">{t('analytics.practice.sortUptake')}</option>
                <option value="practice">{t('analytics.practice.sortPractice')}</option>
                <option value="score">{t('analytics.practice.sortScore')}</option>
                <option value="name">{t('analytics.practice.sortName')}</option>
              </Select>
            </div>
          </div>

          {practiceRows.length === 0 ? (
            <div className="px-6 py-10 text-center space-y-1">
              <p className="text-sm font-semibold text-[var(--text-ink)]">
                {t('analytics.practice.emptyTitle')}
              </p>
              <p className="text-xs text-[var(--text-ink-3)]">
                {t('analytics.practice.emptyDesc')}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] text-[var(--text-ink-3)] uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-3 px-6 font-medium">{t('analytics.colStudent')}</th>
                    <th className="py-3 px-4 font-medium">{t('analytics.colLanguage')}</th>
                    <th className="py-3 px-4 font-medium">{t('analytics.colMeanScore')}</th>
                    <th className="py-3 px-4 font-medium">{t('analytics.colPractice')}</th>
                    <th className="py-3 px-6 font-medium">{t('analytics.colFeedback')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {practiceRows.map(({ student: s, meanPct }) => (
                    <tr key={s.id} className="hover:bg-[var(--bg-surface-2)]/60 transition-colors">
                      <td className="py-3 px-6">
                        <p className="font-medium text-[var(--text-ink)]">{s.name}</p>
                        <p className="font-mono text-[11px] text-[var(--text-ink-3)]">{s.nim}</p>
                      </td>
                      <td className="py-3 px-4">
                        <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]">
                          {s.language.toUpperCase()}
                        </span>
                      </td>
                      <td className="py-3 px-4 tabular-nums font-medium">
                        {meanPct !== null ? (
                          <span className={scoreToneText(meanPct)}>{meanPct}%</span>
                        ) : (
                          <span className="text-[var(--text-ink-3)]">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4 tabular-nums text-[var(--text-ink-2)]">
                        {t('analytics.sessions', { count: s.practiceSessionsCount })}
                      </td>
                      <td className="py-3 px-6">
                        <div className="flex items-center gap-2.5">
                          <div className="w-24 h-1.5 rounded-full bg-[var(--bg-surface-3)] overflow-hidden">
                            <div
                              className={`h-full rounded-full ${scoreToneBar(s.feedbackUptakeRate)}`}
                              style={{ width: `${s.feedbackUptakeRate}%` }}
                            />
                          </div>
                          <span className="tabular-nums font-medium text-[var(--text-ink-2)]">
                            {s.feedbackUptakeRate}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* TAB 3: Anonymized Research Export */}
      {tab === 'research' && (
        <section className="bento-card overflow-hidden">
          <div className="px-6 py-5 border-b border-[var(--border-subtle)] space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold text-[var(--text-ink)]">
                    {t('analytics.researchTitle')}
                  </h2>
                  <span className="inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] tabular-nums">
                    {t('analytics.research.cohortCount', { count: anonymizedRows.length })}
                  </span>
                </div>
                <p className="text-xs text-[var(--text-ink-3)]">{t('analytics.researchDesc')}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void exportCSV()}
                  disabled={exporting || !exportTargetCourse}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  {t('analytics.exportCsv')}
                  {exportTargetCourse && (
                    <span className="opacity-85">({exportTargetCourse.code})</span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void exportJSON()}
                  disabled={exporting || !exportTargetCourse}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  {t('analytics.exportJson')}
                  {exportTargetCourse && (
                    <span className="text-[var(--text-ink-3)]">({exportTargetCourse.code})</span>
                  )}
                </button>
              </div>
            </div>

            {/* Inline course picker when All courses is selected */}
            {!exportTargetCourse && courses.length > 1 && (
              <div className="rounded-xl bg-[var(--bg-surface-2)] px-4 py-3 flex flex-wrap items-center gap-2 text-xs">
                <span className="text-[var(--text-ink-2)] font-medium">
                  {t('analytics.research.pickCourseBanner')}
                </span>
                {courses.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedCourseId(c.id)}
                    className="px-2.5 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink)] font-medium hover:border-[var(--brand-action)] hover:text-[var(--brand-action)] transition-colors"
                  >
                    {c.code}
                  </button>
                ))}
              </div>
            )}
          </div>

          {anonymizedRows.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <p className="text-xs text-[var(--text-ink-3)]">{t('analytics.research.empty')}</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] text-[var(--text-ink-3)] uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-3 px-6 font-medium">{t('analytics.colParticipant')}</th>
                    <th className="py-3 px-4 font-medium">{t('analytics.colLang')}</th>
                    <th className="py-3 px-4 font-medium">{t('analytics.colLiveCheckIns')}</th>
                    <th className="py-3 px-4 font-medium">{t('analytics.colSubmissions')}</th>
                    <th className="py-3 px-4 font-medium">{t('analytics.colMeanScore')}</th>
                    <th className="py-3 px-4 font-medium">{t('analytics.colPracticeShort')}</th>
                    <th className="py-3 px-6 font-medium">{t('analytics.colFeedback')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                  {anonymizedRows.map((row) => (
                    <tr key={row.participantId} className="hover:bg-[var(--bg-surface-2)]/60">
                      <td className="py-3 px-6 font-mono font-semibold text-[var(--text-ink)]">
                        {row.participantId}
                      </td>
                      <td className="py-3 px-4">
                        <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]">
                          {row.language}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-[var(--text-ink-2)]">{row.liveCheckIns}</td>
                      <td className="py-3 px-4 text-[var(--text-ink-2)]">{row.submissionsCount}</td>
                      <td className="py-3 px-4 font-medium">
                        {row.meanScorePct !== null ? (
                          <span className={scoreToneText(row.meanScorePct)}>
                            {row.meanScorePct}%
                          </span>
                        ) : (
                          <span className="text-[var(--text-ink-3)]">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-[var(--text-ink-2)]">{row.practiceSessions}</td>
                      <td className="py-3 px-6 text-[var(--text-ink-2)]">
                        {row.feedbackUptakePct}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
