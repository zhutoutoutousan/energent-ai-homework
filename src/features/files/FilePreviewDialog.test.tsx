import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { deliverableFile } from '../../test/factories';
import { FilePreviewDialog } from './FilePreviewDialog';

vi.mock('./ModelViewer3D', async () => {
  const { createElement } = await import('react');
  return {
    default: ({ fileName }: { fileName: string }) =>
      createElement('div', { 'data-testid': 'model-viewer-stub' }, `Viewer: ${fileName}`),
  };
});

describe('FilePreviewDialog', () => {
  it('shows an image preview inside an external link for png files', () => {
    const file = deliverableFile({
      id: 'd1',
      name: 'render.png',
      kind: 'png',
      url: 'https://cdn.example.test/render.png',
    });
    render(<FilePreviewDialog file={file} onClose={() => undefined} />);
    const dialog = screen.getByTestId('file-preview-dialog');
    expect(dialog).toHaveAttribute('role', 'dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleName('Preview render.png');
    const img = screen.getByTestId('preview-image');
    expect(img).toHaveAttribute('src', 'https://cdn.example.test/render.png');
    expect(img).toHaveAttribute('alt', 'Preview of render.png');
    const link = img.closest('a');
    expect(link).toHaveAttribute('href', 'https://cdn.example.test/render.png');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('title', 'Open original image');
  });

  it.each([
    { kind: 'csv' as const, label: 'csv data' },
    { kind: 'zip' as const, label: 'archive' },
    { kind: 'pdf' as const, label: 'pdf' },
    { kind: 'md' as const, label: 'markdown' },
    { kind: 'doc' as const, label: 'document' },
    { kind: 'sheet' as const, label: 'spreadsheet' },
    { kind: 'other' as const, label: 'file' },
  ])('shows the no-inline-preview note for $kind files', ({ kind, label }) => {
    const file = deliverableFile({ id: `d-${kind}`, name: `out.${kind}`, kind });
    render(<FilePreviewDialog file={file} onClose={() => undefined} />);
    expect(screen.getByText(`No inline preview for ${label} files`)).toBeInTheDocument();
    expect(
      screen.getByText('Open or download the original from the delivery URL below.'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('preview-image')).toBeNull();
  });

  it('renders open-original and download links with the right attributes', () => {
    const file = deliverableFile({
      id: 'd2',
      name: 'model.step',
      kind: 'step',
      url: 'https://cdn.example.test/model.step',
      description: 'Actuator bracket',
    });
    render(<FilePreviewDialog file={file} onClose={() => undefined} />);
    const dialog = screen.getByTestId('file-preview-dialog');
    expect(dialog).toHaveTextContent('model.step');
    expect(dialog).toHaveTextContent('STEP model · Actuator bracket');
    const open = screen.getByTestId('preview-open-original');
    expect(open).toHaveAttribute('href', 'https://cdn.example.test/model.step');
    expect(open).toHaveAttribute('target', '_blank');
    expect(open).toHaveAttribute('rel', 'noreferrer');
    expect(open).toHaveAttribute('title', 'Open original model.step');
    const download = screen.getByTestId('preview-download');
    expect(download).toHaveAttribute('href', 'https://cdn.example.test/model.step');
    expect(download).toHaveAttribute('download', 'model.step');
    expect(download).toHaveAttribute('title', 'Download model.step');
  });

  it('loads the lazy 3D viewer for step files', async () => {
    const file = deliverableFile({ id: 'd3', name: 'bracket.step', kind: 'step' });
    render(<FilePreviewDialog file={file} onClose={() => undefined} />);
    expect(await screen.findByTestId('model-viewer-stub')).toHaveTextContent('Viewer: bracket.step');
  });

  it('calls onClose from the close button, Escape and the backdrop', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <FilePreviewDialog
        file={deliverableFile({ id: 'd4', name: 'render.png', kind: 'png' })}
        onClose={onClose}
      />,
    );
    const close = screen.getByRole('button', { name: 'Close preview' });
    await user.click(close);
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'Enter' });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);

    const dialog = screen.getByTestId('file-preview-dialog');
    fireEvent.mouseDown(dialog);
    expect(onClose).toHaveBeenCalledTimes(2);
    const backdrop = dialog.parentElement;
    if (!backdrop) throw new Error('Expected preview backdrop element');
    fireEvent.mouseDown(backdrop);
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('does not steal focus back to Close when the parent re-renders with a new onClose', () => {
    const file = deliverableFile({ id: 'd7', name: 'render.png', kind: 'png' });
    const { rerender } = render(<FilePreviewDialog file={file} onClose={() => undefined} />);
    const open = screen.getByTestId('preview-open-original');
    open.focus();
    expect(document.activeElement).toBe(open);

    const latestOnClose = vi.fn();
    for (let tick = 0; tick < 3; tick += 1) {
      rerender(<FilePreviewDialog file={file} onClose={tick === 2 ? latestOnClose : () => undefined} />);
      expect(document.activeElement).toBe(open);
    }

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(latestOnClose).toHaveBeenCalledTimes(1);
  });

  it.each(['javascript:alert(1)', 'data:image/svg+xml,<svg onload=alert(1)>'])(
    'renders unsafe URL %s as plain text and leaves it out of href and src attributes',
    (url) => {
      render(
        <FilePreviewDialog
          file={deliverableFile({ id: 'd-unsafe', name: 'render.png', kind: 'png', url })}
          onClose={() => undefined}
        />,
      );
      const dialog = screen.getByTestId('file-preview-dialog');
      expect(dialog.querySelectorAll('[href], [src]')).toHaveLength(0);
      expect(screen.queryByTestId('preview-image')).toBeNull();
      expect(screen.queryByTestId('preview-open-original')).toBeNull();
      expect(screen.queryByTestId('preview-download')).toBeNull();
      expect(screen.getByTestId('preview-unsafe-url')).toHaveTextContent(url);
    },
  );

  it('skips the 3D viewer when a step file has an unsafe URL', () => {
    render(
      <FilePreviewDialog
        file={deliverableFile({
          id: 'd-unsafe-step',
          name: 'bracket.step',
          kind: 'step',
          url: 'vbscript:msgbox(1)',
        })}
        onClose={() => undefined}
      />,
    );
    expect(screen.getByTestId('preview-unsafe-url')).toHaveTextContent('vbscript:msgbox(1)');
    expect(screen.queryByTestId('model-viewer-stub')).toBeNull();
    expect(screen.queryByTestId('model-viewer-fallback')).toBeNull();
  });

  it('focuses the close button on mount and locks body scroll until unmount', () => {
    document.body.style.overflow = '';
    const { unmount } = render(
      <FilePreviewDialog
        file={deliverableFile({ id: 'd5', name: 'render.png', kind: 'png' })}
        onClose={() => undefined}
      />,
    );
    const close = screen.getByRole('button', { name: 'Close preview' });
    expect(document.activeElement).toBe(close);
    expect(document.body.style.overflow).toBe('hidden');
    unmount();
    expect(document.body.style.overflow).toBe('');
  });

  it('removes the Escape listener on unmount', () => {
    const onClose = vi.fn();
    const { unmount } = render(
      <FilePreviewDialog
        file={deliverableFile({ id: 'd6', name: 'render.png', kind: 'png' })}
        onClose={onClose}
      />,
    );
    unmount();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });
});
