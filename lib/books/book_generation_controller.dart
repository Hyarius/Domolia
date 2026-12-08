import 'dart:async';

import 'package:flutter/foundation.dart';

import '../ai/ai_controller.dart';
import '../ai/ai_diagnostics.dart';
import '../ai/ai_provider.dart';
import '../ai/ai_task_routing.dart';
import 'book_definition.dart';
import 'book_generator.dart';

/// Isolated draft; abandoned requests cannot apply or start another repair.
class BookGenerationController extends ChangeNotifier {
  BookGenerationController({required this.ai, required this.routing, this.source});

  final AiConnectionController ai;
  final AiTaskRouting routing;
  final BookDefinition? source;
  BookDefinition? draft;
  String? error;
  bool busy = false;
  bool _closed = false;
  int _request = 0;
  int attempt = 0;
  DateTime? startedAt;
  Timer? _refresh;
  AiGenerationGuard? _guard;
  final List<AiExchange> _exchanges = [];
  List<AiExchange> get exchanges => List.unmodifiable(_exchanges);

  Future<void> generate(String instructions, String profileId) async {
    if (_closed || busy) return;
    final request = ++_request;
    busy = true;
    error = null;
    attempt = 0;
    startedAt = DateTime.now();
    _exchanges.clear();
    _refresh?.cancel();
    _refresh = Timer.periodic(const Duration(milliseconds: 500), (_) {
      if (!_closed && request == _request && busy) notifyListeners();
    });
    notifyListeners();
    try {
      final connection = await ai.connectionForProfile(profileId);
      if (_closed || request != _request) return;
      final settings = routing.generationFor(AiNarrativeTask.bookCreator);
      final guard = AiGenerationGuard(maxTokens: settings.bookCreatorBudget);
      _guard = guard;
      final next = await BookGenerator(connection.provider).generate(
        instructions: instructions,
        configuration: connection.configuration,
        settings: settings,
        generationGuard: guard,
        source: draft ?? source,
        cancelled: () => _closed || request != _request,
        onAttempt: (value) {
          if (_closed || request != _request) return;
          attempt = value;
          notifyListeners();
        },
        onExchange: (exchange) {
          if (_closed || request != _request) return;
          _exchanges.add(exchange);
          notifyListeners();
        },
      );
      if (!_closed && request == _request) draft = next;
    } on BookGenerationCancelled {
      // Cancelled requests never touch the draft.
    } on AiProviderException catch (failure) {
      if (!_closed && request == _request) error = failure.userMessage;
    } on FormatException catch (failure) {
      if (!_closed && request == _request) {
        error = 'Livre invalide : ${failure.message}';
      }
    } catch (_) {
      if (!_closed && request == _request) {
        error = 'Impossible de générer le Livre.';
      }
    } finally {
      if (!_closed && request == _request) {
        _refresh?.cancel();
        _guard = null;
        busy = false;
        notifyListeners();
      }
    }
  }

  void cancel() {
    if (_closed) return;
    _request++;
    _guard?.abort('Génération annulée.');
    _guard = null;
    _refresh?.cancel();
    for (final exchange in _exchanges) {
      if (exchange.completedAtUtc == null) exchange.complete(cancelled: true);
    }
    busy = false;
    notifyListeners();
  }

  @override
  void dispose() {
    _closed = true;
    _request++;
    _guard?.abort('Génération annulée.');
    _guard = null;
    _refresh?.cancel();
    for (final exchange in _exchanges) {
      if (exchange.completedAtUtc == null) exchange.complete(cancelled: true);
    }
    super.dispose();
  }
}
