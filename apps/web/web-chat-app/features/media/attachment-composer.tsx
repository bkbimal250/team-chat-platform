"use client";
import Image from "next/image";
import { ReactNode, useEffect, useRef, useState } from "react";
import { chatApi, ChatMessage } from "@/features/chat/api";
import {
  acceptedTypes,
  Attachment,
  uploadAttachment,
  validateAttachment,
} from "./api";
import { Paperclip, ImageIcon, FileText, Headphones, FileIcon, Send, LoaderCircle, ShieldCheck, X } from "lucide-react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { iconSize } from "@/components/ui/icon-button";
import { VoiceRecorder } from "./voice-recorder";
import { encryptAttachmentBytes, type EncryptedAttachmentMeta } from "@/lib/e2ee/attachment-crypto";
import { getE2eeStatus, sendE2eeMediaMessage } from "@/lib/e2ee/runtime";
export function AttachmentComposer({
  conversationId,
  token,
  e2eeRequired,
  identityId,
  deviceId,
  isGroup,
  onSent,
  compact = false,
  children,
}: {
  conversationId: string;
  token: string;
  e2eeRequired: boolean;
  identityId: string | null;
  deviceId: string | null;
  isGroup: boolean;
  onSent: (message: ChatMessage) => void;
  compact?: boolean;
  children?: ReactNode;
}) {
  const [recording, setRecording] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [voice, setVoice] = useState(false);
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [phase, setPhase] = useState<"encrypting" | "uploading" | "sending">("uploading");
  const [error, setError] = useState("");
  const [ready, setReady] = useState<{ attachment: Attachment; media?: EncryptedAttachmentMeta } | null>(null);
  const controller = useRef<AbortController | null>(null);
  const clientId = useRef("");
  const input = useRef<HTMLInputElement>(null);
  const locked = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      controller.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const timer = setTimeout(() => setPreview(url), 0);
    return () => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
    };
  }, [file]);
  function select(files: readonly File[], isVoice = false) {
    try {
      validateAttachment(files);
      setPreview("");
      setFile(files[0]);
      setVoice(isVoice);
      setReady(null);
      setError("");
      setProgress(0);
      clientId.current = crypto.randomUUID();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "Invalid attachment.");
    }
  }
  async function send() {
    if (!file || locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    const abort = new AbortController();
    controller.current = abort;
    try {
      let prepared = ready;
      if (!prepared) {
        if (e2eeRequired && (getE2eeStatus() !== "ready" || !identityId || !deviceId)) {
          throw new Error("End-to-end encryption is not ready on this device.");
        }
        setPhase(e2eeRequired ? "encrypting" : "uploading");
        const encrypted = e2eeRequired ? await encryptAttachmentBytes(file, abort.signal) : null;
        if (abort.signal.aborted) return;
        setPhase("uploading");
        const attachment = await uploadAttachment(
          file, conversationId, token, abort.signal,
          (value) => { if (mounted.current) setProgress(value); },
          encrypted?.ciphertext,
        );
        prepared = {
          attachment,
          ...(encrypted ? { media: {
            encrypted: true as const,
            algorithm: "AES-256-GCM" as const,
            media_id: attachment.media_id,
            media_type: attachment.media_type,
            filename: file.name.replace(/.*[\\/]/, ""),
            content_type: file.type,
            file_key: encrypted.key,
            nonce: encrypted.nonce,
            chunk_size: encrypted.chunkSize,
            size_bytes: file.size,
          } } : {}),
        };
      }
      if (abort.signal.aborted || !mounted.current) return;
      setReady(prepared);
      setPhase("sending");
      const message = e2eeRequired
        ? await sendE2eeMediaMessage({
            token, identityId: identityId!, backendDeviceId: deviceId!,
            conversationId, isGroup, text: "", clientMessageId: clientId.current,
            media: prepared.media!,
          })
        : await chatApi.sendAttachment(
            conversationId, voice ? "VOICE" : prepared.attachment.media_type.toUpperCase(),
            prepared.attachment.media_id, clientId.current, token,
          );
      if (mounted.current) {
        onSent(message);
        setFile(null);
        setPreview("");
        setReady(null);
      }
    } catch (issue) {
      if (mounted.current)
        setError(
          abort.signal.aborted
            ? "Upload cancelled. You can retry."
            : issue instanceof Error
              ? issue.message
              : "Attachment was not sent. Please retry.",
        );
    } finally {
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const attachButton = (
    <>
      <input
        ref={input}
        type="file"
        accept={acceptedTypes}
        aria-label="Choose attachment"
        className="sr-only"
        disabled={busy || recording}
        onChange={(event) => {
          if (event.target.files?.length)
            select(Array.from(event.target.files));
          event.target.value = "";
        }}
      />
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <button type="button" aria-label="Attach" title="Attach" disabled={busy || recording}
            className="inline-flex items-center justify-center rounded-lg p-2 text-aurora-muted hover:bg-aurora-surface-alt focus-visible:outline-2 focus-visible:outline-[var(--chat-accent)] disabled:opacity-50">
            <Paperclip className={iconSize} />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content side="top" align="start" sideOffset={10}
            aria-label="Attachment types"
            className="z-50 min-w-52 rounded-xl border border-aurora-border bg-aurora-surface p-1.5 text-aurora-text shadow-lg">
            {[
              { label: "Photos & videos", accept: "image/jpeg,image/png,image/webp,video/mp4,video/webm", icon: ImageIcon },
              { label: "Document", accept: "application/pdf", icon: FileText },
              { label: "Audio", accept: "audio/mpeg,audio/ogg,audio/wav,audio/webm", icon: Headphones },
            ].map(({ label, accept, icon: Icon }) => (
              <DropdownMenu.Item key={label} className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm outline-none focus:bg-aurora-surface-alt"
                onSelect={() => { if (input.current) { input.current.accept = accept; input.current.click(); } }}>
                <Icon className="size-5 text-[var(--chat-accent)]" />{label}
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </>
  );

  const voiceControl = (
    <VoiceRecorder
      key={conversationId}
      onBusyChange={setRecording}
      disabled={busy || !!file}
      onRecorded={(recording) => select([recording], true)}
      compact={compact}
    />
  );

  const previewBlock = file ? (
    <section
      aria-label="Attachment preview"
      className={`overflow-hidden rounded-xl border border-aurora-border bg-aurora-surface p-3 sm:p-4 ${
        compact ? "mb-2" : ""
      }`}
    >
      <div className="mb-3 flex items-center gap-2 border-b border-aurora-border pb-3">
        <FileIcon className="size-5 shrink-0 text-[var(--chat-accent)]" />
        <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium" title={file.name}>{file.name}</p><p className="text-xs text-aurora-muted">{file.type} · {file.size < 1024 ** 2 ? `${(file.size / 1024).toFixed(1)} KB` : `${(file.size / 1024 ** 2).toFixed(1)} MB`}</p></div>
      </div>
      <div className="grid min-h-24 place-items-center rounded-lg bg-aurora-surface-alt p-2">
      {preview &&
        (file.type.startsWith("image/") ? (
          <Image
            unoptimized
            width={640}
            height={480}
            src={preview}
            alt="Attachment preview"
            className="h-auto w-auto max-h-[min(40vh,20rem)] max-w-full rounded-lg object-contain"
          />
        ) : file.type.startsWith("video/") ? (
          <video
            src={preview}
            controls
            preload="metadata"
            className="max-h-[min(40vh,20rem)] max-w-full rounded-lg"
          />
        ) : file.type.startsWith("audio/") ? (
          <audio src={preview} controls />
        ) : null)}
      {file.type === "application/pdf" && <div className="flex flex-col items-center gap-2 py-6 text-sm text-aurora-muted"><FileText className="size-12" /><span>PDF document</span></div>}
      </div>
      {e2eeRequired && <p className="mt-2 flex items-center gap-1.5 text-xs text-aurora-muted"><ShieldCheck className="size-3.5" />Encrypted on this device before upload</p>}
      {error && <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200">{error}</p>}
      {busy && (
        <div role="status" className="mt-3 text-sm text-aurora-muted">
          <span className="flex items-center gap-2"><LoaderCircle className="size-4 animate-spin" />{phase === "encrypting" ? "Encrypting attachment…" : phase === "sending" ? "Sending message…" : `Uploading ${progress}%`}</span>
          <progress aria-label="Attachment upload progress" max={100} value={progress} className="mt-1 block w-full" />
        </div>
      )}
      <div className="mt-3 flex items-center justify-end gap-3">
        <button
          type="button"
          disabled={busy || recording}
          onClick={() => void send()}
          className="inline-flex items-center gap-2 rounded-full bg-[var(--chat-accent)] px-4 py-2.5 text-sm font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--chat-accent)] disabled:opacity-50"
        >
          <Send className="size-4" />{error ? "Retry attachment" : "Send attachment"}
        </button>
        {busy ? (
          <button
            type="button"
            disabled={!!ready}
            onClick={() => controller.current?.abort()}
            className="text-sm text-aurora-muted"
          >
            Cancel upload
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              setFile(null);
              setPreview("");
              setReady(null);
              setError("");
            }}
            className="text-sm text-aurora-muted"
          >
            <X className="mr-1 inline size-4" />Remove
          </button>
        )}
      </div>
    </section>
  ) : null;

  if (compact) {
    return (
      <>
        {previewBlock}
        {error && !file && (
          <p
            role="alert"
            className="mb-2 text-xs text-rose-600 dark:text-rose-400"
          >
            {error}
          </p>
        )}
        <div className="flex items-end gap-1">
          {attachButton}
          {voiceControl}
          {children}
        </div>
      </>
    );
  }

  return (
    <div className="mb-2 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {attachButton}
        {voiceControl}
      </div>
      {previewBlock}
      {error && !file && (
        <p role="alert" className="text-sm text-rose-700">
          {error}
        </p>
      )}
    </div>
  );
}
