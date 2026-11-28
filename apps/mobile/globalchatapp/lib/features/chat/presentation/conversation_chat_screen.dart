import 'package:image_picker/image_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../components/ui/gc_loading.dart';
import '../../../core/permissions/app_permissions.dart';
import '../../../theme/tokens/gc_colors.dart';
import '../../appearance/appearance_controller.dart';
import '../../privacy/chat_lock.dart';
import '../../appearance/appearance_model.dart';
import '../../appearance/chat_theme_sheet.dart';
import '../../appearance/chat_wallpaper.dart';
import '../../messages/domain/message.dart';
import '../../messages/presentation/composer_controller.dart';
import '../../messages/presentation/voice_note_recorder.dart';
import '../application/chat_controller.dart';

class ConversationChatScreen extends ConsumerStatefulWidget {
  const ConversationChatScreen({super.key, required this.conversationId});

  final String conversationId;

  @override
  ConsumerState<ConversationChatScreen> createState() =>
      _ConversationChatScreenState();
}

class _ConversationChatScreenState
    extends ConsumerState<ConversationChatScreen> {
  final _input = TextEditingController();
  bool _hasMore = true;
  bool _loadingOlder = false;

  @override
  void initState() {
    super.initState();
    Future.microtask(
      () => ref
          .read(chatControllerProvider.notifier)
          .mount(widget.conversationId),
    );
  }

  @override
  void dispose() {
    _input.dispose();
    super.dispose();
  }

  Future<void> _loadOlder(ChatController notifier) async {
    if (_loadingOlder || !_hasMore) return;
    setState(() => _loadingOlder = true);
    final count = await notifier.loadOlder();
    if (!mounted) return;
    setState(() {
      _loadingOlder = false;
      if (count < 50) _hasMore = false;
    });
  }

  @override
  Widget build(BuildContext context) {
    final chat = ref.watch(chatControllerProvider);
    final composer = ref.watch(composerProvider);
    final chatNotifier = ref.read(chatControllerProvider.notifier);

    final brightness = Theme.of(context).brightness;
    final palette = ref.watch(
      appearanceProvider.select(
        (state) => state.paletteFor(brightness, widget.conversationId),
      ),
    );
    final lock = ref.watch(chatLockProvider);
    if (!lock.ready) {
      return const Scaffold(body: GcLoading());
    }
    if (lock.isLocked(widget.conversationId) && !lock.sessionOpen) {
      return _ChatLockScreen(conversationId: widget.conversationId);
    }

    return Scaffold(
      backgroundColor: wallpaperFill(palette.wallpaper, brightness),
      appBar: AppBar(
        backgroundColor: GcColors.chatListHeader(brightness),
        elevation: 0,
        titleSpacing: 0,
        title: InkWell(
          onTap: () =>
              context.push('/chat/${widget.conversationId}/group-info'),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                chat.title,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w600,
                ),
              ),
              Text(
                chat.typingMemberIds.isNotEmpty
                    ? 'typing…'
                    : (chat.isGroup ? 'tap for group info' : 'tap for info'),
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  color: chat.typingMemberIds.isNotEmpty
                      ? palette.accent
                      : Theme.of(context).colorScheme.onSurfaceVariant,
                ),
              ),
            ],
          ),
        ),
        actions: [
          IconButton(
            icon: const Icon(Icons.palette_outlined),
            tooltip: 'Chat theme',
            onPressed: () => showChatThemeSheet(context, widget.conversationId),
          ),
          IconButton(
            icon: const Icon(Icons.videocam_outlined),
            tooltip: 'Video call',
            onPressed: () => _comingSoon(context, 'Video calls'),
          ),
          IconButton(
            icon: const Icon(Icons.call_outlined),
            tooltip: 'Voice call',
            onPressed: () => _comingSoon(context, 'Voice calls'),
          ),
        ],
      ),
      body: SafeArea(
        child: Column(
          children: [
            if (chat.error != null)
              MaterialBanner(
                content: Text(chat.error!),
                actions: [
                  TextButton(
                    onPressed: () => chatNotifier.refresh(),
                    child: const Text('Retry'),
                  ),
                ],
              ),
            if (composer.reply != null)
              _ReplyBar(
                preview: composer.reply!.text ?? '',
                onCancel: () =>
                    ref.read(composerProvider.notifier).cancelReply(),
              ),
            if (composer.editing != null)
              _EditBar(
                onCancel: () =>
                    ref.read(composerProvider.notifier).cancelEdit(),
              ),
            Expanded(
              child: ChatWallpaperBackground(
                wallpaper: palette.wallpaper,
                child: chat.loading
                    ? const GcLoading()
                    : chat.messages.isEmpty
                    ? const Center(child: Text('No messages yet'))
                    : ListView.builder(
                        reverse: true,
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 12,
                        ),
                        itemCount: chat.messages.length + (_hasMore ? 1 : 0),
                        itemBuilder: (context, index) {
                          if (index == chat.messages.length) {
                            if (!_loadingOlder) {
                              WidgetsBinding.instance.addPostFrameCallback(
                                (_) => _loadOlder(chatNotifier),
                              );
                            }
                            return const Padding(
                              padding: EdgeInsets.symmetric(vertical: 12),
                              child: Center(
                                child: SizedBox(
                                  width: 20,
                                  height: 20,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                  ),
                                ),
                              ),
                            );
                          }
                          final message =
                              chat.messages[chat.messages.length - 1 - index];
                          return _Bubble(
                            message: message,
                            palette: palette,
                            onOpenAttachment: message.mediaPayload != null
                                ? () => _openAttachment(
                                    context,
                                    message,
                                    chatNotifier,
                                  )
                                : null,
                            onLongPress: () =>
                                _showActions(context, message, chatNotifier),
                            onRetry: message.status == MessageStatus.failed
                                ? () => chatNotifier.retrySend(message)
                                : null,
                          );
                        },
                      ),
              ),
            ),
            if (composer.mode == ComposerMode.recording)
              VoiceNoteRecorderBar(
                onCancel: () =>
                    ref.read(composerProvider.notifier).cancelRecording(),
                onSend: (bytes, filename) async {
                  ref.read(composerProvider.notifier).finishRecording();
                  await chatNotifier.sendAttachment(
                    bytes: bytes,
                    filename: filename,
                    mimeType: 'audio/mp4',
                  );
                },
              )
            else
              ColoredBox(
                color: GcColors.chatComposer(brightness),
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(6, 6, 6, 8),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      IconButton(
                        onPressed: chat.sending
                            ? null
                            : () => _showAttachSheet(chatNotifier),
                        icon: const Icon(Icons.add_rounded),
                        tooltip: 'Attach',
                      ),
                      Expanded(
                        child: Container(
                          decoration: BoxDecoration(
                            color: Theme.of(context).colorScheme.surface,
                            borderRadius: BorderRadius.circular(24),
                          ),
                          padding: const EdgeInsets.symmetric(horizontal: 4),
                          child: TextField(
                            controller: _input,
                            onChanged: (value) {
                              ref
                                  .read(composerProvider.notifier)
                                  .setText(value);
                              chatNotifier.onComposerTextChanged(value);
                            },
                            decoration: InputDecoration(
                              hintText: composer.editing != null
                                  ? 'Edit message'
                                  : 'Message',
                              border: InputBorder.none,
                              contentPadding: const EdgeInsets.symmetric(
                                horizontal: 12,
                                vertical: 10,
                              ),
                            ),
                            minLines: 1,
                            maxLines: 6,
                            textCapitalization: TextCapitalization.sentences,
                          ),
                        ),
                      ),
                      if (composer.text.trim().isEmpty &&
                          composer.editing == null &&
                          !chat.sending)
                        IconButton(
                          onPressed: () async {
                            final ok = await AppPermissions.ensure(
                              context,
                              AppPermissionKind.microphone,
                            );
                            if (!ok || !mounted) return;
                            ref
                                .read(composerProvider.notifier)
                                .startRecording();
                          },
                          icon: const Icon(Icons.mic_none_rounded),
                          tooltip: 'Voice note',
                        )
                      else
                        IconButton(
                          onPressed:
                              chat.sending || composer.text.trim().isEmpty
                              ? null
                              : () async {
                                  if (composer.editing != null) {
                                    final ok = ref
                                        .read(composerProvider.notifier)
                                        .saveEdit();
                                    if (ok) {
                                      await chatNotifier.editMessage(
                                        composer.editing!,
                                        _input.text,
                                      );
                                      ref
                                          .read(composerProvider.notifier)
                                          .cancelEdit();
                                      _input.clear();
                                    }
                                    return;
                                  }
                                  final text = _input.text;
                                  _input.clear();
                                  ref
                                      .read(composerProvider.notifier)
                                      .setText('');
                                  await chatNotifier.send(
                                    text,
                                    replyToId: composer.reply?.id,
                                    replyPreview: composer.reply?.text,
                                  );
                                  if (composer.reply != null) {
                                    ref
                                        .read(composerProvider.notifier)
                                        .cancelReply();
                                  }
                                },
                          icon: Icon(
                            composer.editing != null
                                ? Icons.check_rounded
                                : Icons.send_rounded,
                            color: GcColors.chatAccent,
                          ),
                        ),
                    ],
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }

  void _comingSoon(BuildContext context, String feature) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text('$feature are coming soon to MiChat.')),
    );
  }

  Future<void> _openAttachment(
    BuildContext context,
    ChatMessage message,
    ChatController notifier,
  ) async {
    showDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (_) => const Center(child: CircularProgressIndicator()),
    );
    final bytes = await notifier.downloadAttachment(message);
    if (!context.mounted) return;
    Navigator.of(context).pop();
    if (bytes == null) return;
    final mime =
        message.mediaPayload?['content_type'] as String? ?? 'image/jpeg';
    if (mime.startsWith('image/')) {
      await showDialog<void>(
        context: context,
        builder: (ctx) => Dialog(
          child: InteractiveViewer(
            child: Image.memory(bytes, fit: BoxFit.contain),
          ),
        ),
      );
    } else {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            'Downloaded ${message.mediaPayload?['filename'] ?? 'attachment'} (${bytes.length} bytes)',
          ),
        ),
      );
    }
  }

  Future<void> _showAttachSheet(ChatController notifier) async {
    final source = await showModalBottomSheet<ImageSource>(
      context: context,
      builder: (ctx) => SafeArea(
        child: Wrap(
          children: [
            ListTile(
              leading: const Icon(Icons.photo_camera_outlined),
              title: const Text('Camera'),
              onTap: () => Navigator.pop(ctx, ImageSource.camera),
            ),
            ListTile(
              leading: const Icon(Icons.photo_library_outlined),
              title: const Text('Gallery'),
              onTap: () => Navigator.pop(ctx, ImageSource.gallery),
            ),
          ],
        ),
      ),
    );
    if (source == null || !mounted) return;
    await _pickAttachment(notifier, source);
  }

  Future<void> _pickAttachment(
    ChatController notifier,
    ImageSource source,
  ) async {
    final allowed = source == ImageSource.camera
        ? await AppPermissions.ensure(context, AppPermissionKind.camera)
        : await AppPermissions.ensurePhotos(context);
    if (!allowed || !mounted) return;
    final picked = await ImagePicker().pickImage(source: source);
    if (picked == null) return;
    final bytes = await picked.readAsBytes();
    await notifier.sendAttachment(
      bytes: bytes,
      filename: picked.name,
      mimeType: 'image/jpeg',
    );
  }

  void _showActions(
    BuildContext context,
    ChatMessage message,
    ChatController notifier,
  ) {
    showModalBottomSheet<void>(
      context: context,
      builder: (ctx) => SafeArea(
        child: Wrap(
          children: [
            if (message.trustWarning != null)
              ListTile(
                leading: const Icon(Icons.warning_amber_rounded),
                title: const Text('Identity changed'),
                subtitle: Text(message.trustWarning!),
              ),
            if (!message.isMine &&
                message.trustWarning != null &&
                message.senderUserId != null &&
                message.senderDeviceId != null)
              ListTile(
                leading: const Icon(Icons.verified_user_outlined),
                title: const Text('Trust identity and reload'),
                onTap: () {
                  Navigator.pop(ctx);
                  notifier.trustSenderDevice(
                    remoteIdentityId: message.senderUserId!,
                    backendDeviceId: message.senderDeviceId!,
                  );
                },
              ),
            if (message.type != MessageType.deleted)
              ListTile(
                leading: const Icon(Icons.reply_rounded),
                title: const Text('Reply'),
                onTap: () {
                  ref.read(composerProvider.notifier).startReply(message);
                  Navigator.pop(ctx);
                },
              ),
            if (message.isMine && message.type != MessageType.deleted)
              ListTile(
                leading: const Icon(Icons.edit_rounded),
                title: const Text('Edit'),
                onTap: () {
                  ref.read(composerProvider.notifier).startEdit(message);
                  _input.text = message.text ?? '';
                  Navigator.pop(ctx);
                },
              ),
            if (message.isMine)
              ListTile(
                leading: const Icon(Icons.delete_outline),
                title: const Text('Delete'),
                onTap: () {
                  Navigator.pop(ctx);
                  notifier.deleteMessage(message);
                },
              ),
            ListTile(
              leading: const Icon(Icons.add_reaction_outlined),
              title: const Text('React 👍'),
              onTap: () {
                Navigator.pop(ctx);
                notifier.toggleReaction(message, '👍');
              },
            ),
          ],
        ),
      ),
    );
  }
}

class _ReplyBar extends StatelessWidget {
  const _ReplyBar({required this.preview, required this.onCancel});
  final String preview;
  final VoidCallback onCancel;

  @override
  Widget build(BuildContext context) => Material(
    color: Theme.of(context).colorScheme.surfaceContainerHighest,
    child: ListTile(
      dense: true,
      title: Text(
        'Replying to: $preview',
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
      ),
      trailing: IconButton(icon: const Icon(Icons.close), onPressed: onCancel),
    ),
  );
}

class _EditBar extends StatelessWidget {
  const _EditBar({required this.onCancel});
  final VoidCallback onCancel;

  @override
  Widget build(BuildContext context) => Material(
    color: Theme.of(context).colorScheme.secondaryContainer,
    child: ListTile(
      dense: true,
      title: const Text('Editing message'),
      trailing: IconButton(icon: const Icon(Icons.close), onPressed: onCancel),
    ),
  );
}

class _Bubble extends StatelessWidget {
  const _Bubble({
    required this.message,
    required this.palette,
    this.onLongPress,
    this.onRetry,
    this.onOpenAttachment,
  });

  final ChatMessage message;
  final ChatPalette palette;
  final VoidCallback? onLongPress;
  final VoidCallback? onRetry;
  final VoidCallback? onOpenAttachment;

  @override
  Widget build(BuildContext context) {
    final outgoing = message.isMine;
    final label = message.decryptFailed
        ? (message.trustWarning ??
              'This message could not be decrypted on this device.')
        : (message.text ??
              (message.mediaPayload != null
                  ? 'Encrypted attachment'
                  : 'Encrypted message'));
    return Align(
      alignment: outgoing ? Alignment.centerRight : Alignment.centerLeft,
      child: GestureDetector(
        onLongPress: onLongPress,
        onTap: onOpenAttachment,
        child: Container(
          constraints: BoxConstraints(
            maxWidth: MediaQuery.sizeOf(context).width * .78,
          ),
          margin: const EdgeInsets.only(bottom: 4),
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
          decoration: BoxDecoration(
            color: message.decryptFailed
                ? Theme.of(context).colorScheme.errorContainer
                : outgoing
                ? palette.bubbleOut
                : palette.bubbleIn,
            borderRadius: BorderRadius.only(
              topLeft: const Radius.circular(12),
              topRight: const Radius.circular(12),
              bottomLeft: Radius.circular(outgoing ? 12 : 4),
              bottomRight: Radius.circular(outgoing ? 4 : 12),
            ),
            boxShadow: [
              BoxShadow(
                color: Colors.black.withValues(alpha: 0.04),
                blurRadius: 1,
                offset: const Offset(0, 1),
              ),
            ],
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Align(
                alignment: Alignment.centerLeft,
                child: Text(
                  label,
                  style: TextStyle(
                    color: outgoing
                        ? palette.bubbleOutText
                        : palette.bubbleInText,
                  ),
                ),
              ),
              if (message.reactions.isNotEmpty)
                Wrap(
                  spacing: 4,
                  children: message.reactions
                      .map(
                        (r) => Chip(
                          label: Text('${r.emoji} ${r.count}'),
                          visualDensity: VisualDensity.compact,
                        ),
                      )
                      .toList(),
                ),
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (message.editedAt != null)
                    Padding(
                      padding: const EdgeInsets.only(right: 4),
                      child: Text(
                        'Edited',
                        style: Theme.of(context).textTheme.labelSmall,
                      ),
                    ),
                  if (outgoing) _ReceiptIcon(status: message.status),
                  if (!outgoing)
                    Text(
                      _statusLabel(message.status),
                      style: Theme.of(context).textTheme.labelSmall,
                    ),
                  if (onRetry != null) ...[
                    const SizedBox(width: 8),
                    TextButton(onPressed: onRetry, child: const Text('Retry')),
                  ],
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  String _statusLabel(MessageStatus status) {
    switch (status) {
      case MessageStatus.sending:
        return 'Sending…';
      case MessageStatus.failed:
        return 'Failed';
      case MessageStatus.delivered:
        return 'Delivered';
      case MessageStatus.read:
        return 'Read';
      case MessageStatus.sent:
        return 'Sent';
    }
  }
}

class _ChatLockScreen extends ConsumerStatefulWidget {
  const _ChatLockScreen({required this.conversationId});
  final String conversationId;

  @override
  ConsumerState<_ChatLockScreen> createState() => _ChatLockScreenState();
}

class _ChatLockScreenState extends ConsumerState<_ChatLockScreen> {
  final _pin = TextEditingController();
  String? _error;

  @override
  void dispose() {
    _pin.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Chat locked')),
      body: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          children: [
            const Text(
              'Enter your device chat lock PIN. It is stored only on this device.',
            ),
            TextField(
              controller: _pin,
              obscureText: true,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(labelText: 'PIN'),
            ),
            if (_error != null) Text(_error!),
            const SizedBox(height: 12),
            FilledButton(
              onPressed: () async {
                final ok = await ref
                    .read(chatLockProvider.notifier)
                    .unlockWithPin(_pin.text);
                if (!ok && mounted) {
                  setState(() => _error = 'That PIN did not match.');
                }
              },
              child: const Text('Unlock'),
            ),
          ],
        ),
      ),
    );
  }
}

class _ReceiptIcon extends StatelessWidget {
  const _ReceiptIcon({required this.status});

  final MessageStatus status;

  @override
  Widget build(BuildContext context) {
    if (status == MessageStatus.sending || status == MessageStatus.failed) {
      return const SizedBox.shrink();
    }
    final isRead = status == MessageStatus.read;
    final isDelivered = status == MessageStatus.delivered || isRead;
    return Icon(
      isDelivered ? Icons.done_all_rounded : Icons.done_rounded,
      size: 16,
      color: isRead ? GcColors.chatAccent : Colors.grey,
    );
  }
}
