'use client';

import { useCallback, useSyncExternalStore } from 'react';
import {
  CirclePlay,
  Workflow,
  LayoutDashboard,
  ListChecks,
  LogOut,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import CampaignSetup from '@/components/CampaignSetup';
import CandidatesPanel from '@/components/CandidatesPanel';
import OverviewView from '@/components/views/OverviewView';
import ResultsView from '@/components/views/ResultsView';
import CandidateView from '@/components/views/CandidateView';
import GuideView from '@/components/views/GuideView';
import SystemView from '@/components/views/SystemView';
import { Badge, Button } from '@/components/ui';
import { callStore, criteriaStore } from '@/lib/call-store';
import { hrefFor, navigate, useRoute, type View } from '@/lib/route';
import { DEFAULT_CRITERIA, type CampaignCriteria } from '@/lib/screening';
import { isLive, useCallPolling, useCalls, useHealth } from '@/lib/use-calls';

const NAV: Array<{ view: View; label: string; icon: React.ReactNode }> = [
  { view: 'overview', label: 'Overview', icon: <LayoutDashboard size={16} /> },
  { view: 'campaign', label: 'Campaign', icon: <SlidersHorizontal size={16} /> },
  { view: 'candidates', label: 'Candidates', icon: <Users size={16} /> },
  { view: 'results', label: 'Results', icon: <ListChecks size={16} /> },
  { view: 'system', label: 'System', icon: <Workflow size={16} /> },
  { view: 'guide', label: 'How it works', icon: <CirclePlay size={16} /> },
];

const TITLES: Record<View, string> = {
  overview: 'Overview',
  campaign: 'Campaign',
  candidates: 'Candidates',
  results: 'Results',
  system: 'System',
  guide: 'How it works',
  candidate: 'Candidate',
};

export default function Dashboard() {
  const route = useRoute();
  const calls = useCalls();
  const health = useHealth();
  useCallPolling(calls);

  // Saved criteria live in localStorage, which only exists on the client.
  // useSyncExternalStore hands React a server snapshot (the defaults) and a
  // client one, so hydration matches without a setState-in-effect round trip.
  const criteria = useSyncExternalStore(
    criteriaStore.subscribe,
    useCallback(() => criteriaStore.getSnapshot(DEFAULT_CRITERIA), []),
    useCallback(() => criteriaStore.getServerSnapshot(DEFAULT_CRITERIA), [])
  );
  const updateCriteria = (c: CampaignCriteria) => criteriaStore.save(c);

  const gated = health.state === 'ready' && Boolean(health.health.authRequired);
  const hasSample = calls.some((c) => c.sample);
  const liveCount = calls.filter((c) => isLive(c.status)).length;
  // The candidate page belongs to Results in the navigation.
  const activeNav: View = route.view === 'candidate' ? 'results' : route.view;

  const signOut = async () => {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    window.location.href = '/login';
  };

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[232px_minmax(0,1fr)]">
      {/* Sidebar on desktop; a single scrolling row on narrow screens. */}
      <aside className="bg-panel border-b lg:border-b-0 lg:border-r border-line lg:sticky lg:top-0 lg:h-screen flex lg:flex-col">
        <a href={hrefFor('overview')} className="flex items-center gap-2.5 px-4 lg:px-5 h-14 shrink-0">
          <span className="w-7 h-7 rounded-md bg-accent-fill text-white text-sm font-semibold flex items-center justify-center">
            C
          </span>
          <span className="text-sm font-semibold text-ink hidden sm:block">ConverseIQ</span>
        </a>

        <nav
          aria-label="Main"
          className="flex lg:flex-col gap-1 px-2 lg:px-3 lg:py-2 items-center lg:items-stretch overflow-x-auto flex-1"
        >
          {NAV.map((item) => {
            const active = activeNav === item.view;
            return (
              <a
                key={item.view}
                href={hrefFor(item.view)}
                aria-current={active ? 'page' : undefined}
                className={`flex items-center gap-2.5 h-9 px-3 rounded-md text-sm whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-raised text-ink font-medium'
                    : 'text-ink-2 hover:text-ink hover:bg-raised/60'
                }`}
              >
                <span className={active ? 'text-accent' : 'text-muted'}>{item.icon}</span>
                {item.label}
                {item.view === 'results' && liveCount > 0 && (
                  <span className="ml-auto text-xs text-accent nums">{liveCount} live</span>
                )}
              </a>
            );
          })}
        </nav>

        <div className="hidden lg:flex flex-col gap-1 px-3 py-3 border-t border-line">
          <a
            href="https://github.com/Virat1315/converseiq"
            target="_blank"
            rel="noopener noreferrer"
            className="h-9 px-3 rounded-md text-sm text-ink-2 hover:text-ink hover:bg-raised/60 flex items-center transition-colors"
          >
            Source on GitHub
          </a>
          {gated && (
            <button
              onClick={signOut}
              className="h-9 px-3 rounded-md text-sm text-ink-2 hover:text-ink hover:bg-raised/60 flex items-center gap-2.5 transition-colors"
            >
              <LogOut size={16} className="text-muted" />
              Sign out
            </button>
          )}
        </div>
      </aside>

      <div className="min-w-0 overflow-x-clip">
        <header className="h-14 px-4 sm:px-8 border-b border-line flex items-center gap-3 sticky top-0 bg-canvas/95 backdrop-blur z-10">
          <h1 className="text-base font-semibold text-ink whitespace-nowrap">{TITLES[route.view]}</h1>
          <span className="text-sm text-muted truncate hidden lg:block">
            {criteria.role} at {criteria.company}
          </span>

          <div className="ml-auto flex items-center gap-2 shrink-0">
            {hasSample && (
              <>
                <Badge tone="watch">Sample data</Badge>
                <Button variant="ghost" onClick={() => callStore.clearSample()}>
                  Clear sample
                </Button>
              </>
            )}
            {health.state === 'ready' && (
              // The Overview notice says the same thing on a phone.
              <span className="hidden sm:inline-flex">
                {health.health.telephonyReady ? (
                  <Badge tone="good">Calling ready</Badge>
                ) : (
                  <Badge tone="neutral">Calling not set up</Badge>
                )}
              </span>
            )}
            {gated && (
              <Button variant="ghost" onClick={signOut} className="lg:hidden" aria-label="Sign out">
                <LogOut size={16} />
              </Button>
            )}
          </div>
        </header>

        <main className="px-4 sm:px-8 py-6 max-w-[1280px]">
          {route.view === 'overview' && (
            <OverviewView calls={calls} criteria={criteria} health={health} />
          )}

          {/* These two stay mounted, so leaving the page never drops a call
              list that is being built or a batch that is being dialled. */}
          <div className={route.view === 'campaign' ? '' : 'hidden'}>
            <CampaignSetup criteria={criteria} onChange={updateCriteria} />
          </div>
          <div className={route.view === 'candidates' ? '' : 'hidden'}>
            <CandidatesPanel
              criteria={criteria}
              health={health}
              onDispatched={() => navigate('results')}
            />
          </div>

          {route.view === 'results' && <ResultsView calls={calls} criteria={criteria} />}
          {route.view === 'candidate' && (
            <CandidateView calls={calls} criteria={criteria} id={route.id!} />
          )}
          {route.view === 'system' && <SystemView calls={calls} criteria={criteria} health={health} />}
          {route.view === 'guide' && <GuideView />}
        </main>
      </div>
    </div>
  );
}
