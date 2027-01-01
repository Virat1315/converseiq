'use client';

import { useMemo } from 'react';
import SetupBanner from '@/components/SetupBanner';
import { Badge, Button, ButtonLink, Card, CardHeader, EmptyState } from '@/components/ui';
import type { CallRecord } from '@/lib/call-store';
import { estimateCallCost, formatMoney } from '@/lib/cost';
import { formatPhone } from '@/lib/phone';
import { STATUS_LABEL, STATUS_TONE, VERDICT_ORDER, VERDICT_TONE, pct } from '@/lib/present';
import { hrefFor } from '@/lib/route';
import { loadSampleCampaign } from '@/lib/sample-data';
import { VERDICT_LABEL, rankCandidates, type CampaignCriteria } from '@/lib/screening';
import { isLive, type HealthState } from '@/lib/use-calls';

const SHORTLIST_SIZE = 5;

export default function OverviewView({
  calls,
  criteria,
  health,
}: {
  calls: CallRecord[];
  criteria: CampaignCriteria;
  health: HealthState;
}) {
  const ranked = useMemo(() => rankCandidates(calls, criteria), [calls, criteria]);

  const summary = useMemo(() => {
    const screened = ranked.filter((r) => r.answers);
    // Anything with airtime was answered; a call that never connected has none.
    const answered = ranked.filter((r) => (r.duration ?? 0) > 0);
    const seconds = ranked.reduce((s, r) => s + (r.duration ?? 0), 0);
    const spend = ranked.reduce((s, r) => s + estimateCallCost(r.duration ?? 0).total, 0);
    return {
      dialled: ranked.length,
      answered: answered.length,
      screened: screened.length,
      strong: screened.filter((r) => r.score.verdict === 'strong').length,
      spend: Math.round(spend * 100) / 100,
      talkMinutes: Math.round(seconds / 6) / 10,
    };
  }, [ranked]);

  const shortlist = ranked.filter((r) => r.answers && r.score.verdict !== 'declined').slice(0, SHORTLIST_SIZE);
  const live = ranked.filter((r) => isLive(r.status));
  const outcomes = VERDICT_ORDER.map((v) => ({
    verdict: v,
    count: ranked.filter((r) => r.score.verdict === v).length,
  }));

  if (calls.length === 0) {
    return (
      <div className="space-y-5">
        <SetupBanner health={health} />
        <EmptyState
          title="No calls yet"
          hint="Add candidates to start screening, or load a sample campaign to see how results look."
        >
          <ButtonLink href={hrefFor('candidates')} variant="primary">
            Add candidates
          </ButtonLink>
          <Button variant="secondary" onClick={() => loadSampleCampaign(criteria)}>
            Load sample campaign
          </Button>
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <SetupBanner health={health} />

      {/* A funnel: each step is a subset of the one before it. */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <Stat label="Dialled" value={summary.dialled} sub="calls placed" />
        <Stat label="Answered" value={summary.answered} sub={`${pct(summary.answered, summary.dialled)} of dialled`} />
        <Stat label="Screened" value={summary.screened} sub={`${pct(summary.screened, summary.dialled)} of dialled`} />
        <Stat label="Strong match" value={summary.strong} sub={`${pct(summary.strong, summary.screened)} of screened`} tone="good" />
        <Stat label="Spend (est.)" value={formatMoney(summary.spend)} sub={`${summary.talkMinutes} min of talk time`} />
      </div>

      {live.length > 0 && (
        <Card>
          <CardHeader title="Calls in progress" aside={<Badge tone="accent" pulse>{live.length} live</Badge>} />
          <ul className="divide-y divide-line">
            {live.map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-5 h-12">
                <a href={hrefFor('candidate', r.id)} className="text-sm text-ink hover:text-accent truncate">
                  {r.name || formatPhone(r.phone)}
                </a>
                <span className="ml-auto">
                  <Badge tone={STATUS_TONE[r.status]} pulse>
                    {STATUS_LABEL[r.status]}
                  </Badge>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 items-start">
        <Card className="xl:col-span-2 overflow-hidden">
          <CardHeader
            title="Shortlist"
            aside={
              <a href={hrefFor('results')} className="text-sm text-accent hover:underline">
                All results
              </a>
            }
          />
          {shortlist.length === 0 ? (
            <p className="px-5 py-8 text-sm text-muted text-center">
              Nobody has completed a screening yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted">
                    <th className="font-medium px-5 h-9 w-14">Rank</th>
                    <th className="font-medium px-3 h-9">Candidate</th>
                    <th className="font-medium px-3 h-9">Verdict</th>
                    <th className="font-medium px-5 h-9 text-right whitespace-nowrap">Score / 100</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line border-t border-line">
                  {shortlist.map((r) => (
                    <tr key={r.id} className="hover:bg-raised/50">
                      <td className="px-5 h-11 text-muted nums">{r.rank}</td>
                      <td className="px-3 h-11">
                        <a href={hrefFor('candidate', r.id)} className="text-ink hover:text-accent">
                          {r.name || formatPhone(r.phone)}
                        </a>
                      </td>
                      <td className="px-3 h-11">
                        <Badge tone={VERDICT_TONE[r.score.verdict]}>{VERDICT_LABEL[r.score.verdict]}</Badge>
                      </td>
                      <td className="px-5 h-11 text-right font-semibold text-ink nums">{r.score.total}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card className="overflow-hidden">
          <CardHeader title="Outcomes" />
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="font-medium px-5 h-9">Verdict</th>
                <th className="font-medium px-3 h-9 text-right">Calls</th>
                <th className="font-medium px-5 h-9 text-right">Share</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line border-t border-line">
              {outcomes.map((o) => (
                <tr key={o.verdict}>
                  <td className="px-5 h-11">
                    <Badge tone={VERDICT_TONE[o.verdict]}>{VERDICT_LABEL[o.verdict]}</Badge>
                  </td>
                  <td className="px-3 h-11 text-right text-ink nums">{o.count}</td>
                  <td className="px-5 h-11 text-right text-muted nums">{pct(o.count, summary.dialled)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: number | string;
  sub: string;
  tone?: 'good';
}) {
  return (
    <Card className="px-4 py-3.5">
      <p className="text-xs text-muted">{label}</p>
      <p className={`text-2xl font-semibold nums mt-1 ${tone === 'good' ? 'text-good' : 'text-ink'}`}>{value}</p>
      <p className="text-xs text-muted mt-0.5 nums">{sub}</p>
    </Card>
  );
}
