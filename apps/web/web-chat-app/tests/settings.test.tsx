import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { apiRequest } from "@/lib/api/client";
import { NotificationSettings } from "@/features/notifications/settings";
import { NotificationInbox } from "@/features/notifications/inbox";
import { ProfileSettings } from "@/features/settings/profile-settings";
import { Appearance } from "@/features/settings/appearance";
import { cancelAppearanceSync } from "@/lib/appearance/store";

const { apiRequestMock, WorkspaceApiError } = vi.hoisted(() => ({
  apiRequestMock: vi.fn(),
  WorkspaceApiError: class ApiError extends Error {
    status?: number;
    constructor(message: string, status?: number) {
      super(message);
      this.status = status;
    }
  },
}));

vi.mock("@/lib/api/client", () => ({ apiRequest: apiRequestMock }));
vi.mock("@/workspace/lib/api/client", () => ({
  apiRequest: apiRequestMock,
  ApiError: WorkspaceApiError,
}));

afterEach(() => {
  cancelAppearanceSync();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it("notification settings persist only supported fields", async () => {
  apiRequestMock
    .mockResolvedValueOnce({ push_enabled: true, preview: "FULL" })
    .mockResolvedValueOnce({ push_enabled: false, preview: "NONE" });
  render(<NotificationSettings token="token" />);
  await screen.findByLabelText("Push notifications");
  fireEvent.click(screen.getByLabelText("Push notifications"));
  fireEvent.change(screen.getByLabelText("Content visibility"), {
    target: { value: "NONE" },
  });
  await screen.findByText("Save preferences");
  fireEvent.click(screen.getByText("Save preferences"));
  await screen.findByText("Preferences saved.");
  expect(apiRequest).toHaveBeenLastCalledWith(
    "/api/v1/notifications/preferences",
    {
      method: "PATCH",
      body: JSON.stringify({
        push_enabled: false,
        notification_preview: "NONE",
        message_notifications: true,
        group_notifications: true,
        sound_enabled: true,
        vibration_enabled: true,
      }),
    },
    "token",
  );
});

it("permission already granted is never requested again", async () => {
  const requestPermission = vi.fn();
  vi.stubGlobal("Notification", { permission: "granted", requestPermission });
  apiRequestMock.mockResolvedValue({ push_enabled: true, preview: "FULL" });
  render(<NotificationSettings token="token" />);
  await screen.findByText("granted");
  expect(screen.queryByText("Allow notifications")).toBeNull();
  expect(requestPermission).not.toHaveBeenCalled();
});

it("inbox opens real conversation and preserves hidden previews", async () => {
  apiRequestMock.mockImplementation((path: string) => {
    if (path.startsWith("/api/v1/notifications")) {
      return Promise.resolve([
        {
          id: "n",
          conversation_id: "c",
          message_id: "m",
          title: "Private title",
          body: "Private body",
          preview_mode: "NONE",
        },
      ]);
    }
    return Promise.resolve({ id: "c" });
  });
  const open = vi.fn();
  render(<NotificationInbox token="token" onConversation={open} />);
  await screen.findByRole("button", { name: /Workspace notification/i });
  fireEvent.click(
    screen.getAllByRole("button", { name: "Open conversation" })[0],
  );
  await waitFor(() => expect(open).toHaveBeenCalledWith({ id: "c" }));
  expect(screen.queryByText("Private body")).toBeNull();
});

it("profile edit uses actual user contract", async () => {
  apiRequestMock.mockImplementation((path: string, init?: { method?: string }) => {
    if (path === "/api/v1/users/me" && init?.method === "PATCH") {
      return Promise.resolve({ display_name: "Updated", about: "Hello" });
    }
    if (path === "/api/v1/users/me") {
      return Promise.resolve({ display_name: "Member", about: "Hello" });
    }
    return Promise.resolve({});
  });
  render(<ProfileSettings token="token" />);
  const input = await screen.findByLabelText("Display name");
  fireEvent.change(input, { target: { value: "Updated" } });
  fireEvent.click(await screen.findByText("Save changes"));
  await screen.findByText("Changes saved.");
  expect(apiRequest).toHaveBeenLastCalledWith(
    "/api/v1/users/me",
    {
      method: "PATCH",
      body: JSON.stringify({ display_name: "Updated", about: "Hello" }),
    },
    "token",
  );
});

it("appearance persists locally and applies dark theme", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  render(<Appearance />);
  fireEvent.click(screen.getByLabelText("dark"));
  expect(localStorage.getItem("globalchat.theme")).toBe("dark");
  expect(document.documentElement.dataset.theme).toBe("dark");
});

it("appearance can save a custom theme locally", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  render(<Appearance />);
  fireEvent.click(screen.getByText("Create theme"));
  fireEvent.click(screen.getByText("Save theme"));
  expect(screen.getByText("Theme saved.")).toBeTruthy();
  const stored = JSON.parse(localStorage.getItem("globalchat.appearance") ?? "{}");
  expect(stored.themes).toHaveLength(1);
  expect(stored.themes[0].accent).toMatch(/^#/);
});

it("contact discoverability uses the existing private settings endpoint", async () => {
  apiRequestMock
    .mockResolvedValueOnce({
      profile_photo_visibility: "NOBODY",
      about_visibility: "NOBODY",
      online_status_visibility: "NOBODY",
      last_seen_visibility: "NOBODY",
      group_invitation_visibility: "EVERYONE",
      read_receipts_enabled: true,
      discoverable: true,
    })
    .mockResolvedValueOnce({ users: [] })
    .mockResolvedValueOnce({ items: [], next_cursor: null })
    .mockResolvedValueOnce({ message_retention_seconds: 15768000 })
    .mockResolvedValueOnce({ discoverable: false });
  render(<ProfileSettings token="token" privacy />);
  fireEvent.click(
    await screen.findByLabelText("Allow exact phone contact discovery"),
  );
  fireEvent.click(screen.getByText("Save changes"));
  await screen.findByText("Changes saved.");
  const call = apiRequestMock.mock.calls.at(-1)!;
  expect(call[0]).toBe("/api/v1/users/me/privacy");
  const body = JSON.parse(String(call[1]?.body));
  expect(body.discoverable).toBe(false);
  expect(body.privacy_exceptions).toEqual({});
  expect(body.read_receipts_enabled).toBe(true);
});
