'use client';

import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Download, Search } from 'lucide-react';
import { Badge, Button, ButtonLink, Card, EmptyState, Notice, inputClass } from '@/components/ui';
import { callStore, downloadCsv, toCsv, type CallRecord } from '@/lib/call-store';
import { formatPhone } from '@/lib/phone';
import { STATUS_LABEL, STATUS_TONE, VERDICT_ORDER, VERDICT_TONE, type Verdict } from '@/lib/present';
import { hrefFor } from '@/lib/route';
import { loadSampleCampaign } from '@/lib/sample-data';
import {
  QUESTIONS,
  VERDICT_LABEL,
  rankCandidates,
  type CampaignCriteria,
  type QuestionId,
  type ScreeningAnswers,
} from '@/lib/screening';
import { formatDuration, isLive } from '@/lib/use-calls';

type SortKey = 'rank' | 'name' | 'called';
type Filter = 'all' | Verdict;

/** Column header, with the unit in the header rather than in every cell. */
const COLUMN: Record<QuestionId, string> = {
  experience: 'Experience (yrs)',
  skills: 'Skills matched',
  salary: 'Expected pay (LPA)',
  relocation: 'Will relocate',
  notice: 'Notice (days)',
};

const MISSING = '—';

function answerCell(id: QuestionId, a: ScreeningAnswers | null | undefined): string {
  if (!a) return MISSING;
  if (id === 'experience') return a.yearsExperience == null ? MISSING : String(a.yearsExperience);
  if (id === 'salary') return a.expectedSalaryLpa == null ? MISSING : String(a.expectedSalaryLpa);
  if (id === 'notice') return a.noticePeriodDays == null ? MISSING : String(a.noticePeriodDays);
  if (id === 'relocation') {
    if (a.openToRelocation === null || a.openToRelocation === undefined) return MISSING;
    return a.openToRelocation ? 'Yes' : 'No';
  }
  return MISSING;
}

export default function ResultsView({
  calls,
  criteria,
}: {
  calls: CallRecord[];
  criteria: CampaignCriteria;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: 'rank', asc: true });
  const [error, setError] = useState('');

  const ranked = useMemo(() => rankCandidates(calls, criteria), [calls, criteria]);
  // Canonical question order, so columns and the export always agree.
  const columns = QUESTIONS.filter((q) => criteria.questions.includes(q.id)).map((q) => q.id);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: ranked.length };
    for (const v of VERDICT_ORDER) c[v] = ranked.filter((r) => r.score.verdict === v).length;
    return c;
  }, [ranked]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    const visible = ranked.filter((r) => {
      if (filter !== 'all' && r.score.verdict !== filter) return false;
      if (!q) return true;
      if ((r.name ?? '').toLowerCase().includes(q)) return true;
      return digits.length > 0 && r.phone.replace(/\D/g, '').includes(digits);
    });
    const dir = sort.asc ? 1 : -1;
    return [...visible].sort((a, b) => {
      if (sort.key === 'name') return dir * (a.name ?? a.phone).localeCompare(b.name ?? b.phone);
      if (sort.key === 'called') return dir * a.timestamp.localeCompare(b.timestamp);
      return dir * (a.rank - b.rank);
    });
  }, [ranked, query, filter, sort]);

  const exportCsv = () => {
    const header = [
      'rank',
      'name',
      'phone',
      'score',
      'verdict',
      'status',
      ...columns.map((id) => QUESTIONS.find((q) => q.id === id)!.label),
      'skills_matched',
      'skills_missing',
      'ai_summary',
      'sentiment',
      'key_points',
      'concerns',
      'notes',
      'duration_seconds',
      'called_at',
      'sample_data',
    ];
    const body = ranked.map((r) => {
      const skills = r.score.dimensions.find((d) => d.id === 'skills')?.skills;
      return [
        // Unscreened candidates sort last but aren't ranked, matching the table.
        r.answers ? r.rank : '',
        r.name ?? '',
        r.phone,
        r.score.total,
        VERDICT_LABEL[r.score.verdict],
        r.status,
        ...columns.map((id) => {
          if (id === 'skills') return (r.answers?.topSkills ?? []).join('; ');
          const cell = answerCell(id, r.answers);
          return cell === MISSING ? '' : cell;
        }),
        skills?.matched.join('; ') ?? '',
        skills?.missing.join('; ') ?? '',
        r.assessment?.summary ?? '',
        r.assessment?.sentiment ?? '',
        (r.assessment?.keyPoints ?? []).join('; '),
        (r.assessment?.concerns ?? []).join('; '),
        r.answers?.notes ?? '',
        r.duration ?? '',
        r.timestamp,
        r.sample ? 'yes' : '',
      ];
    });
    const slug = criteria.role.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'campaign';
    downloadCsv(`converseiq-${slug}-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(header, body));
  };

  const hangup = async (call: CallRecord) => {
    if (!call.roomName) return;
    setError('');
    try {
      const res = await fetch('/api/hangup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomName: call.roomName }),
      });
      if (!res.ok) throw new Error();
      callStore.update(call.id, { status: 'completed' });
    } catch {
      setError(`Could not end the call with ${call.name || formatPhone(call.phone)}. Try again.`);
    }
  };

  if (calls.length === 0) {
    return (
      <EmptyState
        title="No results yet"
        hint="Results appear here as calls finish. Load a sample campaign to see how they look."
      >
        <ButtonLink href={hrefFor('candidates')} variant="primary">
          Add candidates
        </ButtonLink>
        <Button variant="secondary" onClick={() => loadSampleCampaign(criteria)}>
          Load sample campaign
        </Button>
      </EmptyState>
    );
  }

  const header = (key: SortKey, label: string, align = '') => {
    const active = sort.key === key;
    return (
      <th
        className={`font-medium px-3 h-9 ${align}`}
        aria-sort={active ? (sort.asc ? 'ascending' : 'descending') : 'none'}
      >
        <button
          onClick={() => setSort({ key, asc: active ? !sort.asc : true })}
          className={`inline-flex items-center gap-1 hover:text-ink ${active ? 'text-ink' : ''}`}
        >
          {label}
          {active && (sort.asc ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
        </button>
      </th>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name or phone"
            aria-label="Search name or phone"
            className={`${inputClass} pl-9`}
          />
        </div>

        <label className="flex items-center gap-2 text-sm text-ink-2">
          Verdict
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value as Filter)}
            className={`${inputClass} w-auto pr-8`}
          >
            <option value="all">All ({counts.all})</option>
            {VERDICT_ORDER.map((v) => (
              <option key={v} value={v}>
                {VERDICT_LABEL[v]} ({counts[v]})
              </option>
            ))}
          </select>
        </label>

        <div className="ml-auto flex items-center gap-2">
          <Button variant="secondary" onClick={exportCsv}>
            <Download size={15} /> Export CSV
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              if (confirm('Delete every result stored in this browser? This cannot be undone.')) {
                callStore.clear();
              }
            }}
          >
            Delete all results
          </Button>
        </div>
      </div>

      {error && <Notice tone="error">{error}</Notice>}

      <Card className="overflow-hidden">
        {/* The table scrolls inside its own box, never the page. */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted">
                {header('rank', 'Rank', 'pl-5 w-16')}
                {header('name', 'Candidate')}
                <th className="font-medium px-3 h-9">Verdict</th>
                <th className="font-medium px-3 h-9 text-right whitespace-nowrap">Score / 100</th>
                {columns.map((id) => (
                  <th
                    key={id}
                    className={`font-medium px-3 h-9 whitespace-nowrap ${id === 'relocation' ? '' : 'text-right'}`}
                  >
                    {COLUMN[id]}
                  </th>
                ))}
                <th className="font-medium px-3 h-9">Call</th>
                {header('called', 'Called', 'pr-5 whitespace-nowrap')}
              </tr>
            </thead>
            <tbody className="divide-y divide-line border-t border-line">
              {rows.map((r) => {
                const live = isLive(r.status);
                const skills = r.score.dimensions.find((d) => d.id === 'skills')?.skills;
                return (
                  <tr key={r.id} className="hover:bg-raised/50">
                    <td className="pl-5 px-3 h-12 text-muted nums">{r.answers ? r.rank : MISSING}</td>
                    <td className="px-3 h-12 min-w-44">
                      <a href={hrefFor('candidate', r.id)} className="text-ink font-medium hover:text-accent">
                        {r.name || formatPhone(r.phone)}
                      </a>
                      <p className="text-xs text-muted nums">{formatPhone(r.phone)}</p>
                    </td>
                    <td className="px-3 h-12">
                      {r.answers ? (
                        <Badge tone={VERDICT_TONE[r.score.verdict]}>{VERDICT_LABEL[r.score.verdict]}</Badge>
                      ) : (
                        <span className="text-muted">{MISSING}</span>
                      )}
                    </td>
                    <td className="px-3 h-12 text-right font-semibold text-ink nums">
                      {r.answers ? r.score.total : <span className="font-normal text-muted">{MISSING}</span>}
                    </td>
                    {columns.map((id) => (
                      <td
                        key={id}
                        className={`px-3 h-12 text-ink-2 nums whitespace-nowrap ${id === 'relocation' ? '' : 'text-right'}`}
                      >
                        {id === 'skills'
                          ? skills && criteria.desiredSkills.length > 0
                            ? `${skills.matched.length} of ${criteria.desiredSkills.length}`
                            : MISSING
                          : answerCell(id, r.answers)}
                      </td>
                    ))}
                    <td className="px-3 h-12 whitespace-nowrap">
                      {live && r.roomName ? (
                        <span className="inline-flex items-center gap-2">
                          <Badge tone={STATUS_TONE[r.status]} pulse>
                            {STATUS_LABEL[r.status]}
                          </Badge>
                          <Button variant="danger" onClick={() => hangup(r)} className="h-7 px-2">
                            End call
                          </Button>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-2">
                          <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
                          {r.duration ? <span className="text-muted nums">{formatDuration(r.duration)}</span> : null}
                        </span>
                      )}
                    </td>
                    <td className="px-3 pr-5 h-12 text-muted nums whitespace-nowrap">
                      {new Date(r.timestamp).toLocaleString(undefined, {
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {rows.length === 0 && (
          <p className="px-5 py-10 text-sm text-muted text-center border-t border-line">
            No candidates match this search and filter.
          </p>
        )}
      </Card>

      <p className="text-xs text-muted">
        Showing {rows.length} of {ranked.length}. Scored against {criteria.role}: {criteria.minYearsExperience}+ yrs,
        up to {criteria.maxBudgetLpa} LPA, notice within {criteria.maxNoticeDays} days
        {criteria.relocationRequired ? ', must relocate' : ''}.
      </p>
    </div>
  );
}
