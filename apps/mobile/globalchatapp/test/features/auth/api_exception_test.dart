import 'package:flutter_test/flutter_test.dart';
import 'package:globalchatapp/services/api/errors/api_exception.dart';

void main() {
  test('expired and invalid tokens are treated as session expiry', () {
    expect(
      const ApiException(message: 'gone', code: 'SESSION_EXPIRED', statusCode: 401)
          .isSessionExpired,
      isTrue,
    );
    expect(
      const ApiException(message: 'bad', code: 'INVALID_TOKEN', statusCode: 401)
          .isSessionExpired,
      isTrue,
    );
    expect(
      const ApiException(message: 'denied', code: 'FORBIDDEN', statusCode: 403)
          .isSessionExpired,
      isFalse,
    );
  });
}
