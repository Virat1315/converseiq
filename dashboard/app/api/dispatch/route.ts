import { NextResponse } from 'next/server';
import {
  ComplianceError,
  ConfigError,
  describeError,
  dispatchCall,
  normalizePhone,
} from '@/lib/server-utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Place a single outbound call.
 *
 * Body: { to | phoneNumber, prompt?, callId?, modelProvider?, voiceId? }
 */
export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be JSON' }, { status: 400 });
  }

  // `null` and arrays are valid JSON but not a request.
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Request body must be a JSON object' }, { status: 400 });
  }

  // These end up in the room metadata the agent reads. A non-string value
  // there crashes the agent after the phone is already ringing.
  const text = (value: unknown, max: number) =>
    typeof value === 'string' ? value.slice(0, max) : undefined;

  const raw = (body.to || body.phoneNumber) as string | undefined;
  if (!raw || typeof raw !== 'string') {
    return NextResponse.json({ error: 'Phone number is required' }, { status: 400 });
  }

  const phoneNumber = normalizePhone(raw);
  if (!phoneNumber) {
    return NextResponse.json(
      { error: `"${raw}" is not a valid phone number. Use international format, e.g. +919876543210.` },
      { status: 400 }
    );
  }

  try {
    const result = await dispatchCall({
      phoneNumber,
      prompt: text(body.prompt, 8000),
      callId: text(body.callId, 80),
      modelProvider: text(body.modelProvider, 40),
      voiceId: text(body.voiceId, 80),
      ttsProvider: text(body.ttsProvider, 40),
      candidateName: text(body.candidateName, 120),
      screeningInstructions: text(body.screeningInstructions, 8000),
      language: text(body.language, 20),
    });

    return NextResponse.json({
      success: true,
      phoneNumber: result.phoneNumber,
      roomName: result.roomName,
      dispatchId: result.sipCallId,
      participantIdentity: result.participantIdentity,
      callId: text(body.callId, 80) || result.roomName,
    });
  } catch (e) {
    if (e instanceof ConfigError) {
      // 503, not 500: the request was fine, the deployment is not configured.
      return NextResponse.json({ error: e.message, missing: e.missing }, { status: 503 });
    }
    if (e instanceof ComplianceError) {
      // 403: understood and deliberately refused, not a failure to try.
      return NextResponse.json({ error: e.message, compliance: true }, { status: 403 });
    }
    console.error('Dispatch failed:', e);
    return NextResponse.json({ error: describeError(e) }, { status: 502 });
  }
}
