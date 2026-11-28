"use client";

import type { Contact } from "@/features/contacts/api";
import { contactTitle } from "@/features/contacts/use-contacts";

export function ExceptionPicker({
  selected,
  onChange,
  contacts,
}: {
  selected: string[];
  onChange: (ids: string[]) => void;
  contacts: Contact[];
}) {
  const matched = contacts.filter((row) => row.matched_user);
  if (matched.length === 0) {
    return (
      <p className="text-xs text-aurora-muted">
        Save contacts to exclude specific people.
      </p>
    );
  }
  return (
    <ul className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-aurora-border p-2">
      {matched.map((contact) => {
        const userId = contact.matched_user!.user_id;
        const checked = selected.includes(userId);
        return (
          <li key={contact.id}>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={checked}
                onChange={() =>
                  onChange(
                    checked
                      ? selected.filter((id) => id !== userId)
                      : [...selected, userId],
                  )
                }
              />
              {contactTitle(contact)}
            </label>
          </li>
        );
      })}
    </ul>
  );
}
