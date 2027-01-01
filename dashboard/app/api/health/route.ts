import { NextResponse } from 'next/server';
import { configStatus } from '@/lib/server-utils';
import { authConfigured, authRequired } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * What this deployment can actually do right now.
 *
 * The dashboard calls this on load so it can show a precise setup banner
 * instead of letting the first call fail with a generic error. Only variable
 * *names* are returned — never any values.
 */
export async function GET() {
  const status = configStatus();

  // A value with no scheme ("my-project.livekit.cloud") makes new URL throw,
  // and this is the route meant to explain a bad configuration.
  let livekitHost: string | null = null;
  try {
    if (process.env.LIVEKIT_URL) livekitHost = new URL(process.env.LIVEKIT_URL).host;
  } catch {
    livekitHost = null;
  }

  return NextResponse.json({
    ...status,
    // Non-secret hints the setup panel can display.
    livekitHost,
    outboundNumber: process.env.VOBIZ_OUTBOUND_NUMBER || null,
    transferNumber: process.env.DEFAULT_TRANSFER_NUMBER || null,
    // Whether this deployment is gated. Reaching this route at all means the
    // caller is already past the gate, so it leaks nothing.
    authRequired: authRequired(),
    authConfigured: authConfigured(),
  });
}
