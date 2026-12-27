import { memo, useMemo, type MouseEvent } from 'react';
import { copyText } from '../../lib/clipboard';
import { cn } from '../../lib/cn';
import { renderMarkdown } from '../../lib/markdown';

interface MarkdownProps {
  content: string;
  className?: string | undefined;
}

/**
 * Renders sanitized markdown (marked → DOMPurify → highlight.js in `lib/markdown.ts`)
 * and delegates copy-button clicks for code blocks.
 */
export const Markdown = memo(function Markdown({ content, className }: MarkdownProps) {
  const html = useMemo(() => renderMarkdown(content), [content]);

  const handleClick = (event: MouseEvent<HTMLDivElement>): void => {
    const target = event.target instanceof HTMLElement ? event.target.closest<HTMLButtonElement>('button[data-copy-code]') : null;
    if (!target) return;
    const block = target.closest('.ev-code-block');
    const code = block?.querySelector('code')?.textContent ?? '';
    void copyText(code).then((ok) => {
      target.textContent = ok ? 'Copied' : 'Copy failed';
      target.dataset.copied = 'true';
      window.setTimeout(() => {
        target.textContent = 'Copy';
        delete target.dataset.copied;
      }, 1600);
    });
  };

  return (
    <div
      className={cn('ev-markdown', className)}
      onClick={handleClick}
      // HTML is produced by renderMarkdown(): DOMPurify with a strict allow-list +
      // highlight.js escaping; covered by XSS property tests in src/lib/markdown.test.ts.
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
});
