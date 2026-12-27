import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assistantItem, mustGet, userItem } from '../../test/factories';
import { installLayoutMetrics } from '../../test/layout';
import { renderWithProviders } from '../../test/render';
import { ChatTimeline } from './ChatTimeline';

type ChatTimelineProps = ComponentProps<typeof ChatTimeline>;

let restoreLayout: () => void;

beforeEach(() => {
  restoreLayout = installLayoutMetrics();
});

afterEach(() => {
  restoreLayout();
});

function makeProps(overrides: Partial<ChatTimelineProps> = {}): ChatTimelineProps {
  return {
    conversationId: 'conv_1',
    items: [],
    isLoading: false,
    isError: false,
    onRetryLoad: vi.fn(),
    onSelectSuggestion: vi.fn(),
    hasEarlier: false,
    isLoadingEarlier: false,
    onLoadEarlier: vi.fn(),
    ...overrides,
  };
}

function renderTimeline(overrides: Partial<ChatTimelineProps> = {}) {
  const props = makeProps(overrides);
  return { props, ...renderWithProviders(<ChatTimeline {...props} />) };
}

describe('ChatTimeline', () => {
  it('shows the loading skeleton while loading an empty conversation', () => {
    renderTimeline({ isLoading: true });
    const status = screen.getByRole('status', { name: 'Loading conversation history' });
    expect(status).toBeInTheDocument();
    expect(screen.queryByTestId('chat-scroll')).toBeNull();
    expect(screen.queryByTestId('suggestions')).toBeNull();
  });

  it('shows an error card with the error message and retries on click', async () => {
    const user = userEvent.setup();
    const { props } = renderTimeline({ isError: true, errorMessage: 'Server exploded' });
    const alert = screen.getByTestId('history-error');
    expect(alert).toHaveAttribute('role', 'alert');
    expect(alert).toHaveTextContent('Could not load this conversation');
    expect(alert).toHaveTextContent('Server exploded');
    await user.click(screen.getByTestId('history-retry'));
    expect(props.onRetryLoad).toHaveBeenCalledTimes(1);
  });

  it('falls back to a default error message when none is provided', () => {
    renderTimeline({ isError: true });
    expect(screen.getByTestId('history-error')).toHaveTextContent('The history request failed.');
  });

  it('renders the empty-state suggestions and forwards the selected prompt', async () => {
    const user = userEvent.setup();
    const { props } = renderTimeline();
    expect(screen.getByRole('heading', { name: 'What should Energent work on?' })).toBeInTheDocument();
    const suggestions = screen.getByTestId('suggestions');
    const buttons = within(suggestions).getAllByRole('button');
    expect(buttons).toHaveLength(4);
    await user.click(mustGet(buttons, 0));
    expect(props.onSelectSuggestion).toHaveBeenCalledWith(
      'Design a robotic dog that can climb stairs. Propose the leg mechanism and a build plan.',
    );
    await user.click(buttons[3] as HTMLElement);
    expect(props.onSelectSuggestion).toHaveBeenCalledWith(
      'Summarize warranty claims from the dealer spreadsheets and highlight the top three failure modes.',
    );
    expect(props.onSelectSuggestion).toHaveBeenCalledTimes(2);
  });

  it('renders timeline items inside the virtualised log', async () => {
    renderTimeline({
      items: [
        userItem({ id: 'u1', text: 'Hello timeline' }),
        assistantItem({ id: 'a1', text: 'Agent reply' }),
      ],
    });
    expect(await screen.findByTestId('message-user')).toHaveTextContent('Hello timeline');
    expect(screen.getByTestId('message-agent')).toHaveTextContent('Agent reply');
    const scroller = screen.getByTestId('chat-scroll');
    expect(scroller).toHaveAttribute('role', 'log');
    expect(scroller).toHaveAccessibleName('Conversation');
    const rows = scroller.querySelectorAll('[data-index]');
    expect(rows.length).toBeGreaterThanOrEqual(2);
  });

  it('renders the footer alongside items', async () => {
    renderTimeline({
      items: [userItem({ id: 'u1', text: 'Prompt' })],
      footer: <div data-testid="custom-footer">Footer content</div>,
    });
    expect(await screen.findByTestId('custom-footer')).toHaveTextContent('Footer content');
    expect(screen.getByTestId('message-user')).toBeInTheDocument();
  });

  it('renders the footer in an otherwise empty conversation', async () => {
    renderTimeline({ footer: <div data-testid="custom-footer">Only footer</div> });
    expect(await screen.findByTestId('custom-footer')).toBeInTheDocument();
    expect(screen.queryByTestId('suggestions')).toBeNull();
  });

  it('shows the Load earlier button when hasEarlier is true and calls onLoadEarlier', async () => {
    const user = userEvent.setup();
    const { props } = renderTimeline({
      items: [userItem({ id: 'u1', text: 'Page one' })],
      hasEarlier: true,
    });
    const button = await screen.findByTestId('load-earlier');
    expect(button).toHaveTextContent('Load earlier messages');
    expect(button).toBeEnabled();
    await user.click(button);
    expect(props.onLoadEarlier).toHaveBeenCalledTimes(1);
  });

  it('disables the Load earlier button and shows a loading label while fetching earlier messages', async () => {
    renderTimeline({
      items: [userItem({ id: 'u1', text: 'Page one' })],
      hasEarlier: true,
      isLoadingEarlier: true,
    });
    const button = await screen.findByTestId('load-earlier');
    expect(button).toBeDisabled();
    expect(button).toHaveTextContent('Loading earlier messages…');
  });

  it('renders the Load earlier row even when there are no items yet (and hides suggestions)', async () => {
    renderTimeline({ hasEarlier: true });
    expect(await screen.findByTestId('load-earlier')).toBeInTheDocument();
    expect(screen.queryByTestId('suggestions')).toBeNull();
  });

  it('shows the jump-to-latest button after scrolling up and hides it after clicking', async () => {
    const user = userEvent.setup();
    renderTimeline({
      items: [
        userItem({ id: 'u1', text: 'One' }),
        assistantItem({ id: 'a1', text: 'Two' }),
      ],
    });
    const scroller = screen.getByTestId('chat-scroll');
    expect(screen.queryByTestId('jump-to-latest')).toBeNull();

    scroller.scrollTop = 0;
    fireEvent.scroll(scroller);
    const jump = await screen.findByTestId('jump-to-latest');
    expect(jump).toHaveTextContent('Jump to latest');

    await user.click(jump);
    expect(screen.queryByTestId('jump-to-latest')).toBeNull();
    expect(scroller.scrollTop).toBe(1000);
  });

  it('keeps showing items when a background refresh fails', async () => {
    renderTimeline({
      items: [userItem({ id: 'u1', text: 'Still here' })],
      isError: true,
      errorMessage: 'Refresh failed',
    });
    expect(await screen.findByTestId('message-user')).toHaveTextContent('Still here');
    expect(screen.queryByTestId('history-error')).toBeNull();
  });
});
