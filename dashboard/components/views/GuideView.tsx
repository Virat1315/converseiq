'use client';

import DemoHero from '@/components/DemoHero';
import DemoSteps from '@/components/DemoSteps';

/** The product tour and the written walkthrough, on a page of their own. */
export default function GuideView() {
  return (
    <div className="space-y-6">
      <DemoHero />
      <DemoSteps />
    </div>
  );
}
