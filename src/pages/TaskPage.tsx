import { useCallback, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { newId } from '../lib/ids';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { ChatPanel } from '../features/chat/ChatPanel';
import { DetailsPanel } from '../features/shell/DetailsPanel';
import { Sidebar } from '../features/shell/Sidebar';
import { TopBar } from '../features/shell/TopBar';

function initialDetailsOpen(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches;
}

export function TaskPage() {
  const { conversationId: routeConversationId } = useParams<{ conversationId?: string }>();
  const navigate = useNavigate();

  // Draft conversation id for `/` — a fresh one is minted whenever we return to a new task.
  const [draft, setDraft] = useState(() => ({ routeKey: routeConversationId ?? null, id: newId('draft') }));
  if ((routeConversationId ?? null) !== draft.routeKey) {
    setDraft({ routeKey: routeConversationId ?? null, id: newId('draft') });
  }
  const activeConversationId = routeConversationId ?? draft.id;

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(initialDetailsOpen);

  const handleSubmitted = useCallback(() => {
    if (!routeConversationId) {
      void navigate(`/tasks/${activeConversationId}`, { replace: true });
    }
  },
    [activeConversationId, navigate, routeConversationId],
  );

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-background text-foreground">
      <a
        href="#task-main"
        className="sr-only z-50 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to conversation
      </a>

      <Sidebar
        activeConversationId={routeConversationId ?? null}
        open={sidebarOpen}
        onClose={() => { setSidebarOpen(false); }}
        onNavigate={() => { setSidebarOpen(false); }}
      />

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <TopBar
          conversationId={routeConversationId ?? null}
          detailsOpen={detailsOpen}
          onToggleDetails={() => { setDetailsOpen((value) => !value); }}
          onOpenSidebar={() => { setSidebarOpen(true); }}
        />
        <div className="flex min-h-0 min-w-0 flex-1">
          <div id="task-main" className="flex min-h-0 min-w-0 flex-1">
            <ErrorBoundary label="Task chat">
              <ChatPanel
                key={activeConversationId}
                conversationId={activeConversationId}
                onSubmitted={handleSubmitted}
              />
            </ErrorBoundary>
          </div>
          <ErrorBoundary label="Run details">
            <DetailsPanel
              conversationId={routeConversationId ?? null}
              open={detailsOpen}
              onClose={() => { setDetailsOpen(false); }}
            />
          </ErrorBoundary>
        </div>
      </div>
    </div>
  );
}
