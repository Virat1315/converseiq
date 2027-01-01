'use client';

import { DEMO_STEPS } from '@/lib/demo-video';

/**
 * The written walkthrough that sits under the player. Separate from it so the
 * page can put the demo up top and the explanation at the bottom.
 */
export default function DemoSteps() {
  return (
    <section id="how-it-works" className="space-y-4 scroll-mt-6">
      <div className="text-center space-y-1">
        <h2 className="text-sm font-semibold text-ink">How it works</h2>
        <p className="text-xs text-muted">Four steps, from an empty campaign to a shortlist.</p>
      </div>

      <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {DEMO_STEPS.map((step, i) => (
          <li
            key={step.title}
            className="bg-panel border border-line rounded-lg p-4 space-y-2"
          >
            <span className="w-5 h-5 rounded-full bg-line text-xs text-ink-2 flex items-center justify-center tabular-nums">
              {i + 1}
            </span>
            <p className="text-sm text-ink">{step.title}</p>
            <p className="text-xs text-muted leading-relaxed">{step.body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
