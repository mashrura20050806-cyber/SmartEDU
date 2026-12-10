import { Award, TrendingUp, Target, Percent } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import PerformanceApi from '../../api/performance.api.js';
import LineChart from '../../components/charts/LineChart.jsx';
import CapsuleCard from '../../components/ui/CapsuleCard.jsx';
import EmptyState from '../../components/ui/EmptyState.jsx';
import Spinner from '../../components/ui/Spinner.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import {
  ROLES, TREND_LABELS, categoryLabel, categoryPlural,
} from '../../utils/constants.js';

const CATEGORY_KEYS = ['QUIZ', 'CLASS_TEST', 'EXAM', 'PROJECT', 'TERM'];
const SUBJECTS_VIEW = 'subjects';

const toSeries = (name, points) => ({
  name,
  points: points.map((point) => ({
    label: point.label, value: point.percentage, ids: point.ids || (point.id ? [point.id] : []),
  })),
});
const signed = (value) => (value == null ? '—' : `${value > 0 ? '+' : ''}${value} pts`);
const dateOf = (result) => (result.date ? new Date(result.date).toLocaleDateString() : result.academicYear || '');

/** One assessment in the list. Its id is what a click on a chart point scrolls to. */
function ResultCard({ result, highlighted }) {
  return (
    <article id={`result-${result.examId}`} className={`file-resource-card ${highlighted ? 'perf-highlight' : ''}`}>
      <div className="file-resource-main">
        <div className="perf-result-head">
          <span className="file-kind-badge">{categoryLabel(result.category)}</span>
          <span className="file-kind-badge">{result.subject} · {dateOf(result)}</span>
        </div>
        <h3>{result.exam}</h3>
        <div className="performance-bar" role="img" aria-label={`${result.percentage}%`}>
          <div className="performance-bar-fill" style={{ width: `${Math.min(result.percentage, 100)}%` }} />
        </div>
        <div className="file-resource-meta"><span>{result.score} / {result.maxMarks}</span><strong>{result.percentage}%</strong></div>
      </div>
    </article>
  );
}

/**
 * The improvement graph. Students see their own results; staff arrive from a student's row in
 * "My class" (?student=<id>) and see that student's. The server decides who may look at whom, and
 * both views come from the same server function, so they always show the same numbers.
 *
 * What is shown is chosen in the address bar, so a view can be shared or reloaded:
 *   ?view=all | subjects | QUIZ | CLASS_TEST | EXAM | PROJECT | TERM   which assessments, and how they are grouped
 *   ?subject=Mathematics                                              narrows everything to one subject
 */
export default function PerformancePage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const studentId = params.get('student');
  const view = params.get('view') || 'all';
  const subject = params.get('subject') || '';
  const category = CATEGORY_KEYS.includes(view) ? view : '';
  const groupBySubject = view === SUBJECTS_VIEW;
  const isStudent = user?.role === ROLES.STUDENT;
  const [student, setStudent] = useState(null);
  const [performance, setPerformance] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [highlight, setHighlight] = useState([]);
  const pendingScroll = useRef(false);
  useDocumentTitle('Performance');

  const needsPick = !isStudent && !studentId;

  const setFilter = useCallback((changes) => {
    setParams((current) => {
      const next = new URLSearchParams(current);
      Object.entries(changes).forEach(([key, value]) => {
        if (value && value !== 'all') next.set(key, value); else next.delete(key);
      });
      return next;
    }, { replace: true });
    setHighlight([]);
  }, [setParams]);

  useEffect(() => {
    if (needsPick) { setLoading(false); return undefined; }
    let active = true;
    setRefreshing(true);
    const filters = { category, subject };
    (isStudent ? PerformanceApi.mine(filters) : PerformanceApi.forStudent(studentId, filters))
      .then((result) => {
        if (!active) return;
        setPerformance(result.performance);
        setStudent(result.student || null);
        setError('');
      })
      .catch((loadError) => { if (active) setError(loadError.message); })
      .finally(() => { if (active) { setLoading(false); setRefreshing(false); } });
    return () => { active = false; };
  }, [isStudent, studentId, needsPick, category, subject]);

  // After a click on a chart point: once the right list is on screen, bring the assessment into view.
  useEffect(() => {
    if (!pendingScroll.current || refreshing || !highlight.length) return;
    const target = document.getElementById(`result-${highlight[0]}`);
    if (!target) return;
    pendingScroll.current = false;
    target.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
  }, [highlight, performance, refreshing]);

  function showAssessments(ids) {
    pendingScroll.current = true;
    setHighlight(ids || []);
  }

  const graph = performance?.graph;
  const summary = graph?.summary;
  const facets = performance?.facets;
  const hasAnything = (facets?.total || 0) > 0;
  const results = useMemo(
    () => [...(performance?.results || [])].sort((a, b) => b.at - a.at || String(a.subject).localeCompare(b.subject)),
    [performance],
  );
  const groups = useMemo(() => {
    if (!groupBySubject) return [{ key: 'all', title: null, items: results }];
    const bySubject = new Map();
    results.forEach((result) => {
      if (!bySubject.has(result.subject)) bySubject.set(result.subject, []);
      bySubject.get(result.subject).push(result);
    });
    return [...bySubject.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, items]) => ({ key: name, title: name, items }));
  }, [results, groupBySubject]);

  const subtitle = isStudent
    ? 'Track your marks over time, by subject and by type of assessment.'
    : student ? `Progress for ${student.name}.` : 'Progress for one student at a time.';
  const scope = [category ? categoryPlural(category) : null, subject || null].filter(Boolean).join(' · ');
  const highlighted = new Set(highlight);

  return (
    <section className="dashboard-page">
      <div className="welcome-row">
        <div>
          <div className="page-kicker">ACADEMIC PROGRESS</div>
          <h1>Performance</h1>
          <p className="welcome-subtitle">{subtitle}</p>
        </div>
        {!isStudent && <Link className="text-button" to="/app/class">&larr; Back to my class</Link>}
      </div>
      {error && <div className="form-error" role="alert">{error}</div>}
      {needsPick && (
        <EmptyState icon={TrendingUp} title="Choose a student">
          Open <Link to="/app/class">My class</Link>, then use the Graph link on a student&apos;s row to see their improvement chart.
        </EmptyState>
      )}
      {loading && !needsPick && <Spinner label="Loading performance…" />}
      {!loading && performance && !hasAnything && (
        <EmptyState icon={TrendingUp} title="No marks yet">The improvement graph will appear when marks have been recorded.</EmptyState>
      )}
      {!loading && hasAnything && (
        <div className={refreshing ? 'perf-stale' : undefined} aria-busy={refreshing}>
          <ul className="perf-tabs" aria-label="Type of assessment">
            <li><button type="button" className="perf-tab" aria-pressed={view === 'all'} onClick={() => setFilter({ view: 'all' })}>All <small>{facets.total}</small></button></li>
            <li><button type="button" className="perf-tab" aria-pressed={groupBySubject} onClick={() => setFilter({ view: SUBJECTS_VIEW })}>By subject <small>{facets.subjects.length}</small></button></li>
            {facets.categories.map((item) => (
              <li key={item.key}>
                <button type="button" className="perf-tab" aria-pressed={view === item.key} onClick={() => setFilter({ view: item.key })}>{categoryPlural(item.key)} <small>{item.count}</small></button>
              </li>
            ))}
          </ul>
          {facets.subjects.length > 1 && (
            <ul className="perf-chips" aria-label="Subject">
              <li><button type="button" className="perf-tab perf-chip" aria-pressed={!subject} onClick={() => setFilter({ subject: '' })}>All subjects</button></li>
              {facets.subjects.map((item) => (
                <li key={item.name}>
                  <button type="button" className="perf-tab perf-chip" aria-pressed={subject === item.name} onClick={() => setFilter({ subject: item.name })}>{item.name}</button>
                </li>
              ))}
            </ul>
          )}

          {results.length === 0 ? (
            <EmptyState icon={TrendingUp} title="Nothing in this view">
              There are no {scope.toLowerCase() || 'results'} yet. <button type="button" className="text-button" onClick={() => setFilter({ view: 'all', subject: '' })}>Show everything</button>
            </EmptyState>
          ) : (
            <>
              <div className="capsule-grid">
                <CapsuleCard icon={Percent} label="Average score" value={`${summary.average}%`} hint={`${results.length} assessment${results.length === 1 ? '' : 's'}`} />
                <CapsuleCard
                  icon={TrendingUp}
                  label="Overall change"
                  value={signed(summary.overallChange)}
                  hint={summary.trend ? TREND_LABELS[summary.trend] : 'Needs two assessments'}
                  tone={summary.trend === 'declining' ? 'icon-olive' : 'icon-mint'}
                />
                <CapsuleCard icon={Award} label="Strongest subject" value={summary.best?.subject || '—'} hint={summary.best ? `${summary.best.average}% average` : undefined} />
                <CapsuleCard icon={Target} label="Needs most work" value={summary.weakest?.subject || '—'} hint={summary.weakest ? `${summary.weakest.average}% average` : 'Add a second subject to compare'} tone="icon-olive" />
              </div>

              <div className="perf-detail-head">
                <h2 className="topic-title">{scope ? `Improvement over time · ${scope}` : 'Improvement over time'}</h2>
                {subject && <button type="button" className="text-button" onClick={() => setFilter({ subject: '' })}>&larr; All subjects</button>}
              </div>
              <div className="chart-card">
                <LineChart
                  series={[toSeries(subject || 'All subjects', graph.overall)]}
                  onPointClick={(point) => showAssessments(point.ids)}
                  isActive={(point) => point.ids.some((id) => highlighted.has(id))}
                  description={`Average percentage per assessment: ${graph.overall.map((point) => `${point.label} ${point.percentage}%`).join(', ')}. Select a point to jump to its results.`}
                />
              </div>

              {!subject && graph.subjects.length > 0 && (
                <>
                  <h2 className="topic-title">By subject</h2>
                  <p className="subject-chart-hint">Select a subject, or any point on its graph, to look at it closely.</p>
                  <div className="subject-chart-grid">
                    {graph.subjects.map((item, index) => (
                      <article className="chart-card subject-chart subject-chart-button" key={item.subject} onClick={() => setFilter({ subject: item.subject })}>
                        <header>
                          <button type="button" className="text-button" onClick={(event) => { event.stopPropagation(); setFilter({ subject: item.subject }); }}><strong>{item.subject}</strong></button>
                          {item.trend && <span className={`trend-badge trend-${item.trend}`}>{TREND_LABELS[item.trend]} ({item.change > 0 ? '+' : ''}{item.change})</span>}
                        </header>
                        <LineChart
                          compact
                          height={170}
                          colorOffset={index}
                          series={[toSeries(item.subject, item.points)]}
                          onPointClick={(point) => { setFilter({ subject: item.subject }); showAssessments(point.ids); }}
                          isActive={(point) => point.ids.some((id) => highlighted.has(id))}
                          description={`${item.subject}: ${item.points.map((point) => `${point.label} ${point.percentage}%`).join(', ')}.`}
                        />
                        <small>Average {item.average}% · latest {item.latest}%</small>
                      </article>
                    ))}
                  </div>
                </>
              )}

              <h2 className="topic-title">{groupBySubject ? 'Assessments by subject' : scope ? `Assessments · ${scope}` : 'All assessments'}</h2>
              <div aria-label="Assessment results">
                {groups.map((group) => (
                  <div key={group.key}>
                    {group.title && <h3 className="perf-group-title">{group.title}</h3>}
                    <div className="file-card-list">
                      {group.items.map((result) => <ResultCard key={result.examId} result={result} highlighted={highlighted.has(result.examId)} />)}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
