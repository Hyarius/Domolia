import 'dart:async';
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
  static const responseTimeout = Duration(seconds: 45);

  Future<BookDefinition> generate({
    required String instructions,
    required AiConfiguration configuration,
    required AiTaskGenerationSettings settings,
    BookDefinition? source,
    bool Function()? cancelled,
    AiGenerationGuard? generationGuard,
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
    final budget = settings.bookCreatorBudget;
    final guard = generationGuard ?? AiGenerationGuard(maxTokens: budget);
    final transport = provider is AiStructuredJsonProvider
        ? provider as AiStructuredJsonProvider : null;
    final streaming = provider is AiStreamingChatProvider
        ? provider as AiStreamingChatProvider : null;
    final effort = settings.reasoningEffort == 'auto'
        ? 'none' : settings.effectiveEffort(AiNarrativeTask.bookCreator, configuration.model);
    final config = configuration.withReasoning(effort)
        .withResponseTimeout(responseTimeout)
        .withGenerationGuard(guard, schema: transport != null &&
            transport.supportsStructuredJson(configuration)
            ? BookGenerationPrompt.schema : null);
    void checkCancelled() {
      if (cancelled?.call() == true) throw const BookGenerationCancelled();
      guard.check();
    }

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

    checkCancelled();
    guard.start();
    try {
      onAttempt?.call(1);
      final operation = AiExchangeRecorder().captureDuring(() async {
        if (streaming != null) {
          final output = StringBuffer();
          await for (final chunk in streaming.streamChat(config,
              messages: messages, maxTokens: budget)) {
            checkCancelled();
            output.write(chunk.text);
            if (output.length > budget * 6) {
              guard.abort('Limite locale de longueur atteinte.');
              guard.check();
            }
            promptTokens = chunk.promptTokens ?? promptTokens;
            completionTokens = chunk.completionTokens ?? completionTokens;
            guard.usage(completionTokens);
          }
          return output.toString();
        }
        // Exactly one call. Invalid JSON never triggers a paid repair.
        return provider.complete(config, messages: messages, maxTokens: budget);
      }, (value) {
        exchange = value;
        value.stage = 'book_creator';
        onExchange?.call(value);
      });
      final response = await Future.any<String>([
        operation,
        guard.abortTrigger.then<String>((_) {
          checkCancelled();
          throw const BookGenerationCancelled();
        }),
      ]);
      checkCancelled();
      if (response.trim().isEmpty) {
        throw const AiProviderException('Le modèle n’a produit aucun Livre. '
            'Aucune nouvelle tentative automatique.');
      }
      if (response.length > budget * 6) {
        throw const AiProviderException('Limite locale de longueur atteinte.');
      }
      final book = parse(response, id: id, source: source);
      finish();
      return book;
    } on BookGenerationCancelled {
      finish(wasCancelled: true);
      rethrow;
    } on AiProviderException catch (failure) {
      finish(error: failure.userMessage, wasCancelled: cancelled?.call() == true);
      rethrow;
    } on FormatException catch (failure) {
      finish(error: 'Livre invalide. Aucune correction automatique.');
      throw FormatException('Format invalide : ' + failure.message +
          '. Aucun nouvel appel automatique.');
    } catch (_) {
      finish(error: 'Échange IA interrompu.', wasCancelled: cancelled?.call() == true);
      rethrow;
    } finally {
      guard.close();
    }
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
