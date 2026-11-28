# Flutter tests that require a physical device or emulator

These flows are covered by unit tests and Gateway HTTP checks, but they are **not** production-ready until they pass on two real Flutter runtimes. Do not treat CI `flutter test` as a substitute.

## Blocked until a device or emulator is attached

| Test | Why a device is required | How to run |
|------|--------------------------|------------|
| E2EE send/receive (1:1) | libsignal WASM/native stores and prekey fetch on two installations | Two emulators or a phone + emulator, accounts A and B, send ciphertext and confirm decrypt |
| E2EE group sender keys | Realtime `e2ee.sender_key_distribution.v1` plus local sender-key store | Three devices or two devices + one emulator in one group |
| Linked-device QR | Camera / scanner and a live QR challenge | Phone scans web/desktop QR; confirm new row in Linked devices |
| Trust warning on key change | Local identity-key store vs rotated bundle | Enroll a second device, rotate keys, confirm warning then explicit verify |
| Push / background reconnect | OS push and app lifecycle | Background the app, send a message, restore network, confirm decrypt |
| Chat lock / biometrics | Platform secure storage and local auth | Enable PIN/biometrics, kill app, reopen |

## Already verified without a device

- `isActiveE2eeDevice` rejects `REVOKED`
- Identity prekey fetch returns 404 for revoked devices
- Linked-device list formatting
- Gateway two-user plaintext/media path (not a substitute for libsignal)

## Sign-off

Use `docs/STAGING-E2E-CHECKLIST.md` on staging after devices are available. Production cutover should wait for that checklist.
