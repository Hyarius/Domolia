import 'dart:async';

import 'package:domolia/ai/ai_controller.dart';
import 'package:domolia/ai/ai_playground_controller.dart';
import 'package:domolia/ai/ai_provider.dart';
import 'package:flutter_test/flutter_test.dart';

const _config = AiConfiguration(
  baseUrl: openRouterBaseUrl, model: openRouterDefaultModel, apiKey: 'test',
);

class _Provider implements AiChatProvider, AiStreamingChatProvider {
  final requests = <List<AiMessage>>[];
  final streams = <StreamController<AiStreamChunk>>[];

  @override
  Future<List<AiModel>> listModels(AiConfiguration config) async => [];

  @override
  Future<String> complete(AiConfiguration config, {
    required List<AiMessage> messages, int maxTokens = 64,
  }) => throw StateError('Expected streaming');

  @override
  Stream<AiStreamChunk> streamChat(AiConfiguration config, {
    required List<AiMessage> messages, int maxTokens = 1200,
  }) {
    requests.add(List.of(messages));
    final stream = StreamController<AiStreamChunk>();
    streams.add(stream);
    return stream.stream;
  }
}

Future<void> _tick() => Future<void>.delayed(Duration.zero);

void main() {
  test('Direct chat streams and uses previous completed turns without a system prompt',
      () async {
    final provider = _Provider();
    final controller = AiPlaygroundController(resolveConnection: () async =>
        AiConnectionBinding(provider: provider, configuration: _config));
    addTearDown(controller.dispose);

    final first = controller.send('Bonjour');
    await _tick();
    expect(provider.requests.single.single.role, 'user');
    provider.streams.single.add(const AiStreamChunk(text: 'Salut'));
    await _tick();
    expect(controller.draft, 'Salut');
    expect(controller.messages, isEmpty);
    await provider.streams.single.close();
    await first;
    expect(controller.messages.map((e) => e.content), ['Bonjour', 'Salut']);

    final second = controller.send('Comment vas-tu ?');
    await _tick();
    expect(provider.requests.last.map((e) => e.role),
        ['user', 'assistant', 'user']);
    provider.streams.last.add(const AiStreamChunk(text: 'Très bien.'));
    await provider.streams.last.close();
    await second;
    expect(controller.messages, hasLength(4));
    expect(controller.pending, isNull);
  });

  test('A failed stream is never committed, and retry does not duplicate the user',
      () async {
    final provider = _Provider();
    final controller = AiPlaygroundController(resolveConnection: () async =>
        AiConnectionBinding(provider: provider, configuration: _config));
    addTearDown(controller.dispose);

    final first = controller.send('Une histoire');
    await _tick();
    provider.streams.first.add(const AiStreamChunk(text: 'Fragment'));
    provider.streams.first.addError(const AiProviderException('Erreur du fournisseur'));
    await provider.streams.first.close();
    await first;
    expect(controller.messages, isEmpty);
    expect(controller.pending, 'Une histoire');
    expect(controller.draft, isEmpty);

    final retry = controller.retry();
    await _tick();
    expect(provider.requests.last, hasLength(1));
    provider.streams.last.add(const AiStreamChunk(text: 'La réponse.'));
    await provider.streams.last.close();
    await retry;
    expect(controller.messages, hasLength(2));
    expect(controller.error, isNull);
  });
}
