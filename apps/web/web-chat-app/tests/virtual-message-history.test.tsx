import { createRef, useRef } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { VirtualMessageHistory, type MessageHistoryHandle } from "@/features/chat/virtual-message-history";
import type { ChatMessage } from "@/features/chat/api";

const history = createRef<MessageHistoryHandle>();
const renderRow = vi.fn((message: ChatMessage, index: number) => <p>{message.text} / row {index}</p>);
const rows = (start: number, end: number) => Array.from({ length: end - start }, (_, i) => ({
  id: `m${start + i}`, sequence: start + i + 1,
  conversation_id: "chat", sender_member_id: "peer", type: "TEXT", text: `Message ${start + i}`,
  status: "ACTIVE", created_at: "2026-10-01T12:00:00Z",
})) as ChatMessage[];

function Harness({ messages, draft = "", initialAtLatest = false }: { messages: ChatMessage[]; draft?: string; initialAtLatest?: boolean }) {
  const scroller = useRef<HTMLDivElement>(null);
  return <><input aria-label="Draft" value={draft} readOnly /><div data-testid="scroller" ref={scroller}>
    <VirtualMessageHistory ref={history} initialAtLatest={initialAtLatest} messages={messages} scroller={scroller} header={null}>{renderRow}</VirtualMessageHistory>
  </div></>;
}

beforeEach(() => {
  renderRow.mockClear();
  // JSDOM has no layout. Supply a fixed viewport and actual row measurements;
  // the real TanStack range, anchoring and scrolling implementation runs here.
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (this: HTMLElement) { return this.dataset.testid === "scroller" ? 600 : 0; });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) { return this.hasAttribute("data-index") ? 88 : 0; });
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (this: HTMLElement) {
    return Number.parseFloat(this.querySelector<HTMLElement>("[data-virtual-history]")?.style.height ?? "0") || 0;
  });
  vi.stubGlobal("ResizeObserver", class {
    
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  Object.defineProperty(HTMLElement.prototype, "scrollTo", { configurable: true, value: function (this: HTMLElement, options: ScrollToOptions | number) {
    const next = typeof options === "number" ? options : options.top ?? 0;
    const previous = this.scrollTop;
    this.scrollTop = Math.max(0, Math.min(next, this.scrollHeight - this.clientHeight));
    if (this.scrollTop !== previous) queueMicrotask(() => this.dispatchEvent(new Event("scroll")));
  }});
});
afterEach(() => vi.unstubAllGlobals());

function viewport() { return screen.getByTestId("scroller"); }
function item(id: string) { return viewport().querySelector<HTMLElement>(`[data-virtual-message-id="${id}"]`); }
function position(id: string) { return Number.parseFloat(item(id)!.style.top) - viewport().scrollTop; }

it("mounts a bounded window for 1000 messages and reaches an unmounted unread row", async () => {
  render(<Harness messages={rows(0, 1000)} />);
  await waitFor(() => expect(item("m0")).toBeTruthy());
  const mounted = viewport().querySelectorAll("[data-virtual-message-id]").length;
  expect(mounted).toBeLessThan(40);
  expect(item("m700")).toBeNull();
  act(() => { expect(history.current!.scrollToMessage("m700")).toBe(true); });
  await waitFor(() => expect(item("m700")).toBeTruthy());
  expect(position("m700")).toBeGreaterThanOrEqual(0);
  expect(position("m700")).toBeLessThan(600);
  expect(screen.getByText("Message 700 / row 700")).toBeTruthy();
  expect(history.current!.scrollToMessage("deleted-or-unloaded")).toBe(false);
});

it("preserves the visible message and offset when an older page is prepended", async () => {
  const view = render(<Harness messages={rows(100, 200)} />);
  await waitFor(() => expect(item("m100")).toBeTruthy());
  act(() => history.current!.scrollToMessage("m150"));
  await waitFor(() => expect(item("m150")).toBeTruthy());
  const before = position("m150");
  view.rerender(<Harness messages={rows(50, 200)} />);
  await waitFor(() => expect(position("m150")).toBeCloseTo(before, 0));
  expect(viewport().scrollTop).toBeGreaterThan(50 * 88);
});

it("does not pull older-history readers down on append, but follows new messages at the end", async () => {
  const view = render(<Harness messages={rows(0, 200)} />);
  await waitFor(() => expect(item("m0")).toBeTruthy());
  act(() => history.current!.scrollToMessage("m100"));
  await waitFor(() => expect(item("m100")).toBeTruthy());
  const before = viewport().scrollTop;
  view.rerender(<Harness messages={rows(0, 201)} />);
  await waitFor(() => expect(viewport().scrollTop).toBe(before));
  act(() => history.current!.scrollToLatest());
  await waitFor(() => expect(item("m200")).toBeTruthy());
  view.rerender(<Harness messages={rows(0, 202)} />);
  await waitFor(() => expect(item("m201")).toBeTruthy());
  await waitFor(() => expect(viewport().scrollHeight - viewport().scrollTop - 600).toBeCloseTo(0, 0));
});

it("does not render history rows again for an unrelated composer draft change", async () => {
  const messages = rows(0, 1000);
  const view = render(<Harness messages={messages} />);
  await waitFor(() => expect(item("m0")).toBeTruthy());
  const before = renderRow.mock.calls.length;
  view.rerender(<Harness messages={messages} draft="Typing a reply" />);
  expect(renderRow.mock.calls.length).toBe(before);
  expect(screen.getByRole("textbox", { name: "Draft" })).toHaveProperty("value", "Typing a reply");
});


it("opens asynchronously loaded history at the latest message without waiting for realtime", async () => {
  const view = render(<Harness messages={[]} initialAtLatest />);
  view.rerender(<Harness messages={rows(0, 150)} initialAtLatest />);
  await waitFor(() => expect(item("m149")).toBeTruthy());
  await waitFor(() => expect(viewport().scrollHeight - viewport().scrollTop - 600).toBeCloseTo(0, 0));
});
