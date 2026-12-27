/**
 * jsdom has no layout engine: @tanstack/react-virtual reads `clientHeight`
 * from the scroll element and `offsetHeight` from measured rows. These getters
 * fake a fixed viewport (800px) and row height (80px) for the timeline only.
 * Always call the returned cleanup in afterEach.
 */
const SCROLL_TEST_ID = 'chat-scroll';
const VIEWPORT_HEIGHT = 800;
const VIEWPORT_WIDTH = 800;
const CONTENT_HEIGHT = 1000;
const ROW_HEIGHT = 80;

type MetricKey = 'clientHeight' | 'clientWidth' | 'offsetHeight' | 'scrollHeight';

function isScrollElement(element: HTMLElement): boolean {
  return element.getAttribute('data-testid') === SCROLL_TEST_ID;
}

function isRow(element: HTMLElement): boolean {
  return element.hasAttribute('data-index');
}

export function installLayoutMetrics(): () => void {
  const proto = window.HTMLElement.prototype;
  const keys: MetricKey[] = ['clientHeight', 'clientWidth', 'offsetHeight', 'scrollHeight'];
  const saved = new Map<MetricKey, PropertyDescriptor | undefined>();
  for (const key of keys) saved.set(key, Object.getOwnPropertyDescriptor(proto, key));

  Object.defineProperty(proto, 'clientHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return isScrollElement(this) ? VIEWPORT_HEIGHT : isRow(this) ? ROW_HEIGHT : 0;
    },
  });
  Object.defineProperty(proto, 'clientWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return isScrollElement(this) ? VIEWPORT_WIDTH : 0;
    },
  });
  Object.defineProperty(proto, 'offsetHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return isRow(this) ? ROW_HEIGHT : 0;
    },
  });
  Object.defineProperty(proto, 'scrollHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return isScrollElement(this) ? CONTENT_HEIGHT : 0;
    },
  });

  return () => {
    for (const key of keys) {
      const descriptor = saved.get(key);
      if (descriptor) Object.defineProperty(proto, key, descriptor);
      else Reflect.deleteProperty(proto, key);
    }
  };
}
