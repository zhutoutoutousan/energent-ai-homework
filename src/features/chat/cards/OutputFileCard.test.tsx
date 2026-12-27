import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileKind } from '../../events/timelineTypes';
import { deliverableFile, fileItem } from '../../../test/factories';
import { useRunStore } from '../../run/runStore';
import { OutputFileCard } from './OutputFileCard';

vi.mock('../../files/ModelViewer3D', async () => {
  const { createElement } = await import('react');
  return {
    default: ({ fileName }: { fileName: string }) =>
      createElement('div', { 'data-testid': 'model-viewer-stub' }, `Viewer: ${fileName}`),
  };
});

beforeEach(() => {
  localStorage.clear();
  useRunStore.getState().resetAll();
});

describe('OutputFileCard', () => {
  it('renders file metadata, open link and download link', () => {
    const file = deliverableFile({
      id: 'tool:present:1',
      name: 'render.png',
      kind: 'png',
      path: '/outputs/render.png',
      url: 'https://cdn.example.test/render.png',
      description: 'Front view',
    });
    render(<OutputFileCard item={fileItem({ id: 'file:1', file })} />);
    const card = screen.getByTestId('file-card');
    expect(card).toHaveAttribute('data-file-kind', 'png');
    expect(card).toHaveAccessibleName('Deliverable render.png');
    expect(card).toHaveTextContent('render.png');
    expect(card).toHaveTextContent('Image · Front view');
    expect(card).toHaveTextContent('/outputs/render.png');

    const open = screen.getByRole('link', { name: 'Open original render.png' });
    expect(open).toHaveAttribute('href', 'https://cdn.example.test/render.png');
    expect(open).toHaveAttribute('target', '_blank');
    expect(open).toHaveAttribute('rel', 'noreferrer');

    const download = screen.getByRole('link', { name: 'Download render.png' });
    expect(download).toHaveAttribute('href', 'https://cdn.example.test/render.png');
    expect(download).toHaveAttribute('download', 'render.png');
  });

  it.each(['javascript:alert(1)', 'data:image/svg+xml,<svg onload=alert(1)>'])(
    'renders an unsafe deliverable URL (%s) as plain text with no open or download links',
    (url) => {
      const file = deliverableFile({
        id: 'tool:present:unsafe',
        name: 'render.png',
        kind: 'png',
        url,
      });
      render(<OutputFileCard item={fileItem({ id: 'file:unsafe', file })} />);
      const card = screen.getByTestId('file-card');
      expect(screen.queryByTestId('file-open')).toBeNull();
      expect(screen.queryByTestId('file-download')).toBeNull();
      expect(card.querySelectorAll('a[href]')).toHaveLength(0);
      expect(screen.getByTestId('file-url-unsafe')).toHaveTextContent(url);
    },
  );

  it.each<FileKind>(['png', 'step', '3mf'])('shows a Preview button for %s files', (kind) => {
    const name = `output.${kind}`;
    render(
      <OutputFileCard
        item={fileItem({ id: `f-${kind}`, file: deliverableFile({ id: 'd1', name, kind }) })}
      />,
    );
    expect(screen.getByTestId('file-preview')).toHaveAccessibleName(`Preview ${name}`);
  });

  it.each<FileKind>(['zip', 'csv', 'pdf', 'md', 'doc', 'sheet', 'other'])(
    'hides the Preview button for non-previewable %s files',
    (kind) => {
      const name = `output.${kind}`;
      render(
        <OutputFileCard
          item={fileItem({ id: `f-${kind}`, file: deliverableFile({ id: 'd1', name, kind }) })}
        />,
      );
      expect(screen.queryByTestId('file-preview')).toBeNull();
      expect(screen.getByTestId('file-open')).toBeInTheDocument();
      expect(screen.getByTestId('file-download')).toBeInTheDocument();
    },
  );

  it('opens the image preview dialog with the image and closes with the close button', async () => {
    const user = userEvent.setup();
    const file = deliverableFile({
      id: 'd2',
      name: 'render.png',
      kind: 'png',
      url: 'https://cdn.example.test/render.png',
    });
    render(<OutputFileCard item={fileItem({ id: 'file:2', file })} />);
    await user.click(screen.getByTestId('file-preview'));

    const dialog = screen.getByTestId('file-preview-dialog');
    expect(dialog).toHaveAttribute('role', 'dialog');
    expect(dialog).toHaveAccessibleName('Preview render.png');
    const img = screen.getByTestId('preview-image');
    expect(img).toHaveAttribute('src', 'https://cdn.example.test/render.png');
    expect(img).toHaveAttribute('alt', 'Preview of render.png');
    expect(img.closest('a')).toHaveAttribute('href', 'https://cdn.example.test/render.png');

    const openOriginal = screen.getByTestId('preview-open-original');
    expect(openOriginal).toHaveAttribute('href', 'https://cdn.example.test/render.png');
    expect(openOriginal).toHaveAttribute('target', '_blank');
    const download = screen.getByTestId('preview-download');
    expect(download).toHaveAttribute('href', 'https://cdn.example.test/render.png');
    expect(download).toHaveAttribute('download', 'render.png');

    await user.click(screen.getByRole('button', { name: 'Close preview' }));
    expect(screen.queryByTestId('file-preview-dialog')).toBeNull();
  });

  it('closes the preview on Escape', async () => {
    const user = userEvent.setup();
    render(
      <OutputFileCard
        item={fileItem({
          id: 'file:3',
          file: deliverableFile({ id: 'd3', name: 'view.png', kind: 'png' }),
        })}
      />,
    );
    await user.click(screen.getByTestId('file-preview'));
    expect(screen.getByTestId('file-preview-dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('file-preview-dialog')).toBeNull();
  });

  it('closes the preview on backdrop mousedown but not on dialog mousedown', async () => {
    const user = userEvent.setup();
    render(
      <OutputFileCard
        item={fileItem({
          id: 'file:4',
          file: deliverableFile({ id: 'd4', name: 'view.png', kind: 'png' }),
        })}
      />,
    );
    await user.click(screen.getByTestId('file-preview'));
    const dialog = screen.getByTestId('file-preview-dialog');
    fireEvent.mouseDown(dialog);
    expect(screen.getByTestId('file-preview-dialog')).toBeInTheDocument();
    const backdrop = dialog.parentElement;
    if (!backdrop) throw new Error('Expected preview backdrop element');
    fireEvent.mouseDown(backdrop);
    expect(screen.queryByTestId('file-preview-dialog')).toBeNull();
  });

  it('opens the 3D viewer for step files and shows the procedural note', async () => {
    const user = userEvent.setup();
    render(
      <OutputFileCard
        item={fileItem({
          id: 'file:5',
          file: deliverableFile({ id: 'd5', name: 'bracket.step', kind: 'step' }),
        })}
      />,
    );
    await user.click(screen.getByTestId('file-preview'));
    const viewer = await screen.findByTestId('model-viewer-stub');
    expect(viewer).toHaveTextContent('Viewer: bracket.step');
    const dialog = screen.getByTestId('file-preview-dialog');
    expect(within(dialog).getByText(/Procedural WebGL preview/)).toBeInTheDocument();
    expect(within(dialog).getByText('STEP model')).toBeInTheDocument();
  });

  it('opens the 3D viewer for 3mf files', async () => {
    const user = userEvent.setup();
    render(
      <OutputFileCard
        item={fileItem({
          id: 'file:6',
          file: deliverableFile({ id: 'd6', name: 'body.3mf', kind: '3mf' }),
        })}
      />,
    );
    await user.click(screen.getByTestId('file-preview'));
    expect(await screen.findByTestId('model-viewer-stub')).toHaveTextContent('Viewer: body.3mf');
  });
});
