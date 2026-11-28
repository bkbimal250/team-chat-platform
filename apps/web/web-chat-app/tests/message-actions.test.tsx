import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { OverflowMenu } from "../components/ui/overflow-menu";
import { MessageHoverActions } from "../features/chat/message-hover-actions";

describe("OverflowMenu", () => {
  it("opens a portaled menu and hides the tooltip while open", () => {
    const onSelect = vi.fn();
    render(
      <OverflowMenu
        label="Message actions"
        items={[{ id: "copy", label: "Copy", onSelect }]}
      />,
    );
    const trigger = screen.getByRole("button", { name: "Message actions" });
    expect(
      screen.getByRole("tooltip", { hidden: true }).textContent,
    ).toBe("Message actions");
    fireEvent.click(trigger);
    expect(screen.getByRole("menu", { name: "Message actions" })).toBeTruthy();
    expect(screen.queryByRole("tooltip", { hidden: true })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: "Copy" }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("closes on Escape", () => {
    render(
      <OverflowMenu
        label="Conversation options"
        items={[{ id: "info", label: "Info", onSelect: vi.fn() }]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Conversation options" }));
    expect(screen.getByRole("menu")).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
  });
});

describe("MessageHoverActions", () => {
  const items = [
    { id: "reply", label: "Reply", onSelect: vi.fn() },
    { id: "copy", label: "Copy", onSelect: vi.fn() },
  ];

  it("mirrors sender and receiver alignment and keeps reactions out of the bubble", () => {
    const { rerender } = render(
      <div className="group">
        <MessageHoverActions
          outgoing
          menuItems={items}
          reactionEmojis={["👍", "❤️"]}
          onReact={vi.fn()}
          reacting={false}
          allowReact
        />
      </div>,
    );
    fireEvent.click(screen.getByRole("button", { name: "React" }));
    const picker = screen.getByRole("listbox", { name: "React" });
    expect(picker).toBeTruthy();
    expect(screen.queryByRole("tooltip", { hidden: true })).toBeNull();
    expect(screen.queryByRole("menu")).toBeNull();

    rerender(
      <div className="group">
        <MessageHoverActions
          outgoing={false}
          menuItems={items}
          reactionEmojis={["👍", "❤️"]}
          onReact={vi.fn()}
          reacting={false}
          allowReact
        />
      </div>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Message actions" }));
    expect(screen.getByRole("menu", { name: "Message actions" })).toBeTruthy();
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("hides react for deleted messages while keeping permitted actions", () => {
    render(
      <MessageHoverActions
        outgoing
        menuItems={[{ id: "info", label: "Info", onSelect: vi.fn() }]}
        reactionEmojis={["👍"]}
        onReact={vi.fn()}
        reacting={false}
        allowReact={false}
      />,
    );
    expect(screen.queryByRole("button", { name: "React" })).toBeNull();
    expect(screen.getByRole("button", { name: "Message actions" })).toBeTruthy();
  });
});
