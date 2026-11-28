import 'dart:typed_data';

import 'package:dio/dio.dart';

import '../client/gateway_client.dart';
import '../interceptors/error_interceptor.dart';

class MediaApi {
  MediaApi(this._client, {Dio? storageClient})
    : _storageClient =
          storageClient ??
          Dio(
            BaseOptions(
              connectTimeout: const Duration(seconds: 20),
              sendTimeout: const Duration(minutes: 2),
              receiveTimeout: const Duration(minutes: 2),
            ),
          );

  final GatewayClient _client;
  // Deliberately separate from Gateway auth/logging interceptors.
  final Dio _storageClient;

  Future<void> uploadSessionBytes({
    required MediaUploadSession session,
    required Uint8List bytes,
    void Function(int sent, int total)? onProgress,
  }) async {
    if (session.uploadStrategy == 'SIMPLE') {
      await putEncryptedBytes(
        uploadUrl: session.uploadUrl,
        bytes: bytes,
        contentType: 'application/octet-stream',
        requiredHeaders: session.requiredHeaders,
        onProgress: onProgress,
      );
      await completeUpload(session.mediaId);
      return;
    }
    if (session.uploadStrategy != 'MULTIPART' ||
        session.partSize <= 0 ||
        session.partCount !=
            (bytes.length + session.partSize - 1) ~/ session.partSize) {
      throw StateError('Invalid media upload authorization');
    }
    try {
      final parts = <Map<String, dynamic>>[];
      for (var number = 1; number <= session.partCount; number++) {
        final response = await _client.dio.post<List<dynamic>>(
          '/api/v1/media/${session.mediaId}/multipart/parts',
          data: {
            'part_numbers': [number],
          },
        );
        final part = response.data?.single as Map<String, dynamic>?;
        if (part == null || part['part_number'] != number) {
          throw StateError('Invalid media part authorization');
        }
        final offset = (number - 1) * session.partSize;
        final end = (offset + session.partSize).clamp(0, bytes.length);
        final result = await _storageClient.put<void>(
          part['presigned_url'] as String,
          data: Uint8List.sublistView(bytes, offset, end),
          options: Options(
            contentType: 'application/octet-stream',
            followRedirects: false,
          ),
          onSendProgress: (sent, _) =>
              onProgress?.call(offset + sent, bytes.length),
        );
        final etag = result.headers.value('etag');
        if (etag == null || etag.isEmpty) {
          throw StateError('Missing storage upload confirmation');
        }
        parts.add({'part_number': number, 'etag': etag});
      }
      await _client.dio.post<void>(
        '/api/v1/media/${session.mediaId}/multipart/complete',
        data: {'parts': parts},
      );
    } catch (_) {
      try {
        await _client.dio.delete<void>(
          '/api/v1/media/${session.mediaId}/multipart',
        );
      } catch (_) {
        /* Preserve the original failure. */
      }
      rethrow;
    }
  }

  Future<MediaUploadSession> initiateUpload({
    required String conversationId,
    required String mediaType,
    required String filename,
    required String mimeType,
    required int sizeBytes,
  }) async {
    try {
      final response = await _client.dio.post<Map<String, dynamic>>(
        '/api/v1/media/uploads',
        data: {
          'conversation_id': conversationId,
          'media_type': mediaType,
          'filename': filename,
          'mime_type': mimeType,
          'size_bytes': sizeBytes,
        },
      );
      return MediaUploadSession.fromJson(response.data!);
    } on DioException catch (e) {
      throw apiExceptionFromDio(e) ?? e;
    }
  }

  Future<String> downloadUrl(String mediaId) async {
    try {
      final response = await _client.dio.get<Map<String, dynamic>>(
        '/api/v1/media/$mediaId/download',
      );
      return response.data!['download_url'] as String;
    } on DioException catch (e) {
      throw apiExceptionFromDio(e) ?? e;
    }
  }

  Future<void> completeUpload(String mediaId) async {
    try {
      await _client.dio.post<void>('/api/v1/media/$mediaId/complete');
    } on DioException catch (e) {
      throw apiExceptionFromDio(e) ?? e;
    }
  }

  Future<void> putEncryptedBytes({
    required String uploadUrl,
    required Uint8List bytes,
    required String contentType,
    Map<String, String>? requiredHeaders,
    void Function(int sent, int total)? onProgress,
  }) async {
    await _storageClient.put<void>(
      uploadUrl,
      data: bytes,
      options: Options(
        followRedirects: false,
        headers: {'Content-Type': contentType, ...?requiredHeaders},
      ),
      onSendProgress: onProgress,
    );
  }

  Future<Uint8List> fetchBytes(String url) async {
    final response = await _storageClient.get<List<int>>(
      url,
      options: Options(responseType: ResponseType.bytes),
    );
    return Uint8List.fromList(response.data ?? []);
  }
}

class MediaUploadSession {
  const MediaUploadSession({
    required this.mediaId,
    required this.uploadUrl,
    this.requiredHeaders = const {},
    this.uploadStrategy = 'SIMPLE',
    this.partSize = 0,
    this.partCount = 0,
  });

  final String mediaId;
  final String uploadUrl;
  final Map<String, String> requiredHeaders;
  final String uploadStrategy;
  final int partSize;
  final int partCount;

  factory MediaUploadSession.fromJson(Map<String, dynamic> json) {
    final headers = json['required_headers'] as Map<String, dynamic>? ?? {};
    return MediaUploadSession(
      mediaId: json['media_id'] as String,
      uploadUrl: json['upload_url'] as String? ?? '',
      uploadStrategy: json['upload_strategy'] as String? ?? 'SIMPLE',
      partSize: json['part_size'] as int? ?? 0,
      partCount: json['part_count'] as int? ?? 0,
      requiredHeaders: headers.map(
        (k, v) => MapEntry(k.toString(), v.toString()),
      ),
    );
  }
}
