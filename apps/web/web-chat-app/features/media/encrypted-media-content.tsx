"use client";

import { AttachmentSave, attachmentName } from "./attachment-save";
import { safeAbort } from "@/workspace/lib/api/abort";
import Image from "next/image";
import { useEffect, useState } from "react";
import { decryptAttachmentBytes, type EncryptedAttachmentMeta } from "@/lib/e2ee/attachment-crypto";
import { downloadMedia } from "./api";

export function EncryptedMediaContent({ media, token, timestamp }: { media: EncryptedAttachmentMeta; token: string; timestamp?: string }) {
  const [defaultName] = useState(() => attachmentName(media.media_type, media.filename, timestamp));
  const [url, setUrl] = useState("");
  const [error, setError] = useState(false);
  const [requested, setRequested] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!requested) return;
    const abort = new AbortController();
    let active = true;
    let settled = false;
    let objectUrl = "";
    (async () => {
      const signedUrl = await downloadMedia(media.media_id, token, abort.signal);
      if (!active || abort.signal.aborted) return;
      const response = await fetch(signedUrl, { cache: "no-store", signal: abort.signal });
      if (!response.ok) throw new Error("Encrypted media is unavailable.");
      const plain = await decryptAttachmentBytes(await response.blob(), media);
      if (active) {
        objectUrl = URL.createObjectURL(plain);
        setUrl(objectUrl);
      }
    })().catch(() => { if (active && !abort.signal.aborted) setError(true); }).finally(() => { settled = true; });
    return () => {
      active = false;
      if (!settled) safeAbort(abort);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [media, token, retry, requested]);

  if (!requested) return <button type="button" className="rounded-xl border border-current/20 px-4 py-3 text-sm" onClick={() => setRequested(true)}>Download {media.media_type}</button>;
  if (error) return <div role="alert">Encrypted attachment could not be opened. <button type="button" onClick={() => { setError(false); setRetry((value) => value + 1); }}>Retry encrypted attachment</button></div>;
  if (!url) return <p role="status">Decrypting attachmentâ€¦</p>;
  return <div className="max-w-sm">
    <p role="status" className="mb-1 text-[11px] text-aurora-muted">Downloaded securely</p>
    {media.media_type === "image" ? <Image unoptimized width={640} height={480} src={url} alt="Downloaded image" className="h-auto w-auto max-h-64 max-w-full rounded-xl object-contain" /> : null}
    {media.media_type === "video" ? <video src={url} controls preload="metadata" className="max-h-80 max-w-full rounded-xl" /> : null}
    {media.media_type === "audio" ? <audio src={url} controls preload="metadata" className="max-w-full" /> : null}
    <a href={url} target="_blank" rel="noopener noreferrer" className="mr-3 text-xs underline">Open file</a>
    <AttachmentSave url={url} defaultName={defaultName} />
  </div>;
}
