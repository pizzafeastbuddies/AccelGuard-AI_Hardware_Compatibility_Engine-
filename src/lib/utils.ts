import type { Analysis } from '@shared/types';
import { analysisToMarkdown, reportFilename } from '@shared/report';

export function downloadText(filename: string, text: string, mime = 'text/plain'): void {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadMarkdown(analysis: Analysis): void {
  downloadText(reportFilename(analysis.project.name, analysis.createdAt), analysisToMarkdown(analysis), 'text/markdown');
}

export function printReport(): void {
  window.print();
}

export function classNames(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(' ');
}
