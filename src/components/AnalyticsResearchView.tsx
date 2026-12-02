import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, Download, FlaskConical, TrendingUp } from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { api, unwrapResult } from '../data/api';
import { downloadTextFile, getEffectiveScore } from '../utils/formatters';
import { ForbiddenState, LogoLoader } from './states';
import { useT } from '../i18n';
import { Select } from './ui/controls';

type WawasanRouteTab = 'analitik' | 'latihan' | 'riset';
type AnalyticsInternalTab = 'course' | 'personalization' | 'research';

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
    workspaceLoading,
    navigate,
    pushToast,
  } = useLMS();
  const t = useT();
  const [tab, setTab] = useState<AnalyticsInternalTab>(() => mapInitialTab(initialTab));
  const [selectedCourseId, setSelectedCourseId] = useState<string>('all');
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    setTab(mapInitialTab(initialTab));
  }, [initialTab]);

  const filteredSubs = useMemo(
    () =>
      submissions.filter((s) => selectedCourseId === 'all' || s.courseId === selectedCourseId),
    [submissions, selectedCourseId]
  );

  const gradedSubs = filteredSubs.filter((s) => s.status === 'graded' && getEffectiveScore(s) !== undefined);
  const avgScorePct = useMemo(() => {
    if (gradedSubs.length === 0) return 0;
    let sumPct = 0;
    for (const s of gradedSubs) {
      const asg = assignments.find((a) => a.id === s.assignmentId);
      const eff = getEffectiveScore(s) ?? 0;
      sumPct += asg ? (eff / asg.points) * 100 : eff;
    }
    return Math.round(sumPct / gradedSubs.length);
  }, [gradedSubs, assignments]);

  const participationPct = useMemo(() => {
    if (filteredSubs.length === 0) return 0;
    const active = filteredSubs.filter((s) => s.status === 'submitted' || s.status === 'graded').length;
    return Math.round((active / filteredSubs.length) * 100);
  }, [filteredSubs]);

  const feedbackUptakePct = useMemo(() => {
    const released = filteredSubs.filter((s) => s.released);
    if (released.length === 0) return 0;
    return Math.round((released.filter((s) => s.feedbackReadAt).length / released.length) * 100);
  }, [filteredSubs]);

  const strugglingTopics = useMemo(() => {
    const out: { courseCode: string; assignmentTitle: string; error: string }[] = [];
    for (const asg of assignments) {
      if (selectedCourseId !== 'all' && asg.courseId !== selectedCourseId) continue;
      const c = courses.find((cr) => cr.id === asg.courseId);
      for (const err of asg.commonErrors ?? []) {
        out.push({ courseCode: c?.code ?? '', assignmentTitle: asg.title, error: err });
      }
    }
    return out;
  }, [assignments, courses, selectedCourseId]);

  // Anonymized Research Dataset (strips direct names & raw NIM)
  const anonymizedRows = useMemo(() => {
    return students.map((stu, idx) => {
      const stuSubs = filteredSubs.filter((s) => s.studentId === stu.id);
      const stuGraded = stuSubs.filter((s) => s.status === 'graded' && getEffectiveScore(s) !== undefined);
      const meanPct = stuGraded.length
        ? Math.round(
            stuGraded.reduce((acc, s) => {
              const asg = assignments.find((a) => a.id === s.assignmentId);
              const eff = getEffectiveScore(s) ?? 0;
              return acc + (asg ? (eff / asg.points) * 100 : eff);
            }, 0) / stuGraded.length
          )
        : null;
      const liveCheckIns = liveSessions.filter((ls) => Boolean(ls.attempts[stu.id])).length;
      return {
        participantId: `ANON-${String(idx + 1).padStart(3, '0')}`,
        language: stu.language.toUpperCase(),
        liveCheckIns,
        submissionsCount: stuSubs.filter((s) => s.status === 'submitted' || s.status === 'graded').length,
        meanScorePct: meanPct,
        practiceSessions: stu.practiceSessionsCount,
        feedbackUptakePct: stu.feedbackUptakeRate,
      };
    });
  }, [students, filteredSubs, assignments, liveSessions]);

  const resolveExportCourseId = (): string | null => {
    if (selectedCourseId !== 'all') return selectedCourseId;
    if (courses.length === 1) return courses[0].id;
    pushToast(
      courses.length === 0
        ? t('analytics.noCoursesExport')
        : t('analytics.selectCourseExport'),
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
        JSON.stringify({ exportedAt: new Date().toISOString(), courseId: targetCourseId, cohortSize: rows.length, data: rows }, null, 2),
        'application/json'
      );
      pushToast(t('analytics.exportedJson'), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('analytics.exportJsonFailed'), 'error');
    } finally {
      setExporting(false);
    }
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

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 py-8 space-y-6">
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-ink-3)]">
            {t('analytics.eyebrow')}
          </p>
          <h1 className="text-2xl font-semibold text-[var(--text-ink)] tracking-tight mt-1">
            {t('analytics.heading')}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={selectedCourseId}
            onChange={(e) => setSelectedCourseId(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)]"
          >
            <option value="all">{t('analytics.allCourses')}</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code}
              </option>
            ))}
          </Select>

          <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 text-xs">
            {(
              [
                { id: 'course', labelKey: 'analytics.tab.course', icon: BarChart3 },
                { id: 'personalization', labelKey: 'analytics.tab.practice', icon: TrendingUp },
                { id: 'research', labelKey: 'analytics.tab.research', icon: FlaskConical },
              ] as const
            ).map((def) => {
              const Icon = def.icon;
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
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md font-medium whitespace-nowrap ${
                    tab === def.id ? 'bg-[var(--brand-action)] text-white' : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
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

      {/* Top KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5">
          <p className="text-xs text-[var(--text-ink-3)]">{t('analytics.kpi.participation')}</p>
          <p className="text-3xl font-mono font-semibold text-[var(--text-ink)] tabular-nums mt-1">
            {participationPct}%
          </p>
          <div className="mt-2.5 h-1.5 rounded-full bg-[var(--bg-surface-3)] overflow-hidden">
            <div className="h-full bg-[var(--brand-action)] rounded-full" style={{ width: `${participationPct}%` }} />
          </div>
        </div>
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5">
          <p className="text-xs text-[var(--text-ink-3)]">{t('analytics.kpi.avgScore')}</p>
          <p className="text-3xl font-mono font-semibold text-[var(--text-ink)] tabular-nums mt-1">
            {avgScorePct}%
          </p>
          <div className="mt-2.5 h-1.5 rounded-full bg-[var(--bg-surface-3)] overflow-hidden">
            <div className="h-full bg-[var(--semantic-success)] rounded-full" style={{ width: `${avgScorePct}%` }} />
          </div>
        </div>
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5">
          <p className="text-xs text-[var(--text-ink-3)]">{t('analytics.kpi.feedbackUptake')}</p>
          <p className="text-3xl font-mono font-semibold text-[var(--text-ink)] tabular-nums mt-1">
            {feedbackUptakePct}%
          </p>
          <div className="mt-2.5 h-1.5 rounded-full bg-[var(--bg-surface-3)] overflow-hidden">
            <div className="h-full bg-[var(--semantic-warning)] rounded-full" style={{ width: `${feedbackUptakePct}%` }} />
          </div>
        </div>
      </div>

      {tab === 'course' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
            <h2 className="text-base font-semibold text-[var(--text-ink)]">{t('analytics.scoreTrends')}</h2>
            <div className="space-y-3">
              {courses.map((c) => {
                const cGraded = submissions.filter(
                  (s) => s.courseId === c.id && s.status === 'graded' && getEffectiveScore(s) !== undefined
                );
                const mean = cGraded.length
                  ? Math.round(
                      cGraded.reduce((acc, s) => {
                        const a = assignments.find((asg) => asg.id === s.assignmentId);
                        return acc + (a ? ((getEffectiveScore(s) ?? 0) / a.points) * 100 : 0);
                      }, 0) / cGraded.length
                    )
                  : 0;
                return (
                  <div key={c.id} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[var(--text-ink)]">
                        {c.code} · {c.title}
                      </span>
                      <span className="font-mono font-semibold text-[var(--text-ink-2)] tabular-nums">
                        {mean > 0 ? `${mean}%` : t('analytics.noGrades')}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[var(--bg-surface-3)] overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${mean}%`, backgroundColor: c.accentColor }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-3">
            <h2 className="text-base font-semibold text-[var(--text-ink)]">{t('analytics.strugglingTitle')}</h2>
            {strugglingTopics.length === 0 ? (
              <p className="text-xs text-[var(--text-ink-3)]">{t('analytics.strugglingEmpty')}</p>
            ) : (
              <div className="space-y-2.5">
                {strugglingTopics.map((item, i) => (
                  <div key={i} className="p-3 rounded-lg bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/30/80 text-xs">
                    <p className="font-semibold text-[var(--text-ink)]">
                      {item.courseCode} · {item.assignmentTitle}
                    </p>
                    <p className="text-[var(--semantic-warning)] mt-0.5">{item.error}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'personalization' && (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[var(--border-subtle)]">
            <h2 className="text-base font-semibold text-[var(--text-ink)]">
              {t('analytics.practiceByStudent')}
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] text-[var(--text-ink-3)] uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3 px-4 font-medium">{t('analytics.colStudent')}</th>
                  <th className="py-3 px-4 font-medium">{t('analytics.colLanguage')}</th>
                  <th className="py-3 px-4 font-medium">{t('analytics.colPractice')}</th>
                  <th className="py-3 px-4 font-medium">{t('analytics.colFeedback')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {students.map((s) => (
                  <tr key={s.id} className="hover:bg-[var(--bg-surface-2)]/70">
                    <td className="py-3 px-4 font-medium text-[var(--text-ink)]">
                      {s.name} <span className="font-mono text-[var(--text-ink-3)]">({s.nim})</span>
                    </td>
                    <td className="py-3 px-4 font-mono">{s.language.toUpperCase()}</td>
                    <td className="py-3 px-4 font-mono tabular-nums">{t('analytics.sessions', { count: s.practiceSessionsCount })}</td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        <div className="w-24 h-1.5 rounded-full bg-[var(--bg-surface-3)] overflow-hidden">
                          <div
                            className="h-full bg-[var(--semantic-success)] rounded-full"
                            style={{ width: `${s.feedbackUptakeRate}%` }}
                          />
                        </div>
                        <span className="font-mono tabular-nums text-[var(--text-ink-2)]">
                          {s.feedbackUptakeRate}%
                        </span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'research' && (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[var(--text-ink)]">
                {t('analytics.researchTitle')}
              </h2>
              <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                {t('analytics.researchDesc')}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void exportCSV()}
                disabled={exporting}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                {t('analytics.exportCsv')}
              </button>
              <button
                type="button"
                onClick={() => void exportJSON()}
                disabled={exporting}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] disabled:opacity-50 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                {t('analytics.exportJson')}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] text-[var(--text-ink-3)] uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3 px-4 font-medium">{t('analytics.colParticipant')}</th>
                  <th className="py-3 px-4 font-medium">{t('analytics.colLang')}</th>
                  <th className="py-3 px-4 font-medium">{t('analytics.colLiveCheckIns')}</th>
                  <th className="py-3 px-4 font-medium">{t('analytics.colSubmissions')}</th>
                  <th className="py-3 px-4 font-medium">{t('analytics.colMeanScore')}</th>
                  <th className="py-3 px-4 font-medium">{t('analytics.colPracticeShort')}</th>
                  <th className="py-3 px-4 font-medium">{t('analytics.colFeedback')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] font-mono tabular-nums">
                {anonymizedRows.map((row) => (
                  <tr key={row.participantId} className="hover:bg-[var(--bg-surface-2)]/70">
                    <td className="py-3 px-4 font-semibold text-[var(--text-ink)]">{row.participantId}</td>
                    <td className="py-3 px-4">{row.language}</td>
                    <td className="py-3 px-4">{row.liveCheckIns}</td>
                    <td className="py-3 px-4">{row.submissionsCount}</td>
                    <td className="py-3 px-4">{row.meanScorePct !== null ? `${row.meanScorePct}%` : '—'}</td>
                    <td className="py-3 px-4">{row.practiceSessions}</td>
                    <td className="py-3 px-4">{row.feedbackUptakePct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
