export const LIST_PREVIEW_UNAVAILABLE = "Message unavailable";
export const LIST_PREVIEW_DELETED = "This message was deleted";
export const LIST_PREVIEW_DISAPPEARING = "Disappearing message";

const MEDIA_LABELS: Record<string, string> = {
  IMAGE: "Photo",
  image: "Photo",
  VIDEO: "Video",
  video: "Video",
  AUDIO: "Audio",
  audio: "Audio",
  VOICE: "Voice message",
  voice: "Voice message",
  DOCUMENT: "Document",
  document: "Document",
};

export type ListPreviewInput = {
  type?: string | null;
  text?: string | null;
  deleted?: boolean;
  localBody?: string | null;
  localFailed?: boolean;
  encryptedMedia?: boolean;
  mediaType?: string | null;
  fromSelf?: boolean;
  group?: boolean;
  senderLabel?: string | null;
  disappearing?: boolean;
};

export function mediaPreviewLabel(
  type?: string | null,
  mediaType?: string | null,
): string | null {
  if (mediaType && MEDIA_LABELS[mediaType]) return MEDIA_LABELS[mediaType];
  if (type && MEDIA_LABELS[type]) return MEDIA_LABELS[type];
  return null;
}

export function formatListPreview(input: ListPreviewInput): string {
  if (input.deleted) return LIST_PREVIEW_DELETED;

  const media =
    input.encryptedMedia || input.mediaType
      ? mediaPreviewLabel(input.type, input.mediaType)
      : mediaPreviewLabel(input.type);

  let body = "";
  if (input.localBody?.trim()) body = input.localBody.trim();
  else if (media) body = media;
  else if (input.text?.trim()) body = input.text.trim();
  else if (input.localFailed || isEncryptedType(input.type)) {
    body = LIST_PREVIEW_UNAVAILABLE;
  } else if (input.disappearing) {
    body = LIST_PREVIEW_DISAPPEARING;
  }

  if (!body) return "";
  if (body === LIST_PREVIEW_UNAVAILABLE) return body;
  if (input.fromSelf) return `You: ${body}`;
  if (input.group && input.senderLabel) return `${input.senderLabel}: ${body}`;
  return body;
}

function isEncryptedType(type?: string | null) {
  return type === "E2EE";
}
