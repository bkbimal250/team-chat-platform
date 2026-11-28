"use client";

import { useState } from "react";

export function attachmentName(kind: string, original: string, timestamp?: string) {
  const date = timestamp ? new Date(timestamp) : new Date();
  const valid = Number.isNaN(date.getTime()) ? new Date() : date;
  const pad = (value: number) => String(value).padStart(2, "0");
  const label = ({ image: "Image", video: "Video", audio: "Audio", document: "Document" } as Record<string, string>)[kind] || "File";
  const extension = original.match(/\.([a-zA-Z0-9]{1,10})$/)?.[0] || "";
  return `Global chat ${label} ${valid.getFullYear()}-${pad(valid.getMonth() + 1)}-${pad(valid.getDate())} at ${valid.getHours() % 12 || 12}.${pad(valid.getMinutes())}.${pad(valid.getSeconds())} ${valid.getHours() >= 12 ? "PM" : "AM"}${extension}`;
}

export function AttachmentSave({ url, defaultName }: { url: string; defaultName: string }) {
  const [name, setName] = useState(defaultName);
  const clean = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "").trim().replace(/[. ]+$/, "");
  const extension = defaultName.match(/\.[a-zA-Z0-9]{1,10}$/)?.[0] || "";
  const filename = !clean ? defaultName : extension && !clean.toLowerCase().endsWith(extension.toLowerCase()) ? clean + extension : clean;
  return <div className="mt-2 space-y-2">
    <a href={url} download={filename} className="text-xs underline">Save to device</a>
    <details className="text-xs">
      <summary className="cursor-pointer text-aurora-muted">Rename before saving</summary>
      <label className="mt-2 block">Save filename
        <input value={name} maxLength={180} onChange={(event) => setName(event.target.value)} className="mt-1 w-full rounded-lg border border-aurora-border bg-aurora-surface px-2 py-2 text-aurora-text" />
      </label>
    </details>
  </div>;
}
