import { describe, expect, it } from "vitest";
import { computePopoverPosition } from "../components/ui/anchored-popover";

const viewport = { width: 400, height: 300 };

describe("computePopoverPosition", () => {
  it("flips above the anchor when the menu would overflow the viewport bottom", () => {
    const placed = computePopoverPosition(
      { top: 260, bottom: 280, left: 300, right: 330 },
      { width: 176, height: 160 },
      { side: "bottom", align: "end", viewport },
    );
    expect(placed.side).toBe("top");
    expect(placed.top).toBeLessThan(260);
    expect(placed.left + 176).toBeLessThanOrEqual(400 - 8);
  });

  it("keeps start-aligned incoming menus inside the left edge", () => {
    const placed = computePopoverPosition(
      { top: 40, bottom: 64, left: 4, right: 28 },
      { width: 176, height: 80 },
      { side: "bottom", align: "start", viewport },
    );
    expect(placed.left).toBeGreaterThanOrEqual(8);
    expect(placed.side).toBe("bottom");
  });
});
