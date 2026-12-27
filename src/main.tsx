import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { startMock } from '../mock-backend.mjs';
import { App } from './App';
import { routerBasename } from './app/basePath';
import { startDemoMock } from './app/mockRuntime';
import { queryClient } from './app/queryClient';
import { agentVitals } from './metrics';
import { initWebVitals } from './metrics/webVitals';
import './styles/index.css';

window.__vitals = agentVitals;
initWebVitals(agentVitals);

const container = document.getElementById('root');
if (!container) throw new Error('Root element #root not found');

/** `?mockSpeed=20` (or VITE_MOCK_SPEED) divides every mock delay — handy for E2E and demos. */
function requestedMockSpeed(): number | undefined {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('mockSpeed') ?? import.meta.env.VITE_MOCK_SPEED;
    if (raw === undefined || raw === '') return undefined;
    const value = Number(raw);
    return Number.isFinite(value) && value > 0 ? value : undefined;
  } catch {
    return undefined;
  }
}

const speed = requestedMockSpeed();
const base = import.meta.env.BASE_URL || '/';
const basename = routerBasename(base);
const mockOptions = speed === undefined ? {} : { speed };

// The official mock backend (vendored `mock-backend.mjs`, MSW service worker under
// the hood) must be serving before the first request and the first render. Root
// builds keep the vendored `startMock()`; sub-path builds (GitHub Pages) start the
// same handlers with the service worker registered under `base` and a clearly
// labelled SYNTHETIC demo fixture set instead of the CORS-locked upstream fixtures.
const mockReady = base === '/' ? startMock(mockOptions) : startDemoMock(base, mockOptions);

void mockReady
  .catch((error: unknown) => {
    console.error('[mock-backend] failed to start; API requests will hit the network', error);
  })
  .finally(() => {
    createRoot(container).render(
      <StrictMode>
        <QueryClientProvider client={queryClient}>
          <BrowserRouter basename={basename}>
            <App />
          </BrowserRouter>
        </QueryClientProvider>
      </StrictMode>,
    );
  });
