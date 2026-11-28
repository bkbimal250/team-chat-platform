import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { NewGroupPanel } from "@/features/chat/panels/new-group-panel";
import { chatApi } from "@/features/chat/api";
import type { Contact } from "@/features/contacts/api";

const contact: Contact = {
  id: "contact-1",
  local_label: "Ada",
  given_name: "Ada",
  family_name: null,
  phone_display: "+919876543210",
  matched_user: {
    user_id: "user-1",
    display_name: "Ada",
    avatar_media_id: null,
    phone_verified: true,
  },
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

it("creates a personal group through the conversations API", async () => {
  const created = {
    id: "group-1",
    type: "GROUP",
    title: "Friends",
    description: null,
    avatar_media_id: null,
    status: "ACTIVE",
    member_count: 2,
  };
  const create = vi.spyOn(chatApi, "createPersonalGroup").mockResolvedValue(created);
  const onCreated = vi.fn();
  render(
    <NewGroupPanel
      personal
      token="test"
      contacts={[contact]}
      onBack={vi.fn()}
      onCreated={onCreated}
    />,
  );
  const user = userEvent.setup({ delay: null });
  await user.click(screen.getByRole("checkbox"));
  await user.click(screen.getByRole("button", { name: /Next/ }));
  await user.click(screen.getByLabelText("Group name"));
  await user.paste("Friends");
  await user.click(screen.getByRole("button", { name: "Create group" }));
  await waitFor(() =>
    expect(create).toHaveBeenCalledWith("Friends", ["contact-1"], "test"),
  );
  expect(onCreated).toHaveBeenCalledWith(created);
});
