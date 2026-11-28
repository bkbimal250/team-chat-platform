import { describe, expect, it } from "vitest";
import {
  hasPublishedE2eeKeys,
  isActiveE2eeDevice,
} from "../lib/e2ee/device-filter";
import {
  assertRemoteEncryptableTargets,
  encryptableTargetsForIdentity,
  E2EE_RECIPIENT_KEYS_MISSING,
  hasOtherPartyTargets,
  isLocalSendingDevice,
  uniqueDeviceTargets,
} from "../lib/e2ee/e2ee-targets";

describe("isActiveE2eeDevice", () => {
  it("accepts ACTIVE in any casing", () => {
    expect(isActiveE2eeDevice("ACTIVE")).toBe(true);
    expect(isActiveE2eeDevice("active")).toBe(true);
  });

  it("rejects revoked or empty status", () => {
    expect(isActiveE2eeDevice("REVOKED")).toBe(false);
    expect(isActiveE2eeDevice("")).toBe(false);
    expect(isActiveE2eeDevice(undefined)).toBe(false);
  });
});

describe("encryptable E2EE devices", () => {
  const published = {
    device_id: "dev-ready",
    status: "ACTIVE",
    registration_id: 12,
    keys_published: true,
  };
  const missingKeys = {
    device_id: "dev-empty",
    status: "ACTIVE",
    registration_id: null,
    keys_published: false,
  };
  const revoked = {
    device_id: "dev-revoked",
    status: "REVOKED",
    registration_id: 9,
    keys_published: true,
  };

  it("requires published keys, not only ACTIVE status", () => {
    expect(hasPublishedE2eeKeys(published)).toBe(true);
    expect(hasPublishedE2eeKeys(missingKeys)).toBe(false);
    expect(
      encryptableTargetsForIdentity("user-a", [
        published,
        missingKeys,
        revoked,
      ]),
    ).toEqual([{ identityId: "user-a", deviceId: "dev-ready" }]);
  });

  it("treats first-login devices without a bundle as not encryptable", () => {
    expect(
      encryptableTargetsForIdentity("user-a", [missingKeys]),
    ).toEqual([]);
  });

  it("blocks send when the other party has no published keys", () => {
    const selfOnly = encryptableTargetsForIdentity("me", [published]);
    expect(hasOtherPartyTargets(selfOnly, "me")).toBe(false);
    expect(() => assertRemoteEncryptableTargets(selfOnly, "me")).toThrow(
      E2EE_RECIPIENT_KEYS_MISSING,
    );
  });

  it("allows send when a remote identity published keys", () => {
    const targets = encryptableTargetsForIdentity("them", [published]);
    expect(hasOtherPartyTargets(targets, "me")).toBe(true);
    expect(() => assertRemoteEncryptableTargets(targets, "me")).not.toThrow();
  });

  it("dedupes fan-out targets and recognizes the sending device", () => {
    const duplicated = uniqueDeviceTargets([
      { identityId: "me", deviceId: "AAAAAAAA-aaaa-4aaa-8aaa-aaaaaaaaaaaa" },
      { identityId: "me", deviceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" },
      { identityId: "them", deviceId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" },
    ]);
    expect(duplicated).toHaveLength(2);
    expect(
      isLocalSendingDevice(
        duplicated[0],
        "me",
        "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      ),
    ).toBe(true);
    expect(
      isLocalSendingDevice(
        duplicated[1],
        "me",
        "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      ),
    ).toBe(false);
  });
});
