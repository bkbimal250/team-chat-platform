import 'package:flutter/material.dart';

import '../features/appearance/appearance_model.dart';
import 'tokens/gc_colors.dart';

@immutable
class GcChatStyle extends ThemeExtension<GcChatStyle> {
  const GcChatStyle({
    required this.accent,
    required this.bubbleOut,
    required this.bubbleIn,
    required this.bubbleOutText,
    required this.bubbleInText,
    required this.wallpaper,
  });

  final Color accent;
  final Color bubbleOut;
  final Color bubbleIn;
  final Color bubbleOutText;
  final Color bubbleInText;
  final String wallpaper;

  factory GcChatStyle.fromPalette(ChatPalette palette) => GcChatStyle(
        accent: palette.accent,
        bubbleOut: palette.bubbleOut,
        bubbleIn: palette.bubbleIn,
        bubbleOutText: palette.bubbleOutText,
        bubbleInText: palette.bubbleInText,
        wallpaper: palette.wallpaper,
      );

  factory GcChatStyle.defaults(Brightness brightness) => GcChatStyle(
        accent: GcColors.chatAccent,
        bubbleOut: GcColors.chatBubbleOut(brightness),
        bubbleIn: GcColors.chatBubbleIn(brightness),
        bubbleOutText: contrastText(GcColors.chatBubbleOut(brightness)),
        bubbleInText: contrastText(GcColors.chatBubbleIn(brightness)),
        wallpaper: 'dots',
      );

  @override
  GcChatStyle copyWith({
    Color? accent,
    Color? bubbleOut,
    Color? bubbleIn,
    Color? bubbleOutText,
    Color? bubbleInText,
    String? wallpaper,
  }) =>
      GcChatStyle(
        accent: accent ?? this.accent,
        bubbleOut: bubbleOut ?? this.bubbleOut,
        bubbleIn: bubbleIn ?? this.bubbleIn,
        bubbleOutText: bubbleOutText ?? this.bubbleOutText,
        bubbleInText: bubbleInText ?? this.bubbleInText,
        wallpaper: wallpaper ?? this.wallpaper,
      );

  @override
  GcChatStyle lerp(ThemeExtension<GcChatStyle>? other, double t) {
    if (other is! GcChatStyle) return this;
    return GcChatStyle(
      accent: Color.lerp(accent, other.accent, t) ?? accent,
      bubbleOut: Color.lerp(bubbleOut, other.bubbleOut, t) ?? bubbleOut,
      bubbleIn: Color.lerp(bubbleIn, other.bubbleIn, t) ?? bubbleIn,
      bubbleOutText:
          Color.lerp(bubbleOutText, other.bubbleOutText, t) ?? bubbleOutText,
      bubbleInText:
          Color.lerp(bubbleInText, other.bubbleInText, t) ?? bubbleInText,
      wallpaper: t < 0.5 ? wallpaper : other.wallpaper,
    );
  }
}

GcChatStyle chatStyleOf(BuildContext context) =>
    Theme.of(context).extension<GcChatStyle>() ??
    GcChatStyle.defaults(Theme.of(context).brightness);
