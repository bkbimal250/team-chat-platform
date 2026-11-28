import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { AttachmentSave, attachmentName } from "@/features/media/attachment-save";

it("uses Global chat date and time names without exposing the original name", () => {
  const name = attachmentName("image", "private-original.png", new Date(2026, 8, 3, 14, 12, 55).toISOString());
  expect(name).toBe("Global chat Image 2026-09-03 at 2.12.55 PM.png");
  render(<AttachmentSave url="blob:local" defaultName={name}/>);
  expect(screen.getByRole("link", {name:"Save to device"}).getAttribute("download")).toBe(name);
  fireEvent.change(screen.getByLabelText("Save filename"), {target:{value:"My picture"}});
  expect(screen.getByRole("link", {name:"Save to device"}).getAttribute("download")).toBe("My picture.png");
  expect(screen.queryByText("private-original.png")).toBeNull();
});
