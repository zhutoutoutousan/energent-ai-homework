import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { formatTime } from '../../../lib/format';
import { assistantItem, userItem } from '../../../test/factories';
import { MessageBubble } from './MessageBubble';

describe('MessageBubble', () => {
  it('renders a normal user message with whitespace preserved', () => {
    const text = 'Line one\nLine two\n  indented';
    render(<MessageBubble item={userItem({ id: 'u1', text })} />);
    const article = screen.getByTestId('message-user');
    expect(article).toHaveAttribute('data-pending', 'false');
    expect(article).toHaveAttribute('data-item-id', 'u1');
    const content = article.querySelector('div');
    expect(content?.textContent).toBe(text);
    expect(content?.className).toContain('whitespace-pre-wrap');
    expect(article).toHaveTextContent('You');
    expect(article).not.toHaveTextContent('sending…');
  });

  it('shows pending state for an optimistic user echo', () => {
    render(<MessageBubble item={userItem({ id: 'u2', text: 'Queued prompt', pending: true })} />);
    const article = screen.getByTestId('message-user');
    expect(article).toHaveAttribute('data-pending', 'true');
    expect(article).toHaveTextContent('sending…');
    expect(article.querySelector('div')?.className).toContain('opacity-80');
  });

  it('shows the formatted time next to the user label when createdAt is present', () => {
    const iso = '2026-05-01T09:30:00.000Z';
    render(<MessageBubble item={userItem({ id: 'u3', text: 'Hi', createdAt: iso })} />);
    expect(screen.getByTestId('message-user')).toHaveTextContent(`You · ${formatTime(iso)}`);
  });

  it('renders assistant markdown: bold, inline code and lists', () => {
    render(
      <MessageBubble
        item={assistantItem({
          id: 'a1',
          text: '**bold text** and `code()`\n\n- first item\n- second item',
        })}
      />,
    );
    const article = screen.getByTestId('message-agent');
    expect(article).toHaveAttribute('data-streaming', 'false');
    expect(article).toHaveAttribute('aria-busy', 'false');
    expect(screen.getByText('bold text').tagName).toBe('STRONG');
    expect(screen.getByText('code()').tagName).toBe('CODE');
    const listItems = screen.getAllByRole('listitem');
    expect(listItems).toHaveLength(2);
    expect(listItems[0]).toHaveTextContent('first item');
    expect(screen.getByText('Energent')).toBeInTheDocument();
  });

  it('sanitizes hostile markdown (no script/img/javascript links)', () => {
    const hostile =
      'Hello <script>window.__xss = true</script> <img src=x onerror="window.__xss = true"> <a href="javascript:alert(1)">bad</a>\n\n[ok](https://example.com)';
    const { container } = render(<MessageBubble item={assistantItem({ id: 'a2', text: hostile })} />);
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('[onerror]')).toBeNull();
    expect(screen.getByText('bad').closest('a')?.getAttribute('href')).toBeNull();
    const okLink = screen.getByText('ok').closest('a');
    expect(okLink).toHaveAttribute('href', 'https://example.com');
    expect(okLink).toHaveAttribute('target', '_blank');
    expect(okLink?.getAttribute('rel')).toContain('noopener');
  });

  it('renders fenced code blocks with a copy button', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <MessageBubble item={assistantItem({ id: 'a3', text: '```ts\nconst x = 1;\n```' })} />,
    );
    const copy = screen.getByRole('button', { name: 'Copy code' });
    expect(copy).toBeInTheDocument();
    expect(container.querySelector('code')?.textContent?.trim()).toBe('const x = 1;');
    // Clipboard API is absent in jsdom — click must not throw.
    await user.click(copy);
  });

  it('shows the writing indicator, caret class and aria-busy while streaming', () => {
    render(<MessageBubble item={assistantItem({ id: 'a4', text: 'partial answer', streaming: true })} />);
    const article = screen.getByTestId('message-agent');
    expect(article).toHaveAttribute('data-streaming', 'true');
    expect(article).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('writing')).toBeInTheDocument();
    expect(article.querySelector('.ev-markdown')?.className).toContain('ev-caret');
    expect(screen.getByText('partial answer')).toBeInTheDocument();
  });

  it('omits the writing indicator for a finished assistant message', () => {
    render(<MessageBubble item={assistantItem({ id: 'a5', text: 'done', streaming: false })} />);
    expect(screen.queryByText('writing')).toBeNull();
    expect(screen.getByTestId('message-agent')).toHaveAttribute('aria-busy', 'false');
  });

  it('shows an empty streaming placeholder before any text arrives', () => {
    render(<MessageBubble item={assistantItem({ id: 'a6', text: '', streaming: true })} />);
    const article = screen.getByTestId('message-agent');
    expect(article).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByLabelText("Waiting for the agent's response")).toBeInTheDocument();
    expect(article.querySelector('.ev-markdown')).toBeNull();
  });

  it('renders an assistant time when createdAt is provided', () => {
    const iso = '2026-05-01T10:15:00.000Z';
    render(<MessageBubble item={assistantItem({ id: 'a7', text: 'Timed', createdAt: iso })} />);
    expect(screen.getByTestId('message-agent')).toHaveTextContent(formatTime(iso));
  });

  it('renders a finished assistant message without markdown content when text is empty', () => {
    render(<MessageBubble item={assistantItem({ id: 'a8', text: '' })} />);
    expect(screen.getByLabelText("Waiting for the agent's response")).toBeInTheDocument();
  });

  it('does not call onRetry or anything on click for user messages', async () => {
    const user = userEvent.setup();
    const spy = vi.fn();
    render(
      <div onClick={spy}>
        <MessageBubble item={userItem({ id: 'u4', text: 'click me' })} />
      </div>,
    );
    await user.click(screen.getByText('click me'));
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
