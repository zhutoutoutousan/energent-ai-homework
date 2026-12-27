import { AgentVitals } from './agentVitals';

/** App-wide singleton used by React code and exposed as `window.__vitals` for lab runs. */
export const agentVitals = new AgentVitals();

export { AgentVitals, summarizeVitals } from './agentVitals';
export type {
  AgentVitalEvent,
  AgentVitalEventName,
  SubmitMeta,
  TerminalOutcome,
  VitalsSummary,
} from './agentVitals';
