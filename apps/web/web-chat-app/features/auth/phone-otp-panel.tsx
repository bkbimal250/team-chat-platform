"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import type { CountryCode } from "libphonenumber-js";
import { ApiError, identityApi } from "@/lib/api/client";
import { CountryPhone, registrationPhone } from "@/workspace/features/auth/country-phone";
import type { Tokens } from "@/features/devices/api";
import { authErrorMessage } from "./security";

export function PhoneOtpPanel({
  onSuccess,
  onRejected,
  onBack,
}: {
  onSuccess: (tokens: Tokens) => void;
  onRejected?: () => void;
  onBack?: () => void;
}) {
  const [country, setCountry] = useState<CountryCode>("IN");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState("");
  const [developmentCode, setDevelopmentCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [countdown, setCountdown] = useState(0);
  const pending = useRef(false);

  useEffect(() => {
    const timer = setInterval(
      () => setCountdown((n) => Math.max(0, n - 1)),
      1000,
    );
    return () => clearInterval(timer);
  }, []);

  function rejectOrError(issue: unknown) {
    if (
      issue instanceof ApiError &&
      issue.code === "REGISTRATION_NOT_ALLOWED" &&
      onRejected
    ) {
      onRejected();
      return;
    }
    setError(authErrorMessage(issue, "Unable to continue."));
  }

  async function request(event?: FormEvent) {
    event?.preventDefault();
    if (pending.current || countdown) return;
    let number = "";
    try {
      number = registrationPhone(phone, country);
    } catch {
      setError("Enter a valid phone number for the selected country.");
      return;
    }
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await identityApi.requestOtp(number);
      if (!result.challenge_id) {
        setError("Unable to begin verification. Try again later.");
        return;
      }
      setChallenge(result.challenge_id);
      const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "";
      const localApi = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(
        apiUrl,
      );
      setDevelopmentCode(
        process.env.NODE_ENV === "development" && localApi
          ? result.development_code ?? ""
          : "",
      );
      setCode("");
      setCountdown(60);
    } catch (issue) {
      rejectOrError(issue);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function verify(event: FormEvent) {
    event.preventDefault();
    if (pending.current || code.length !== 6) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      onSuccess(await identityApi.verifyOtp(challenge, code));
    } catch (issue) {
      rejectOrError(issue);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const button =
    "w-full rounded-xl bg-cyan-800 px-5 py-3 font-semibold text-white disabled:opacity-50";

  if (!challenge) {
    return (
      <form onSubmit={request} className="space-y-5">
        <CountryPhone
          country={country}
          onCountryChange={setCountry}
          value={phone}
          onChange={setPhone}
          disabled={busy}
          legend="Phone number"
          help="Choose your country, then enter the mobile number. Pasting a full +number is supported."
        />
        {error && (
          <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-800">
            {error}
          </p>
        )}
        <button disabled={busy} className={button}>
          {busy ? "Requesting code…" : "Send verification code"}
        </button>
        {onBack && (
          <button type="button" onClick={onBack} className="w-full text-sm text-aurora-muted">
            Back
          </button>
        )}
      </form>
    );
  }

  return (
    <form onSubmit={verify} className="space-y-5">
      <p className="text-sm text-aurora-muted">
        Enter the six-digit code sent to your phone.
      </p>
      <label className="block text-sm font-semibold">
        Verification code
        {developmentCode && (
          <span className="mt-2 block rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            Local development code: {developmentCode}. No SMS was sent.
          </span>
        )}
        <input
          name="code"
          autoFocus
          required
          autoComplete="one-time-code"
          inputMode="numeric"
          pattern="[0-9]{6}"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          className="mt-2 w-full rounded-xl border px-4 py-3 text-center text-2xl tracking-widest"
        />
      </label>
      {error && (
        <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-800">
          {error}
        </p>
      )}
      <button disabled={busy || code.length !== 6} className={button}>
        {busy ? "Verifying…" : "Continue securely"}
      </button>
      <button
        type="button"
        disabled={busy || countdown > 0}
        onClick={() => void request()}
        className="w-full text-sm font-semibold text-cyan-800 disabled:text-slate-400"
      >
        {countdown ? `Resend available in ${countdown}s` : "Resend code"}
      </button>
      <button
        type="button"
        onClick={() => {
          setChallenge("");
          setError("");
          setCode("");
        }}
        className="w-full text-sm text-aurora-muted"
      >
        Use another number
      </button>
    </form>
  );
}
