import 'dart:io';
import 'dart:convert';
import 'package:domolia/ai/ai_provider.dart';
import 'package:domolia/ai/ai_controller.dart';
import 'package:domolia/books/library.dart';
import 'package:domolia/chat/raw_chat.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

void main() {
  test('Library round trip preserves raw messages and leaves old data untouched', () async {
    final directory = await Directory.systemTemp.createTemp('domolia-v3-test');
    addTearDown(() => directory.delete(recursive: true));
    final old = File('${directory.path}/domolia.db');
    await old.writeAsString('legacy');
    final store = FileLibraryStore(directory: () async => directory);
    expect(await store.read(), isEmpty);
    await store.write([const Book(id: 'a', title: 'Livre', messages: [
      AiMessage(role: 'user', content: 'Salut'),
      AiMessage(role: 'assistant', content: '  **Texte**\n'),
    ])]);
    final loaded = await store.read();
    expect(loaded.single.title, 'Livre');
    expect(loaded.single.messages.last.content, '  **Texte**\n');
    expect(await old.readAsString(), 'legacy');
  });
  test('OpenRouter SSE uses V1 transport and raw conversation history', () async {
    final client = MockClient((request) async {
      expect(request.url.toString(), 'https://openrouter.ai/api/v1/chat/completions');
      expect(request.headers['authorization'], 'Bearer fake');
      final payload = jsonDecode(request.body) as Map;
      expect(payload['stream'], true);
      expect(payload.containsKey('response_format'), false);
      expect(payload['messages'], [
        {'role': 'user', 'content': 'Bonjour'},
        {'role': 'assistant', 'content': 'Salut'},
        {'role': 'user', 'content': 'Suite'},
      ]);
      return http.Response.bytes(utf8.encode(
        ': OPENROUTER PROCESSING\n\n'
        'data: {"choices":[{"delta":{"content":"**Été**"}}]}\n\n'
        'data: {"choices":[{"delta":{"content":" brut"},"finish_reason":"stop"}]}\n\n'
        'data: [DONE]\n\n'
      ), 200, headers: {'content-type': 'text/event-stream'});
    });
    final partials = <String>[];
    final result = await requestText(AiConnectionBinding(
      provider: OpenAiCompatibleChatProvider(client: client),
      configuration: const AiConfiguration(baseUrl: 'https://openrouter.ai/api/v1',
        model: 'test/model', apiKey: 'fake'),
    ), const [
      AiMessage(role: 'user', content: 'Bonjour'),
      AiMessage(role: 'assistant', content: 'Salut'),
      AiMessage(role: 'user', content: 'Suite'),
    ], onText: partials.add);
    expect(result, '**Été** brut');
    expect(partials.last, result);
  });
}
