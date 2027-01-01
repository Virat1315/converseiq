'use client';

import type { HealthState } from '@/lib/use-calls';
import { Notice } from '@/components/ui';

/**
 * Says exactly what is missing before anyone tries to place a call.
 *
 * Without this the first call just failed with a generic error, which is
 * indistinguishable from a broken trunk. Renders nothing once calling works
 * and nothing is worth saying.
 */
export default function SetupBanner({ health }: { health: HealthState }) {
  if (health.state === 'loading') return null;

  if (health.state === 'error') {
    return (
      <Notice tone="error">
        Could not reach the dashboard API, so calls cannot be placed. Check the server is running,
        then reload.
      </Notice>
    );
  }

  const h = health.health;

  if (h.telephonyReady) {
    return (
      <Notice tone="info">
        Connected to <span className="font-mono text-ink">{h.livekitHost}</span>
        {h.outboundNumber && (
          <>
            , calling from <span className="font-mono text-ink">{h.outboundNumber}</span>
          </>
        )}
        . The agent worker (<code className="font-mono text-ink">python agent.py start</code>) must
        be running, or nobody joins the call.
      </Notice>
    );
  }

  const missing = [...h.missingRequired, ...h.missingTelephony];

  return (
    <Notice tone="warn">
      <p className="font-medium">
        Calling is off: {missing.length} setting{missing.length === 1 ? ' is' : 's are'} missing.
      </p>
      <div className="flex flex-wrap gap-1.5 mt-2">
        {missing.map((k) => (
          <code
            key={k}
            className="px-1.5 py-0.5 rounded bg-canvas border border-watch/30 text-xs font-mono"
          >
            {k}
          </code>
        ))}
      </div>
      <p className="text-ink-2 text-xs mt-2">
        Add them to <code className="font-mono">dashboard/.env.local</code> and restart, or set
        them in your host&rsquo;s environment settings and redeploy. Everything else in the console
        works without them.
      </p>
    </Notice>
  );
}
