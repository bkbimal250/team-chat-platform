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

class RegisterScreen extends ConsumerStatefulWidget {
  const RegisterScreen({super.key});

  @override
  ConsumerState<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends ConsumerState<RegisterScreen> {
  final _name = TextEditingController();
  final _company = TextEditingController();
  final _email = TextEditingController();
  final _phone = TextEditingController();
  final _password = TextEditingController();
  final _confirm = TextEditingController();
  final _otp = TextEditingController();
  var _obscure = true;
  var _mode = 'personal';
  var _step = 1;
  var _busy = false;
  String? _localError;
  DialCountry _country = countryByCode('IN') ?? kDialCountries.first;
  String? _registrationId;
  String? _devCode;
  DateTime? _resendAt;

  @override
  void dispose() {
    SmsOtpAutofill.instance.stop();
    _name.dispose();
    _company.dispose();
    _email.dispose();
    _phone.dispose();
    _password.dispose();
    _confirm.dispose();
    _otp.dispose();
    super.dispose();
  }

  String? _phoneE164() =>
      e164Phone(countryCode: _country.code, national: _phone.text);

  bool get _resendReady =>
      _resendAt == null || DateTime.now().isAfter(_resendAt!);

  Future<void> _continue() async {
    setState(() => _localError = null);
    if (_mode == 'personal') {
      if (_step == 1) {
        if (_phoneE164() == null) {
          setState(() => _localError = 'Enter a valid phone number.');
          return;
        }
        setState(() => _step = 2);
        return;
      }
      if (_step == 2) {
        if (_name.text.trim().length < 2) {
          setState(() => _localError = 'Enter your name.');
          return;
        }
        if (!_email.text.trim().contains('@')) {
          setState(() => _localError = 'Enter a valid email address.');
          return;
        }
        setState(() => _step = 3);
        return;
      }
      await _submitPersonal();
      return;
    }
    if (_registrationId == null) {
      await _startCompany();
      return;
    }
    await _verifyCompany();
  }

  Future<void> _submitPersonal() async {
    if (_password.text.length < 12) {
      setState(() => _localError = 'Password must be at least 12 characters.');
      return;
    }
    if (_password.text != _confirm.text) {
      setState(() => _localError = 'Passwords do not match.');
      return;
    }
    final phone = _phoneE164();
    if (phone == null) {
      setState(() => _localError = 'Enter a valid phone number.');
      return;
    }
    if (_busy) return;
    setState(() => _busy = true);
    final ok = await ref
        .read(authControllerProvider.notifier)
        .registerPersonal(
          displayName: _name.text.trim(),
          email: _email.text.trim(),
          phone: phone,
          password: _password.text,
        );
    if (!mounted) return;
    setState(() => _busy = false);
    if (!ok) return;
    context.go('/device-setup');
  }

  Future<void> _startCompany() async {
    if (_company.text.trim().length < 2 || _name.text.trim().length < 2) {
      setState(() => _localError = 'Enter company and owner names.');
      return;
    }
    if (!_email.text.trim().contains('@')) {
      setState(() => _localError = 'Enter a valid email address.');
      return;
    }
    final phone = _phoneE164();
    if (phone == null) {
      setState(() => _localError = 'Enter a valid phone number.');
      return;
    }
    if (_busy) return;
    setState(() => _busy = true);
    try {
      final result = await ref
          .read(authRepositoryProvider)
          .startCompanyRegistration(
            companyName: _company.text.trim(),
            ownerName: _name.text.trim(),
            email: _email.text.trim(),
            phone: phone,
          );
      if (!mounted) return;
      setState(() {
        _registrationId = result.registrationId;
        _devCode = result.developmentCode;
        _resendAt = DateTime.now().add(Duration(seconds: result.resendAfter));
        _step = 2;
        _busy = false;
      });
      await SmsOtpAutofill.instance.start((code) {
        if (!mounted) return;
        _otp.text = code;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _localError = authErrorMessage(
          e,
          'Unable to start company registration.',
        );
      });
    }
  }

  Future<void> _resendCompany() async {
    if (_registrationId == null || !_resendReady || _busy) return;
    setState(() => _busy = true);
    try {
      final result = await ref
          .read(authRepositoryProvider)
          .resendCompanyRegistration(registrationId: _registrationId!);
      if (!mounted) return;
      setState(() {
        _devCode = result.developmentCode;
        _resendAt = DateTime.now().add(Duration(seconds: result.resendAfter));
        _busy = false;
        _localError = null;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _localError = authErrorMessage(e, 'Unable to resend the code.');
      });
    }
  }

  Future<void> _verifyCompany() async {
    final code = _otp.text.trim();
    if (!RegExp(r'^\d{6}$').hasMatch(code) || _registrationId == null) {
      setState(() => _localError = 'Enter the six-digit verification code.');
      return;
    }
    if (_busy) return;
    setState(() => _busy = true);
    final ok = await ref
        .read(authControllerProvider.notifier)
        .verifyCompanyRegistration(registrationId: _registrationId!, otp: code);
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
    final personal = _mode == 'personal';

    return AuthScaffold(
      title: 'Create account',
      subtitle: personal
          ? (_step == 1
                ? 'Step 1 — Country and phone number.'
                : _step == 2
                ? 'Step 2 — Your profile details.'
                : 'Step 3 — Choose a password.')
          : _registrationId == null
          ? 'Step 1 — Company details and owner phone.'
          : 'Step 2 — Verify the owner phone number.',
      footer: TextButton(
        onPressed: () => context.go('/login'),
        child: const Text('Already have an account? Sign in'),
      ),
      child: Column(
        children: [
          SegmentedButton<String>(
            segments: const [
              ButtonSegment(value: 'personal', label: Text('Personal')),
              ButtonSegment(value: 'company', label: Text('Company')),
            ],
            selected: {_mode},
            onSelectionChanged: loading
                ? null
                : (value) => setState(() {
                    _mode = value.first;
                    _step = 1;
                    _registrationId = null;
                    _localError = null;
                  }),
          ),
          const SizedBox(height: GcSpacing.md),
          if (error != null)
            Padding(
              padding: const EdgeInsets.only(bottom: GcSpacing.sm),
              child: Text(
                error,
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
            ),
          if (personal && _step == 1)
            CountryPhoneField(
              country: _country,
              controller: _phone,
              onCountryChanged: (value) => setState(() => _country = value),
              enabled: !loading,
            ),
          if (personal && _step == 2) ...[
            TextField(
              controller: _name,
              textInputAction: TextInputAction.next,
              decoration: const InputDecoration(labelText: 'Display name'),
            ),
            const SizedBox(height: GcSpacing.sm),
            TextField(
              controller: _email,
              keyboardType: TextInputType.emailAddress,
              decoration: const InputDecoration(labelText: 'Email'),
            ),
          ],
          if (personal && _step == 3) ...[
            TextField(
              controller: _password,
              obscureText: _obscure,
              decoration: InputDecoration(
                labelText: 'Password (12+ characters)',
                suffixIcon: IconButton(
                  icon: Icon(
                    _obscure ? Icons.visibility_outlined : Icons.visibility_off,
                  ),
                  onPressed: () => setState(() => _obscure = !_obscure),
                ),
              ),
            ),
            const SizedBox(height: GcSpacing.sm),
            TextField(
              controller: _confirm,
              obscureText: _obscure,
              decoration: const InputDecoration(labelText: 'Confirm password'),
            ),
          ],
          if (!personal && _registrationId == null) ...[
            TextField(
              controller: _company,
              textInputAction: TextInputAction.next,
              decoration: const InputDecoration(labelText: 'Company name'),
            ),
            const SizedBox(height: GcSpacing.sm),
            TextField(
              controller: _name,
              textInputAction: TextInputAction.next,
              decoration: const InputDecoration(labelText: 'Owner name'),
            ),
            const SizedBox(height: GcSpacing.sm),
            TextField(
              controller: _email,
              keyboardType: TextInputType.emailAddress,
              decoration: const InputDecoration(labelText: 'Email'),
            ),
            const SizedBox(height: GcSpacing.sm),
            CountryPhoneField(
              country: _country,
              controller: _phone,
              onCountryChanged: (value) => setState(() => _country = value),
              enabled: !loading,
            ),
          ],
          if (!personal && _registrationId != null) ...[
            TextField(
              controller: _otp,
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
            TextButton(
              onPressed: loading || !_resendReady ? null : _resendCompany,
              child: Text(
                _resendReady ? 'Resend code' : 'Resend available soon',
              ),
            ),
          ],
          const SizedBox(height: GcSpacing.md),
          FilledButton(
            onPressed: loading ? null : _continue,
            child: loading
                ? const SizedBox(
                    height: 20,
                    width: 20,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : Text(
                    personal
                        ? (_step < 3 ? 'Continue' : 'Create account')
                        : (_registrationId == null
                              ? 'Request verification code'
                              : 'Verify and create company'),
                  ),
          ),
          if ((personal && _step > 1) || (!personal && _registrationId != null))
            TextButton(
              onPressed: loading
                  ? null
                  : () => setState(() {
                      _localError = null;
                      if (personal) {
                        _step -= 1;
                      } else {
                        _registrationId = null;
                        _otp.clear();
                      }
                    }),
              child: const Text('Back'),
            ),
        ],
      ),
    );
  }
}
