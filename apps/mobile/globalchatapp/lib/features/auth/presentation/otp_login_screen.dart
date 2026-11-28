import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/permissions/sms_otp_autofill.dart';
import '../../../theme/tokens/gc_spacing.dart';
import '../application/auth_controller.dart';
import '../application/auth_state.dart';
import '../data/phone_number.dart';
import 'widgets/auth_scaffold.dart';
import 'widgets/country_phone_field.dart';

class OtpLoginScreen extends ConsumerStatefulWidget {
  const OtpLoginScreen({super.key});

  @override
  ConsumerState<OtpLoginScreen> createState() => _OtpLoginScreenState();
}

class _OtpLoginScreenState extends ConsumerState<OtpLoginScreen> {
  final _phone = TextEditingController();
  final _code = TextEditingController();
  DialCountry _country = countryByCode('IN') ?? kDialCountries.first;
  String? _challengeId;
  String? _devCode;
  String? _localError;
  var _busy = false;
  var _countdown = 0;
  Timer? _timer;

  @override
  void dispose() {
    _timer?.cancel();
    SmsOtpAutofill.instance.stop();
    _phone.dispose();
    _code.dispose();
    super.dispose();
  }

  void _tick() {
    _timer?.cancel();
    _timer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (_countdown <= 1) {
        timer.cancel();
        setState(() => _countdown = 0);
        return;
      }
      setState(() => _countdown -= 1);
    });
  }

  Future<void> _requestCode() async {
    if (_busy || _countdown > 0) return;
    final phone = e164Phone(countryCode: _country.code, national: _phone.text);
    if (phone == null) {
      setState(() => _localError = 'Enter a valid phone number.');
      return;
    }
    setState(() {
      _busy = true;
      _localError = null;
    });
    try {
      final result = await ref
          .read(authRepositoryProvider)
          .requestOtp(phone: phone, purpose: 'LOGIN');
      if (!mounted) return;
      setState(() {
        _challengeId = result.challengeId;
        _devCode = result.developmentCode;
        _countdown = 60;
        _busy = false;
      });
      _tick();
      await SmsOtpAutofill.instance.start((code) {
        if (!mounted) return;
        _code.text = code;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _localError = authErrorMessage(e, 'Unable to request code.');
      });
    }
  }

  Future<void> _verify() async {
    if (_challengeId == null || _busy) return;
    final code = _code.text.trim();
    if (!RegExp(r'^\d{6}$').hasMatch(code)) {
      setState(() => _localError = 'Enter the six-digit verification code.');
      return;
    }
    setState(() => _busy = true);
    final ok = await ref
        .read(authControllerProvider.notifier)
        .verifyOtp(challengeId: _challengeId!, code: code);
    if (!mounted) return;
    setState(() => _busy = false);
    if (!ok) return;
    context.go('/device-setup');
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authControllerProvider);
    final loading = _busy || auth.status == AuthStatus.authenticating;
    final error = _localError ?? auth.errorMessage;
    final codeSent = _challengeId != null;

    return AuthScaffold(
      title: 'Phone sign-in',
      subtitle: 'We will send a one-time code if your number is eligible.',
      footer: TextButton(
        onPressed: () => context.pop(),
        child: const Text('Use email instead'),
      ),
      child: Column(
        children: [
          if (error != null)
            Text(
              error,
              style: TextStyle(color: Theme.of(context).colorScheme.error),
            ),
          CountryPhoneField(
            country: _country,
            controller: _phone,
            onCountryChanged: (value) => setState(() => _country = value),
            enabled: !loading && !codeSent,
          ),
          if (codeSent) ...[
            const SizedBox(height: GcSpacing.sm),
            TextField(
              controller: _code,
              keyboardType: TextInputType.number,
              maxLength: 6,
              autofillHints: const [AutofillHints.oneTimeCode],
              textInputAction: TextInputAction.done,
              decoration: const InputDecoration(labelText: '6-digit code'),
            ),
            if (_devCode != null)
              Text(
                'Development code: $_devCode',
                style: Theme.of(context).textTheme.bodySmall,
              ),
          ],
          const SizedBox(height: GcSpacing.md),
          FilledButton(
            onPressed: loading ? null : (codeSent ? _verify : _requestCode),
            child: Text(codeSent ? 'Verify and continue' : 'Send code'),
          ),
          if (codeSent)
            TextButton(
              onPressed: loading || _countdown > 0 ? null : _requestCode,
              child: Text(
                _countdown > 0
                    ? 'Resend available in ${_countdown}s'
                    : 'Resend code',
              ),
            ),
          if (codeSent)
            TextButton(
              onPressed: loading
                  ? null
                  : () => setState(() {
                      _challengeId = null;
                      _localError = null;
                      _code.clear();
                    }),
              child: const Text('Use another number'),
            ),
        ],
      ),
    );
  }
}
