/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_ENABLE_PERF_HUD?: string;
  readonly VITE_STALL_MS?: string;
  readonly VITE_MOCK_SPEED?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface Window {
  __vitals?: import('./metrics/agentVitals').AgentVitals;
  __APP_UNSUPPORTED__?: boolean;
}
