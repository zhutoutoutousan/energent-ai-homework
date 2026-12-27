import { Download, ExternalLink, Eye } from 'lucide-react';
import { useState } from 'react';
import { cn } from '../../../lib/cn';
import { isSafeUrl } from '../../../lib/url';
import type { FileItem } from '../../events/timelineTypes';
import { FilePreviewDialog } from '../../files/FilePreviewDialog';
import { canPreview, KIND_META } from '../../files/kindMeta';

/** Deliverable card for a `present` tool result — one card per output file. */
export function OutputFileCard({ item }: { item: FileItem }) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const { file } = item;
  const meta = KIND_META[file.kind];
  const Icon = meta.icon;
  const previewable = canPreview(file);
  const safeUrl = isSafeUrl(file.url);

  return (
    <>
      <section
        data-testid="file-card"
        data-file-kind={file.kind}
        aria-label={`Deliverable ${file.name}`}
        className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-2xs"
      >
        <div className="flex items-center gap-3 px-4 py-3">
          <span className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-xl', meta.tint)} aria-hidden="true">
            <Icon size={19} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium" title={file.name}>
              {file.name}
            </p>
            <p className="truncate text-xs text-muted-foreground" title={file.path}>
              {meta.label}
              {file.description ? ` · ${file.description}` : ''}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {previewable ? (
              <button
                type="button"
                onClick={() => { setPreviewOpen(true); }}
                aria-label={`Preview ${file.name}`}
                data-testid="file-preview"
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium transition-colors hover:bg-muted"
              >
                <Eye size={13} aria-hidden="true" />
                <span className="hidden sm:inline">Preview</span>
              </button>
            ) : null}
            {safeUrl ? (
              <>
                <a
                  href={file.url}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Open original ${file.name}`}
                  title={`Open original ${file.name}`}
                  data-testid="file-open"
                  className="grid h-8 w-8 place-items-center rounded-lg border border-border bg-background text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <ExternalLink size={14} aria-hidden="true" />
                </a>
                <a
                  href={file.url}
                  download={file.name}
                  aria-label={`Download ${file.name}`}
                  title={`Download ${file.name}`}
                  data-testid="file-download"
                  className="grid h-8 w-8 place-items-center rounded-lg border border-border bg-background text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Download size={14} aria-hidden="true" />
                </a>
              </>
            ) : (
              <span
                data-testid="file-url-unsafe"
                title={file.url}
                className="max-w-40 truncate font-mono text-[10.5px] text-muted-foreground"
              >
                {file.url}
              </span>
            )}
          </div>
        </div>
        <p className="truncate border-t border-border/50 bg-muted/25 px-4 py-1.5 font-mono text-[10.5px] text-muted-foreground/90" title={file.path}>
          {file.path}
        </p>
      </section>
      {previewOpen ? <FilePreviewDialog file={file} onClose={() => { setPreviewOpen(false); }} /> : null}
    </>
  );
}
