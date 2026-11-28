export function parseQR(value: string): { id: string; secret: string } | null {
  let candidate = value;
  if (value.startsWith("globalchat-link:")) candidate = value.slice(16);
  else {
    try {
      candidate = new URL(value).searchParams.get("challenge") ?? "";
    } catch {
      return null;
    }
  }
  const match =
    /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{32,512})$/i.exec(
      candidate,
    );
  return match ? { id: match[1], secret: match[2] } : null;
}
export function qrRemaining(expiresAt: string, now = Date.now()) {
  return Math.max(0, Math.ceil((Date.parse(expiresAt) - now) / 1000));
}
export function stopCamera(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}
export function e164(country: string, number: string) {
  const value = number.trim().startsWith("+")
    ? number.replace(/[\s()-]/g, "")
    : `+${country}${number.replace(/[\s()-]/g, "")}`;
  return /^\+[1-9]\d{7,14}$/.test(value) ? value : null;
}

export function authErrorMessage(issue: unknown, fallback: string): string {
  const code =
    issue && typeof issue === "object" && "code" in issue
      ? String((issue as { code?: string }).code ?? "")
      : "";
  switch (code) {
    case "OTP_EXPIRED":
      return "This verification code has expired. Request a new one.";
    case "OTP_RESEND_COOLDOWN":
      return "Wait a moment before requesting another code.";
    case "OTP_INVALID":
      return "That verification code is incorrect.";
    case "OTP_TOO_MANY_ATTEMPTS":
      return "Too many incorrect attempts. Request a new code.";
    case "OTP_REPLAYED":
      return "This verification code has already been used.";
    case "ACCOUNT_EXISTS":
      return "An account already exists for this email or phone. Sign in instead.";
    case "REGISTRATION_PENDING":
      return "Registration already started. Continue verification or wait for expiry.";
    case "REGISTRATION_EXPIRED":
      return "This registration expired. Start again with a new verification code.";
    case "REGISTRATION_NOT_ALLOWED":
      return "This number has not been invited to a workspace yet.";
    case "INVALID_CREDENTIALS":
      return "Invalid email or password.";
    case "QR_EXPIRED":
    case "CHALLENGE_EXPIRED":
      return "This QR code has expired. Generate a new one.";
    case "QR_REVOKED":
    case "CHALLENGE_REVOKED":
      return "This QR code is no longer valid. Generate a new one.";
    default:
      return issue instanceof Error ? issue.message : fallback;
  }
}
