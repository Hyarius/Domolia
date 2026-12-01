import 'dart:convert';

import '../ai/ai_provider.dart';
import '../ai/ai_diagnostics.dart';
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
  static const responseTimeout = Duration(minutes: 5);

  Future<BookDefinition> generate({
    required String instructions,
    required AiConfiguration configuration,
    required AiTaskGenerationSettings settings,
    BookDefinition? source,
    bool Function()? cancelled,
    void Function(AiExchange)? onExchange,
    void Function(int attempt)? onAttempt,
  }) async {
    if (instructions.trim().isEmpty) {
      throw const FormatException('Décrivez les modifications souhaitées.');
    }
    settings.validate();
    source?.validate();
    final id = source?.id ?? BookDefinition.freshId();
    final messages = BookGenerationPrompt.build(instructions.trim(), source, id);
    final config = configuration.withReasoning(settings.effectiveEffort(
        AiNarrativeTask.bookCreator, configuration.model))
        .withResponseTimeout(responseTimeout);
    void checkCancelled() {
      if (cancelled?.call() == true) throw const BookGenerationCancelled();
    }

    for (var attempt = 0; attempt <= maxRepairs; attempt++) {
      checkCancelled();
      onAttempt?.call(attempt + 1);
      final transport = provider is AiStructuredJsonProvider
          ? provider as AiStructuredJsonProvider : null;
      final streaming = provider is AiStreamingChatProvider
          ? provider as AiStreamingChatProvider : null;
      AiExchange? exchange;
      int? promptTokens;
      int? completionTokens;
      void finish({String? error, bool wasCancelled = false}) {
        final current = exchange;
        if (current != null && current.completedAtUtc == null) {
          current.complete(promptTokens: promptTokens,
            completionTokens: completionTokens, error: error,
            cancelled: wasCancelled);
        }
      }
      final String response;
      try {
        response = await AiExchangeRecorder().captureDuring(() async {
          if (transport != null && transport.supportsStructuredJson(config)) {
            return transport.completeJson(config, messages: messages,
              schema: BookGenerationPrompt.schema,
              maxTokens: settings.maxOutputTokens);
          }
          if (streaming != null) {
            final output = StringBuffer();
            await for (final chunk in streaming.streamChat(config,
                messages: messages, maxTokens: settings.maxOutputTokens)) {
              checkCancelled();
              output.write(chunk.text);
              promptTokens = chunk.promptTokens ?? promptTokens;
              completionTokens = chunk.completionTokens ?? completionTokens;
            }
            return output.toString();
          }
          return provider.complete(config, messages: messages,
            maxTokens: settings.maxOutputTokens);
        }, (value) {
          // A structured-output fallback is another actual HTTP exchange.
          finish(error: 'Requête remplacée par une tentative de secours.');
          exchange = value;
          value.stage = attempt == 0 ? 'book_creator' : 'book_creator_repair_$attempt';
          onExchange?.call(value);
        });
        checkCancelled();
        finish();
      } on BookGenerationCancelled {
        finish(wasCancelled: true);
        rethrow;
      } on AiProviderException catch (failure) {
        finish(error: failure.userMessage, wasCancelled: cancelled?.call() == true);
        rethrow;
      } catch (_) {
        finish(error: 'Échange IA interrompu.', wasCancelled: cancelled?.call() == true);
        rethrow;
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
