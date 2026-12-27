import { onCLS, onINP, onLCP, onTTFB } from 'web-vitals/attribution';
import type { AgentVitals } from './agentVitals';

/**
 * Wire web-vitals (attribution build) into agentVitals.
 *
 * INP is filtered to the run-active window: interactions are only recorded while
 * at least one run is active, so page-load and idle browsing interactions do not
 * pollute the streaming-responsiveness metric. LCP / CLS / TTFB are guardrails
 * and always recorded.
 */
export function initWebVitals(vitals: AgentVitals): void {
  if (typeof window === 'undefined' || typeof PerformanceObserver === 'undefined') return;

  try {
    onINP(
      (metric) => {
        if (!vitals.isRunActive()) return;
        vitals.recordWebVital({
          metric: 'INP',
          value: metric.value,
          rating: metric.rating,
          attribution: metric.attribution,
          inRunWindow: true,
        });
      },
      { reportAllChanges: true },
    );

    onLCP((metric) => {
      vitals.recordWebVital({
        metric: 'LCP',
        value: metric.value,
        rating: metric.rating,
        attribution: metric.attribution,
      });
    });

    onCLS((metric) => {
      vitals.recordWebVital({ metric: 'CLS', value: metric.value, rating: metric.rating });
    });

    onTTFB((metric) => {
      vitals.recordWebVital({
        metric: 'TTFB',
        value: metric.value,
        rating: metric.rating,
        attribution: metric.attribution,
      });
    });
  } catch {
    // web-vitals is progressive enhancement — never block the app on it.
  }
}
