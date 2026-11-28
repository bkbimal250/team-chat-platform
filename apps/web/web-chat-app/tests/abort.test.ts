import { describe, expect, it } from "vitest";
import {
  abortError,
  isAbortError,
  safeAbort,
} from "../workspace/lib/api/abort";

describe("abort helpers", () => {
  it("treats Next.js cancelled string rejections as aborts", () => {
    expect(isAbortError("cancelled")).toBe(true);
    expect(isAbortError("The operation was aborted.")).toBe(true);
    expect(isAbortError(abortError())).toBe(true);
    expect(isAbortError(new DOMException("Aborted", "AbortError"))).toBe(true);
    expect(isAbortError(Object.assign(new Error("Fetch aborted"), { name: "AbortError" }))).toBe(true);
    expect(isAbortError(new Error("Fetch aborted"))).toBe(false);
    expect(isAbortError(new Error("The request was aborted by the server"))).toBe(false);
    expect(isAbortError(Object.assign(new Error("The request timed out"), { name: "TimeoutError" }))).toBe(false);
    expect(isAbortError(new Error("Network down"))).toBe(false);
  });

  it("aborts with AbortError instead of a raw cancelled string", () => {
    const controller = new AbortController();
    safeAbort(controller);
    expect(controller.signal.aborted).toBe(true);
    expect(isAbortError(controller.signal.reason)).toBe(true);
    expect(controller.signal.reason).not.toBe("cancelled");
  });
});
