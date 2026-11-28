import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { AuthProvider } from "@/workspace/features/auth/auth-provider";
import { PasswordAuth } from "@/workspace/features/auth/password-auth";

const navigation = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), path: "/" }));
vi.mock("next/navigation", () => ({ useRouter: () => navigation, usePathname: () => navigation.path }));

const tokens = {
  access_token: `header.${btoa(JSON.stringify({ sub: "owner", sid: "session", did: "device" }))}.signature`,
  refresh_token: "test-refresh",
  organization_id: "org-1",
  member_id: "member-1",
};

function respond(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

it("registers a company through start then OTP verify", async () => {
  const fetch = vi.fn(async (url: string) => {
    if (url.includes("registration/company/start")) {
      return respond(
        {
          registration_id: "reg-1",
          expires_at: new Date(Date.now() + 60_000).toISOString(),
          resend_after: 60,
          development_code: "123456",
        },
        202,
      );
    }
    if (url.includes("registration/company/verify")) return respond(tokens);
    if (url.includes("auth/me")) {
      return respond({ context: { organization_id: "org-1", member_id: "member-1" } });
    }
    if (url.includes("roles") || url.includes("role-assignments")) {
      return respond({ results: [], next: null });
    }
    return respond({ display_name: "Owner" });
  });
  vi.stubGlobal("fetch", fetch);
  render(
    <AuthProvider>
      <PasswordAuth registration />
    </AuthProvider>,
  );
  const user = userEvent.setup({ delay: null });
  await user.click(screen.getByRole("button", { name: "Create a company" }));
  await user.click(screen.getByLabelText("Company name"));
  await user.paste("Acme");
  await user.click(screen.getByLabelText("Owner name"));
  await user.paste("Owner Person");
  await user.click(screen.getByLabelText("Email"));
  await user.paste("owner@example.test");
  await user.click(screen.getByLabelText("Phone number"));
  await user.paste("9876543210");
  await user.click(screen.getByRole("button", { name: "Request verification code" }));
  await screen.findByLabelText("Verification code");
  await user.click(screen.getByLabelText("Verification code"));
  await user.paste("123456");
  await user.click(screen.getByRole("button", { name: "Verify and create company" }));
  await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith("/"));
  const start = fetch.mock.calls.find(([url]) =>
    String(url).includes("registration/company/start"),
  );
  const verify = fetch.mock.calls.find(([url]) =>
    String(url).includes("registration/company/verify"),
  );
  expect(start).toBeTruthy();
  expect(verify).toBeTruthy();
  const verifyBody = (verify as unknown as [string, RequestInit])[1].body;
  expect(JSON.parse(String(verifyBody)).otp).toBe("123456");
});
