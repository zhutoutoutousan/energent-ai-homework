import DOMPurify from 'dompurify';
import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import css from 'highlight.js/lib/languages/css';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import python from 'highlight.js/lib/languages/python';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import { marked } from 'marked';

let languagesRegistered = false;
function registerLanguages(): void {
  if (languagesRegistered) return;
  hljs.registerLanguage('bash', bash);
  hljs.registerLanguage('css', css);
  hljs.registerLanguage('javascript', javascript);
  hljs.registerLanguage('js', javascript);
  hljs.registerLanguage('json', json);
  hljs.registerLanguage('python', python);
  hljs.registerLanguage('py', python);
  hljs.registerLanguage('sql', sql);
  hljs.registerLanguage('typescript', typescript);
  hljs.registerLanguage('ts', typescript);
  hljs.registerLanguage('xml', xml);
  hljs.registerLanguage('html', xml);
  languagesRegistered = true;
}

const PURIFY_CONFIG = {
  ALLOWED_TAGS: [
    'p',
    'br',
    'hr',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'ul',
    'ol',
    'li',
    'strong',
    'em',
    'del',
    's',
    'code',
    'pre',
    'span',
    'blockquote',
    'a',
    'table',
    'thead',
    'tbody',
    'tr',
    'th',
    'td',
    'input',
    'sup',
    'sub',
    'details',
    'summary',
  ],
  ALLOWED_ATTR: ['href', 'title', 'class', 'align', 'colspan', 'rowspan', 'type', 'checked', 'disabled', 'start', 'open'],
  ALLOW_DATA_ATTR: false,
  FORBID_TAGS: ['style', 'script', 'iframe', 'object', 'embed', 'form', 'svg', 'math', 'img', 'video', 'audio', 'link', 'meta', 'base'],
  FORBID_ATTR: ['style', 'srcset', 'srcdoc', 'formaction', 'xlink:href'],
  ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|tel:|#)/i,
} as const;

const memo = new Map<string, string>();
const MEMO_LIMIT = 600;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function highlightBlock(code: string, lang: string): { html: string; label: string; known: boolean } {
  const normalized = lang.trim().toLowerCase().split(/\s+/)[0] ?? '';
  const candidates: Record<string, string> = {
    js: 'javascript',
    jsx: 'javascript',
    ts: 'typescript',
    tsx: 'typescript',
    py: 'python',
    sh: 'bash',
    shell: 'bash',
    zsh: 'bash',
    html: 'xml',
    svg: 'xml',
    htm: 'xml',
  };
  const resolved = candidates[normalized] ?? normalized;
  if (resolved && hljs.getLanguage(resolved)) {
    try {
      const html = hljs.highlight(code, { language: resolved, ignoreIllegals: true }).value;
      return { html, label: resolved, known: true };
    } catch {
      // fall through to escaped plain text
    }
  }
  return { html: escapeHtml(code), label: normalized || 'text', known: false };
}

/**
 * Renders untrusted markdown to sanitized HTML:
 * marked → DOMPurify (strict allow-list, no images/iframes/styles) → DOM pass that
 * highlights code blocks with a copy button and hardens external links.
 */
export function renderMarkdown(markdown: string): string {
  const source = markdown.replaceAll('\u0000', '');
  const cached = memo.get(source);
  if (cached !== undefined) return cached;

  registerLanguages();
  const rawHtml = marked.parse(source, { async: false, gfm: true, breaks: false });
  const safeHtml = DOMPurify.sanitize(rawHtml, {
    ...PURIFY_CONFIG,
    ALLOWED_TAGS: [...PURIFY_CONFIG.ALLOWED_TAGS],
    ALLOWED_ATTR: [...PURIFY_CONFIG.ALLOWED_ATTR],
    FORBID_TAGS: [...PURIFY_CONFIG.FORBID_TAGS],
    FORBID_ATTR: [...PURIFY_CONFIG.FORBID_ATTR],
  });

  const container = document.createElement('div');
  container.innerHTML = safeHtml;

  for (const anchor of Array.from(container.querySelectorAll('a'))) {
    const href = anchor.getAttribute('href') ?? '';
    if (/^https?:\/\//i.test(href)) {
      anchor.setAttribute('target', '_blank');
      anchor.setAttribute('rel', 'noopener noreferrer nofollow');
    } else if (href.startsWith('#')) {
      // in-page anchors stay in the same tab
    } else {
      anchor.removeAttribute('href');
    }
  }

  for (const pre of Array.from(container.querySelectorAll('pre'))) {
    const codeEl = pre.querySelector('code');
    if (!codeEl) continue;
    const className = codeEl.getAttribute('class') ?? '';
    const match = /language-([\w+-]+)/.exec(className);
    const rawCode = codeEl.textContent ?? '';
    const { html, label, known } = highlightBlock(rawCode, match?.[1] ?? '');
    const wrapper = document.createElement('div');
    wrapper.className = 'ev-code-block';
    const header = document.createElement('div');
    header.className = 'ev-code-head';
    const langEl = document.createElement('span');
    langEl.textContent = label;
    const copyButton = document.createElement('button');
    copyButton.type = 'button';
    copyButton.setAttribute('data-copy-code', 'true');
    copyButton.setAttribute('aria-label', 'Copy code');
    copyButton.textContent = 'Copy';
    header.append(langEl, copyButton);
    codeEl.className = `hljs${known ? ` language-${label}` : ''}`;
    codeEl.innerHTML = html;
    pre.replaceWith(wrapper);
    wrapper.append(header, pre);
  }

  for (const input of Array.from(container.querySelectorAll('input'))) {
    input.setAttribute('disabled', '');
    input.setAttribute('aria-hidden', 'true');
  }

  const result = container.innerHTML;
  if (memo.size >= MEMO_LIMIT) {
    const firstKey = memo.keys().next().value;
    if (firstKey !== undefined) memo.delete(firstKey);
  }
  memo.set(source, result);
  return result;
}

/** Test helper: clears the render memo. */
export function clearMarkdownMemo(): void {
  memo.clear();
}
