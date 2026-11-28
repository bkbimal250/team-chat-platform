import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ChatScrollNav } from "../features/chat/chat-scroll-nav";

describe("ChatScrollNav", () => {
  it("hides when the viewport does not need navigation", () => {
    const { container } = render(
      <ChatScrollNav
        showTop={false}
        showLatest={false}
        pendingCount={0}
        onTop={vi.fn()}
        onLatest={vi.fn()}
        onFirstNew={vi.fn()}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("jumps to oldest, first unread, and latest from separate controls", () => {
    const onTop = vi.fn();
    const onLatest = vi.fn();
    const onFirstNew = vi.fn();
    render(
      <ChatScrollNav
        showTop
        showLatest
        pendingCount={3}
        onTop={onTop}
        onLatest={onLatest}
        onFirstNew={onFirstNew}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Scroll to oldest messages" }),
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: "3 new messages, jump to first unread",
      }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Scroll to latest messages" }),
    );

    expect(onTop).toHaveBeenCalledTimes(1);
    expect(onFirstNew).toHaveBeenCalledTimes(1);
    expect(onLatest).toHaveBeenCalledTimes(1);
    expect(screen.getByText("3")).toBeTruthy();
  });

  it("caps the unread badge at 99+", () => {
    render(
      <ChatScrollNav
        showTop={false}
        showLatest
        pendingCount={120}
        onTop={vi.fn()}
        onLatest={vi.fn()}
        onFirstNew={vi.fn()}
      />,
    );
    expect(screen.getByText("99+")).toBeTruthy();
  });
});
