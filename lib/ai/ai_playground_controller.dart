import 'dart:async';

import 'package:flutter/foundation.dart';

import 'ai_controller.dart';
import 'ai_provider.dart';

/// Provider test conversation independent of books, lore and formatting.
class AiPlaygroundController extends ChangeNotifier {
  AiPlaygroundController({required this.resolveConnection});

  final Future<AiConnectionBinding> Function() resolveConnection;
  final _messages = <AiMessage>[];
  List<AiMessage> get messages => List.unmodifiable(_messages);
  String? pending;
  String draft = '';
  String? error;
  String? model;
  bool busy = false;
  int? promptTokens;
  int? completionTokens;
  int _request = 0;
  bool _closed = false;
  StreamIterator<AiStreamChunk>? _stream;

  bool _current(int request) => !_closed && request == _request;

  void _notify() {
    if (!_closed) notifyListeners();
  }

  Future<void> send(String input) async {
    if (_closed || busy || pending != null || input.trim().isEmpty) return;
    if (input.length > 4000) {
      error = 'Le message est trop long (4 000 caractères maximum).';
      _notify();
      return;
    }
    pending = input.trim();
    await retry();
  }

  Future<void> retry() async {
    final text = pending;
    if (_closed || busy || text == null) return;
    final request = ++_request;
    final context = [
      ..._messages,
      AiMessage(role: 'user', content: text),
    ];
    busy = true;
    draft = '';
    error = null;
    promptTokens = null;
    completionTokens = null;
    _notify();
    StreamIterator<AiStreamChunk>? iterator;
    try {
      final connection = await resolveConnection();
      if (!_current(request)) return;
      if (connection.configuration.apiKey.trim().isEmpty) {
        throw const AiProviderException('Enregistrez une clé API pour continuer.');
      }
      model = connection.configuration.model;
      final provider = connection.provider;
      if (provider is AiStreamingChatProvider) {
        final active = StreamIterator(
          (provider as AiStreamingChatProvider).streamChat(
            connection.configuration, messages: context, maxTokens: 2048,
          ),
        );
        iterator = active;
        _stream = active;
        final buffer = StringBuffer();
        while (await active.moveNext()) {
          if (!_current(request)) return;
          final chunk = active.current;
          buffer.write(chunk.text);
          if (buffer.length > 131072) {
            throw const AiProviderException('Réponse IA trop longue.');
          }
          promptTokens = chunk.promptTokens ?? promptTokens;
          completionTokens = chunk.completionTokens ?? completionTokens;
          draft = buffer.toString();
          _notify();
        }
      } else {
        final reply = await provider.complete(connection.configuration,
            messages: context, maxTokens: 2048);
        if (!_current(request)) return;
        draft = reply;
      }
      if (!_current(request)) return;
      if (draft.trim().isEmpty || draft.length > 131072) {
        throw const AiProviderException('Réponse IA vide ou trop longue.');
      }
      _messages.addAll([
        AiMessage(role: 'user', content: text),
        AiMessage(role: 'assistant', content: draft),
      ]);
      pending = null;
    } on AiProviderException catch (failure) {
      if (_current(request)) error = failure.userMessage;
    } catch (_) {
      if (_current(request)) error = 'La réponse IA a échoué. Réessayez.';
    } finally {
      if (identical(_stream, iterator)) _stream = null;
      if (_current(request)) {
        draft = '';
        busy = false;
        _notify();
      }
      await iterator?.cancel();
    }
  }

  void stop() {
    if (_closed || !busy) return;
    _request++;
    final stream = _stream;
    _stream = null;
    if (stream != null) unawaited(stream.cancel());
    busy = false;
    draft = '';
    error = 'Génération arrêtée.';
    _notify();
  }

  void discardPending() {
    if (_closed || busy) return;
    pending = null;
    error = null;
    _notify();
  }

  void clear() {
    if (_closed || busy) return;
    _messages.clear();
    pending = null;
    error = null;
    model = null;
    promptTokens = null;
    completionTokens = null;
    _notify();
  }

  @override
  void dispose() {
    _closed = true;
    _request++;
    final stream = _stream;
    _stream = null;
    if (stream != null) unawaited(stream.cancel());
    super.dispose();
  }
}
