"use client";
import { useCallback, useState } from "react";
import { saveSession } from "@/lib/auth/session";
import { QRLogin } from "./qr-login";
import { PhoneOtpPanel } from "./phone-otp-panel";
import { Tokens } from "@/features/devices/api";

export function PhoneOTPLogin({ onAuthenticated }: { onAuthenticated: () => void }) {
  const [view, setView] = useState<"welcome" | "phone" | "rejected" | "qr">(
    "welcome",
  );
  const success = useCallback(
    (tokens: Tokens) => {
      saveSession(tokens);
      onAuthenticated();
    },
    [onAuthenticated],
  );
  const button =
    "w-full rounded-xl bg-cyan-800 px-5 py-3 font-semibold text-white disabled:opacity-50";
  return (
    <main className="grid min-h-dvh bg-aurora-background lg:grid-cols-2">
      <section className="hidden flex-col justify-between bg-aurora-sidebar p-16 text-white lg:flex">
        <div className="text-2xl font-bold">◈ GlobalChat</div>
        <div>
          <p className="mb-5 text-sm uppercase tracking-[.25em] text-cyan-300">
            Built for your team
          </p>
          <h1 className="max-w-lg text-5xl font-semibold leading-tight">
            Closer conversations.
            <br />
            Connected teams.
          </h1>
          <p className="mt-6 max-w-md text-cyan-100">
            A focused workspace for company communication, with secure access
            and seamless device linking.
          </p>
        </div>
        <p className="text-sm text-cyan-300">
          Your workspace. Your conversations.
        </p>
      </section>
      <section className="grid place-items-center p-6">
        <div className="w-full max-w-md rounded-3xl border border-aurora-border bg-aurora-surface p-8 shadow-sm">
          <p className="mb-7 text-lg font-bold text-cyan-800">◈ GlobalChat</p>
          {view === "qr" ? (
            <QRLogin onCancel={() => setView("welcome")} onSuccess={success} />
          ) : (
            <>
              <h2 className="text-3xl font-semibold">
                {view === "phone"
                  ? "Sign in with phone"
                  : view === "rejected"
                    ? "Invitation required"
                    : "Welcome to GlobalChat"}
              </h2>
              <p className="mt-3 mb-7 text-sm leading-6 text-aurora-muted">
                Secure communication for your organization.
              </p>
              {view === "welcome" && (
                <div className="space-y-4">
                  <button onClick={() => setView("phone")} className={button}>
                    Continue with phone
                  </button>
                  <button
                    onClick={() => setView("qr")}
                    className="w-full rounded-xl border border-cyan-800 px-5 py-3 font-semibold text-cyan-800"
                  >
                    Link with QR code
                  </button>
                </div>
              )}
              {view === "phone" && (
                <PhoneOtpPanel
                  onSuccess={success}
                  onRejected={() => setView("rejected")}
                  onBack={() => setView("welcome")}
                />
              )}
              {view === "rejected" && (
                <div>
                  <p className="rounded-xl bg-amber-50 p-4 text-sm leading-6 text-amber-950">
                    This phone number hasn’t been invited to this workspace yet.
                    Contact your organization administrator for access.
                  </p>
                  <button
                    onClick={() => setView("phone")}
                    className="mt-5 text-sm font-semibold text-cyan-800"
                  >
                    Try another number
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </main>
  );
}
