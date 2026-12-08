import 'dart:async';
import 'dart:convert';

import 'package:domolia/ai/ai_provider.dart';
import 'package:domolia/ai/ai_diagnostics.dart';
import 'package:domolia/ai/ai_task_routing.dart';
import 'package:domolia/books/book_definition.dart';
import 'package:domolia/books/book_generation_prompt.dart';
import 'package:domolia/books/book_generator.dart';
import 'package:domolia/books/book_lore.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

const config = AiConfiguration(
  baseUrl: 'https://example.invalid/v1', model: 'test-model', apiKey: 'private-test-credential',
);
const settings = AiTaskGenerationSettings(maxOutputTokens: 16384);
const source = BookDefinition(id: 'original', title: 'Original',
  coverBase64: '/9j/', coverMime: 'image/jpeg',
  lore: BookLore(characters: [
    LoreCharacter(id: 'character-a', name: 'Alice'),
  ]),
);

class FakeProvider implements AiChatProvider {
  FakeProvider(this.responses);
  final List<String> responses;
  final requests = <List<AiMessage>>[];
  final budgets = <int>[];
  final configurations = <AiConfiguration>[];
  void Function()? onComplete;
  @override
  Future<List<AiModel>> listModels(AiConfiguration configuration) async =>
      const [AiModel('test-model')];
  @override
  Future<String> complete(AiConfiguration configuration, {
    required List<AiMessage> messages, int maxTokens = 64,
  }) async {
    requests.add(List.of(messages));
    budgets.add(maxTokens);
    configurations.add(configuration);
    onComplete?.call();
    return responses.removeAt(0);
  }
}

class _HangingClient extends http.BaseClient {
  final started = Completer<void>();
  final aborted = Completer<void>();
  final stream = StreamController<List<int>>();
  int requests = 0;

  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) async {
    requests++;
    if (request is! http.AbortableRequest || request.abortTrigger == null) {
      throw StateError('A cancellable request is required');
    }
    unawaited(request.abortTrigger!.then((_) {
      if (!aborted.isCompleted) aborted.complete();
      unawaited(stream.close());
    }));
    started.complete();
    return http.StreamedResponse(stream.stream, 200,
      headers: {'content-type': 'text/event-stream; charset=utf-8'});
  }
}

String response([BookDefinition book = source]) =>
    jsonEncode(BookGenerationPrompt.portable(book));

void main() {
  test('Create validates the complete portable book and owns its ID', () async {
    final provider = FakeProvider([response()]);
    final book = await BookGenerator(provider).generate(
      instructions: 'One character, no places', configuration: config,
      settings: settings,
    );
    expect(book.id, isNot(source.id));
    expect(book.coverBase64, isNull);
    expect(book.lore.characters.single.id, 'character-a');
    expect(book.lore.places, isEmpty);
    expect(BookDefinition.importJson(book.exportJson()).id, book.id);
    expect(provider.budgets.single, 8192);
    expect(provider.requests.single.last.content, contains('One character'));
    expect(provider.requests.single.last.content, isNot(contains('currentBook')));
  });

  test('Edit preserves ID and cover and excludes binary data and API key', () async {
    final provider = FakeProvider([response(source.copyWith(
      id: 'ai-changed-id', title: 'Updated', clearCover: true,
    ))]);
    final book = await BookGenerator(provider).generate(
      instructions: 'Rename the Book', configuration: config,
      settings: settings, source: source,
    );
    expect(book.id, source.id);
    expect(book.title, 'Updated');
    expect(book.coverBase64, source.coverBase64);
    expect(book.coverMime, source.coverMime);
    expect(book.lore.characters.single.id, 'character-a');
    final request = jsonDecode(provider.requests.single.last.content) as Map;
    expect(request['currentBook']['cover'], isNull);
    expect(provider.requests.single.last.content, isNot(contains('private-test-credential')));
  });

  test('Invalid JSON and broken references never trigger a paid repair', () async {
    final invalid = BookGenerationPrompt.portable(source);
    final lore = invalid['lore'] as Map;
    (lore['characters'] as List).single['homePlaceId'] = 'missing';
    for (final answer in ['not-json', jsonEncode(invalid)]) {
      final provider = FakeProvider([answer, response()]);
      await expectLater(BookGenerator(provider).generate(
        instructions: 'Create', configuration: config, settings: settings,
      ), throwsFormatException);
      expect(provider.requests, hasLength(1));
    }
  });

  test('Missing fields and duplicate identifiers fail validation', () {
    final missing = BookGenerationPrompt.portable(source);
    (missing['narrative'] as Map).remove('styleKeywords');
    expect(() => BookGenerator.parse(jsonEncode(missing), id: 'new'),
        throwsFormatException);
    final duplicate = BookGenerationPrompt.portable(source);
    final characters = (duplicate['lore'] as Map)['characters'] as List;
    characters.add(characters.single);
    expect(() => BookGenerator.parse(jsonEncode(duplicate), id: 'new'),
        throwsFormatException);
  });

  test('Cancellation prevents subsequent repairs', () async {
    var cancelled = false;
    final provider = FakeProvider(['bad'])..onComplete = () => cancelled = true;
    await expectLater(BookGenerator(provider).generate(
      instructions: 'Create', configuration: config, settings: settings,
      cancelled: () => cancelled,
    ), throwsA(isA<BookGenerationCancelled>()));
    expect(provider.requests, hasLength(1));
  });

  test('Provider failures are not retried as JSON errors', () async {
    final provider = FakeProvider([]);
    provider.onComplete = () => throw const AiProviderException('offline');
    await expectLater(BookGenerator(provider).generate(
      instructions: 'Create', configuration: config, settings: settings,
    ), throwsA(isA<AiProviderException>()));
    expect(provider.requests, hasLength(1));
  });

  test('Streaming generation exposes one real HTTP exchange', () async {
    final exchanges = <AiExchange>[];
    final attempts = <int>[];
    var requests = 0;
    final provider = OpenAiCompatibleChatProvider(client: MockClient((req) async {
      final body = jsonDecode(req.body) as Map;
      expect(body['stream'], true);
      requests++;
      final answer = response();
      final split = answer.length ~/ 2;
      String event(String value) => 'data: ${jsonEncode({
        'choices': [
          {'delta': {'content': value}},
        ],
      })}\n\n';
      final wire = [
        event(answer.substring(0, split)),
        event(answer.substring(split)),
        'data: ${jsonEncode({
          'choices': [],
          'usage': {'prompt_tokens': 21, 'completion_tokens': 42},
        })}\n\n',
        'data: [DONE]\n\n',
      ].join();
      return http.Response.bytes(utf8.encode(wire), 200,
        headers: {'content-type': 'text/event-stream; charset=utf-8'});
    }));
    final book = await BookGenerator(provider).generate(
      instructions: 'Create a Book', configuration: config, settings: settings,
      onAttempt: attempts.add, onExchange: exchanges.add,
    );
    expect(book.title, source.title);
    expect(attempts, [1]);
    expect(requests, 1);
    expect(exchanges, hasLength(1));
    expect(exchanges.first.stage, 'book_creator');
    expect(exchanges.last.statusCode, 200);
    expect(exchanges.last.completedAtUtc, isNotNull);
    expect(exchanges.last.promptTokens, 21);
    expect(exchanges.last.completionTokens, 42);
    expect(exchanges.last.totalResponseBytes, greaterThan(0));
    expect(exchanges.last.exportJson(), contains('data:'));
    expect(exchanges.last.exportJson(), isNot(contains(config.apiKey)));
    expect(exchanges.last.requestBody, isNot(contains('Invalid Book')));
  });

  test('Book generation timeout is scoped to the task and preserves reasoning', () async {
    final provider = FakeProvider([response()]);
    await BookGenerator(provider).generate(
      instructions: 'Create', configuration: config, settings: settings,
    );
    expect(provider.configurations.single.responseTimeout, const Duration(seconds: 45));
    expect(provider.configurations.single.reasoningEffort, 'none');
    expect(config.responseTimeout, isNull);
    expect(config.withResponseTimeout(const Duration(minutes: 5))
        .withReasoning('high').responseTimeout, const Duration(minutes: 5));
  });

  test('Native schema streams once and unsupported schema is not retried', () async {
    final payloads = <Map>[];
    final provider = OpenAiCompatibleChatProvider(client: MockClient((req) async {
      final body = jsonDecode(req.body) as Map;
      payloads.add(body);
      return http.Response(jsonEncode({'error': {
        'code': 'unsupported_value', 'param': 'response_format',
      }}), 400);
    }));
    await expectLater(BookGenerator(provider).generate(
      instructions: 'Create', configuration: const AiConfiguration(
        baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o', apiKey: 'test'),
      settings: settings,
    ), throwsA(isA<AiProviderException>()));
    expect(payloads, hasLength(1));
    expect(payloads.first['stream'], true);
    expect(payloads.first['response_format']['json_schema']['strict'], true);
  });

  test('Reasoning flood aborts the HTTP request without a repair', () async {
    var calls = 0;
    final guard = AiGenerationGuard(maxTokens: 8192, maxReasoningChars: 20);
    final provider = OpenAiCompatibleChatProvider(client: MockClient((req) async {
      calls++;
      expect(jsonDecode(req.body)['max_tokens'], 8192);
      final wire = [
        for (var i = 0; i < 10; i++)
          'data: {"choices":[{"delta":{"reasoning":"abcdefghij"}}]}\n\n',
        'data: [DONE]\n\n',
      ].join();
      return http.Response(wire, 200,
        headers: {'content-type': 'text/event-stream'});
    }));
    await expectLater(BookGenerator(provider).generate(
      instructions: 'Create', configuration: config, settings: settings,
      generationGuard: guard,
    ), throwsA(isA<AiProviderException>()
        .having((e) => e.userMessage, 'message', contains('raisonne trop'))));
    expect(calls, 1);
    expect(guard.failure, isNotNull);
    await guard.abortTrigger;
  });

  test('OpenUncensored DeepSeek gets an explicit reasoning disable request', () async {
    final provider = OpenAiCompatibleChatProvider(client: MockClient((req) async {
      final payload = jsonDecode(req.body) as Map;
      expect(req.url.host, 'api.openuncensored.com');
      expect(payload['model'], defaultAiModel);
      expect(payload['reasoning_effort'], 'none');
      expect(payload['max_tokens'], 8192);
      final event = jsonEncode({'choices': [
        {'delta': {'content': response()}, 'finish_reason': 'stop'},
      ]});
      return http.Response.bytes(utf8.encode('data: $event\n\ndata: [DONE]\n\n'),
        200, headers: {'content-type': 'text/event-stream; charset=utf-8'});
    }));
    final book = await BookGenerator(provider).generate(
      instructions: 'Create', configuration: const AiConfiguration(
        baseUrl: defaultAiBaseUrl, model: defaultAiModel, apiKey: 'test'),
      settings: settings,
    );
    expect(book.title, source.title);
  });

  test('OpenRouter asks for reasoning disabled and accepts valid JSON after short reasoning', () async {
    final provider = OpenAiCompatibleChatProvider(client: MockClient((req) async {
      final payload = jsonDecode(req.body) as Map;
      expect(payload['reasoning'], {'enabled': false});
      expect(payload['max_tokens'], 8192);
      final event = jsonEncode({'choices': [
        {'delta': {'content': response()}, 'finish_reason': 'stop'},
      ]});
      return http.Response.bytes(utf8.encode(
        'data: {"choices":[{"delta":{"reasoning_content":"brief"}}]}\n\n'
        'data: $event\n\ndata: [DONE]\n\n'), 200,
        headers: {'content-type': 'text/event-stream; charset=utf-8'});
    }));
    final book = await BookGenerator(provider).generate(
      instructions: 'Create', configuration: const AiConfiguration(
        baseUrl: openRouterBaseUrl, model: openRouterDefaultModel, apiKey: 'test'),
      settings: settings,
    );
    expect(book.title, source.title);
  });

  test('First text deadline aborts an open HTTP connection', () async {
    final client = _HangingClient();
    final guard = AiGenerationGuard(maxTokens: 8192,
      firstTextTimeout: const Duration(milliseconds: 40));
    final generation = BookGenerator(OpenAiCompatibleChatProvider(client: client))
        .generate(instructions: 'Create', configuration: config,
          settings: settings, generationGuard: guard);
    final checked = expectLater(generation, throwsA(isA<AiProviderException>()
        .having((e) => e.userMessage, 'message', contains('aucun texte'))));
    await client.started.future;
    client.stream.add(utf8.encode(
      'data: {"choices":[{"delta":{"reasoning":"thinking"}}]}\n\n'));
    await client.aborted.future.timeout(const Duration(seconds: 2));
    await checked;
    expect(client.requests, 1);
  });

  test('Manual cancellation aborts the HTTP request and never retries', () async {
    final client = _HangingClient();
    final guard = AiGenerationGuard(maxTokens: 8192);
    var cancelled = false;
    final generation = BookGenerator(OpenAiCompatibleChatProvider(client: client))
        .generate(instructions: 'Create', configuration: config,
          settings: settings, generationGuard: guard, cancelled: () => cancelled);
    final checked = expectLater(generation, throwsA(isA<BookGenerationCancelled>()));
    await client.started.future;
    cancelled = true;
    guard.abort('Annulé');
    await client.aborted.future.timeout(const Duration(seconds: 2));
    await checked;
    expect(client.requests, 1);
  });

  test('Book Creator routing persists independently of narrative tasks', () async {
    SharedPreferences.setMockInitialValues({});
    final routing = AiTaskRouting();
    addTearDown(routing.dispose);
    await routing.initialize();
    expect(routing.generationFor(AiNarrativeTask.bookCreator).maxOutputTokens,
        8192);
    await routing.setProfile(AiNarrativeTask.bookCreator, 'author');
    await routing.setGeneration(AiNarrativeTask.bookCreator,
        const AiTaskGenerationSettings(maxOutputTokens: 8192,
          reasoningEffort: 'high'));
    final restored = AiTaskRouting();
    addTearDown(restored.dispose);
    await restored.initialize();
    expect(restored.profileFor(AiNarrativeTask.bookCreator), 'author');
    expect(restored.profileFor(AiNarrativeTask.narrator), isNull);
    expect(restored.generationFor(AiNarrativeTask.bookCreator).reasoningEffort,
        'high');
    expect(AiNarrativeTask.active, isNot(contains(AiNarrativeTask.bookCreator)));
  });
}
