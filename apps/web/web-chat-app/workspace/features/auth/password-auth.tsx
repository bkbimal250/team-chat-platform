"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { CountryCode } from "libphonenumber-js";
import { ApiError, apiRequest } from "@/workspace/lib/api/client";
import type { Tokens } from "@/workspace/lib/api/contracts";
import { useAuth } from "./auth-provider";
import { CountryPhone, registrationPhone } from "./country-phone";
import { Button } from "@/workspace/components/ui/button";
import { toast } from "sonner";
import { authErrorMessage } from "@/features/auth/security";
import { deviceInput } from "@/lib/auth/device";

const inputClass =
  "mt-2 w-full rounded-xl border border-aurora-border bg-transparent px-4 py-3 focus:outline-none focus:ring-2 focus:ring-indigo-500";

type Challenge = {
  registration_id: string;
  expires_at: string;
  resend_after: number;
  development_code?: string | null;
};

function RegistrationSteps({
  items,
  step,
}: {
  items: string[];
  step: number;
}) {
  return (
    <ol className="mt-5 flex gap-2" aria-label="Registration progress">
      {items.map((label, index) => {
        const n = index + 1;
        const active = step === n;
        const done = step > n;
        return (
          <li key={label} className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div
              className={`h-1.5 rounded-full transition-colors ${
                active || done ? "bg-indigo-600" : "bg-aurora-border"
              }`}
              aria-hidden
            />
            <span
              className={`truncate text-xs font-medium ${
                active ? "text-indigo-700" : "text-aurora-muted"
              }`}
            >
              Step {n}: {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function PasswordAuth({
  registration = false,
}: {
  registration?: boolean;
}) {
  const auth = useAuth();
  const router = useRouter();
  const [form, setForm] = useState({
    company_name: "",
    owner_name: "",
    email: "",
    phone: "",
    password: "",
    confirm: "",
    otp: "",
  });
  const [mode, setMode] = useState<"personal" | "company">("personal");
  const [country, setCountry] = useState<CountryCode>("IN");
  const [regStep, setRegStep] = useState(1);
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [remaining, setRemaining] = useState(0);
  const [expiry, setExpiry] = useState(0);
  const pending = useRef(false);

  useEffect(() => {
    if (!challenge) return;
    const deadline = Date.now() + challenge.resend_after * 1000;
    const tick = () => {
      setRemaining(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
      setExpiry(
        Math.max(
          0,
          Math.ceil((Date.parse(challenge.expires_at) - Date.now()) / 1000),
        ),
      );
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [challenge]);

  function validatePhone(): string | null {
    try {
      const phone = registrationPhone(form.phone, country);
      if (!phone) return "Enter a valid phone number.";
    } catch {
      return "Enter a valid phone number for the selected country.";
    }
    return null;
  }

  function validateProfile(): string | null {
    if (mode === "company" && form.company_name.trim().length < 2) {
      return "Enter your company name.";
    }
    if (form.owner_name.trim().length < 2) {
      return "Enter your name.";
    }
    const email = form.email.trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return "Enter a valid email address.";
    }
    return null;
  }

  function resetMode(value: "personal" | "company") {
    setMode(value);
    setError("");
    setRegStep(1);
    setChallenge(null);
    setForm((previous) => ({ ...previous, otp: "" }));
  }

  async function startCompany() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const next = await apiRequest<Challenge>(
        "/api/v1/auth/registration/company/start",
        {
          public: true,
          method: "POST",
          body: JSON.stringify({
            company_name: form.company_name.trim(),
            owner_name: form.owner_name.trim(),
            email: form.email.trim(),
            phone: registrationPhone(form.phone, country),
          }),
        },
      );
      setChallenge(next);
      setRegStep(2);
    } catch (issue) {
      const message = authErrorMessage(
        issue,
        "Unable to start company registration.",
      );
      setError(message);
      toast.error("Unable to continue", { description: message });
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function resendCompany() {
    if (pending.current || !challenge || remaining > 0) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      setChallenge(
        await apiRequest<Challenge>("/api/v1/auth/registration/company/resend", {
          public: true,
          method: "POST",
          body: JSON.stringify({ registration_id: challenge.registration_id }),
        }),
      );
      setForm((previous) => ({ ...previous, otp: "" }));
    } catch (issue) {
      setError(authErrorMessage(issue, "Unable to resend the code."));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function verifyCompany() {
    if (pending.current || !challenge) return;
    if (!/^\d{6}$/.test(form.otp)) {
      setError("Enter the six-digit verification code.");
      return;
    }
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const tokens = await apiRequest<Tokens>(
        "/api/v1/auth/registration/company/verify",
        {
          public: true,
          method: "POST",
          body: JSON.stringify({
            registration_id: challenge.registration_id,
            otp: form.otp,
            device: deviceInput(),
          }),
        },
      );
      await auth.login(tokens);
      router.replace("/");
    } catch (issue) {
      const message = authErrorMessage(
        issue,
        "Unable to verify and create the company.",
      );
      setError(message);
      if (issue instanceof ApiError && issue.code === "OTP_EXPIRED") {
        toast.error("Code expired", { description: message });
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function continueRegistration() {
    setError("");
    if (mode === "personal") {
      if (regStep === 1) {
        const issue = validatePhone();
        if (issue) {
          setError(issue);
          return;
        }
        setRegStep(2);
        return;
      }
      const issue = validateProfile();
      if (issue) {
        setError(issue);
        return;
      }
      setRegStep(3);
      return;
    }
    const phoneIssue = validatePhone();
    const profileIssue = validateProfile();
    const issue = profileIssue ?? phoneIssue;
    if (issue) {
      setError(issue);
      return;
    }
    void startCompany();
  }

  async function submitPersonal() {
    if (form.password !== form.confirm) {
      setError("Passwords do not match.");
      return;
    }
    if (form.password.length < 12) {
      setError("Use 12–128 characters.");
      return;
    }
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const tokens = await apiRequest<Tokens>(
        "/api/v1/auth/registration/personal",
        {
          public: true,
          method: "POST",
          body: JSON.stringify({
            email: form.email.trim(),
            password: form.password,
            display_name: form.owner_name,
            phone: registrationPhone(form.phone, country),
            device: deviceInput(),
          }),
        },
      );
      setForm((previous) => ({ ...previous, password: "", confirm: "" }));
      await auth.login(tokens);
      router.replace("/");
    } catch (issue) {
      const message = authErrorMessage(
        issue,
        "Authentication is unavailable. Please try again.",
      );
      setError(message);
      if (issue instanceof ApiError && issue.code === "ACCOUNT_EXISTS") {
        toast.error("Account already exists", {
          description:
            "Sign in with this email to access your existing workspace.",
          action: { label: "Sign in", onClick: () => router.push("/login") },
        });
      } else {
        toast.error("Unable to continue", { description: message });
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!registration) {
      if (pending.current) return;
      pending.current = true;
      setBusy(true);
      setError("");
      try {
        const tokens = await apiRequest<Tokens>("/api/v1/auth/login", {
          public: true,
          method: "POST",
          body: JSON.stringify({
            email: form.email.trim(),
            password: form.password,
            device: deviceInput(),
          }),
        });
        setForm((previous) => ({ ...previous, password: "", confirm: "" }));
        await auth.login(tokens);
        router.replace("/");
      } catch (issue) {
        setError(authErrorMessage(issue, "Unable to sign in."));
      } finally {
        pending.current = false;
        setBusy(false);
      }
      return;
    }
    if (mode === "company") {
      if (!challenge) {
        continueRegistration();
        return;
      }
      await verifyCompany();
      return;
    }
    if (regStep < 3) {
      continueRegistration();
      return;
    }
    await submitPersonal();
  }

  const field = (key: keyof typeof form, label: string, type = "text") => (
    <label className="block text-sm font-medium">
      {label}
      <input
        name={key}
        required
        type={type}
        value={form[key]}
        minLength={
          key === "password" && registration
            ? 12
            : key === "company_name" || key === "owner_name"
              ? 2
              : undefined
        }
        maxLength={
          key === "password" || key === "confirm"
            ? 128
            : key === "email"
              ? 254
              : key === "otp"
                ? 6
                : 200
        }
        autoComplete={
          key === "password" || key === "confirm"
            ? registration
              ? "new-password"
              : "current-password"
            : key === "email"
              ? "email"
              : key === "owner_name"
                ? "name"
                : key === "otp"
                  ? "one-time-code"
                  : "organization"
        }
        onChange={(event) => setForm({ ...form, [key]: event.target.value })}
        className={inputClass}
      />
    </label>
  );

  const modeOptions = (
    <div
      className="mt-5 grid grid-cols-2 gap-2 rounded-2xl border border-aurora-border bg-aurora-background/60 p-1.5"
      role="group"
      aria-label="Account type"
    >
      {(["personal", "company"] as const).map((value) => {
        const selected = mode === value;
        return (
          <button
            key={value}
            type="button"
            aria-pressed={selected}
            disabled={busy}
            onClick={() => resetMode(value)}
            className={`rounded-xl px-3 py-3 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 ${
              selected
                ? "border border-indigo-200 bg-aurora-surface text-indigo-900 shadow-sm"
                : "border border-transparent text-aurora-muted hover:text-aurora-text"
            }`}
          >
            {value === "personal" ? "Personal account" : "Create a company"}
          </button>
        );
      })}
    </div>
  );

  const phoneField = (
    <CountryPhone
      country={country}
      onCountryChange={setCountry}
      value={form.phone}
      onChange={(phone) => setForm({ ...form, phone })}
      disabled={busy}
    />
  );

  const securityFields = (
    <>
      {field("password", "Password", show ? "text" : "password")}
      {field("confirm", "Confirm password", show ? "text" : "password")}
      <button
        type="button"
        aria-pressed={show}
        onClick={() => setShow(!show)}
        className="text-sm text-indigo-700 underline"
      >
        {show ? "Hide passwords" : "Show passwords"}
      </button>
      <p className="text-xs leading-relaxed text-aurora-muted">
        Use 12–128 characters. Phone and email are not marked verified by
        personal registration.
      </p>
    </>
  );

  const companyOtpFields = challenge && (
    <>
      <p className="rounded-xl bg-aurora-background p-3 text-sm text-aurora-muted">
        Creating <strong>{form.company_name}</strong> for {form.owner_name}.
        Enter the six-digit code sent to your phone.
      </p>
      {field("otp", "Verification code")}
      {process.env.NODE_ENV === "development" && challenge.development_code && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          Local development code: {challenge.development_code}. No SMS was sent.
        </p>
      )}
      <p className="text-xs text-aurora-muted">
        {expiry > 0
          ? `Code expires in ${expiry}s`
          : "Code expired. Request a new one or start again."}
      </p>
    </>
  );

  const stepLabels =
    mode === "company"
      ? ["Company details", "Verify phone", "Workspace"]
      : ["Phone number", "Profile", "Password"];

  const subtitle = !registration
    ? "Sign in with your workspace email and password."
    : mode === "company"
      ? challenge
        ? "Step 2 — Verify the owner phone number. The workspace is created only after this code."
        : "Step 1 — Company details and a valid owner phone number."
      : regStep === 1
        ? "Step 1 — Choose your country and enter a valid mobile number."
        : regStep === 2
          ? "Step 2 — Your name and email for this personal account."
          : "Step 3 — Choose a strong password to protect your account.";

  return (
    <main className="flex min-h-dvh items-center justify-center bg-aurora-background px-4 py-10 text-aurora-text">
      <section className="w-full max-w-lg rounded-3xl border border-aurora-border bg-aurora-surface p-7 shadow-sm sm:p-8">
        <Link href="/login" className="font-bold text-indigo-600">
          GlobalChat
        </Link>
        <h1 className="mt-5 text-3xl font-semibold tracking-tight">
          {registration ? "Create your GlobalChat account" : "Welcome back"}
        </h1>
        <p className="mt-2 text-sm text-aurora-muted">{subtitle}</p>

        {registration && (
          <>
            {modeOptions}
            <RegistrationSteps items={stepLabels} step={regStep} />
          </>
        )}

        <form onSubmit={submit} className="mt-6 space-y-4">
          {registration ? (
            mode === "company" ? (
              challenge ? (
                companyOtpFields
              ) : (
                <>
                  {field("company_name", "Company name")}
                  {field("owner_name", "Owner name")}
                  {field("email", "Email", "email")}
                  {phoneField}
                </>
              )
            ) : regStep === 1 ? (
              phoneField
            ) : regStep === 2 ? (
              <>
                {field("owner_name", "Your name")}
                {field("email", "Email", "email")}
              </>
            ) : (
              securityFields
            )
          ) : (
            <>
              {field("email", "Email", "email")}
              {field("password", "Password", show ? "text" : "password")}
              <button
                type="button"
                aria-pressed={show}
                onClick={() => setShow(!show)}
                className="text-sm text-indigo-700 underline"
              >
                {show ? "Hide password" : "Show password"}
              </button>
            </>
          )}

          {error && (
            <p
              role="alert"
              className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-950/40 dark:text-rose-200"
            >
              {error}
              {registration &&
                error.includes("already exists") && (
                  <Link href="/login" className="ml-1 font-semibold underline">
                    Sign in instead
                  </Link>
                )}
            </p>
          )}

          {registration &&
          ((mode === "personal" && regStep === 3) ||
            (mode === "company" && challenge)) ? (
            <div className="flex flex-col gap-3 sm:flex-row">
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                className="w-full sm:flex-1"
                onClick={() => {
                  setError("");
                  if (mode === "company") {
                    setChallenge(null);
                    setForm((previous) => ({ ...previous, otp: "" }));
                    setRegStep(1);
                    return;
                  }
                  setRegStep(2);
                }}
              >
                Back
              </Button>
              <Button type="submit" disabled={busy} className="w-full sm:flex-[2]">
                {busy
                  ? "Please wait…"
                  : mode === "company"
                    ? "Verify and create company"
                    : "Create account"}
              </Button>
            </div>
          ) : (
            <Button type="submit" disabled={busy} className="w-full">
              {busy
                ? "Please wait…"
                : registration
                  ? mode === "company"
                    ? "Request verification code"
                    : "Continue"
                  : "Sign in"}
            </Button>
          )}
          {registration && mode === "company" && challenge && (
            <Button
              type="button"
              variant="outline"
              disabled={busy || remaining > 0}
              onClick={() => void resendCompany()}
              className="w-full"
            >
              {remaining > 0 ? `Resend in ${remaining}s` : "Resend code"}
            </Button>
          )}
        </form>

        <p className="mt-5 text-sm">
          <Link
            href={registration ? "/login" : "/register"}
            className="text-indigo-700 underline"
          >
            {registration ? "Already registered? Sign in" : "Create an account"}
          </Link>
        </p>
        <p className="mt-3 text-xs text-aurora-muted">
          <Link href="/forgot-password" className="underline">
            Forgot your password?
          </Link>
        </p>
      </section>
    </main>
  );
}
