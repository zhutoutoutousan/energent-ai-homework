import {
  BookOpen,
  Bot,
  Check,
  ChevronDown,
  CircleHelp,
  FilePen,
  FileText,
  FolderDown,
  FolderSearch,
  ListChecks,
  Loader2,
  ScrollText,
  Search,
  Terminal,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useId, useState } from 'react';
import { cn } from '../../../lib/cn';
import { formatDuration } from '../../../lib/format';
import { isSafeUrl } from '../../../lib/url';
import type { ToolItem, ToolStatus } from '../../events/timelineTypes';

const ACTION_ICONS: Record<string, LucideIcon> = {
  command: Terminal,
  bash_output: ScrollText,
  read: FileText,
  write: FilePen,
  edit: FilePen,
  grep: Search,
  glob: FolderSearch,
  skill: BookOpen,
  todo: ListChecks,
  question: CircleHelp,
  present: FolderDown,
  agent: Bot,
};

function actionIcon(action: string): LucideIcon {
  return ACTION_ICONS[action] ?? Wrench;
}

function StatusIcon({ status }: { status: ToolStatus }) {
  if (status === 'running') return <Loader2 size={14} className="animate-spin text-primary" aria-hidden="true" />;
  if (status === 'failed') return <X size={14} className="text-destructive" aria-hidden="true" />;
  return <Check size={14} className="text-success" aria-hidden="true" />;
}

/**
 * Collapsible activity row for a tool call. Commands, outputs, result text,
 * touched paths and URLs live behind the toggle so long transcripts stay scannable.
 */
export function ToolActivityRow({ item }: { item: ToolItem }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const Icon = actionIcon(item.action);
  const failed = item.status === 'failed';
  const running = item.status === 'running';

  const hasDetails =
    item.command !== undefined ||
    item.output !== undefined ||
    item.resultText !== undefined ||
    (item.paths !== undefined && item.paths.length > 0) ||
    item.url !== undefined;

  const paths = item.paths ?? [];

  return (
    <section
      data-testid="tool-row"
      data-item-id={item.id}
      data-action={item.action}
      data-status={item.status}
      className={cn(
        'overflow-hidden rounded-xl border shadow-2xs transition-colors',
        failed ? 'border-destructive/35 bg-destructive/5' : 'border-border/70 bg-card/70',
      )}
    >
      <button
        type="button"
        onClick={() => { setOpen((value) => !value); }}
        aria-expanded={open}
        aria-controls={hasDetails ? panelId : undefined}
        data-testid="tool-toggle"
        className="flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-muted/40"
      >
        <span
          className={cn(
            'grid h-6 w-6 shrink-0 place-items-center rounded-md',
            failed ? 'bg-destructive/12 text-destructive' : 'bg-muted text-muted-foreground',
          )}
          aria-hidden="true"
        >
          <Icon size={13} />
        </span>
        <span
          className={cn(
            'min-w-0 flex-1 truncate text-[13px] leading-snug',
            running ? 'text-foreground' : failed ? 'text-destructive' : 'text-foreground/90',
          )}
          title={item.label}
        >
          {item.label}
        </span>
        {typeof item.durationMs === 'number' ? (
          <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{formatDuration(item.durationMs)}</span>
        ) : null}
        <StatusIcon status={item.status} />
        <span className="sr-only">{item.status}</span>
        <ChevronDown
          size={14}
          className={cn('shrink-0 text-muted-foreground/70 transition-transform', open && 'rotate-180')}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div id={panelId} data-testid="tool-details" className="space-y-2.5 border-t border-border/60 px-3 py-2.5 text-xs">
          {item.command !== undefined ? (
            <div>
              <p className="mb-1 text-[10.5px] font-semibold tracking-wide text-muted-foreground uppercase">Command</p>
              <pre className="scrollbar-thin max-h-48 overflow-auto rounded-lg bg-[#0f172a] p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-slate-200">
                <span className="text-emerald-400 select-none">$ </span>
                {item.command}
              </pre>
            </div>
          ) : null}
          {item.output !== undefined && item.output.length > 0 ? (
            <div>
              <p className="mb-1 text-[10.5px] font-semibold tracking-wide text-muted-foreground uppercase">Output</p>
              <pre className="scrollbar-thin max-h-64 overflow-auto rounded-lg bg-[#0f172a] p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-slate-200">
                {item.output}
              </pre>
            </div>
          ) : null}
          {item.resultText !== undefined && item.resultText.length > 0 ? (
            <div>
              <p className="mb-1 text-[10.5px] font-semibold tracking-wide text-muted-foreground uppercase">
                {failed ? 'Error' : 'Result'}
              </p>
              <pre
                className={cn(
                  'scrollbar-thin max-h-64 overflow-auto rounded-lg p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words',
                  failed ? 'bg-destructive/10 text-destructive' : 'bg-muted/60 text-foreground/90',
                )}
              >
                {item.resultText}
              </pre>
            </div>
          ) : null}
          {paths.length > 0 ? (
            <div>
              <p className="mb-1 text-[10.5px] font-semibold tracking-wide text-muted-foreground uppercase">
                {paths.length === 1 ? 'Path' : 'Paths'}
              </p>
              <ul className="space-y-0.5">
                {paths.map((path) => (
                  <li key={path} className="truncate rounded bg-muted/50 px-2 py-1 font-mono text-[11px] text-foreground/90" title={path}>
                    {path}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {item.url !== undefined ? (
            isSafeUrl(item.url) ? (
              <a
                href={item.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex max-w-full truncate text-xs font-medium text-primary hover:underline"
              >
                {item.url}
              </a>
            ) : (
              <span
                data-testid="tool-url-unsafe"
                title={item.url}
                className="inline-flex max-w-full truncate font-mono text-xs text-muted-foreground"
              >
                {item.url}
              </span>
            )
          ) : null}
          {!hasDetails ? (
            <p className="text-muted-foreground">
              No details were recorded for this call{item.detail ? ` (${item.detail})` : ''}.
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
