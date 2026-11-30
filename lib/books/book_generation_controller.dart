import 'package:flutter/foundation.dart';

import '../ai/ai_controller.dart';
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

  Future<void> generate(String instructions, String profileId) async {
    if (_closed || busy) return;
    final request = ++_request;
    busy = true;
    error = null;
    notifyListeners();
    try {
      final connection = await ai.connectionForProfile(profileId);
      if (_closed || request != _request) return;
      final next = await BookGenerator(connection.provider).generate(
        instructions: instructions,
        configuration: connection.configuration,
        settings: routing.generationFor(AiNarrativeTask.bookCreator),
        source: draft ?? source,
        cancelled: () => _closed || request != _request,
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
        busy = false;
        notifyListeners();
      }
    }
  }

  void cancel() {
    if (_closed) return;
    _request++;
    busy = false;
    notifyListeners();
  }

  @override
  void dispose() {
    _closed = true;
    _request++;
    super.dispose();
  }
}
