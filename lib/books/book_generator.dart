import 'dart:convert';

import '../ai/ai_provider.dart';
import '../ai/ai_task_generation.dart';
import 'book_definition.dart';
import 'book_generation_prompt.dart';
import 'book_lore.dart';

class BookGenerationCancelled implements Exception {
  const BookGenerationCancelled();
}

/// Stateless, injectable generation. Never writes to the library.
class BookGenerator {
  const BookGenerator(this.provider);
  final AiChatProvider provider;
  static const maxRepairs = 2;

  Future<BookDefinition> generate({
    required String instructions,
    required AiConfiguration configuration,
    required AiTaskGenerationSettings settings,
    BookDefinition? source,
    bool Function()? cancelled,
  }) async {
    if (instructions.trim().isEmpty) {
      throw const FormatException('Décrivez les modifications souhaitées.');
    }
    settings.validate();
    source?.validate();
    final id = source?.id ?? BookDefinition.freshId();
    final messages = BookGenerationPrompt.build(instructions.trim(), source, id);
    final config = configuration.withReasoning(settings.effectiveEffort(
        AiNarrativeTask.bookCreator, configuration.model));
    void checkCancelled() {
      if (cancelled?.call() == true) throw const BookGenerationCancelled();
    }

    for (var attempt = 0; attempt <= maxRepairs; attempt++) {
      checkCancelled();
      final transport = provider is AiStructuredJsonProvider
          ? provider as AiStructuredJsonProvider : null;
      final String response;
      if (transport != null && transport.supportsStructuredJson(config)) {
        response = await transport.completeJson(config,
          messages: messages, schema: BookGenerationPrompt.schema,
          maxTokens: settings.maxOutputTokens);
      } else {
        response = await provider.complete(config, messages: messages,
          maxTokens: settings.maxOutputTokens);
      }
      checkCancelled();
      try {
        return parse(response, id: id, source: source);
      } on FormatException catch (error) {
        if (attempt == maxRepairs) rethrow;
        if (utf8.encode(response).length > BookDefinition.maxJsonBytes) rethrow;
        messages
          ..add(AiMessage(role: 'assistant',
              content: response.trim().isEmpty ? '(empty)' : response))
          ..add(AiMessage(role: 'user', content:
              'Invalid Book: ${error.message}. Correct only the errors. '
              'Return the complete valid JSON object.'));
      }
    }
    throw StateError('Unreachable Book generation state.');
  }

  static BookDefinition parse(String response, {
    required String id, BookDefinition? source,
  }) {
    if (utf8.encode(response).length > BookDefinition.maxJsonBytes) {
      throw const FormatException('Réponse de Livre trop volumineuse.');
    }
    var text = response.trim();
    const fence = '\x60\x60\x60';
    if (text.startsWith(fence) && text.endsWith(fence)) {
      final newline = text.indexOf('\n');
      if (newline >= 0) text = text.substring(newline + 1, text.length - 3);
    }
    final value = jsonDecode(text);
    if (value is! Map<String, dynamic> ||
        value['format'] != BookDefinition.format ||
        value['version'] != BookDefinition.version) {
      throw const FormatException('Format de Livre v3 requis.');
    }
    _requireComplete(value, BookGenerationPrompt.example, 'Livre');
    value['id'] = id;
    value['cover'] = source?.toPortableJson()['cover'];
    final book = BookDefinition.importJson(jsonEncode(value));
    book.exportJson();
    if (source != null) {
      // Existing records with the same name must retain their stable ID.
      // Renames with a preserved ID and explicit removals remain possible.
      void checkIds(Iterable<LoreRecord> before, Iterable<LoreRecord> after) {
        final priorIds = before.map((record) => record.id).toSet();
        final nextIds = after.map((record) => record.id).toSet();
        for (final record in after) {
          if (priorIds.contains(record.id)) continue;
          for (final old in before) {
            if (nextIds.contains(old.id)) continue;
            if (old.name.trim().toLowerCase() ==
                record.name.trim().toLowerCase() &&
                old.id != record.id) {
              throw const FormatException('Identifiant de Lore modifié.');
            }
          }
        }
      }
      checkIds(source.lore.characters, book.lore.characters);
      checkIds(source.lore.places, book.lore.places);
      checkIds(source.lore.scenarios, book.lore.scenarios);
      checkIds(source.lore.events, book.lore.events);
    }
    return book;
  }

  static void _requireComplete(Object? value, Object? example, String path) {
    if (example is Map<String, Object?>) {
      if (value is! Map<String, dynamic> ||
          value.length != example.length ||
          !example.keys.every(value.containsKey)) {
        throw FormatException('Champs manquants ou inconnus : $path.');
      }
      for (final entry in example.entries) {
        if (path == 'Livre' && {'cover', 'id'}.contains(entry.key)) continue;
        _requireComplete(value[entry.key], entry.value, '$path.${entry.key}');
      }
    } else if (example is List) {
      if (value is! List) throw FormatException('Liste requise : $path.');
      for (final item in value) {
        _requireComplete(item, example.isEmpty ? '' : example.first, path);
      }
    } else if (example is String && value is! String ||
        example is int && value is! int ||
        example is bool && value is! bool) {
      throw FormatException('Type de champ invalide : $path.');
    }
  }
}
