import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:globalchatapp/security/e2ee/services/attachment_crypto_service.dart';

void main() {
  test('encrypted attachment round trip preserves bytes', () async {
    final service = AttachmentCryptoService();
    final original = Uint8List.fromList(List.generate(1024, (i) => i % 251));
    final encrypted = await service.encryptBytes(original);
    expect(encrypted.ciphertext, isNot(equals(original)));
    expect(encrypted.ciphertext.length, original.length + 16);
    final result = await service.decryptBytes(
      fileKey: encrypted.fileKey,
      nonce: encrypted.nonce,
      ciphertext: encrypted.ciphertext,
      algorithm: 'AES-256-GCM',
      plaintextSize: original.length,
      encryptedChunkSize: AttachmentCryptoService.chunkSize,
    );
    expect(result, original);
  });

  test('tampered attachment fails authentication', () async {
    final service = AttachmentCryptoService();
    final encrypted = await service.encryptBytes([1, 2, 3]);
    final tampered = [...encrypted.ciphertext]..[0] ^= 1;
    await expectLater(
      service.decryptBytes(
        fileKey: encrypted.fileKey,
        nonce: encrypted.nonce,
        ciphertext: tampered,
        algorithm: 'AES-256-GCM',
        plaintextSize: 3,
        encryptedChunkSize: AttachmentCryptoService.chunkSize,
      ),
      throwsA(anything),
    );
  });
}
