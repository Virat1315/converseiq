'use client';

import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2, PhoneOff, RotateCw } from 'lucide-react';
import { Badge, Button, ButtonLink, Card, CardHeader, EmptyState, Meter, Notice } from '@/components/ui';
import { DEFAULT_MODEL, DEFAULT_VOICE } from '@/lib/agent-options';
import { callStore, type CallRecord } from '@/lib/call-store';
import { estimateCallCost, formatMoney } from '@/lib/cost';
import { dispatchScreeningCall } from '@/lib/dispatch-call';
import { formatPhone } from '@/lib/phone';
import { STATUS_LABEL, STATUS_TONE, VERDICT_TONE } from '@/lib/present';
import { hrefFor, navigate } from '@/lib/route';
import {
  QUESTIONS,
  VERDICT_LABEL,
  rankCandidates,
  type CallAssessment,
  type CampaignCriteria,
  type TranscriptLine,
} from '@/lib/screening';
import { formatDuration, isLive } from '@/lib/use-calls';

/** One candidate, on a page of its own: score, report, transcript, actions. */
export default function CandidateView({
  calls,
  criteria,
  id,
}: {
  calls: CallRecord[];
  criteria: CampaignCriteria;
  id: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const ranked = useMemo(() => rankCandidates(calls, criteria), [calls, criteria]);
  const index = ranked.findIndex((r) => r.id === id);
  const r = ranked[index];

  if (!r) {
    return (
      <EmptyState title="This candidate is not in your results" hint="The record may have been deleted.">
        <ButtonLink href={hrefFor('results')} variant="primary">
          Back to results
        </ButtonLink>
      </EmptyState>
    );
  }

  const live = isLive(r.status);
  const prev = ranked[index - 1];
  const next = ranked[index + 1];
  const cost = estimateCallCost(r.duration ?? 0);

  /**
   * Redial. Adds a fresh record rather than overwriting this one: a second
   * attempt is a separate call, and the first outcome is often why you redial.
   */
  const callAgain = async () => {
    setError('');
    setBusy(true);
    const outcome = await dispatchScreeningCall({
      name: r.name || r.phone,
      phone: r.phone,
      criteria,
      voiceId: r.voiceId || DEFAULT_VOICE,
      modelProvider: r.modelProvider || DEFAULT_MODEL,
    });
    setBusy(false);
    if (!outcome.ok) setError(outcome.error || 'Could not place the call.');
    else navigate('candidate', outcome.record.id);
  };

  const hangup = async () => {
    if (!r.roomName) return;
    setError('');
    try {
      const res = await fetch('/api/hangup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomName: r.roomName }),
      });
      if (!res.ok) throw new Error();
      callStore.update(r.id, { status: 'completed' });
    } catch {
      setError('Could not end the call. Try again.');
    }
  };

  const remove = () => {
    if (!confirm(`Delete the result for ${r.name || formatPhone(r.phone)}? This cannot be undone.`)) return;
    callStore.remove(r.id);
    navigate('results');
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 text-sm">
        <a href={hrefFor('results')} className="text-accent hover:underline inline-flex items-center gap-1">
          <ChevronLeft size={14} /> Results
        </a>
        <div className="ml-auto flex items-center gap-1">
          <NavLink to={prev?.id} label="Previous candidate">
            <ChevronLeft size={16} />
          </NavLink>
          <span className="text-muted nums px-1">
            {index + 1} of {ranked.length}
          </span>
          <NavLink to={next?.id} label="Next candidate">
            <ChevronRight size={16} />
          </NavLink>
        </div>
      </div>

      <Card className="p-5">
        <div className="flex flex-wrap items-start gap-x-6 gap-y-4">
          <div className="min-w-0">
            <p className="text-xl font-semibold text-ink truncate">{r.name || formatPhone(r.phone)}</p>
            <p className="text-sm text-muted nums mt-0.5">{formatPhone(r.phone)}</p>
            <div className="flex flex-wrap items-center gap-2 mt-3">
              <Badge tone={STATUS_TONE[r.status]} pulse={live}>
                {STATUS_LABEL[r.status]}
              </Badge>
              {r.answers && <Badge tone={VERDICT_TONE[r.score.verdict]}>{VERDICT_LABEL[r.score.verdict]}</Badge>}
              {r.sample && <Badge tone="watch">Sample data</Badge>}
            </div>
          </div>

          {r.answers && (
            <div className="ml-auto text-right">
              <p className="text-xs text-muted">Score</p>
              <p className="text-4xl font-semibold text-ink nums leading-none mt-1">
                {r.score.total}
                <span className="text-base font-normal text-muted"> / 100</span>
              </p>
              <p className="text-xs text-muted mt-1.5 nums">Rank {r.rank} of {ranked.filter((x) => x.answers).length} screened</p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 mt-5 pt-4 border-t border-line">
          {live && r.roomName ? (
            <Button variant="secondary" onClick={hangup}>
              <PhoneOff size={15} /> End call
            </Button>
          ) : (
            <Button
              onClick={callAgain}
              disabled={busy || r.sample}
              title={r.sample ? 'Sample candidates are made up and cannot be called' : undefined}
            >
              {busy ? <Loader2 size={15} className="animate-spin" /> : <RotateCw size={15} />}
              Call again
            </Button>
          )}
          {r.sample && <span className="text-xs text-muted">Sample candidates cannot be called.</span>}
          <Button variant="danger" onClick={remove} className="ml-auto">
            Delete result
          </Button>
        </div>
      </Card>

      {error && <Notice tone="error">{error}</Notice>}
      {r.error && !r.answers && <Notice tone="warn">{r.error}</Notice>}

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-5 items-start">
        <div className="xl:col-span-3 space-y-5">
          <Card>
            <CardHeader title="Score breakdown" />
            {r.answers && r.score.dimensions.length > 0 ? (
              <div className="p-5 space-y-4">
                {r.score.dimensions.map((d) => (
                  <div key={d.id} className="space-y-1.5">
                    <div className="flex items-baseline gap-3 text-sm">
                      <span className="text-ink font-medium">{d.label}</span>
                      <span className="text-muted truncate">{d.detail}</span>
                      <span className="ml-auto text-ink nums whitespace-nowrap">
                        {d.points} <span className="text-muted">/ {d.max}</span>
                      </span>
                    </div>
                    <Meter ratio={d.ratio ?? 0} />
                    {d.skills && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {d.skills.matched.map((s) => (
                          <Chip key={`m-${s}`} kind="matched">{s}</Chip>
                        ))}
                        {d.skills.missing.map((s) => (
                          <Chip key={`x-${s}`} kind="missing">{s}</Chip>
                        ))}
                        {d.skills.extra.map((s) => (
                          <Chip key={`e-${s}`} kind="extra">{s}</Chip>
                        ))}
                      </div>
                    )}
                  </div>
                ))}

                {r.score.noSkillOverlap && (
                  <Notice tone="warn">
                    None of their skills match what the role wants, so the verdict is capped below
                    Strong match.
                  </Notice>
                )}
                {!r.score.complete && r.score.verdict !== 'declined' && (
                  <Notice tone="warn">
                    Not answered, scored zero:{' '}
                    {r.score.unanswered.map((q) => QUESTIONS.find((x) => x.id === q)!.label).join(', ')}.
                  </Notice>
                )}
                <p className="text-xs text-muted">
                  Skills: matched, <span className="line-through">wanted but not mentioned</span>, and
                  others they named.
                </p>
              </div>
            ) : (
              <p className="p-5 text-sm text-muted">
                {r.score.verdict === 'declined'
                  ? 'The candidate said they are not interested, so nothing was scored.'
                  : live
                    ? 'The call is in progress. Answers appear here when it ends.'
                    : 'No answers were captured on this call.'}
              </p>
            )}
          </Card>

          {r.assessment && <Report assessment={r.assessment} />}

          {r.answers?.notes && (
            <Card>
              <CardHeader title="Background" />
              <p className="p-5 text-sm text-ink-2 leading-relaxed">{r.answers.notes}</p>
            </Card>
          )}
        </div>

        <div className="xl:col-span-2 space-y-5">
          <Card>
            <CardHeader title="Call details" />
            <dl className="divide-y divide-line text-sm">
              <Row label="Called">{new Date(r.timestamp).toLocaleString()}</Row>
              <Row label="Duration">{r.duration ? formatDuration(r.duration) : '—'}</Row>
              <Row label="Cost (est.)">{r.duration ? formatMoney(cost.total) : '—'}</Row>
              {cost.parts.map((p) => (
                <Row key={p.label} label={p.label} quiet>
                  {formatMoney(p.amount)}
                </Row>
              ))}
              <Row label="Voice">{r.voiceId || '—'}</Row>
            </dl>
          </Card>

          <Card>
            <CardHeader title="Transcript" />
            {r.transcript && r.transcript.length > 0 ? (
              <Transcript lines={r.transcript} />
            ) : (
              <p className="p-5 text-sm text-muted">No transcript was recorded.</p>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

function NavLink({ to, label, children }: { to?: string; label: string; children: React.ReactNode }) {
  const cls = 'w-8 h-8 rounded-md inline-flex items-center justify-center';
  if (!to) {
    return (
      <span aria-hidden className={`${cls} text-line-strong`}>
        {children}
      </span>
    );
  }
  return (
    <a href={hrefFor('candidate', to)} aria-label={label} title={label} className={`${cls} text-ink-2 hover:text-ink hover:bg-raised`}>
      {children}
    </a>
  );
}

function Row({ label, quiet, children }: { label: string; quiet?: boolean; children: React.ReactNode }) {
  return (
    <div className={`flex items-center justify-between gap-4 px-5 ${quiet ? 'h-8 text-xs' : 'h-10'}`}>
      <dt className={quiet ? 'text-muted pl-3' : 'text-ink-2'}>{label}</dt>
      <dd className={`nums text-right ${quiet ? 'text-muted' : 'text-ink'}`}>{children}</dd>
    </div>
  );
}

/** Wanted and claimed, wanted and absent, claimed but not wanted. */
function Chip({ kind, children }: { kind: 'matched' | 'missing' | 'extra'; children: React.ReactNode }) {
  const kinds = {
    matched: 'bg-good/10 border-good/30 text-good',
    missing: 'bg-raised border-line-strong text-muted line-through',
    extra: 'bg-raised border-line-strong text-ink-2',
  };
  return <span className={`px-2 h-6 inline-flex items-center rounded text-xs border ${kinds[kind]}`}>{children}</span>;
}

/**
 * The written report. Labelled as generated, so nobody mistakes it for the
 * deterministic score beside it.
 */
function Report({ assessment }: { assessment: CallAssessment }) {
  const tone = assessment.sentiment === 'positive' ? 'good' : assessment.sentiment === 'negative' ? 'bad' : 'neutral';
  return (
    <Card>
      <CardHeader
        title="AI report"
        aside={<Badge tone={tone}>{assessment.sentiment.charAt(0).toUpperCase() + assessment.sentiment.slice(1)}</Badge>}
      />
      <div className="p-5 space-y-4">
        {assessment.summary && <p className="text-sm text-ink-2 leading-relaxed">{assessment.summary}</p>}

        {assessment.keyPoints?.length > 0 && (
          <div>
            <p className="text-xs font-medium text-muted mb-1.5">Key points</p>
            <ul className="space-y-1 text-sm text-ink-2 list-disc pl-5">
              {assessment.keyPoints.map((k, i) => (
                <li key={i}>{k}</li>
              ))}
            </ul>
          </div>
        )}

        {assessment.concerns?.length > 0 && (
          <div>
            <p className="text-xs font-medium text-watch mb-1.5">Worth checking</p>
            <ul className="space-y-1 text-sm text-ink-2 list-disc pl-5">
              {assessment.concerns.map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ul>
          </div>
        )}

        <p className="text-xs text-muted">Written by the model from the transcript. It does not change the score.</p>
      </div>
    </Card>
  );
}

function Transcript({ lines }: { lines: TranscriptLine[] }) {
  return (
    <div className="p-5 space-y-3 max-h-[32rem] overflow-y-auto">
      {lines.map((l, i) => (
        <div key={i} className="text-sm leading-relaxed">
          <p className={`text-xs font-medium ${l.role === 'agent' ? 'text-accent' : 'text-muted'}`}>
            {l.role === 'agent' ? 'Agent' : 'Candidate'}
          </p>
          <p className="text-ink-2">{l.text}</p>
        </div>
      ))}
    </div>
  );
}
