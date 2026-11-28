const BLOCKING_SELECTOR = [
  "[role='menu']",
  "[role='listbox']",
  "[role='dialog']",
  "[role='search']",
  "[role='searchbox']",
  "input",
  "textarea",
  "select",
].join(",");

export function shouldRestoreComposerFocus(
  active: Element | null,
  composer: HTMLTextAreaElement | null,
): boolean {
  if (!composer) return false;
  if (!active || active === document.body || active === document.documentElement) {
    return true;
  }
  if (active === composer || composer.contains(active)) return true;
  if (active instanceof HTMLElement) {
    const send =
      active.getAttribute("aria-label") === "Send" ||
      active.getAttribute("type") === "submit";
    if (send && composer.form && composer.form.contains(active)) return true;
    if (active.closest(BLOCKING_SELECTOR)) return false;
  }
  return false;
}

export function placeCaretAtEnd(field: HTMLTextAreaElement): void {
  const end = field.value.length;
  field.setSelectionRange(end, end);
}
