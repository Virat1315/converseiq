'use client';

import { VOICES } from './agent-options';
import { callStore, type CallRecord } from './call-store';
import { buildAgentInstructions, type CampaignCriteria } from './screening';

/**
 * Place one screening call and record it.
 *
 * Shared by the Candidates panel and the "Call again" button in Results, so a
 * redial is identical to a first attempt — same script, same campaign, same
 * history shape.
 */
export interface DispatchArgs {
  name: string;
  phone: string;
  criteria: CampaignCriteria;
  voiceId: string;
  modelProvider: string;
}

export interface DispatchOutcome {
  record: CallRecord;
  ok: boolean;
  error?: string;
  /** True when the failure will repeat for every candidate — stop the batch. */
  fatal?: boolean;
}

export async function dispatchScreeningCall(args: DispatchArgs): Promise<DispatchOutcome> {
  const { name, phone, criteria, voiceId, modelProvider } = args;

  // Imported rows with no name column fall back to the phone number. Pass
  // undefined rather than let the agent read a phone number out loud.
  const spokenName = name === phone ? undefined : name;
  const screeningInstructions = buildAgentInstructions(criteria, spokenName);

  // Which vendor owns this voice. The agent used to be handed `modelProvider`
  // here, which names the LLM, not the voice — so a Gemini call always fell
  // through to OpenAI TTS. VOICES already records the real owner; send that.
  const ttsProvider = VOICES.find((v) => v.id === voiceId)?.provider;

  const record = callStore.add({
    name,
    phone,
    prompt: screeningInstructions,
    status: 'pending',
    voiceId,
    modelProvider,
  });

  try {
    const res = await fetch('/api/dispatch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        to: phone,
        callId: record.id,
        candidateName: spokenName,
        screeningInstructions,
        language: criteria.language,
        voiceId,
        modelProvider,
        ttsProvider,
      }),
    });
    // A gateway timeout answers with HTML, not JSON.
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Dispatch failed (${res.status})`);

    callStore.update(record.id, {
      status: 'connecting',
      roomName: data.roomName,
      dispatchId: data.dispatchId,
    });

    return { record, ok: true };
  } catch (e) {
    const error = e instanceof Error ? e.message : 'Dispatch failed';
    callStore.update(record.id, { status: 'failed', error });
    // A misconfigured deployment fails identically for everyone left in the
    // queue — no point generating forty copies of the same message.
    // A missing variable or a closed calling window will fail identically for
    // every remaining candidate. A suppressed number will not.
    const fatal =
      error.includes('Missing environment variable') ||
      error.includes('Calls are only placed between') ||
      error.includes('Calling is not permitted on') ||
      // No agent worker, or no session: also the same for everyone.
      error.includes('Could not put the') ||
      error.includes('Not signed in');

    return { record, ok: false, error, fatal };
  }
}
