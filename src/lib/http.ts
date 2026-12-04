export interface HttpOptions extends RequestInit {
  timeoutMs?: number;
  attempts?: number;
  baseDelayMs?: number;
  retry429?: boolean;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function fetchWithRetry(
  input: string | URL,
  options: HttpOptions = {},
): Promise<Response> {
  const {
    timeoutMs = 10_000,
    attempts = 3,
    baseDelayMs = 300,
    retry429 = true,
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
      if (response.status < 500 && (response.status !== 429 || !retry429)) return response;
      lastError = new Error(`HTTP ${response.status}`);
      if (attempt === attempts - 1) return response;
      await response.body?.cancel();
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      if (attempt === attempts - 1) break;
    } finally {
      clearTimeout(timeout);
      externalSignal?.removeEventListener("abort", abort);
    }
    await sleep(baseDelayMs * 2 ** attempt);
  }
  throw lastError ?? new Error("Request failed without an error");
}
