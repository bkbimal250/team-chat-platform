import { describe, expect, it } from "vitest";
import {
  placeCaretAtEnd,
  shouldRestoreComposerFocus,
} from "../features/chat/composer-focus";

function mountComposer(value = "") {
  const form = document.createElement("form");
  const composer = document.createElement("textarea");
  composer.value = value;
  form.append(composer);
  document.body.append(form);
  return { form, composer };
}

describe("send focus retention", () => {
  it("keeps the caret in the composer after send from Enter or the Send button", () => {
    const { form, composer } = mountComposer("hello");
    composer.focus();
    expect(shouldRestoreComposerFocus(composer, composer)).toBe(true);

    const send = document.createElement("button");
    send.type = "submit";
    send.setAttribute("aria-label", "Send");
    form.append(send);
    expect(shouldRestoreComposerFocus(send, composer)).toBe(true);

    placeCaretAtEnd(composer);
    expect(composer.selectionStart).toBe(composer.value.length);
    expect(composer.selectionEnd).toBe(composer.value.length);
  });

  it("preserves composer focus on send failure and when focus already left the field", () => {
    const { composer } = mountComposer("draft stays");
    expect(shouldRestoreComposerFocus(document.body, composer)).toBe(true);
    expect(shouldRestoreComposerFocus(null, composer)).toBe(true);
  });

  it("does not steal focus from menus, search, dialogs or the emoji picker", () => {
    const { composer } = mountComposer();

    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    const item = document.createElement("button");
    menu.append(item);
    document.body.append(menu);
    expect(shouldRestoreComposerFocus(item, composer)).toBe(false);

    const search = document.createElement("input");
    search.setAttribute("role", "searchbox");
    document.body.append(search);
    expect(shouldRestoreComposerFocus(search, composer)).toBe(false);

    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    const close = document.createElement("button");
    dialog.append(close);
    document.body.append(dialog);
    expect(shouldRestoreComposerFocus(close, composer)).toBe(false);

    const picker = document.createElement("div");
    picker.setAttribute("role", "listbox");
    const emoji = document.createElement("button");
    picker.append(emoji);
    document.body.append(picker);
    expect(shouldRestoreComposerFocus(emoji, composer)).toBe(false);
  });
});
