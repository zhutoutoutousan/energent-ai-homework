import { describe, expect, it } from 'vitest';
import { isSafeUrl } from './url';

describe('isSafeUrl', () => {
  it.each([
    'https://cdn.example.test/render.png',
    'http://cdn.example.test/render.png',
    'HTTPS://CDN.EXAMPLE.TEST/render.png',
    'https://cdn.example.test/a.png?download=1#top',
    '/files/report.pdf',
    'files/report.pdf',
    './report.pdf',
    '//cdn.example.test/report.pdf',
  ])('accepts http(s) and relative URL %s', (url) => {
    expect(isSafeUrl(url)).toBe(true);
  });

  it.each([
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    'JAVASCRIPT:alert(1)',
    ' javascript:alert(1)',
    'javascript:alert(1)\t',
    '\tjavascript:alert(1)',
    '\njavascript:alert(1)',
    '\u0000javascript:alert(1)',
    '\u0001javascript:alert(1)',
    'java\tscript:alert(1)',
    'java\nscript:alert(1)',
    'java\rscript:alert(1)',
    'data:image/svg+xml,<svg onload=alert(1)>',
    'DATA:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    'blob:https://cdn.example.test/1234',
    'mailto:someone@example.test',
  ])('rejects hostile or non-http(s) URL %s', (url) => {
    expect(isSafeUrl(url)).toBe(false);
  });

  it.each(['', '   ', '\t\n', null, undefined])('rejects empty or missing URL %s', (url) => {
    expect(isSafeUrl(url)).toBe(false);
  });

  it('rejects a URL that the parser cannot read', () => {
    expect(isSafeUrl('http://[invalid')).toBe(false);
  });
});
