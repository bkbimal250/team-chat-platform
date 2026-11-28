import 'dart:math';
import 'dart:typed_data';

import 'package:libsignal/libsignal.dart';
import 'package:cryptography/cryptography.dart' as crypto;

import '../models/encrypted_attachment_descriptor.dart';

/// Per-file random keys + chunked AES-256-GCM, interoperable with the web client.
///
/// Upload **encrypted** bytes to object storage and put the file key only in
/// the Signal-encrypted message payload.
class AttachmentCryptoService {
  static const _nonceLength = 12;
  static const _keyLength = 32;

  static const chunkSize = 4 * 1024 * 1024;

  Future<EncryptedAttachmentPayload> encryptBytes(List<int> plaintext) async {
    final random = Random.secure();
    final key = List<int>.generate(_keyLength, (_) => random.nextInt(256));
    final nonce = _randomNonce()..fillRange(8, 12, 0);
    final cipher = crypto.AesGcm.with256bits();
    final secret = crypto.SecretKey(key);
    final ciphertext = <int>[];
    for (
      var offset = 0, index = 0;
      offset < plaintext.length;
      offset += chunkSize, index++
    ) {
      final box = await cipher.encrypt(
        plaintext.sublist(
          offset,
          (offset + chunkSize).clamp(0, plaintext.length),
        ),
        secretKey: secret,
        nonce: _nonceForChunk(nonce, index),
      );
      ciphertext.addAll(box.cipherText);
      ciphertext.addAll(box.mac.bytes);
    }
    return EncryptedAttachmentPayload(
      ciphertext: Uint8List.fromList(ciphertext),
      fileKey: key,
      nonce: nonce,
    );
  }

  Future<List<int>> decryptBytes({
    required List<int> fileKey,
    required List<int> nonce,
    required List<int> ciphertext,
    String? algorithm,
    int? plaintextSize,
    int? encryptedChunkSize,
  }) async {
    if (algorithm == null || algorithm == 'AES-256-GCM-SIV') {
      return Aes256GcmSiv(key: fileKey)
          .decrypt(
            ciphertext: ciphertext,
            nonce: nonce,
            associatedData: const [],
          )
          .toList();
    }
    if (algorithm != 'AES-256-GCM' ||
        fileKey.length != 32 ||
        nonce.length != 12) {
      throw StateError('Unsupported encrypted attachment');
    }
    final total = plaintextSize ?? ciphertext.length - 16;
    final partSize = encryptedChunkSize ?? total;
    if (total <= 0 ||
        partSize <= 0 ||
        ciphertext.length !=
            total + ((total + partSize - 1) ~/ partSize) * 16) {
      throw StateError('Invalid encrypted attachment size');
    }
    final cipher = crypto.AesGcm.with256bits();
    final result = <int>[];
    var offset = 0;
    for (var index = 0; index * partSize < total; index++) {
      final size = (total - index * partSize).clamp(0, partSize);
      final bytes = ciphertext.sublist(offset, offset + size);
      final mac = ciphertext.sublist(offset + size, offset + size + 16);
      result.addAll(
        await cipher.decrypt(
          crypto.SecretBox(
            bytes,
            nonce: _nonceForChunk(nonce, index),
            mac: crypto.Mac(mac),
          ),
          secretKey: crypto.SecretKey(fileKey),
        ),
      );
      offset += size + 16;
    }
    return result;
  }

  EncryptedAttachmentDescriptor describeUpload({
    required EncryptedAttachmentPayload payload,
    required String objectKey,
    required String contentType,
    required List<int> wrappedFileKey,
  }) => EncryptedAttachmentDescriptor(
    objectKey: objectKey,
    contentType: contentType,
    byteLength: payload.ciphertext.length,
    nonce: payload.nonce,
    wrappedFileKey: wrappedFileKey,
  );

  List<int> _randomNonce() {
    final random = Random.secure();
    return List.generate(_nonceLength, (_) => random.nextInt(256));
  }

  List<int> _nonceForChunk(List<int> base, int index) {
    if (index < 0 || index > 0xffffffff) {
      throw StateError('Invalid encrypted attachment chunk');
    }
    return <int>[
      ...base.take(8),
      (index >> 24) & 255,
      (index >> 16) & 255,
      (index >> 8) & 255,
      index & 255,
    ];
  }
}

class EncryptedAttachmentPayload {
  const EncryptedAttachmentPayload({
    required this.ciphertext,
    required this.fileKey,
    required this.nonce,
  });

  final Uint8List ciphertext;
  final List<int> fileKey;
  final List<int> nonce;
}
