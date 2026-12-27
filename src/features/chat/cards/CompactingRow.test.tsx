import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { compactingItem } from '../../../test/factories';
import { CompactingRow } from './CompactingRow';

describe('CompactingRow', () => {
  it('renders the compacted notice with the item id', () => {
    render(<CompactingRow item={compactingItem({ id: 'compacting:0' })} />);
    const row = screen.getByTestId('compacting-row');
    expect(row).toHaveAttribute('data-item-id', 'compacting:0');
    expect(row).toHaveTextContent('Conversation context compacted');
  });
});
