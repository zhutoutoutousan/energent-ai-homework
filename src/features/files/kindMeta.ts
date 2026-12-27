import {
  Box,
  File,
  FileArchive,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Table2,
  type LucideIcon,
} from 'lucide-react';
import type { DeliverableFile, FileKind } from '../events/timelineTypes';

export interface KindMeta {
  label: string;
  icon: LucideIcon;
  tint: string;
}

export const KIND_META: Record<FileKind, KindMeta> = {
  step: { label: 'STEP model', icon: Box, tint: 'bg-sky-500/12 text-sky-600 dark:text-sky-400' },
  '3mf': { label: '3MF print', icon: Box, tint: 'bg-indigo-500/12 text-indigo-600 dark:text-indigo-400' },
  png: { label: 'Image', icon: ImageIcon, tint: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400' },
  zip: { label: 'Archive', icon: FileArchive, tint: 'bg-amber-500/15 text-amber-600 dark:text-amber-400' },
  csv: { label: 'CSV data', icon: Table2, tint: 'bg-teal-500/12 text-teal-600 dark:text-teal-400' },
  pdf: { label: 'PDF', icon: FileText, tint: 'bg-rose-500/12 text-rose-600 dark:text-rose-400' },
  md: { label: 'Markdown', icon: FileText, tint: 'bg-slate-500/12 text-slate-600 dark:text-slate-300' },
  doc: { label: 'Document', icon: FileText, tint: 'bg-blue-500/12 text-blue-600 dark:text-blue-400' },
  sheet: { label: 'Spreadsheet', icon: FileSpreadsheet, tint: 'bg-green-500/12 text-green-600 dark:text-green-400' },
  other: { label: 'File', icon: File, tint: 'bg-muted text-muted-foreground' },
};

export function isImageKind(kind: FileKind): boolean {
  return kind === 'png';
}

export function is3DKind(kind: FileKind): boolean {
  return kind === 'step' || kind === '3mf';
}

/** Images render inline; STEP/3MF open the lazy three.js viewer. */
export function canPreview(file: DeliverableFile): boolean {
  return isImageKind(file.kind) || is3DKind(file.kind);
}
