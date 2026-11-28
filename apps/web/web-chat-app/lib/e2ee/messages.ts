/** User-visible copy for E2EE lifecycle and recovery (no secrets). */

export const E2EE_UNAVAILABLE_TEXT =
  "This message could not be decrypted on this device.";

export const E2EE_UNAVAILABLE_DETAIL =
  "This device may be missing the required encryption key or a copy addressed to it. The message remains encrypted; another linked device may still be able to read it.";

export const E2EE_ENCRYPTED_MEDIA_TEXT =
  "Encrypted attachment — open on a mobile device to view.";

export const E2EE_BOOTSTRAP_ERROR =
  "End-to-end encryption could not start on this browser. Sign out and back in, or check that this session is a linked device with encryption enabled.";

export const E2EE_MISSING_DEVICE_CLAIM =
  "This session has no device identity for encryption. Link this browser as a device or sign in again from a supported client.";

export const E2EE_LOGOUT_KEYS_PERSIST_HINT =
  "Signing out keeps encryption keys in this browser so your encrypted history can be read when you sign back in on the same device. Revoking this device from Linked devices removes those keys.";
