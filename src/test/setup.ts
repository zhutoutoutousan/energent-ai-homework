import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

interface WindowWithOptionalMatchMedia {
  matchMedia?: (query: string) => MediaQueryList;
}

const maybeWindow = window as unknown as WindowWithOptionalMatchMedia;

if (typeof maybeWindow.matchMedia !== 'function') {
  maybeWindow.matchMedia = (query: string): MediaQueryList =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList;
}

if (typeof window.ResizeObserver !== 'function') {
  class ResizeObserverStub implements ResizeObserver {
    observe(): void {
      /* noop */
    }
    unobserve(): void {
      /* noop */
    }
    disconnect(): void {
      /* noop */
    }
  }
  window.ResizeObserver = ResizeObserverStub;
}

Object.defineProperty(window.HTMLElement.prototype, 'scrollIntoView', {
  configurable: true,
  writable: true,
  value: () => undefined,
});
Object.defineProperty(window.HTMLElement.prototype, 'scrollTo', {
  configurable: true,
  writable: true,
  value: () => undefined,
});
Object.defineProperty(window, 'scrollTo', {
  configurable: true,
  writable: true,
  value: () => undefined,
});

afterEach(() => {
  cleanup();
});
