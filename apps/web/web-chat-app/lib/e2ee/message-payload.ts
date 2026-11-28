export type E2eeMessagePayload = {
  v: number;
  body: string;
  reply_preview?: string;
  media?: Record<string, unknown>;
  edited?: boolean;
};

export function encodeMessagePayload(payload: {
  body: string;
  replyPreview?: string;
  edited?: boolean;
  media?: Record<string, unknown>;
}): Uint8Array {
  const json: E2eeMessagePayload = {
    v: 1,
    body: payload.body,
    ...(payload.replyPreview ? { reply_preview: payload.replyPreview } : {}),
    ...(payload.edited ? { edited: true } : {}),
    ...(payload.media ? { media: payload.media } : {}),
  };
  return new TextEncoder().encode(JSON.stringify(json));
}

export function decodeMessagePayload(bytes: Uint8Array): E2eeMessagePayload {
  const json = JSON.parse(new TextDecoder().decode(bytes)) as E2eeMessagePayload;
  return {
    v: json.v ?? 1,
    body: json.body ?? "",
    reply_preview: json.reply_preview,
    media: json.media,
    edited: json.edited,
  };
}
