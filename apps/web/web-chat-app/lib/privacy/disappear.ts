export const RETENTION_5_MONTHS = 15_768_000;

export const DISAPPEAR_OPTIONS = [
  { seconds: 86400, label: "24 hours" },
  { seconds: 604800, label: "7 days" },
  { seconds: 2592000, label: "30 days" },
  { seconds: 7776000, label: "90 days" },
  { seconds: RETENTION_5_MONTHS, label: "5 months" },
] as const;

export function disappearLabel(seconds: number | null | undefined): string {
  if (seconds == null) return "Not set";
  return DISAPPEAR_OPTIONS.find((row) => row.seconds === seconds)?.label ?? "Not set";
}
