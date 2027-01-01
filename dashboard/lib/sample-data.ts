'use client';

import { callStore, type CallRecord } from './call-store';
import {
  QUESTIONS,
  type CallAssessment,
  type CampaignCriteria,
  type ScreeningAnswers,
  type TranscriptLine,
} from './screening';

/**
 * A made-up campaign, so the console can be explored without a phone line.
 *
 * Every person here is invented. The numbers use a 555 prefix, which is not a
 * valid Indian mobile range, and sample records can never be dialled. Scores
 * are NOT stored: they are computed from these answers by the same scoring
 * code as a real call, so changing the campaign re-ranks the sample too.
 */

interface Seed {
  name: string;
  outcome: 'screened' | 'declined' | 'dropped' | 'unanswered';
  years?: number;
  skills?: string[];
  pay?: number;
  relocate?: boolean;
  notice?: number;
  background?: string;
  seconds?: number;
}

const SEEDS: Seed[] = [
  { name: 'Meera Nair', outcome: 'screened', years: 2, skills: ['product sense', 'user research', 'data analysis', 'communication', 'SQL'], pay: 5, relocate: true, notice: 15, background: 'Two product internships at consumer apps.', seconds: 96 },
  { name: 'Varun Desai', outcome: 'screened', years: 1, skills: ['SQL', 'data analysis', 'product sense', 'user research', 'communication'], pay: 6, relocate: true, notice: 20, background: 'Analyst intern who moved into product work.', seconds: 88 },
  { name: 'Kabir Sethi', outcome: 'screened', years: 1.5, skills: ['product sense', 'SQL', 'data analysis', 'roadmapping', 'communication'], pay: 6, relocate: true, notice: 30, background: 'Ran a campus product club and one startup internship.', seconds: 104 },
  { name: 'Ishita Rao', outcome: 'screened', years: 2, skills: ['product sense', 'user research', 'wireframing', 'communication', 'analytics'], pay: 6.5, relocate: true, notice: 45, background: 'Design background, now working on growth experiments.', seconds: 112 },
  { name: 'Tanvi Kulkarni', outcome: 'screened', years: 1, skills: ['user research', 'communication', 'Figma', 'product sense', 'writing'], pay: 7, relocate: true, notice: 0, background: 'UX research intern, available immediately.', seconds: 79 },
  { name: 'Sana Qureshi', outcome: 'screened', years: 3, skills: ['product sense', 'user research', 'data analysis', 'SQL', 'stakeholder management'], pay: 8, relocate: false, notice: 45, background: 'Three years in operations, looking to switch to product.', seconds: 121 },
  { name: 'Arjun Bhatia', outcome: 'screened', years: 0.5, skills: ['SQL', 'Python', 'data analysis', 'Excel', 'dashboards'], pay: 5, relocate: true, notice: 30, background: 'Data-focused, one short internship.', seconds: 83 },
  { name: 'Dev Malhotra', outcome: 'screened', years: 1, skills: ['Java', 'Spring Boot', 'backend APIs', 'testing', 'Docker'], pay: 4, relocate: true, notice: 0, background: 'Backend engineer curious about product roles.', seconds: 71 },
  { name: 'Aditi Saxena', outcome: 'screened', years: 4, skills: ['communication', 'user research', 'project management', 'sales', 'training'], pay: 10, relocate: false, notice: 90, background: 'Four years in customer success.', seconds: 118 },
  { name: 'Farah Khan', outcome: 'dropped', years: 1, skills: ['product sense', 'communication', 'SQL'], background: 'Call dropped after the second question.', seconds: 41 },
  { name: 'Nikhil Joshi', outcome: 'declined', seconds: 19 },
  { name: 'Rohan Pillai', outcome: 'unanswered' },
];

const ask = (id: string) => QUESTIONS.find((q) => q.id === id)!.ask;

function answersFor(seed: Seed): ScreeningAnswers | null {
  if (seed.outcome === 'unanswered') return null;
  if (seed.outcome === 'declined') {
    return {
      interested: false,
      yearsExperience: null,
      topSkills: null,
      expectedSalaryLpa: null,
      openToRelocation: null,
      noticePeriodDays: null,
    };
  }
  return {
    interested: true,
    yearsExperience: seed.years ?? null,
    topSkills: seed.skills ?? null,
    expectedSalaryLpa: seed.pay ?? null,
    openToRelocation: seed.relocate ?? null,
    noticePeriodDays: seed.notice ?? null,
    notes: seed.background,
  };
}

function transcriptFor(seed: Seed, criteria: CampaignCriteria): TranscriptLine[] | null {
  if (seed.outcome === 'unanswered') return null;
  const first = seed.name.split(' ')[0];
  const lines: TranscriptLine[] = [
    {
      role: 'agent',
      text: `Hi ${first}! I'm calling from ${criteria.company} about a ${criteria.role} opening. Your profile came through and I have a few quick questions. English or ${criteria.languageLabel}?`,
    },
  ];
  if (seed.outcome === 'declined') {
    lines.push(
      { role: 'candidate', text: "Thanks, but I've already accepted another offer." },
      { role: 'agent', text: 'No problem at all. Thank you for your time, and all the best!' }
    );
    return lines;
  }
  lines.push({ role: 'candidate', text: 'English is fine.' });

  const said: Record<string, string | undefined> = {
    experience: seed.years === undefined ? undefined : `About ${seed.years} ${seed.years === 1 ? 'year' : 'years'}.`,
    skills: seed.skills ? `${seed.background ?? ''} I'd say ${seed.skills.join(', ')}.`.trim() : undefined,
    salary: seed.pay === undefined ? undefined : `Around ${seed.pay} lakhs per annum.`,
    relocation: seed.relocate === undefined ? undefined : seed.relocate ? 'Yes, I can relocate.' : "I'd prefer not to relocate.",
    notice:
      seed.notice === undefined
        ? undefined
        : seed.notice === 0
          ? 'I can start right away.'
          : `${seed.notice} days.`,
  };

  for (const id of criteria.questions) {
    const reply = said[id];
    if (!reply) break;
    lines.push({ role: 'agent', text: ask(id) }, { role: 'candidate', text: reply });
  }

  if (seed.outcome === 'dropped') return lines;
  lines.push({
    role: 'agent',
    text: `Thank you so much, ${first}. Someone from our team will be in touch soon!`,
  });
  return lines;
}

function assessmentFor(seed: Seed): CallAssessment | null {
  if (seed.outcome === 'unanswered') return null;
  if (seed.outcome === 'declined') {
    return {
      summary: 'Declined at the start of the call: has accepted another offer.',
      sentiment: 'neutral',
      keyPoints: ['Polite, ended the call quickly'],
      concerns: [],
    };
  }
  if (seed.outcome === 'dropped') {
    return {
      summary: 'Answered the first two questions clearly, then the line dropped.',
      sentiment: 'neutral',
      keyPoints: [seed.background ?? 'Partial screening'],
      concerns: ['Pay, relocation and notice period were not captured'],
    };
  }
  const concerns: string[] = [];
  if (seed.relocate === false) concerns.push('Prefers not to relocate');
  if ((seed.notice ?? 0) > 30) concerns.push(`Notice period of ${seed.notice} days`);
  if ((seed.pay ?? 0) > 6) concerns.push(`Expects ${seed.pay} LPA`);
  return {
    summary: `${seed.background} Answered every question directly and stayed on topic.`,
    sentiment: concerns.length >= 2 ? 'neutral' : 'positive',
    keyPoints: [
      `${seed.years} ${seed.years === 1 ? 'year' : 'years'} of relevant experience`,
      `Strongest in ${(seed.skills ?? []).slice(0, 2).join(' and ')}`,
    ],
    concerns,
  };
}

export function buildSampleRecords(criteria: CampaignCriteria, now = Date.now()): CallRecord[] {
  return SEEDS.map((seed, i) => {
    const phone = `+9155501${String(i + 1).padStart(5, '0')}`;
    return {
      id: `sample-${i + 1}`,
      name: seed.name,
      phone,
      prompt: '',
      status: seed.outcome === 'unanswered' ? 'failed' : 'completed',
      // Spread over the last few hours, newest first.
      timestamp: new Date(now - (i * 11 + 7) * 60_000).toISOString(),
      duration: seed.seconds,
      error: seed.outcome === 'unanswered' ? 'The candidate did not pick up.' : undefined,
      answers: answersFor(seed),
      transcript: transcriptFor(seed, criteria),
      assessment: assessmentFor(seed),
      sample: true,
    } satisfies CallRecord;
  });
}

export function loadSampleCampaign(criteria: CampaignCriteria) {
  callStore.clearSample();
  callStore.addMany(buildSampleRecords(criteria));
}
