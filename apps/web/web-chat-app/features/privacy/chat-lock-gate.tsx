"use client";

import { ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  isChatLocked,
  isChatLockSessionOpen,
  verifyChatLockPin,
} from "@/lib/privacy/chat-lock";

export function ChatLockGate({
  conversationId,
  children,
}: {
  conversationId: string;
  children: ReactNode;
}) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [open, setOpen] = useState(isChatLockSessionOpen());
  if (!isChatLocked(conversationId) || open) return children;
  return (
    <div className="grid h-full place-items-center bg-[var(--chat-panel-bg)] p-6">
      <form
        className="w-full max-w-sm space-y-3 rounded-2xl border border-aurora-border bg-aurora-surface p-6"
        onSubmit={(event) => {
          event.preventDefault();
          void verifyChatLockPin(pin).then((ok) => {
            if (ok) setOpen(true);
            else setError("That PIN did not match.");
          });
        }}
      >
        <h2 className="text-lg font-semibold">Chat locked</h2>
        <p className="text-sm text-aurora-muted">
          Enter your device chat lock PIN. This PIN never leaves this browser.
        </p>
        <input
          type="password"
          inputMode="numeric"
          aria-label="Chat lock PIN"
          value={pin}
          onChange={(event) => setPin(event.target.value)}
          className="w-full rounded-lg border border-aurora-border px-3 py-2"
        />
        {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
        <Button type="submit" variant="primary">
          Unlock
        </Button>
      </form>
    </div>
  );
}
