import type { CallStatus } from './call-store';
import type { CandidateScore } from './screening';
import type { Tone } from '@/components/ui';

/** One place that decides what a status or verdict is called and coloured. */

export const STATUS_LABEL: Record<CallStatus, string> = {
  pending: 'Queued',
  connecting: 'Connecting',
  ringing: 'Ringing',
  connected: 'On call',
  completed: 'Completed',
  failed: 'Failed',
};

export const STATUS_TONE: Record<CallStatus, Tone> = {
  pending: 'neutral',
  connecting: 'accent',
  ringing: 'accent',
  connected: 'accent',
  completed: 'neutral',
  failed: 'bad',
};

export type Verdict = CandidateScore['verdict'];

export const VERDICT_TONE: Record<Verdict, Tone> = {
  strong: 'good',
  possible: 'watch',
  weak: 'bad',
  declined: 'neutral',
  'no-data': 'neutral',
};

export const VERDICT_ORDER: Verdict[] = ['strong', 'possible', 'weak', 'declined', 'no-data'];

export function pct(part: number, whole: number): string {
  if (!whole) return '—';
  return `${Math.round((part / whole) * 100)}%`;
}
