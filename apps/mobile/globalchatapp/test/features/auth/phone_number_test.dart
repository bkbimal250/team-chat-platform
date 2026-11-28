import 'package:flutter_test/flutter_test.dart';
import 'package:globalchatapp/features/auth/data/phone_number.dart';
import 'package:globalchatapp/services/api/errors/api_exception.dart';

void main() {
  test('e164Phone formats national numbers and rejects invalid input', () {
    expect(
      e164Phone(countryCode: 'IN', national: '98765 43210'),
      '+919876543210',
    );
    expect(e164Phone(countryCode: 'IN', national: '+14155552671'), '+14155552671');
    expect(e164Phone(countryCode: 'IN', national: 'abc'), isNull);
    expect(e164Phone(countryCode: 'IN', national: '12'), isNull);
  });

  test('filterDialCountries matches name, ISO code and dial', () {
    final india = filterDialCountries('india');
    expect(india.any((item) => item.code == 'IN'), isTrue);
    expect(filterDialCountries('+91').any((item) => item.code == 'IN'), isTrue);
    expect(filterDialCountries('zzzz-none'), isEmpty);
  });

  test('parseQrPayload accepts GlobalChat link payloads only', () {
    const id = '550e8400-e29b-41d4-a716-446655440000';
    const secret = 'abcdefghijklmnopqrstuvwxyz0123456789ABCD';
    expect(
      parseQrPayload('globalchat-link:$id.$secret')?.id,
      id,
    );
    expect(
      parseQrPayload('https://app.example/link?challenge=$id.$secret')?.secret,
      secret,
    );
    expect(parseQrPayload('Bearer sensitive-token'), isNull);
  });

  test('authErrorMessage maps OTP and duplicate codes', () {
    expect(
      authErrorMessage(
        const ApiException(message: 'gone', code: 'OTP_EXPIRED'),
        'x',
      ),
      contains('expired'),
    );
    expect(
      authErrorMessage(
        const ApiException(message: 'dup', code: 'ACCOUNT_EXISTS'),
        'x',
      ),
      contains('already exists'),
    );
  });
}
