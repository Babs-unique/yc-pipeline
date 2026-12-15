export interface HttpOptions extends RequestInit {
  timeoutMs?: number;
  attempts?: number;
  baseDelayMs?: number;
  retry429?: boolean;
  jitter?: boolean;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function retryDelayMs(
  response: Response | undefined,
  attempt: number,
  baseDelayMs: number,
  jitter: boolean,
): number {
  if (response?.status === 429) {
    const retryAfter = response.headers.get("retry-after");
    if (retryAfter) {
      const seconds = Number(retryAfter);
      if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
      const dateDelay = Date.parse(retryAfter) - Date.now();
      if (Number.isFinite(dateDelay) && dateDelay > 0) return dateDelay;
    }
  }
  const exponential = baseDelayMs * 2 ** attempt;
  return jitter ? Math.ceil(exponential * (0.75 + Math.random() * 0.5)) : exponential;
}

export async function fetchWithRetry(
  input: string | URL,
  options: HttpOptions = {},
): Promise<Response> {
  const {
    timeoutMs = 10_000,
    attempts = 3,
    baseDelayMs = 300,
    retry429 = true,
    jitter = true,
    ...request
  } = options;
  let lastError: Error | undefined;

  for (let attempt = 0; attempt < attempts; attempt++) {
    const controller = new AbortController();
    const externalSignal = request.signal;
    const abort = () => controller.abort(externalSignal?.reason);
    externalSignal?.addEventListener("abort", abort, { once: true });
    const timeout = setTimeout(() => controller.abort(new Error("Request timed out")), timeoutMs);
    try {
      const response = await fetch(input, { ...request, signal: controller.signal });
      if (response.status === 401 || response.status === 403) return response;
      if (response.status === 429 && !retry429) return response;
      if (response.status < 500 && response.status !== 429) return response;
      lastError = new Error(`HTTP ${response.status}`);
      if (attempt === attempts - 1) return response;
      await response.body?.cancel();
      await sleep(retryDelayMs(response, attempt, baseDelayMs, jitter));
      continue;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      if (attempt === attempts - 1) break;
    } finally {
      clearTimeout(timeout);
      externalSignal?.removeEventListener("abort", abort);
    }
    await sleep(retryDelayMs(undefined, attempt, baseDelayMs, jitter));
  }
  throw lastError ?? new Error("Request failed without an error");
}
