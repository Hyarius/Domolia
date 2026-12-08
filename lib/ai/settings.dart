import 'dart:convert';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

class AiSettings {
  const AiSettings({this.key = '', this.model = 'openrouter/auto'});
  final String key;
  final String model;
}

abstract interface class SettingsStore {
  Future<AiSettings> read();
  Future<void> write(AiSettings settings);
}

class SecureSettingsStore implements SettingsStore {
  SecureSettingsStore({FlutterSecureStorage? storage})
      : _storage = storage ?? const FlutterSecureStorage();
  final FlutterSecureStorage _storage;
  static const _id = 'domolia.v3.openrouter';

  @override
  Future<AiSettings> read() async {
    final raw = await _storage.read(key: _id);
    if (raw == null) return const AiSettings();
    final data = jsonDecode(raw);
    if (data is! Map || data['key'] is! String ||
        data['model'] is! String || (data['model'] as String).trim().isEmpty) {
      throw const FormatException('Configuration invalide.');
    }
    return AiSettings(key: data['key'] as String, model: data['model'] as String);
  }

  @override
  Future<void> write(AiSettings settings) => _storage.write(
    key: _id,
    value: jsonEncode({'key': settings.key, 'model': settings.model}),
  );
}
