import 'dart:typed_data';

import '../../security/e2ee/services/attachment_crypto_service.dart';
import '../../services/api/media/media_api.dart';

/// Encrypt locally, upload ciphertext bytes, return media id for E2EE payload JSON.
class EncryptedMediaUpload {
  EncryptedMediaUpload({
    AttachmentCryptoService? attachmentCrypto,
    required MediaApi mediaApi,
  }) : _attachmentCrypto = attachmentCrypto ?? AttachmentCryptoService(),
       _mediaApi = mediaApi;

  final AttachmentCryptoService _attachmentCrypto;
  final MediaApi _mediaApi;

  Future<({String mediaId, Map<String, dynamic> mediaMeta})> upload({
    required String conversationId,
    required String mediaType,
    required String filename,
    required String contentType,
    required Uint8List plaintext,
    void Function(int sent, int total)? onProgress,
  }) async {
    final encrypted = await _attachmentCrypto.encryptBytes(plaintext);
    final session = await _mediaApi.initiateUpload(
      conversationId: conversationId,
      mediaType: mediaType,
      filename: 'encrypted.bin',
      mimeType: 'application/octet-stream',
      sizeBytes: encrypted.ciphertext.length,
    );
    await _mediaApi.uploadSessionBytes(
      session: session,
      bytes: Uint8List.fromList(encrypted.ciphertext),
      onProgress: onProgress,
    );
    return (
      mediaId: session.mediaId,
      mediaMeta: {
        'media_id': session.mediaId,
        'media_type': mediaType,
        'content_type': contentType,
        'filename': filename,
        'nonce': encrypted.nonce,
        'file_key': encrypted.fileKey,
        'encrypted': true,
        'algorithm': 'AES-256-GCM',
        'chunk_size': AttachmentCryptoService.chunkSize,
        'size_bytes': plaintext.length,
      },
    );
  }
}
