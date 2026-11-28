export function isAbortError(error: unknown): boolean {
  if (!error) return false;
  if (typeof error === "string") {
    return /^(cancelled|canceled|aborted|the operation was aborted\.?)$/i.test(
      error.trim(),
    );
  }
  if (error instanceof DOMException && error.name === "AbortError") return true;
  if (error instanceof Error && error.name === "AbortError") return true;
  if (
    typeof error === "object" &&
    "name" in error &&
    error.name === "AbortError"
  )
    return true;
  return false;
}

export function abortError(message = "The operation was aborted."): DOMException {
  return new DOMException(message, "AbortError");
}

/** Cancel in-flight fetches without leaking a string rejection to Next.js. */
export function safeAbort(
  controller: AbortController | null | undefined,
  reason: unknown = abortError(),
) {
  if (!controller || controller.signal.aborted) return;
  try {
    controller.abort(reason);
  } catch {
    /* Some runtimes throw synchronously when aborting; ignore. */
  }
}
