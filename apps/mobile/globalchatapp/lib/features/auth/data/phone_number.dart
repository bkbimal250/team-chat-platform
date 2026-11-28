import '../../../services/api/errors/api_exception.dart';
import 'dial_countries.dart';

export 'dial_countries.dart';

final _e164 = RegExp(r'^\+[1-9]\d{7,14}$');
final _qrLink = RegExp(
  r'^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{32,512})$',
  caseSensitive: false,
);

String flagEmoji(String code) {
  final upper = code.toUpperCase();
  if (upper.length != 2) return '';
  return String.fromCharCodes([
    0x1F1E6 + (upper.codeUnitAt(0) - 0x41),
    0x1F1E6 + (upper.codeUnitAt(1) - 0x41),
  ]);
}

DialCountry? countryByCode(String code) {
  for (final item in kDialCountries) {
    if (item.code == code) return item;
  }
  return null;
}

String? e164Phone({required String countryCode, required String national}) {
  final trimmed = national.trim();
  if (trimmed.startsWith('+')) {
    final value = trimmed.replaceAll(RegExp(r'[\s()-]'), '');
    return _e164.hasMatch(value) ? value : null;
  }
  final country = countryByCode(countryCode);
  if (country == null) return null;
  final digits = trimmed.replaceAll(RegExp(r'\D'), '');
  if (digits.isEmpty) return null;
  final value = '+${country.dial}$digits';
  return _e164.hasMatch(value) ? value : null;
}

List<DialCountry> filterDialCountries(String query) {
  final q = query.trim().toLowerCase();
  if (q.isEmpty) return kDialCountries;
  return kDialCountries
      .where(
        (item) =>
            '${item.name} ${item.code} +${item.dial}'.toLowerCase().contains(q),
      )
      .toList();
}

class QrLinkPayload {
  const QrLinkPayload({required this.id, required this.secret});
  final String id;
  final String secret;
}

QrLinkPayload? parseQrPayload(String value) {
  var candidate = value.trim();
  if (candidate.startsWith('globalchat-link:')) {
    candidate = candidate.substring(16);
  } else {
    final uri = Uri.tryParse(candidate);
    candidate = uri?.queryParameters['challenge'] ?? '';
    if (candidate.isEmpty) return null;
  }
  final match = _qrLink.firstMatch(candidate);
  if (match == null) return null;
  return QrLinkPayload(id: match.group(1)!, secret: match.group(2)!);
}

String authErrorMessage(Object error, String fallback) {
  final code = error is ApiException ? error.code : null;
  switch (code) {
    case 'OTP_EXPIRED':
      return 'This verification code has expired. Request a new one.';
    case 'OTP_RESEND_COOLDOWN':
      return 'Wait a moment before requesting another code.';
    case 'OTP_INVALID':
      return 'That verification code is incorrect.';
    case 'OTP_TOO_MANY_ATTEMPTS':
      return 'Too many incorrect attempts. Request a new code.';
    case 'ACCOUNT_EXISTS':
      return 'An account already exists for this email or phone. Sign in instead.';
    case 'REGISTRATION_NOT_ALLOWED':
      return 'This number has not been invited to a workspace yet.';
    case 'REGISTRATION_PENDING':
      return 'Registration already started. Continue verification or wait for expiry.';
    case 'REGISTRATION_EXPIRED':
      return 'This registration expired. Start again with a new verification code.';
    case 'INVALID_CREDENTIALS':
      return 'Invalid email or password.';
  }
  if (error is ApiException) return error.message;
  return fallback;
}
