// What the Library's tabs share: saving text or bytes as a file, and the server's error text.
import { json, type Answer } from '../../shell/api.ts';
import { readableError } from '../../lib/serverError.ts';

export function saveAs(name: string, type: string, data: BlobPart) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/** The server's reason for refusing, or the status when it gave none. */
export function reason(answer: Answer, unreachable: string): string {
  if (answer.status === 0) return unreachable;
  return json<{ error?: string }>(answer)?.error ?? (readableError(answer.text).points[0] || answer.text.trim() || `HTTP ${answer.status}`);
}
