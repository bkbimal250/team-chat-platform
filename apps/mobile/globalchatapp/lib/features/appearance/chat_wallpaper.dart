import 'package:flutter/material.dart';

import 'appearance_model.dart';

class ChatWallpaperBackground extends StatelessWidget {
  const ChatWallpaperBackground({
    super.key,
    required this.wallpaper,
    required this.child,
  });

  final String wallpaper;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final brightness = Theme.of(context).brightness;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: wallpaperFill(wallpaper, brightness),
      ),
      child: wallpaper == 'dots' || wallpaper == 'doodle'
          ? CustomPaint(
              painter: _DotPainter(
                color: brightness == Brightness.dark
                    ? const Color(0xFF1F2C34)
                    : const Color(0xFFD6D0C8),
                dense: wallpaper == 'doodle',
              ),
              child: child,
            )
          : child,
    );
  }
}

class _DotPainter extends CustomPainter {
  const _DotPainter({required this.color, required this.dense});

  final Color color;
  final bool dense;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()..color = color;
    const step = 24.0;
    for (var y = 0.0; y < size.height; y += step) {
      for (var x = 0.0; x < size.width; x += step) {
        canvas.drawCircle(Offset(x, y), 1, paint);
        if (dense) {
          canvas.drawCircle(Offset(x + 12, y + 12), 1, paint);
        }
      }
    }
  }

  @override
  bool shouldRepaint(covariant _DotPainter oldDelegate) =>
      oldDelegate.color != color || oldDelegate.dense != dense;
}
