import { beforeEach, describe, expect, it } from 'vitest';
import { clearMarkdownMemo, renderMarkdown } from './markdown';

function renderToDom(markdown: string): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = renderMarkdown(markdown);
  return host;
}

describe('renderMarkdown', () => {
  beforeEach(() => {
    clearMarkdownMemo();
  });

  it('renders paragraphs, headings, emphasis and inline code', () => {
    const html = renderMarkdown('# Title\n\nSome **bold** and *italic* with `code`.');
    expect(html).toContain('<h1>Title</h1>');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('<em>italic</em>');
    expect(html).toContain('<code>code</code>');
  });

  it('preserves GFM tables', () => {
    const html = renderMarkdown('| Name | Value |\n| --- | --- |\n| A | 1 |\n| B | 2 |');
    const host = renderToDom(html);
    expect(host.querySelectorAll('table')).toHaveLength(1);
    expect(host.querySelectorAll('th')).toHaveLength(2);
    expect(host.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(host.querySelector('td')?.textContent).toBe('A');
  });

  it('preserves ordered and unordered lists', () => {
    const html = renderMarkdown('- one\n- two\n\n1. first\n2. second');
    const host = renderToDom(html);
    expect(host.querySelectorAll('ul li')).toHaveLength(2);
    expect(host.querySelectorAll('ol li')).toHaveLength(2);
  });

  it('renders GFM task list checkboxes as disabled and aria-hidden inputs', () => {
    const host = renderToDom('- [x] done\n- [ ] todo');
    const inputs = host.querySelectorAll('input');
    expect(inputs).toHaveLength(2);
    for (const input of inputs) {
      expect(input.getAttribute('disabled')).toBe('');
      expect(input.getAttribute('aria-hidden')).toBe('true');
    }
  });

  it('wraps fenced code blocks with header, language label and copy button', () => {
    const html = renderMarkdown('```ts\nconst value: number = 1;\n```');
    const host = renderToDom(html);
    const wrapper = host.querySelector('.ev-code-block');
    expect(wrapper).not.toBeNull();
    expect(host.querySelector('.ev-code-head')).not.toBeNull();
    expect(host.querySelector('.ev-code-head span')?.textContent).toBe('typescript');
    const button = host.querySelector('button[data-copy-code="true"]');
    expect(button?.getAttribute('aria-label')).toBe('Copy code');
    expect(button?.textContent).toBe('Copy');
    const code = host.querySelector('pre code');
    expect(code?.className).toContain('hljs');
    expect(code?.className).toContain('language-typescript');
    expect(code?.textContent).toContain('const value: number = 1;');
    expect(code?.innerHTML).toContain('hljs-keyword');
  });

  it('maps language aliases and escapes unknown language fences', () => {
    const aliasHost = renderToDom('```py\nprint("hi")\n```');
    expect(aliasHost.querySelector('.ev-code-head span')?.textContent).toBe('python');
    expect(aliasHost.querySelector('pre code')?.className).toContain('language-python');

    const shellHost = renderToDom('```sh\necho hi\n```');
    expect(shellHost.querySelector('.ev-code-head span')?.textContent).toBe('bash');

    const unknownHost = renderToDom('```notalang\n<script>alert(1)</script>\n```');
    expect(unknownHost.querySelector('.ev-code-head span')?.textContent).toBe('notalang');
    const code = unknownHost.querySelector('pre code');
    expect(code?.className).toBe('hljs');
    expect(code?.className).not.toContain('language-notalang');
    expect(code?.textContent).toContain('<script>alert(1)</script>');
    expect(code?.querySelector('script')).toBeNull();
  });

  it('labels unlabelled fences as text', () => {
    const host = renderToDom('```\nplain <tag> & stuff\n```');
    expect(host.querySelector('.ev-code-head span')?.textContent).toBe('text');
    const code = host.querySelector('pre code');
    expect(code?.className).toBe('hljs');
    expect(code?.textContent).toContain('plain <tag> & stuff');
  });

  it('sanitizes script tags', () => {
    const html = renderMarkdown('before\n\n<script>window.__xss = true</script>\n\nafter');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('window.__xss = true');
    expect(html).toContain('before');
    expect(html).toContain('after');
  });

  it('strips inline event handler attributes from markdown and raw HTML', () => {
    const html = renderMarkdown('<p onclick="alert(1)">raw</p>\n\n<a href="https://example.com" onclick="alert(1)">link</a>');
    expect(html).not.toContain('onclick');
    expect(html).not.toContain('alert(1)');
    expect(html).toContain('href="https://example.com"');
    const linkHtml = renderMarkdown('<a href="https://example.com" onmouseover="alert(1)" onfocus=alert(2)>x</a>');
    expect(linkHtml).not.toContain('onmouseover');
    expect(linkHtml).not.toContain('onfocus');
  });

  it('removes javascript: links from both markdown and raw HTML', () => {
    const md = renderMarkdown('[click](javascript:alert(1))');
    expect(md).not.toContain('javascript:');
    expect(md).not.toContain('href');
    const raw = renderMarkdown('<a href="javascript:alert(1)">raw</a>');
    expect(raw).not.toContain('javascript:');
    expect(raw).not.toContain('href');
  });

  it('removes raw iframes, objects, embeds, styles, images and svg', () => {
    const html = renderMarkdown(
      '<iframe src="https://evil.example"></iframe>\n\n<object data="x"></object>\n\n<embed src="x">\n\n<style>body{display:none}</style>\n\n<img src="x" onerror="alert(1)">\n\n<svg onload="alert(1)"></svg>',
    );
    expect(html).not.toContain('<iframe');
    expect(html).not.toContain('<object');
    expect(html).not.toContain('<embed');
    expect(html).not.toContain('<style');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<svg');
    expect(html).not.toContain('onerror');
    expect(html).not.toContain('onload');
  });

  it('preserves safe https links and hardens them for external tabs', () => {
    const host = renderToDom('[site](https://example.com/docs)');
    const anchor = host.querySelector('a');
    expect(anchor?.getAttribute('href')).toBe('https://example.com/docs');
    expect(anchor?.getAttribute('target')).toBe('_blank');
    expect(anchor?.getAttribute('rel')).toBe('noopener noreferrer nofollow');
  });

  it('keeps in-page anchors in the same tab', () => {
    const host = renderToDom('[jump](#section)');
    const anchor = host.querySelector('a');
    expect(anchor?.getAttribute('href')).toBe('#section');
    expect(anchor?.getAttribute('target')).toBeNull();
    expect(anchor?.getAttribute('rel')).toBeNull();
  });

  it('neutralises relative and non-http links by dropping href', () => {
    const host = renderToDom('[rel](/docs/page) and [mail](mailto:a@example.com) and [tel](tel:123)');
    const anchors = Array.from(host.querySelectorAll('a'));
    expect(anchors).toHaveLength(3);
    for (const anchor of anchors) {
      expect(anchor.getAttribute('href')).toBeNull();
      expect(anchor.getAttribute('target')).toBeNull();
    }
  });

  it('strips style attributes and unknown tags', () => {
    const html = renderMarkdown('<p style="color:red">styled</p>\n\n<custom-widget>hello</custom-widget>');
    expect(html).not.toContain('style=');
    expect(html).not.toContain('<custom-widget');
    expect(html).toContain('styled');
    expect(html).toContain('hello');
  });

  it('returns an empty string for empty input', () => {
    expect(renderMarkdown('')).toBe('');
  });

  it('removes NUL characters before rendering and memoising', () => {
    const withNul = renderMarkdown('a\u0000b');
    const withoutNul = renderMarkdown('ab');
    expect(withNul).toBe(withoutNul);
    expect(withNul).toContain('ab');
  });

  it('memoises repeated renders and survives memo clearing', () => {
    const input = '## Cached\n\n- a\n- b';
    const first = renderMarkdown(input);
    const second = renderMarkdown(input);
    expect(second).toBe(first);
    clearMarkdownMemo();
    expect(renderMarkdown(input)).toBe(first);
  });

  it('handles raw HTML blocks mixed with markdown safely', () => {
    const host = renderToDom('<div><strong>bold</strong><script>bad()</script></div>\n\nnormal *text*');
    expect(host.querySelector('script')).toBeNull();
    expect(host.textContent).toContain('bold');
    expect(host.textContent).toContain('normal');
    expect(host.querySelector('em')?.textContent).toBe('text');
  });
});
