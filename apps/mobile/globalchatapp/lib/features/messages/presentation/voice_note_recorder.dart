import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:path_provider/path_provider.dart';
import 'package:record/record.dart';

import '../../../theme/tokens/gc_colors.dart';

class VoiceNoteRecorderBar extends StatefulWidget {
  const VoiceNoteRecorderBar({
    super.key,
    required this.onCancel,
    required this.onSend,
  });

  final VoidCallback onCancel;
  final Future<void> Function(Uint8List bytes, String filename) onSend;

  @override
  State<VoiceNoteRecorderBar> createState() => _VoiceNoteRecorderBarState();
}

class _VoiceNoteRecorderBarState extends State<VoiceNoteRecorderBar> {
  final AudioRecorder _recorder = AudioRecorder();
  String? _path;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    Future.microtask(_start);
  }

  @override
  void dispose() {
    _recorder.dispose();
    super.dispose();
  }

  Future<void> _start() async {
    if (!await _recorder.hasPermission()) {
      widget.onCancel();
      return;
    }
    final dir = await getTemporaryDirectory();
    _path = '${dir.path}/voice_${DateTime.now().millisecondsSinceEpoch}.m4a';
    await _recorder.start(
      const RecordConfig(encoder: AudioEncoder.aacLc),
      path: _path!,
    );
  }

  Future<void> _finish() async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      final stopped = await _recorder.stop();
      final filePath = stopped ?? _path;
      if (filePath == null) {
        widget.onCancel();
        return;
      }
      final bytes = await File(filePath).readAsBytes();
      if (bytes.isEmpty) {
        widget.onCancel();
        return;
      }
      await widget.onSend(bytes, 'voice-note.m4a');
      try {
        await File(filePath).delete();
      } catch (_) {}
    } catch (_) {
      widget.onCancel();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Material(
      color: Theme.of(context).colorScheme.surfaceContainerHighest,
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 4),
          child: Row(
            children: [
              IconButton(
                tooltip: 'Cancel',
                onPressed: _busy ? null : widget.onCancel,
                icon: const Icon(Icons.delete_outline),
              ),
              const Expanded(
                child: Text(
                  'Recording voice note…',
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              IconButton(
                tooltip: 'Send voice note',
                onPressed: _busy ? null : () => _finish(),
                icon: const Icon(
                  Icons.send_rounded,
                  color: GcColors.chatAccent,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
