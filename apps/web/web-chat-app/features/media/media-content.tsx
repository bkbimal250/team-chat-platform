"use client";
import { AttachmentSave, attachmentName } from "./attachment-save";
import { safeAbort } from "@/workspace/lib/api/abort";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { FileIcon } from "lucide-react";
import { iconSize } from "@/components/ui/icon-button";
import { Attachment, downloadMedia } from "./api";
import { MediaViewer } from "./media-viewer";

export function MediaContent({
  attachment,
  token,
  images = [attachment],
  inBubble = false,
  timestamp,
}: {
  attachment: Attachment;
  token: string;
  images?: Attachment[];
  inBubble?: boolean;
  timestamp?: string;
}) {
  const [defaultName] = useState(() => attachmentName(attachment.media_type, attachment.filename, timestamp));
  const [url, setUrl] = useState("");
  const [error, setError] = useState(false);
  const [viewer, setViewer] = useState(false);
  const [requested, setRequested] = useState(false);
  const [retry, setRetry] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!requested) return;
    let active = true;
    let settled = false;
    let objectUrl = "";
    const abort = new AbortController();
    downloadMedia(attachment.media_id, token, abort.signal)
      .then(async (value) => {
        if (!active || abort.signal.aborted) return;
        const response = await fetch(value, { cache: "no-store", signal: abort.signal });
        if (!response.ok) throw new Error("Media download failed.");
        const bytes = await response.blob();
        if (active) {
          objectUrl = URL.createObjectURL(bytes);
          setUrl(objectUrl);
          setError(false);
        }
      })
      .catch(() => {
        if (active) setError(true);
      }).finally(() => { settled = true; });
    return () => {
      active = false;
      if (!settled) safeAbort(abort);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attachment.media_id, token, retry, requested]);
  if (!requested) return <button type="button" className="rounded-xl border border-current/20 px-4 py-3 text-sm" onClick={() => setRequested(true)}>Download attachment</button>;
  if (error)
    return (
      <div role="alert">
        Media is unavailable.{" "}
        <button
          type="button"
          onClick={() => {
            setUrl("");
            setRetry((value) => value + 1);
          }}
        >
          Retry media
        </button>
      </div>
    );
  if (!url)
    return (
      <p role="status" className="text-xs text-aurora-muted">
        Loading attachmentâ€¦
      </p>
    );
  const failed = () => {
    setUrl("");
    setError(true);
  };
  const cardClass = inBubble
    ? "rounded-lg border border-black/5 bg-black/[0.03] p-2 dark:border-white/10 dark:bg-white/5"
    : "";

  return (
    <div className={`max-w-sm ${cardClass}`}>
      <p role="status" className="mb-1 text-[11px] text-aurora-muted">Downloaded</p>
      {attachment.media_type === "image" ? (
        <>
          <button
            type="button"
            ref={trigger}
            aria-label={`View ${attachment.media_type}`}
            title={`View ${attachment.media_type}`}
            onClick={() => setViewer(true)}
          >
            <Image
              unoptimized
              width={640}
              height={480}
              src={url}
              alt="Downloaded image"
              className="h-auto w-auto max-h-64 max-w-full rounded-xl object-contain"
              onError={failed}
            />
          </button>
          {viewer && (
            <MediaViewer
              images={images}
              initial={attachment}
              initialUrl={url}
              defaultName={defaultName}
              token={token}
              onClose={() => {
                setViewer(false);
                trigger.current?.focus();
              }}
            />
          )}
        </>
      ) : attachment.media_type === "video" ? (
        <video
          src={url}
          controls
          preload="metadata"
          className="max-h-80 max-w-full rounded-xl"
          onError={failed}
        />
      ) : attachment.media_type === "audio" ? (
        <audio
          src={url}
          controls
          preload="metadata"
          className="max-w-full"
          onError={failed}
        />
      ) : (
        <div className="flex items-center gap-2 py-1">
          <FileIcon className={`${iconSize} text-aurora-muted`} aria-hidden />
          <span className="min-w-0 break-all text-sm font-medium">
            {attachment.media_type === "document" ? "Document" : "Attachment"}
          </span>
        </div>
      )}
      <p className="break-all text-[11px] text-aurora-muted">
        {(attachment.size_bytes / 1024).toFixed(1)} KB
        {attachment.media_type !== "image" &&
          attachment.media_type !== "video" &&
          attachment.media_type !== "audio" &&
          ` Â· ${attachment.media_type === "document" ? "Document" : "Attachment"}`}
      </p>
      <a href={url} target="_blank" rel="noopener noreferrer" className="mr-3 text-xs text-[var(--chat-accent)] underline">Open file</a>
      <AttachmentSave url={url} defaultName={defaultName} />
    </div>
  );
}
