import { useQueryClient } from '@tanstack/react-query';
import { Loader2, RefreshCw, RotateCw, WifiOff } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { ApiError } from '../../api/client';
import { queryKeys } from '../../api/queries';
import type { TaskScenario } from '../../api/types';
import { agentVitals } from '../../metrics';
import { runController } from '../run/runController';
import { useRunStore } from '../run/runStore';
import { describeRunProgress, hasAgentProgress } from '../run/streamReducer';
import { ChatTimeline } from './ChatTimeline';
import { Composer } from './Composer';
import { RunOutcomeNotice } from './RunOutcomeNotice';
import { isDraftConversationId, useConversationTimeline } from './useConversationTimeline';

interface ChatPanelProps {
  conversationId: string;
  onSubmitted: (submitId: string) => void;
}

function errorText(error: unknown): string | undefined {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return undefined;
}

export function ChatPanel({ conversationId, onSubmitted }: ChatPanelProps) {
  const queryClient = useQueryClient();
  const historyEnabled = !isDraftConversationId(conversationId);
  const {
    items,
    isLoading,
    isError,
    error,
    refetch,
    hasEarlier,
    isLoadingEarlier,
    loadEarlier,
    activeRun,
    activeConnection,
    activeRunId,
    lastRun,
  } = useConversationTimeline(conversationId, { historyEnabled });

  const [draft, setDraft] = useState('');
  const [scenario, setScenario] = useState<TaskScenario>('happy');
  const [echoSubmitId, setEchoSubmitId] = useState<string | null>(null);

  // Hydrate persisted run state and resume any active run for this conversation.
  useEffect(() => {
    void runController.resumeConversation(conversationId);
  }, [conversationId]);

  // `task_echo_paint`: double-rAF after the optimistic user echo is on screen.
  useEffect(() => {
    if (!echoSubmitId) return;
    agentVitals.taskEchoPaint(echoSubmitId);
    setEchoSubmitId(null);
  }, [echoSubmitId, items]);

  // `task_first_progress_paint`: double-rAF after the first agent activity is painted.
  const pendingFirst = useRunStore((state) => (activeRun ? state.pendingFirstProgress[activeRun.submitId] : undefined));
  const progressVisible = activeRun !== null && !activeRun.pending && hasAgentProgress(activeRun.items);
  useEffect(() => {
    if (!pendingFirst?.runId || !progressVisible) return;
    agentVitals.taskFirstProgressPaint(pendingFirst.submitId, { run_id: pendingFirst.runId });
    useRunStore.getState().markFirstProgressMeasured(pendingFirst.submitId);
  }, [pendingFirst, progressVisible]);

  const handleSubmit = (): void => {
    const prompt = draft.trim();
    if (!prompt || activeRun?.status === 'running') return;
    const submitId = runController.submit({ conversationId, prompt, scenario });
    setDraft('');
    setEchoSubmitId(submitId);
    onSubmitted(submitId);
    void queryClient.invalidateQueries({ queryKey: queryKeys.conversations });
  };

  const handleStop = (): void => {
    if (!activeRunId) return;
    void runController.stopRun(activeRunId);
  };

  const handleRetry = (runId: string): void => {
    const submitId = runController.retryRun(runId);
    if (submitId) {
      setEchoSubmitId(submitId);
      void queryClient.invalidateQueries({ queryKey: queryKeys.conversations });
    }
  };

  const running = activeRun?.status === 'running';
  const stalled = running && activeConnection?.status === 'stalled';
  const reconnecting = running && activeConnection?.status === 'reconnecting';
  const resynced = running && activeConnection?.status === 'open' && activeConnection.resynced;
  const openConnectionError = activeConnection?.status === 'open' ? activeConnection.error : null;
  const progressLabel = activeRun && !activeRun.pending ? describeRunProgress(activeRun.items) : 'Starting the agent…';

  let footer: ReactNode = null;
  const outcomeRun = !running && lastRun && (lastRun.status === 'failed' || lastRun.status === 'cancelled') ? lastRun : null;
  if (outcomeRun) {
    footer = <RunOutcomeNotice run={outcomeRun} onRetry={() => { handleRetry(outcomeRun.runId); }} />;
  } else if (activeRun?.status === 'running') {
    footer = (
      <div
        data-testid="run-progress"
        role="status"
        className="flex items-center gap-2.5 rounded-2xl border border-primary/25 bg-primary/5 px-4 py-2.5 text-sm"
      >
        <Loader2 size={15} className="shrink-0 animate-spin text-primary" aria-hidden="true" />
        <span className="min-w-0 truncate font-medium">{progressLabel}</span>
        <span className="ml-auto shrink-0 rounded-full bg-primary/10 px-2 py-0.5 font-mono text-[11px] font-medium text-primary">
          event #{activeRun.lastEventId}
        </span>
      </div>
    );
  }

  const liveAnnouncement = stalled
    ? 'Connection stalled. No updates received from the agent.'
    : reconnecting
      ? `Connection interrupted. Reconnecting, attempt ${activeConnection.attempt + 1}.`
      : running
        ? `Agent progress: ${progressLabel}`
        : lastRun?.status === 'failed'
          ? `Run failed. ${lastRun.error ?? ''}`
          : lastRun?.status === 'cancelled'
            ? 'Run stopped.'
            : lastRun?.status === 'success'
              ? 'Run completed.'
              : '';

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col" aria-label="Task conversation">
      <div className="sr-only" role="status" aria-live="polite" data-testid="live-announcer">
        {liveAnnouncement}
      </div>

      <ChatTimeline
        conversationId={conversationId}
        items={items}
        footer={footer}
        isLoading={isLoading}
        isError={isError}
        errorMessage={errorText(error)}
        onRetryLoad={refetch}
        hasEarlier={hasEarlier}
        isLoadingEarlier={isLoadingEarlier}
        onLoadEarlier={loadEarlier}
        onSelectSuggestion={(prompt) => {
          setDraft(prompt);
          window.requestAnimationFrame(() => {
            document.getElementById('composer-input')?.focus();
          });
        }}
      />

      <div className="min-h-0 px-3 sm:px-6">
        {stalled ? (
          <div
            role="alert"
            data-testid="stalled-banner"
            className="ev-fade-up mx-auto mt-2 flex w-full max-w-3xl flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-warning/40 bg-warning/10 px-3.5 py-2.5 text-sm"
          >
            <WifiOff size={15} className="shrink-0 text-warning-foreground" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="font-medium">No updates received from the agent.</span>{' '}
              <span className="text-muted-foreground">The stream may be stalled — reconnect or stop the run.</span>
            </span>
            <button
              type="button"
              onClick={() => {
                if (activeRunId) runController.reconnectNow(activeRunId);
              }}
              data-testid="stalled-reconnect"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-medium shadow-2xs hover:bg-muted"
            >
              <RotateCw size={12} aria-hidden="true" /> Reconnect now
            </button>
          </div>
        ) : null}

        {reconnecting ? (
          <div
            role="status"
            data-testid="reconnect-banner"
            className="ev-fade-up mx-auto mt-2 flex w-full max-w-3xl flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-primary/30 bg-primary/5 px-3.5 py-2.5 text-sm"
          >
            <Loader2 size={15} className="shrink-0 animate-spin text-primary" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="font-medium">Connection interrupted — reconnecting</span>
              <span className="text-muted-foreground">
                {' '}
                (attempt {activeConnection.attempt + 1}). The run keeps going on the server.
              </span>
            </span>
            <button
              type="button"
              onClick={() => {
                if (activeRunId) runController.reconnectNow(activeRunId);
              }}
              data-testid="reconnect-now"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-medium shadow-2xs hover:bg-muted"
            >
              <RefreshCw size={12} aria-hidden="true" /> Reconnect now
            </button>
          </div>
        ) : null}

        {resynced ? (
          <div
            role="status"
            data-testid="resync-banner"
            className="ev-fade-up mx-auto mt-2 flex w-full max-w-3xl items-center gap-2 px-1 text-xs text-muted-foreground"
          >
            <RotateCw size={12} className="text-success" aria-hidden="true" /> Reattached to the live run — history synced.
          </div>
        ) : null}

        {openConnectionError ? (
          <div role="alert" className="mx-auto mt-2 w-full max-w-3xl rounded-xl border border-destructive/30 bg-destructive/5 px-3.5 py-2 text-xs text-destructive">
            {openConnectionError}
          </div>
        ) : null}
      </div>

      <Composer
        value={draft}
        onChange={setDraft}
        onSubmit={handleSubmit}
        running={running}
        onStop={handleStop}
        scenario={scenario}
        onScenarioChange={setScenario}
      />
    </main>
  );
}
