import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../auth/application/auth_controller.dart';

class AccountScreen extends ConsumerWidget {
  const AccountScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final account = ref.watch(authControllerProvider).user;
    return Scaffold(
      appBar: AppBar(title: const Text('Account and security')),
      body: account == null
          ? const Center(child: Text('Sign in to view your account.'))
          : ListView(
              children: [
                ListTile(
                  leading: const Icon(Icons.verified_user_outlined),
                  title: const Text('Account status'),
                  subtitle: Text(account.accountStatus ?? 'Unavailable'),
                ),
                ListTile(
                  leading: const Icon(Icons.email_outlined),
                  title: const Text('Email'),
                  subtitle: Text(account.email ?? 'No email linked'),
                  trailing: Text(
                    account.emailVerified ? 'Verified' : 'Unverified',
                  ),
                ),
                ListTile(
                  leading: const Icon(Icons.phone_outlined),
                  title: const Text('Phone'),
                  subtitle: Text(account.phoneNumber ?? 'No phone linked'),
                  trailing: Text(
                    account.phoneVerified ? 'Verified' : 'Unverified',
                  ),
                ),
                ListTile(
                  leading: const Icon(Icons.devices_outlined),
                  title: const Text('Linked devices'),
                  subtitle: const Text(
                    'Review and revoke sessions and encryption keys',
                  ),
                  onTap: () => context.push('/devices'),
                ),
                if (account.email != null)
                  ListTile(
                    leading: const Icon(Icons.password_outlined),
                    title: const Text('Reset password'),
                    subtitle: const Text(
                      'Use your verified email to recover access',
                    ),
                    onTap: () => context.push('/forgot-password'),
                  ),
              ],
            ),
    );
  }
}
