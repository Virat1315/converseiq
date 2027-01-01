'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import { ChevronDown, Play, Square } from 'lucide-react';
import { Badge, Button, Card, CardHeader } from '@/components/ui';
import type { CallRecord } from '@/lib/call-store';
import { VERDICT_TONE } from '@/lib/present';
import { hrefFor, type View } from '@/lib/route';
import { buildSampleRecords } from '@/lib/sample-data';
import { QUESTIONS, VERDICT_LABEL, scoreCandidate, type CampaignCriteria } from '@/lib/screening';
import { formatDuration, isLive, type HealthState } from '@/lib/use-calls';

/**
 * The whole pipeline as one diagram, in the order a call travels through it.
 *
 * Every stage can be clicked for what it does, and "Play sample call" walks
 * one made-up call through the stages. The sample call is never dialled: its
 * answers and transcript come from the sample campaign and its score from the
 * real scoring code.
 */

type StageId =
  | 'campaign'
  | 'list'
  | 'dispatch'
  | 'room'
  | 'line'
  | 'phone'
  | 'listen'
  | 'think'
  | 'speak'
  | 'record'
  | 'status'
  | 'score'
  | 'results';

interface Stage {
  id: StageId;
  title: string;
  sub: string;
  /** What happens here, in one or two sentences. */
  does: string;
  /** What it hands to the next stage. */
  passes: string;
  link?: { view: View; label: string };
}

interface Group {
  where: string;
  stages: Stage[];
}

const GROUPS: Group[] = [
  {
    where: 'Your browser',
    stages: [
      {
        id: 'campaign',
        title: 'Campaign',
        sub: 'Role, questions, thresholds',
        does: 'You choose the role, up to five questions and what counts as a good answer. The console turns that into the script the agent must follow.',
        passes: 'The script, attached to every call.',
        link: { view: 'campaign', label: 'Open Campaign' },
      },
      {
        id: 'list',
        title: 'Call list',
        sub: 'Numbers checked and queued',
        does: 'Numbers come from a spreadsheet or are typed in. Each is checked and put in a standard form, then dialled a few at a time.',
        passes: 'One candidate at a time: name, number, script.',
        link: { view: 'candidates', label: 'Open Candidates' },
      },
    ],
  },
  {
    where: 'This site',
    stages: [
      {
        id: 'dispatch',
        title: 'Dispatch',
        sub: 'Sign-in, do-not-call, hours',
        does: 'The server checks you are signed in, the number is not on the do-not-call list and it is inside calling hours. Then it asks LiveKit to open a call room and dial.',
        passes: 'A new call room holding the script, and a request to dial.',
      },
    ],
  },
  {
    where: 'LiveKit',
    stages: [
      {
        id: 'room',
        title: 'Call room',
        sub: 'Holds the call and the script',
        does: 'One private room per call. The phone line and the voice agent both join it, and the room carries the script and later the answers.',
        passes: 'Audio both ways between the phone and the agent.',
      },
      {
        id: 'line',
        title: 'Phone line',
        sub: 'Vobiz SIP trunk',
        does: 'LiveKit hands the call to the phone provider, which dials the number from your outbound caller ID.',
        passes: 'A ringing phone. If this stage fails, the phone never rings.',
      },
    ],
  },
  {
    where: 'Phone network',
    stages: [
      {
        id: 'phone',
        title: 'Candidate',
        sub: 'Picks up, or does not',
        does: 'The candidate answers. If nobody picks up, the call is marked as not answered and nothing is scored.',
        passes: 'The candidate’s voice.',
      },
    ],
  },
  {
    where: 'Voice agent',
    stages: [
      {
        id: 'listen',
        title: 'Listen',
        sub: 'Deepgram speech-to-text',
        does: 'Turns what the candidate says into text as they speak, and notices when they have finished.',
        passes: 'The candidate’s words as text.',
      },
      {
        id: 'think',
        title: 'Think',
        sub: 'Gemini, or Groq',
        does: 'A language model picks the next line. It is bound to the script: it asks only the campaign’s questions and refuses anything else.',
        passes: 'The next sentence to say.',
      },
      {
        id: 'speak',
        title: 'Speak',
        sub: 'OpenAI, Sarvam, Cartesia or Deepgram voice',
        does: 'Turns the sentence into speech in the chosen voice. Listen, Think and Speak repeat for every turn of the conversation.',
        passes: 'Audio back to the candidate.',
      },
      {
        id: 'record',
        title: 'Record answers',
        sub: 'Saved onto the call room',
        does: 'When the questions are done, the agent saves the answers and the transcript onto the call room, then writes a short report.',
        passes: 'Answers, transcript and report.',
      },
    ],
  },
  {
    where: 'This site',
    stages: [
      {
        id: 'status',
        title: 'Status check',
        sub: 'Every 3 seconds',
        does: 'While a call is live, the console asks the server how it is going: connecting, ringing, connected or finished. The answers arrive the same way.',
        passes: 'Call status, answers and transcript.',
      },
    ],
  },
  {
    where: 'Your browser',
    stages: [
      {
        id: 'score',
        title: 'Score',
        sub: 'Fixed rules, no AI',
        does: 'Each answer is scored against the campaign’s thresholds by plain arithmetic, so the same answers always give the same score out of 100.',
        passes: 'A score, a verdict and a rank.',
      },
      {
        id: 'results',
        title: 'Results',
        sub: 'Ranked shortlist',
        does: 'Candidates are listed best match first, with the breakdown, report and transcript for each. Results are kept in this browser only.',
        passes: 'A shortlist you can export.',
        link: { view: 'results', label: 'Open Results' },
      },
    ],
  },
];

const ORDER: Stage[] = GROUPS.flatMap((g) => g.stages);
const STEP_MS = 2200;

/** The made-up person the sample call is placed to. Never dialled. */
const SAMPLE_NAME = 'Virat';
const SAMPLE_PHONE = '+91 55501 00013';

function useSampleCall(criteria: CampaignCriteria) {
  return useMemo(() => {
    const base = buildSampleRecords(criteria)[0];
    const firstName = (base.name || '').split(' ')[0];
    const transcript = (base.transcript || []).map((line) => ({
      ...line,
      text: firstName ? line.text.split(firstName).join(SAMPLE_NAME) : line.text,
    }));
    const score = base.answers ? scoreCandidate(base.answers, criteria) : null;
    return { record: base, transcript, score };
  }, [criteria]);
}

export default function SystemView({
  calls,
  criteria,
  health,
}: {
  calls: CallRecord[];
  criteria: CampaignCriteria;
  health: HealthState;
}) {
  const [selected, setSelected] = useState<StageId>('campaign');
  const [playing, setPlaying] = useState(false);
  const sample = useSampleCall(criteria);

  // Step the sample call through the stages, then stop on Results.
  useEffect(() => {
    if (!playing) return;
    // Keep the stage being played in view; the diagram is taller than the screen.
    document.getElementById(`stage-${selected}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    const index = ORDER.findIndex((s) => s.id === selected);
    if (index >= ORDER.length - 1) {
      setPlaying(false);
      return;
    }
    const t = setTimeout(() => setSelected(ORDER[index + 1].id), STEP_MS);
    return () => clearTimeout(t);
  }, [playing, selected]);

  const play = () => {
    setSelected(ORDER[0].id);
    setPlaying(true);
  };

  const real = calls.filter((c) => !c.sample);
  const liveNow = real.filter((c) => isLive(c.status)).length;
  const ready = health.state === 'ready' ? health.health : null;

  const groupState = (where: string): React.ReactNode => {
    if (where === 'Your browser') return <Badge>{real.length} calls stored</Badge>;
    if (where === 'This site') {
      if (!ready) return <Badge>Checking</Badge>;
      return ready.livekitReady ? <Badge tone="good">Connected</Badge> : <Badge tone="watch">Not set up</Badge>;
    }
    if (where === 'LiveKit') {
      if (!ready) return <Badge>Checking</Badge>;
      return ready.telephonyReady ? (
        <Badge tone="good">Line configured</Badge>
      ) : (
        <Badge tone="watch">Line not set up</Badge>
      );
    }
    if (where === 'Phone network') return liveNow > 0 ? <Badge tone="accent" pulse>{liveNow} live</Badge> : <Badge>No live calls</Badge>;
    return <Badge>Not monitored here</Badge>;
  };

  const stage = ORDER.find((s) => s.id === selected)!;
  const stepNumber = ORDER.indexOf(stage) + 1;
  const reached = (id: StageId) => playing && ORDER.findIndex((s) => s.id === id) < stepNumber - 1;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        {playing ? (
          <Button variant="secondary" onClick={() => setPlaying(false)}>
            <Square size={14} /> Stop
          </Button>
        ) : (
          <Button onClick={play}>
            <Play size={14} /> Play sample call
          </Button>
        )}
        <p className="text-sm text-muted">
          Sample call to {SAMPLE_NAME}, {SAMPLE_PHONE}. Nothing is dialled.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5 items-start">
        <div className="lg:col-span-3 space-y-1.5">
        {GROUPS.map((group, gi) => (
          <Fragment key={gi}>
            {gi > 0 && (
              <div className="flex justify-center text-muted" aria-hidden>
                <ChevronDown size={16} />
              </div>
            )}
            <section className="rounded-lg border border-line bg-panel p-3">
              <div className="flex items-center justify-between gap-3 mb-3">
                <h2 className="text-xs font-medium text-muted">{group.where}</h2>
                {groupState(group.where)}
              </div>
              <ol className="flex flex-wrap items-stretch gap-2">
                {group.stages.map((s) => {
                  const n = ORDER.indexOf(s) + 1;
                  const active = s.id === selected;
                  return (
                    <li key={s.id}>
                      <button
                        id={`stage-${s.id}`}
                        type="button"
                        onClick={() => {
                          setPlaying(false);
                          setSelected(s.id);
                        }}
                        aria-pressed={active}
                        className={`w-36 h-full scroll-my-24 flex flex-col items-start text-left rounded-md border p-2.5 transition-colors ${
                          active
                            ? 'border-accent bg-accent-fill/15'
                            : reached(s.id)
                              ? 'border-good/40 bg-raised'
                              : 'border-line-strong bg-raised hover:border-muted'
                        }`}
                      >
                        <span className={`nums text-xs ${active ? 'text-accent' : 'text-muted'}`}>{n}</span>
                        <span className="block text-sm font-medium text-ink mt-0.5">{s.title}</span>
                        <span className="block text-xs text-muted mt-0.5">{s.sub}</span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </section>
          </Fragment>
        ))}
      </div>

        <div className="lg:col-span-2 space-y-5 lg:sticky lg:top-20">
        <Card>
          <CardHeader title={`${stepNumber}. ${stage.title}`} />
          <div className="p-5 space-y-4 text-sm">
            <div>
              <p className="text-xs text-muted mb-1">What happens</p>
              <p className="text-ink-2">{stage.does}</p>
            </div>
            <div>
              <p className="text-xs text-muted mb-1">Passes on</p>
              <p className="text-ink-2">{stage.passes}</p>
            </div>
            <LiveFacts id={stage.id} ready={ready} criteria={criteria} real={real} liveNow={liveNow} />
            {stage.link && (
              <a href={hrefFor(stage.link.view)} className="inline-block text-accent hover:underline">
                {stage.link.label}
              </a>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title="In the sample call" aside={<Badge tone="watch">Sample data</Badge>} />
          <div className="p-5 text-sm">
            <SampleAtStage id={stage.id} criteria={criteria} sample={sample} />
          </div>
        </Card>
      </div>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-1.5 border-b border-line last:border-0">
      <span className="text-muted">{label}</span>
      <span className="text-ink text-right nums">{children}</span>
    </div>
  );
}

/** What this deployment actually reports for a stage. Nothing is guessed. */
function LiveFacts({
  id,
  ready,
  criteria,
  real,
  liveNow,
}: {
  id: StageId;
  ready: Extract<HealthState, { state: 'ready' }>['health'] | null;
  criteria: CampaignCriteria;
  real: CallRecord[];
  liveNow: number;
}) {
  const rows: Array<[string, React.ReactNode]> = [];
  if (id === 'campaign') {
    rows.push(['Role', `${criteria.role} at ${criteria.company}`]);
    rows.push(['Questions on', `${criteria.questions.length} of ${QUESTIONS.length}`]);
  } else if (id === 'list' || id === 'results') {
    rows.push(['Calls stored in this browser', real.length]);
  } else if (id === 'dispatch' || id === 'status') {
    rows.push(['Server connected to LiveKit', ready ? (ready.livekitReady ? 'Yes' : 'No') : '—']);
    if (id === 'status') rows.push(['Calls being checked now', liveNow]);
  } else if (id === 'room') {
    rows.push(['LiveKit project', ready?.livekitHost || '—']);
  } else if (id === 'line') {
    rows.push(['Phone line configured', ready ? (ready.telephonyReady ? 'Yes' : 'No') : '—']);
    rows.push(['Outbound caller ID', ready?.outboundNumber || 'Not set']);
  } else if (id === 'phone') {
    rows.push(['Live calls', liveNow]);
  } else if (id === 'score') {
    rows.push(['Screened calls', real.filter((c) => c.answers).length]);
  }
  if (rows.length === 0) {
    return <p className="text-muted">The voice agent runs outside this site, so its state is not shown here.</p>;
  }
  return (
    <div>
      <p className="text-xs text-muted mb-1">On this deployment now</p>
      {rows.map(([label, value]) => (
        <Row key={label} label={label}>
          {value}
        </Row>
      ))}
    </div>
  );
}

function SampleAtStage({
  id,
  criteria,
  sample,
}: {
  id: StageId;
  criteria: CampaignCriteria;
  sample: ReturnType<typeof useSampleCall>;
}) {
  const { record, transcript, score } = sample;
  const answers = record.answers;
  const candidateLine = transcript.find((l) => l.role === 'candidate');
  const agentLine = transcript.find((l) => l.role === 'agent');
  const quote = (text?: string) =>
    text ? <p className="text-ink-2 border-l-2 border-line-strong pl-3">{text}</p> : <p className="text-muted">—</p>;

  switch (id) {
    case 'campaign':
      return (
        <>
          <Row label="Role">{`${criteria.role} at ${criteria.company}`}</Row>
          <Row label="Questions">
            {QUESTIONS.filter((q) => criteria.questions.includes(q.id))
              .map((q) => q.label)
              .join(', ') || '—'}
          </Row>
        </>
      );
    case 'list':
      return (
        <>
          <Row label="Candidate">{SAMPLE_NAME}</Row>
          <Row label="Number">{SAMPLE_PHONE}</Row>
        </>
      );
    case 'dispatch':
      return (
        <>
          <Row label="Signed in">Yes</Row>
          <Row label="On the do-not-call list">No</Row>
          <Row label="Inside calling hours">Yes</Row>
        </>
      );
    case 'room':
      return (
        <>
          <Row label="Room">call-915550100013-sample</Row>
          <Row label="Carries">Script for {SAMPLE_NAME}</Row>
        </>
      );
    case 'line':
      return <p className="text-ink-2">A real call would be dialled here. The sample call is not.</p>;
    case 'phone':
      return <Row label={SAMPLE_NAME}>Picks up</Row>;
    case 'listen':
      return (
        <>
          <p className="text-xs text-muted mb-2">{SAMPLE_NAME} says</p>
          {quote(candidateLine?.text)}
        </>
      );
    case 'think':
      return <p className="text-ink-2">The model reads the script and what {SAMPLE_NAME} just said, and picks the next question.</p>;
    case 'speak':
      return (
        <>
          <p className="text-xs text-muted mb-2">The agent says</p>
          {quote(agentLine?.text)}
        </>
      );
    case 'record':
      return (
        <>
          <Row label="Experience (yrs)">{answers?.yearsExperience ?? '—'}</Row>
          <Row label="Skills named">{answers?.topSkills?.join(', ') || '—'}</Row>
          <Row label="Expected pay (LPA)">{answers?.expectedSalaryLpa ?? '—'}</Row>
          <Row label="Open to relocating">
            {answers?.openToRelocation == null ? '—' : answers.openToRelocation ? 'Yes' : 'No'}
          </Row>
          <Row label="Notice period (days)">{answers?.noticePeriodDays ?? '—'}</Row>
        </>
      );
    case 'status':
      return (
        <>
          <Row label="Status">Completed</Row>
          <Row label="Talk time">{record.duration ? formatDuration(record.duration) : '—'}</Row>
          <Row label="Transcript lines">{transcript.length}</Row>
        </>
      );
    case 'score':
      return score ? (
        <>
          {score.dimensions.map((d) => (
            <Row key={d.id} label={d.label}>
              {Math.round(d.points * 10) / 10} / {d.max}
            </Row>
          ))}
          <Row label="Total">{score.total} / 100</Row>
        </>
      ) : (
        <p className="text-muted">—</p>
      );
    case 'results':
      return score ? (
        <>
          <Row label="Candidate">{SAMPLE_NAME}</Row>
          <Row label="Score / 100">{score.total}</Row>
          <Row label="Verdict">
            <Badge tone={VERDICT_TONE[score.verdict]}>{VERDICT_LABEL[score.verdict]}</Badge>
          </Row>
        </>
      ) : (
        <p className="text-muted">—</p>
      );
  }
}
