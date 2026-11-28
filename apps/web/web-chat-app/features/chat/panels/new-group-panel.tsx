"use client";

import { useEffect, useMemo, useState } from "react";
import { PanelHeader } from "@/components/ui/panel-header";
import { SearchField } from "@/components/ui/search-field";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Button } from "@/workspace/components/ui/button";
import { collectPages } from "@/workspace/lib/api/pagination";
import type { Member } from "@/workspace/lib/api/contracts";
import { getMemberId } from "@/lib/auth/session";
import type { Contact } from "@/features/contacts/api";
import { contactTitle } from "@/features/contacts/use-contacts";
import { chatApi, type Conversation } from "../api";
import { ContactPickerRow } from "./contact-picker-row";

export function NewGroupPanel({
  personal,
  token,
  contacts,
  onBack,
  onCreated,
}: {
  personal: boolean;
  token: string;
  contacts: Contact[];
  onBack: () => void;
  onCreated: (row: Conversation) => void;
}) {
  const [step, setStep] = useState<1 | 2>(1);
  const [query, setQuery] = useState("");
  const [title, setTitle] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const self = getMemberId();

  useEffect(() => {
    if (personal) return;
    let active = true;
    collectPages<Member>("/api/v1/members/")
      .then((rows) => {
        if (!active) return;
        setMembers(rows.filter((row) => row.id !== self && row.status === "ACTIVE"));
      })
      .catch((issue) => {
        if (!active) return;
        setError(
          issue instanceof Error
            ? issue.message
            : "Could not load workspace members.",
        );
      });
    return () => {
      active = false;
    };
  }, [personal, self]);

  const eligibleContacts = useMemo(
    () => contacts.filter((contact) => contact.matched_user),
    [contacts],
  );

  const filteredContacts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return eligibleContacts;
    return eligibleContacts.filter((contact) =>
      contactTitle(contact).toLowerCase().includes(q),
    );
  }, [eligibleContacts, query]);

  const filteredMembers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return members;
    return members.filter((row) =>
      row.display_name.toLowerCase().includes(q),
    );
  }, [members, query]);

  function toggle(id: string) {
    setSelected((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id],
    );
  }

  async function create() {
    const name = title.trim();
    if (name.length < 2) {
      setError("Enter a group name.");
      return;
    }
    if (selected.length === 0 || busy) return;
    setBusy(true);
    setError("");
    try {
      const row = personal
        ? await chatApi.createPersonalGroup(name, selected, token)
        : await chatApi.createWorkspaceGroup(name, selected, token);
      onCreated(row);
    } catch (issue) {
      setError(
        issue instanceof Error ? issue.message : "Could not create the group.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside className="flex w-full shrink-0 flex-col border-r border-aurora-border bg-aurora-surface md:w-[min(100%,400px)] lg:w-[380px]">
      <PanelHeader
        title={step === 1 ? "New group" : "Group name"}
        onBack={step === 1 ? onBack : () => setStep(1)}
      />
      {error && (
        <div className="p-3">
          <AlertBanner message={error} />
        </div>
      )}
      {step === 1 ? (
        <>
          <div className="border-b border-aurora-border p-3">
            <SearchField
              label={personal ? "Search contacts" : "Search members"}
              placeholder={personal ? "Name" : "Member name"}
              value={query}
              onChange={setQuery}
            />
          </div>
          <ul className="flex-1 divide-y divide-aurora-border overflow-y-auto">
            {personal
              ? filteredContacts.map((contact) => (
                  <li key={contact.id}>
                    <label className="flex items-center gap-2 pr-3">
                      <input
                        type="checkbox"
                        className="ml-3"
                        checked={selected.includes(contact.id)}
                        onChange={() => toggle(contact.id)}
                      />
                      <div className="min-w-0 flex-1">
                        <ContactPickerRow
                          contact={contact}
                          onPick={() => toggle(contact.id)}
                        />
                      </div>
                    </label>
                  </li>
                ))
              : filteredMembers.map((member) => (
                  <li key={member.id}>
                    <label className="flex items-center gap-3 px-4 py-3 text-sm">
                      <input
                        type="checkbox"
                        checked={selected.includes(member.id)}
                        onChange={() => toggle(member.id)}
                      />
                      {member.display_name}
                    </label>
                  </li>
                ))}
          </ul>
          <div className="border-t border-aurora-border p-3">
            <Button
              className="w-full"
              disabled={selected.length === 0}
              onClick={() => {
                setError("");
                setStep(2);
              }}
            >
              Next · {selected.length} selected
            </Button>
          </div>
        </>
      ) : (
        <div className="space-y-4 p-4">
          <label className="block text-sm font-medium">
            Group name
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={80}
              className="mt-2 w-full rounded-xl border border-aurora-border bg-transparent px-3 py-2"
            />
          </label>
          <Button className="w-full" disabled={busy} onClick={() => void create()}>
            {busy ? "Creating…" : "Create group"}
          </Button>
        </div>
      )}
    </aside>
  );
}
