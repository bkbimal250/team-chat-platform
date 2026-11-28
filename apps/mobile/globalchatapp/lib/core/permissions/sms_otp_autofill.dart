import 'dart:io';

import 'package:flutter/services.dart';

const _channelName = 'com.bimalglobal.globalchat/permissions';

/// Six-digit OTP from an SMS body (User Consent / Autofill). No SMS permission.
String? extractSmsOtp(String? message, {int length = 6}) {
  if (message == null || message.isEmpty) return null;
  final match = RegExp('\\b(\\d{$length})\\b').firstMatch(message);
  return match?.group(1);
}

class SmsOtpAutofill {
  SmsOtpAutofill({MethodChannel? channel})
    : _channel = channel ?? const MethodChannel(_channelName);

  static final instance = SmsOtpAutofill();

  final MethodChannel _channel;
  void Function(String code)? _onCode;

  Future<void> start(void Function(String code) onCode) async {
    if (!Platform.isAndroid) return;
    _onCode = onCode;
    _channel.setMethodCallHandler(_onMethod);
    try {
      await _channel.invokeMethod<bool>('startSmsConsent');
    } catch (_) {
      // Play Services missing: AutofillHints.oneTimeCode still applies.
    }
  }

  Future<void> stop() async {
    _onCode = null;
    try {
      await _channel.invokeMethod<void>('stopSmsConsent');
    } catch (_) {}
    _channel.setMethodCallHandler(null);
  }

  Future<void> _onMethod(MethodCall call) async {
    if (call.method != 'onSms') return;
    final code = extractSmsOtp(call.arguments as String?);
    if (code != null) _onCode?.call(code);
  }
}

Future<int> androidSdkInt({MethodChannel? channel}) async {
  if (!Platform.isAndroid) return 0;
  try {
    final value = await (channel ?? const MethodChannel(_channelName))
        .invokeMethod<int>('sdkInt');
    return value ?? 0;
  } catch (_) {
    return 0;
  }
}
