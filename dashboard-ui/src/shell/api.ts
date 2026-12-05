// Calls to the active server's control plane, `<base>mockserver/<path>`.
export interface Answer {
  status: number;
  text: string;
  headers: Headers;
}

/** The answer, or status 0 when nothing answered. */
export async function call(base: string, path: string, init: RequestInit = {}): Promise<Answer> {
  try {
    const response = await fetch(`${base}mockserver/${path}`, { cache: 'no-store', ...init });
    return { status: response.status, text: await response.text(), headers: response.headers };
  } catch {
    return { status: 0, text: '', headers: new Headers() };
  }
}

export function json<T = unknown>(answer: Answer): T | undefined {
  try {
    return JSON.parse(answer.text) as T;
  } catch {
    return undefined;
  }
}

/** Runs `task` now and every `ms` while the tab is shown; stops when the returned function is called. */
export function poll(task: () => void | Promise<void>, ms: number): () => void {
  let timer: number | undefined;
  let stopped = false;
  const run = async () => {
    if (stopped) return;
    if (document.visibilityState !== 'hidden') await task();
    if (!stopped) timer = window.setTimeout(run, ms);
  };
  const shown = () => {
    if (document.visibilityState === 'visible' && !stopped) {
      window.clearTimeout(timer);
      void run();
    }
  };
  document.addEventListener('visibilitychange', shown);
  void run();
  return () => {
    stopped = true;
    window.clearTimeout(timer);
    document.removeEventListener('visibilitychange', shown);
  };
}
