import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:globalchatapp/features/media/encrypted_media_upload.dart';
import 'package:globalchatapp/security/e2ee/services/attachment_crypto_service.dart';
import 'package:globalchatapp/services/api/client/gateway_client.dart';
import 'package:globalchatapp/services/api/media/media_api.dart';
import 'package:globalchatapp/services/auth/session_storage.dart';

class LocalSession extends SessionStorage {
  @override
  Future<String?> readAccessToken() async => 'test-only';
}

void main() {
  for (final multipart in [false, true]) {
    test(
      'ciphertext ${multipart ? 'multipart' : 'simple'} upload round trip',
      () async {
        final original = Uint8List.fromList([1, 2, 3, 4, 5]);
        final uploaded = <int>[];
        var complete = false;
        final gateway = Dio(BaseOptions(baseUrl: 'https://gateway.invalid'));
        gateway.interceptors.add(
          InterceptorsWrapper(
            onRequest: (request, handler) {
              if (request.path.endsWith('/uploads')) {
                final body = request.data as Map<String, dynamic>;
                expect(body['filename'], 'encrypted.bin');
                expect(body['mime_type'], 'application/octet-stream');
                expect(body.containsKey('file_key'), false);
                handler.resolve(
                  Response(
                    requestOptions: request,
                    statusCode: 200,
                    data: {
                      'media_id': 'm',
                      'upload_strategy': multipart ? 'MULTIPART' : 'SIMPLE',
                      if (!multipart)
                        'upload_url': 'https://storage.invalid/object',
                      'part_size': 12,
                      'part_count': 2,
                      'required_headers': {
                        'Content-Type': 'application/octet-stream',
                      },
                    },
                  ),
                );
              } else if (request.path.endsWith('/parts')) {
                final number = (request.data['part_numbers'] as List).single;
                handler.resolve(
                  Response(
                    requestOptions: request,
                    statusCode: 200,
                    data: [
                      {
                        'part_number': number,
                        'presigned_url': 'https://storage.invalid/part$number',
                      },
                    ],
                  ),
                );
              } else if (request.path.endsWith('/complete')) {
                if (multipart) {
                  expect((request.data['parts'] as List).length, 2);
                }
                complete = true;
                handler.resolve(
                  Response(requestOptions: request, statusCode: 200),
                );
              } else {
                fail('Unexpected Gateway operation');
              }
            },
          ),
        );
        final storage = Dio();
        storage.interceptors.add(
          InterceptorsWrapper(
            onRequest: (request, handler) {
              expect(request.headers.containsKey('Authorization'), false);
              uploaded.addAll(request.data as Uint8List);
              handler.resolve(
                Response(
                  requestOptions: request,
                  statusCode: 200,
                  headers: Headers.fromMap({
                    'etag': ['opaque-etag'],
                  }),
                ),
              );
            },
          ),
        );
        final uploader = EncryptedMediaUpload(
          mediaApi: MediaApi(
            GatewayClient(sessionStorage: LocalSession(), dio: gateway),
            storageClient: storage,
          ),
        );
        final result = await uploader.upload(
          conversationId: 'c',
          mediaType: 'document',
          filename: 'private.pdf',
          contentType: 'application/pdf',
          plaintext: original,
        );
        expect(complete, true);
        expect(uploaded, isNot(equals(original)));
        expect(uploaded.length, original.length + 16);
        final meta = result.mediaMeta;
        final decrypted = await AttachmentCryptoService().decryptBytes(
          fileKey: meta['file_key'] as List<int>,
          nonce: meta['nonce'] as List<int>,
          ciphertext: uploaded,
          algorithm: meta['algorithm'] as String,
          plaintextSize: original.length,
          encryptedChunkSize: meta['chunk_size'] as int,
        );
        expect(decrypted, original);
      },
    );
  }

  test('multipart storage failure aborts without completing', () async {
    final paths = <String>[];
    final gateway = Dio(BaseOptions(baseUrl: 'https://gateway.invalid'));
    gateway.interceptors.add(
      InterceptorsWrapper(
        onRequest: (request, handler) {
          paths.add(request.path);
          handler.resolve(
            Response(
              requestOptions: request,
              statusCode: 200,
              data: request.path.endsWith('/parts')
                  ? [
                      {
                        'part_number': 1,
                        'presigned_url': 'https://storage.invalid/part1',
                      },
                    ]
                  : null,
            ),
          );
        },
      ),
    );
    final storage = Dio();
    storage.interceptors.add(
      InterceptorsWrapper(
        onRequest: (request, handler) {
          handler.reject(
            DioException(
              requestOptions: request,
              type: DioExceptionType.connectionError,
            ),
          );
        },
      ),
    );
    final api = MediaApi(
      GatewayClient(sessionStorage: LocalSession(), dio: gateway),
      storageClient: storage,
    );
    await expectLater(
      api.uploadSessionBytes(
        session: const MediaUploadSession(
          mediaId: 'm',
          uploadUrl: '',
          uploadStrategy: 'MULTIPART',
          partSize: 2,
          partCount: 2,
        ),
        bytes: Uint8List.fromList([1, 2, 3]),
      ),
      throwsA(isA<DioException>()),
    );
    expect(paths, [
      '/api/v1/media/m/multipart/parts',
      '/api/v1/media/m/multipart',
    ]);
  });
}
