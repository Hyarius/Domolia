import 'package:material_ui/material_ui.dart';

abstract final class DomoliaColors {
  static const background = Color(0xFF131716);
  static const surface = Color(0xFF1E2421);
  static const raisedSurface = Color(0xFF29312D);
  static const border = Color(0xFF424D46);
  static const gold = Color(0xFF9CD9B7);
  static const goldLight = Color(0xFFC9E9D5);
  static const goldDark = Color(0xFF50785F);
  static const onGold = Color(0xFF14251C);
  static const cream = Color(0xFFE8ECE9);
  static const muted = Color(0xFFADB8B1);
}
abstract final class DomoliaSpacing {
  static const double compact = 12;
  static const double field = 16;
  static const double section = 24;
}
abstract final class DomoliaTheme {
  static ThemeData get dark => ThemeData(
    useMaterial3: true,
    brightness: Brightness.dark,
    scaffoldBackgroundColor: DomoliaColors.background,
    colorScheme: const ColorScheme.dark(
      primary: DomoliaColors.gold, onPrimary: DomoliaColors.onGold,
      surface: DomoliaColors.surface, onSurface: DomoliaColors.cream,
      outline: DomoliaColors.border,
    ),
    appBarTheme: const AppBarTheme(
      backgroundColor: DomoliaColors.background, foregroundColor: DomoliaColors.cream,
      elevation: 0,
    ),
    inputDecorationTheme: InputDecorationTheme(
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
      filled: true, fillColor: DomoliaColors.surface,
    ),
    dividerColor: DomoliaColors.border,
  );
}
