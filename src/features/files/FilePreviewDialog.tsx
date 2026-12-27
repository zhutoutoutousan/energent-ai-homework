import { Download, ExternalLink, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef } from 'react';
import type { DeliverableFile } from '../events/timelineTypes';
import { ErrorBoundary } from '../../components/ErrorBoundary';
import { cn } from '../../lib/cn';
import { isSafeUrl } from '../../lib/url';
import { canPreview, isImageKind, KIND_META } from './kindMeta';

const ModelViewer3D = lazy(() => import('./ModelViewer3D'));

interface FilePreviewDialogProps {
  file: DeliverableFile;
  onClose: () => void;
}

/** In-app preview for delivered files. Originals always link out to the CDN URL. */
export function FilePreviewDialog({ file, onClose }: FilePreviewDialogProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  const meta = KIND_META[file.kind];
  const Icon = meta.icon;
  const previewable = canPreview(file);
  const safeUrl = isSafeUrl(file.url);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Mount-only: focus the close button once per open and keep the Escape listener
  // stable so parent re-renders (fresh inline onClose, run-clock ticks) never re-focus it.
  useEffect(() => {
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  let body;
  if (!safeUrl) {
    body = (
      <div className="flex flex-col items-center gap-2 px-6 py-12 text-center" data-testid="preview-unsafe-url">
        <p className="text-sm font-medium">This file link can't be opened safely</p>
        <p className="max-w-sm text-xs text-muted-foreground">
          Only http(s) links can be opened, downloaded or previewed. The delivered value is shown below as plain text.
        </p>
        <p className="max-w-full break-all rounded-lg bg-muted/60 px-2.5 py-1.5 font-mono text-[11px] text-foreground/90">
          {file.url}
        </p>
      </div>
    );
  } else if (!previewable) {
    body = (
      <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
        <span className={cn('grid h-12 w-12 place-items-center rounded-2xl', meta.tint)} aria-hidden="true">
          <Icon size={22} />
        </span>
        <p className="text-sm font-medium">No inline preview for {meta.label.toLowerCase()} files</p>
        <p className="max-w-sm text-xs text-muted-foreground">
          Open or download the original from the delivery URL below.
        </p>
      </div>
    );
  } else if (isImageKind(file.kind)) {
    body = (
      <a href={file.url} target="_blank" rel="noreferrer" title="Open original image">
        <img
          src={file.url}
          alt={`Preview of ${file.name}`}
          data-testid="preview-image"
          className="mx-auto max-h-[60vh] w-full rounded-xl border border-border bg-muted object-contain"
        />
      </a>
    );
  } else {
    body = (
      <div className="space-y-3">
        <ErrorBoundary
          label="3D preview"
          fallback={
            <div className="rounded-xl border border-border bg-muted/40 p-4" data-testid="model-viewer-fallback">
              <p className="text-sm font-medium">3D preview unavailable in this browser</p>
              <p className="mt-1 text-xs text-muted-foreground">
                WebGL could not be initialised. Open the original file from the link below instead.
              </p>
            </div>
          }
        >
          <Suspense
            fallback={
              <div className="ev-skeleton flex h-[340px] w-full items-center justify-center rounded-xl" role="status">
                <span className="text-xs text-muted-foreground">Loading 3D viewer…</span>
              </div>
            }
          >
            <ModelViewer3D fileName={file.name} />
          </Suspense>
        </ErrorBoundary>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Procedural WebGL preview — the official CDN does not allow cross-origin reads of the binary, so the original{' '}
          {meta.label} opens from its delivery URL.
        </p>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-sm sm:items-center sm:p-6"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Preview ${file.name}`}
        data-testid="file-preview-dialog"
        className="ev-fade-up flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border border-border bg-card shadow-2xl sm:rounded-2xl"
      >
        <header className="flex items-center gap-3 border-b border-border px-4 py-3">
          <span className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-xl', meta.tint)} aria-hidden="true">
            <Icon size={18} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-outfit text-sm font-semibold tracking-tight">{file.name}</h2>
            <p className="truncate text-xs text-muted-foreground">
              {meta.label}
              {file.description ? ` · ${file.description}` : ''}
            </p>
          </div>
          {safeUrl ? (
            <>
              <a
                href={file.url}
                target="_blank"
                rel="noreferrer"
                title={`Open original ${file.name}`}
                data-testid="preview-open-original"
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium transition-colors hover:bg-muted"
              >
                <ExternalLink size={13} aria-hidden="true" /> Open
              </a>
              <a
                href={file.url}
                download={file.name}
                title={`Download ${file.name}`}
                data-testid="preview-download"
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium transition-colors hover:bg-muted"
              >
                <Download size={13} aria-hidden="true" /> Download
              </a>
            </>
          ) : null}
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        <div className="scrollbar-thin min-h-0 flex-1 overflow-auto p-4">{body}</div>
      </div>
    </div>
  );
}
