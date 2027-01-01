'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { callStore, type CallRecord, type CallStatus } from './call-store';
import type { CallAssessment, ScreeningAnswers, TranscriptLine } from './screening';

const POLL_MS = 3000;

/** Call history, re-read whenever the store changes. */
export function useCalls(): CallRecord[] {
  const [calls, setCalls] = useState<CallRecord[]>([]);
  useEffect(() => {
    const sync = () => setCalls(callStore.list());
    sync();
    return callStore.subscribe(sync);
  }, []);
  return calls;
}

export function isLive(status: CallStatus): boolean {
  return status === 'connecting' || status === 'ringing' || status === 'connected';
}

interface LiveStatus {
  status: CallStatus;
  duration: number;
  screening?: ScreeningAnswers | null;
  transcript?: TranscriptLine[] | null;
  assessment?: CallAssessment | null;
}

/**
 * Keeps in-flight calls up to date from LiveKit.
 *
 * Mounted once by the shell rather than by the Results view, so answers are
 * still captured while the recruiter is looking at another page. The room is
 * deleted seconds after a call ends and its metadata goes with it.
 */
export function useCallPolling(calls: CallRecord[]) {
  const roomsKey = useMemo(
    () =>
      calls
        .filter((c) => c.roomName && c.status !== 'completed' && c.status !== 'failed')
        .map((c) => c.roomName!)
        .join(','),
    [calls]
  );

  const poll = useCallback(async (rooms: string) => {
    if (!rooms) return;
    try {
      const res = await fetch(`/api/status?rooms=${encodeURIComponent(rooms)}`);
      if (!res.ok) return;
      const { statuses } = (await res.json()) as { statuses: Record<string, LiveStatus> };

      for (const call of callStore.list()) {
        const live = call.roomName ? statuses[call.roomName] : undefined;
        if (!live) continue;

        const updates: Partial<CallRecord> = {};

        if (live.screening && !call.answers) updates.answers = live.screening;
        // The transcript grows during the call, so take the longest seen.
        if (live.transcript && live.transcript.length > (call.transcript?.length ?? 0)) {
          updates.transcript = live.transcript;
        }
        // The report lands a few seconds after the answers do.
        if (live.assessment && !call.assessment) updates.assessment = live.assessment;

        if (live.status === 'completed' && call.status === 'connecting') {
          updates.status = 'failed';
          updates.error = 'Ended before connecting. Check the agent worker is running.';
        } else if (live.status !== call.status) {
          updates.status = live.status;
        }
        if (live.duration && live.duration !== call.duration) updates.duration = live.duration;

        if (Object.keys(updates).length) callStore.update(call.id, updates);
      }
    } catch {
      // Next tick catches up.
    }
  }, []);

  useEffect(() => {
    if (!roomsKey) return;
    poll(roomsKey);
    const t = setInterval(() => poll(roomsKey), POLL_MS);
    return () => clearInterval(t);
  }, [roomsKey, poll]);
}

export interface Health {
  livekitReady: boolean;
  telephonyReady: boolean;
  missingRequired: string[];
  missingTelephony: string[];
  livekitHost: string | null;
  outboundNumber: string | null;
  authRequired?: boolean;
}

export type HealthState =
  | { state: 'loading' }
  | { state: 'error' }
  | { state: 'ready'; health: Health };

/** What this deployment can do right now, fetched once per page load. */
export function useHealth(): HealthState {
  const [value, setValue] = useState<HealthState>({ state: 'loading' });
  useEffect(() => {
    let cancelled = false;
    fetch('/api/health')
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      })
      .then((health: Health) => {
        if (!cancelled) setValue({ state: 'ready', health });
      })
      .catch(() => {
        if (!cancelled) setValue({ state: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return value;
}

export function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}
