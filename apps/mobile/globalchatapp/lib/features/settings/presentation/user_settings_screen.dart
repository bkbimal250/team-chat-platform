import 'dart:async';

import 'package:image_picker/image_picker.dart';
import 'package:mime/mime.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/permissions/app_permissions.dart';
import '../../../services/api/models/contact_models.dart';
import '../../../services/api/providers/api_providers.dart';
import '../../privacy/chat_lock.dart';
import '../../privacy/disappear.dart';

class UserSettingsScreen extends ConsumerStatefulWidget {
  const UserSettingsScreen({super.key, this.privacy = false});
  final bool privacy;
  @override
  ConsumerState<UserSettingsScreen> createState() => _UserSettingsScreenState();
}

class _UserSettingsScreenState extends ConsumerState<UserSettingsScreen> {
  final _name = TextEditingController();
  final _about = TextEditingController();
  final _form = GlobalKey<FormState>();
  Map<String, dynamic>? _data;
  List<Map<String, dynamic>>? _blocked;
  List<ContactDto> _contacts = const [];
  bool _saving = false;
  String? _photoUrl;
  String _duration = 'always';
  final _hours = TextEditingController(text: '24');
  final _lockPin = TextEditingController();
  int _retention = retentionFiveMonths;
  Timer? _photoRefresh;
  int? get _selectedHours {
    if (_duration == 'always') return null;
    if (_duration == '24') return 24;
    return int.tryParse(_hours.text);
  }

  bool get _validHours =>
      _duration == 'always' ||
      (_selectedHours != null &&
          _selectedHours! >= 1 &&
          _selectedHours! <= 8760);
  Future<void> _refreshPhoto(String id) async {
    try {
      final url = await ref.read(userApiProvider).photoUrl(id);
      if (mounted && _data?['avatar_media_id'] == id) {
        setState(() => _photoUrl = url);
      }
    } catch (_) {
      if (mounted && _data?['avatar_media_id'] == id) {
        setState(() => _photoUrl = null);
      }
    }
    if (mounted && _data?['avatar_media_id'] == id) {
      _photoRefresh = Timer(
        const Duration(seconds: 30),
        () => _refreshPhoto(id),
      );
    }
  }

  Future<void> _changePhoto() async {
    if (!_validHours) {
      setState(() => _error = 'Choose 1 to 8760 hours.');
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      final allowed = await AppPermissions.ensurePhotos(context);
      if (!allowed || !mounted) {
        setState(() => _saving = false);
        return;
      }
      final image = await ImagePicker().pickImage(
        source: ImageSource.gallery,
        maxWidth: 512,
        maxHeight: 512,
        imageQuality: 85,
      );
      if (image == null || !mounted) return;
      final bytes = await image.readAsBytes();
      final mime = lookupMimeType(image.name, headerBytes: bytes);
      if (!['image/jpeg', 'image/png', 'image/webp'].contains(mime)) {
        throw ArgumentError('Unsupported image');
      }
      await ref.read(userApiProvider).setPhoto(bytes, mime!, _selectedHours);
      if (mounted) await _load();
    } catch (_) {
      if (mounted) {
        setState(
          () => _error =
              'Could not save photo. Use a JPEG, PNG or WebP under 2 MB.',
        );
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _removePhoto() async {
    setState(() => _saving = true);
    try {
      await ref.read(userApiProvider).removePhoto();
      if (mounted) await _load();
    } catch (_) {
      if (mounted) setState(() => _error = 'Could not remove photo.');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _savePhotoDuration() async {
    final id = _data?['avatar_media_id'] as String?;
    if (id == null || !_validHours || _saving) {
      if (!_validHours) setState(() => _error = 'Choose 1 to 8760 hours.');
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      final updated = await ref
          .read(userApiProvider)
          .setPhotoDuration(id, _selectedHours);
      if (mounted) setState(() => _data = updated);
    } catch (_) {
      if (mounted) setState(() => _error = 'Could not update photo duration.');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  String? _error;
  String get _section => widget.privacy ? '/privacy' : '';
  @override
  void initState() {
    super.initState();
    Future.microtask(_load);
  }

  @override
  void dispose() {
    _photoRefresh?.cancel();
    _hours.dispose();
    _lockPin.dispose();
    _name.dispose();
    _about.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final data = await ref.read(userApiProvider).get(_section);
      List<Map<String, dynamic>>? blocked;
      if (!mounted) return;
      if (widget.privacy) {
        blocked = await ref.read(userApiProvider).blockedUsers();
        try {
          _contacts = await ref.read(contactsApiProvider).list();
        } catch (_) {
          _contacts = const [];
        }
        try {
          final prefs = await ref.read(userApiProvider).get('/preferences');
          final seconds = (prefs['message_retention_seconds'] as num?)?.toInt();
          if (seconds != null && disappearTimers.contains(seconds)) {
            _retention = seconds;
          }
        } catch (_) {}
      }
      if (!mounted) return;
      _photoRefresh?.cancel();
      _photoUrl = null;
      final photoId = data['avatar_media_id'] as String?;
      final expiry = DateTime.tryParse(
        data['avatar_expires_at'] as String? ?? '',
      );
      if (expiry == null) {
        _duration = 'always';
      } else {
        final hours = expiry.difference(DateTime.now()).inHours + 1;
        _duration = hours == 24 ? '24' : 'custom';
        _hours.text = hours.clamp(1, 8760).toString();
      }
      _name.text = data['display_name'] as String? ?? '';
      _about.text = data['about'] as String? ?? '';
      setState(() {
        _data = data;
        _blocked = blocked;
        _error = null;
      });
      if (photoId != null && !widget.privacy) unawaited(_refreshPhoto(photoId));
    } catch (_) {
      if (mounted) {
        setState(() => _error = 'Could not load settings. Please retry.');
      }
    }
  }

  Future<void> _unblock(Map<String, dynamic> user) async {
    if (_saving) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Unblock contact?'),
        content: Text('Allow ${user['display_name']} to contact you again?'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Unblock'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await ref.read(userApiProvider).unblock(user['user_id'] as String);
      final blocked = await ref.read(userApiProvider).blockedUsers();
      if (mounted) setState(() => _blocked = blocked);
    } catch (_) {
      if (mounted) setState(() => _error = 'Could not unblock this contact.');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  List<String> _exceptionsFor(String field) {
    final raw = _data?['privacy_exceptions'];
    if (raw is! Map) return const [];
    final value = raw[field];
    if (value is! List) return const [];
    return value.map((item) => item.toString()).toList();
  }

  bool _exceptionSelected(String field, String userId) =>
      _exceptionsFor(field).contains(userId);

  void _toggleException(String field, String userId, bool selected) {
    final current = Map<String, dynamic>.from(
      (_data?['privacy_exceptions'] as Map?) ?? const {},
    );
    final ids = {..._exceptionsFor(field)};
    if (selected) {
      ids.add(userId);
    } else {
      ids.remove(userId);
    }
    current[field] = ids.toList();
    setState(() => _data!['privacy_exceptions'] = current);
  }

  Future<void> _save() async {
    if (_saving || !(_form.currentState?.validate() ?? false)) return;
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      const privacyKeys = {
        'profile_photo_visibility',
        'about_visibility',
        'online_status_visibility',
        'last_seen_visibility',
        'group_invitation_visibility',
        'read_receipts_enabled',
        'discoverable',
        'privacy_exceptions',
      };
      final values = widget.privacy
          ? Map<String, dynamic>.fromEntries(
              _data!.entries.where((entry) => privacyKeys.contains(entry.key)),
            )
          : <String, dynamic>{
              'display_name': _name.text.trim(),
              'about': _about.text.trim(),
            };
      final updated = await ref.read(userApiProvider).update(_section, values);
      if (widget.privacy) {
        await ref.read(userApiProvider).update('/preferences', {
          'message_retention_seconds': _retention,
        });
      }
      if (!mounted) return;
      setState(() => _data = updated);
      ScaffoldMessenger.of(context)
          .showSnackBar(const SnackBar(content: Text('Settings saved')));
    } catch (_) {
      if (mounted) {
        setState(() => _error = 'Could not save settings. Please retry.');
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: Text(widget.privacy ? 'Privacy' : 'Profile')),
    body: _data == null
        ? Center(
            child: _error == null
                ? const CircularProgressIndicator()
                : Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(_error!),
                      TextButton(onPressed: _load, child: const Text('Retry')),
                    ],
                  ),
          )
        : Form(
            key: _form,
            child: ListView(
              padding: const EdgeInsets.all(20),
              children: [
                if (!widget.privacy) ...[
                  Center(
                    child: CircleAvatar(
                      radius: 44,
                      backgroundImage: _photoUrl == null
                          ? null
                          : NetworkImage(_photoUrl!),
                      child: _photoUrl == null
                          ? const Icon(Icons.person, size: 40)
                          : null,
                    ),
                  ),
                  DropdownButtonFormField<String>(
                    initialValue: _duration,
                    decoration: const InputDecoration(
                      labelText: 'Keep profile photo for',
                    ),
                    items: const [
                      DropdownMenuItem(value: 'always', child: Text('Always')),
                      DropdownMenuItem(value: '24', child: Text('24 hours')),
                      DropdownMenuItem(
                        value: 'custom',
                        child: Text('Custom hours'),
                      ),
                    ],
                    onChanged: _saving
                        ? null
                        : (v) => setState(() => _duration = v!),
                  ),
                  if (_duration == 'custom')
                    TextField(
                      controller: _hours,
                      keyboardType: TextInputType.number,
                      decoration: const InputDecoration(
                        labelText: 'Hours (1–8760)',
                      ),
                    ),
                  Text(
                    _data!['avatar_expires_at'] == null
                        ? 'No expiry set'
                        : 'Expires: ${_data!['avatar_expires_at']}',
                  ),
                  const Text(
                    'Expired photos return to initials. Your photo privacy settings still apply.',
                  ),
                  TextButton(
                    onPressed: _saving ? null : _changePhoto,
                    child: const Text('Change photo'),
                  ),
                  if (_data!['avatar_media_id'] != null)
                    TextButton(
                      onPressed: _saving ? null : _savePhotoDuration,
                      child: const Text('Save photo duration'),
                    ),
                  if (_data!['avatar_media_id'] != null)
                    TextButton(
                      onPressed: _saving ? null : _removePhoto,
                      child: const Text('Remove photo'),
                    ),

                  TextFormField(
                    controller: _name,
                    maxLength: 200,
                    enabled: !_saving,
                    decoration: const InputDecoration(
                      labelText: 'Display name',
                    ),
                    validator: (value) => value == null || value.trim().isEmpty
                        ? 'Enter your name'
                        : null,
                  ),
                  TextFormField(
                    controller: _about,
                    maxLength: 2000,
                    maxLines: 4,
                    enabled: !_saving,
                    decoration: const InputDecoration(labelText: 'About'),
                  ),
                ] else ...[
                  for (final field in const {
                    'profile_photo_visibility': (
                      'Profile photo',
                      'Who can see your profile picture.',
                    ),
                    'about_visibility': (
                      'About',
                      'Who can read your about text.',
                    ),
                    'online_status_visibility': (
                      'Online status',
                      'Whether others see when you are online.',
                    ),
                    'last_seen_visibility': (
                      'Last seen',
                      'Hidden unless online status is also visible to that person.',
                    ),
                    'group_invitation_visibility': (
                      'Group invitations',
                      'Who can add you to personal groups. Workspace groups still follow organization roles.',
                    ),
                  }.entries)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 12),
                      child: DropdownButtonFormField<String>(
                        initialValue: _data![field.key] as String?,
                        decoration: InputDecoration(
                          labelText: field.value.$1,
                          helperText: field.value.$2,
                        ),
                        items: const [
                          DropdownMenuItem(
                            value: 'EVERYONE',
                            child: Text('Everyone'),
                          ),
                          DropdownMenuItem(
                            value: 'ORGANIZATION',
                            child: Text('Organization members'),
                          ),
                          DropdownMenuItem(
                            value: 'CONTACTS',
                            child: Text('My contacts'),
                          ),
                          DropdownMenuItem(
                            value: 'NOBODY',
                            child: Text('Nobody'),
                          ),
                        ],
                        onChanged: _saving
                            ? null
                            : (value) =>
                                  setState(() => _data![field.key] = value),
                      ),
                    ),
                  const Text(
                    'Exceptions hide this information from selected contacts even when the setting is Everyone or My contacts.',
                  ),
                  for (final field in const {
                    'last_seen_visibility': 'Last seen except',
                    'online_status_visibility': 'Online except',
                    'profile_photo_visibility': 'Photo except',
                    'about_visibility': 'About except',
                    'group_invitation_visibility': 'Group-add except',
                  }.entries)
                    ExpansionTile(
                      title: Text(field.value),
                      children: [
                        if (_contacts.where((c) => c.userId != null).isEmpty)
                          const ListTile(
                            title: Text(
                              'Save contacts to exclude specific people.',
                            ),
                          ),
                        for (final contact in _contacts.where(
                          (c) => c.userId != null,
                        ))
                          CheckboxListTile(
                            title: Text(contact.title),
                            value: _exceptionSelected(
                              field.key,
                              contact.userId!,
                            ),
                            onChanged: _saving
                                ? null
                                : (value) => _toggleException(
                                    field.key,
                                    contact.userId!,
                                    value == true,
                                  ),
                          ),
                      ],
                    ),
                  for (final field in const {
                    'read_receipts_enabled': 'Read receipts',
                    'discoverable': 'Allow contact discovery',
                  }.entries)
                    SwitchListTile(
                      title: Text(field.value),
                      subtitle: Text(
                        field.key == 'read_receipts_enabled'
                            ? 'Personal chats hide receipts unless both people enable them. Groups always show receipts.'
                            : 'Allow people who have your number to find you.',
                      ),
                      value: _data![field.key] == true,
                      onChanged: _saving
                          ? null
                          : (value) =>
                                setState(() => _data![field.key] = value),
                    ),
                  DropdownButtonFormField<int>(
                    initialValue: _retention,
                    decoration: const InputDecoration(
                      labelText: 'Default message retention',
                      helperText: 'New chats inherit this timer. Maximum 5 calendar months. Existing chats keep their own setting.',
                    ),
                    items: [
                      for (final seconds in disappearTimers)
                        DropdownMenuItem(
                          value: seconds,
                          child: Text(disappearLabel(seconds)),
                        ),
                    ],
                    onChanged: _saving
                        ? null
                        : (value) {
                            if (value != null) {
                              setState(() => _retention = value);
                            }
                          },
                  ),
                  const Divider(),
                  Text(
                    'Chat lock',
                    style: Theme.of(context).textTheme.titleMedium,
                  ),
                  const Text(
                    'PIN stays in secure storage on this device. Use it to open locked chats. Not synced to the server.',
                  ),
                  TextField(
                    controller: _lockPin,
                    obscureText: true,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      labelText: '4–8 digit PIN',
                    ),
                  ),
                  TextButton(
                    onPressed: _saving
                        ? null
                        : () async {
                            try {
                              await ref
                                  .read(chatLockProvider.notifier)
                                  .setPin(_lockPin.text);
                              if (!context.mounted) return;
                              ScaffoldMessenger.of(context).showSnackBar(
                                const SnackBar(
                                  content: Text('Chat lock PIN saved'),
                                ),
                              );
                            } catch (_) {
                              if (!mounted) return;
                              setState(() => _error = 'Use a 4–8 digit PIN.');
                            }
                          },
                    child: const Text('Save chat lock PIN'),
                  ),
                  TextButton(
                    onPressed: _saving
                        ? null
                        : () async {
                            await ref.read(chatLockProvider.notifier).clear();
                            if (!context.mounted) return;
                            _lockPin.clear();
                            ScaffoldMessenger.of(context).showSnackBar(
                              const SnackBar(
                                content: Text('Chat lock cleared'),
                              ),
                            );
                          },
                    child: const Text('Remove chat lock'),
                  ),
                  const Divider(),
                  Text(
                    'Blocked contacts',
                    style: Theme.of(context).textTheme.titleMedium,
                  ),
                  if (_blocked == null)
                    const Text('Blocked contacts could not be loaded.'),
                  if (_blocked?.isEmpty == true)
                    const Text('No blocked contacts'),
                  for (final user in _blocked ?? <Map<String, dynamic>>[])
                    ListTile(
                      title: Text(user['display_name'] as String? ?? 'Contact'),
                      trailing: TextButton(
                        onPressed: _saving ? null : () => _unblock(user),
                        child: const Text('Unblock'),
                      ),
                    ),
                ],
                if (_error != null) Text(_error!),
                const SizedBox(height: 20),
                FilledButton(
                  onPressed: _saving ? null : _save,
                  child: Text(_saving ? 'Saving...' : 'Save changes'),
                ),
              ],
            ),
          ),
  );
}
