import 'package:material_ui/material_ui.dart';

/// Palette officielle de Domolia, inspirée du bouclier émeraude et or.
abstract final class DomoliaColors {
  static const background = Color(0xFF111714);
  static const surface = Color(0xFF1B2420);
  static const raisedSurface = Color(0xFF26332D);
  static const border = Color(0xFF46594E);
  static const gold = Color(0xFFE6C47E);
  static const goldLight = Color(0xFFF2DEB1);
  static const goldDark = Color(0xFFC5A361);
  static const onGold = Color(0xFF172018);
  static const cream = Color(0xFFF2EEE6);
  static const muted = Color(0xFFB5C2B9);
}

/// Shared spacing scale used by forms and section-based pages.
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
          primary: DomoliaColors.gold,
          onPrimary: DomoliaColors.onGold,
          primaryContainer: DomoliaColors.raisedSurface,
          onPrimaryContainer: DomoliaColors.goldLight,
          secondary: DomoliaColors.goldLight,
          onSecondary: DomoliaColors.onGold,
          surface: DomoliaColors.surface,
          onSurface: DomoliaColors.cream,
          outline: DomoliaColors.border,
        ),
        appBarTheme: const AppBarTheme(
          backgroundColor: DomoliaColors.background,
          foregroundColor: DomoliaColors.goldLight,
          centerTitle: false,
          elevation: 0,
        ),
        drawerTheme: const DrawerThemeData(
          backgroundColor: DomoliaColors.surface,
        ),
        filledButtonTheme: FilledButtonThemeData(
          style: FilledButton.styleFrom(
            backgroundColor: DomoliaColors.gold,
            foregroundColor: DomoliaColors.onGold,
            minimumSize: const Size.fromHeight(52),
            padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 14),
            textStyle: const TextStyle(fontWeight: FontWeight.w700),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(14),
            ),
          ),
        ),
        outlinedButtonTheme: OutlinedButtonThemeData(
          style: OutlinedButton.styleFrom(
            foregroundColor: DomoliaColors.goldLight,
            side: const BorderSide(color: DomoliaColors.goldDark),
            minimumSize: const Size.fromHeight(52),
            padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 14),
            textStyle: const TextStyle(fontWeight: FontWeight.w600),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(14),
            ),
          ),
        ),
        textButtonTheme: TextButtonThemeData(
          style: TextButton.styleFrom(
            foregroundColor: DomoliaColors.goldLight,
          ),
        ),
        inputDecorationTheme: InputDecorationTheme(
          contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 18),
          filled: true,
          fillColor: DomoliaColors.raisedSurface,
          enabledBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(12),
            borderSide: const BorderSide(color: DomoliaColors.border),
          ),
          focusedBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(12),
            borderSide: const BorderSide(
              color: DomoliaColors.gold,
              width: 2,
            ),
          ),
        ),
        navigationBarTheme: const NavigationBarThemeData(
          backgroundColor: DomoliaColors.surface,
          indicatorColor: DomoliaColors.raisedSurface,
        ),
        listTileTheme: const ListTileThemeData(
          iconColor: DomoliaColors.gold,
          textColor: DomoliaColors.cream,
        ),
        dividerColor: DomoliaColors.border,
        snackBarTheme: const SnackBarThemeData(
          backgroundColor: DomoliaColors.raisedSurface,
          contentTextStyle: TextStyle(color: DomoliaColors.cream),
        ),
      );
}
