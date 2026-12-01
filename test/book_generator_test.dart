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
    expect(provider.budgets.single, 16384);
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

  test('Invalid JSON and broken references trigger at most two repairs', () async {
    final invalid = BookGenerationPrompt.portable(source);
    final lore = invalid['lore'] as Map;
    (lore['characters'] as List).single['homePlaceId'] = 'missing';
    final provider = FakeProvider(['not-json', jsonEncode(invalid), response()]);
    final result = await BookGenerator(provider).generate(
      instructions: 'Improve it', configuration: config, settings: settings,
      source: source,
    );
    expect(result.id, source.id);
    expect(provider.requests, hasLength(3));
    expect(provider.requests[1].last.content, contains('Invalid Book'));
    expect(provider.requests[2].last.content, contains('Référence'));
    final failed = FakeProvider(['bad', 'bad', 'bad']);
    await expectLater(BookGenerator(failed).generate(
      instructions: 'Create', configuration: config, settings: settings,
    ), throwsFormatException);
    expect(failed.requests, hasLength(3));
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

  test('Streaming generation exposes real HTTP exchanges and repair attempts', () async {
    final exchanges = <AiExchange>[];
    final attempts = <int>[];
    var requests = 0;
    final provider = OpenAiCompatibleChatProvider(client: MockClient((req) async {
      final body = jsonDecode(req.body) as Map;
      expect(body['stream'], true);
      requests++;
      final answer = requests == 1 ? 'bad-json' : response();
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
    expect(attempts, [1, 2]);
    expect(exchanges, hasLength(2));
    expect(exchanges.first.stage, 'book_creator');
    expect(exchanges.last.stage, 'book_creator_repair_1');
    expect(exchanges.last.statusCode, 200);
    expect(exchanges.last.completedAtUtc, isNotNull);
    expect(exchanges.last.promptTokens, 21);
    expect(exchanges.last.completionTokens, 42);
    expect(exchanges.last.totalResponseBytes, greaterThan(0));
    expect(exchanges.last.exportJson(), contains('data:'));
    expect(exchanges.last.exportJson(), isNot(contains(config.apiKey)));
    expect(exchanges.last.requestBody, contains('Invalid Book'));
  });

  test('Book generation timeout is scoped to the task and preserves reasoning', () async {
    final provider = FakeProvider([response()]);
    await BookGenerator(provider).generate(
      instructions: 'Create', configuration: config, settings: settings,
    );
    expect(provider.configurations.single.responseTimeout, const Duration(minutes: 5));
    expect(config.responseTimeout, isNull);
    expect(config.withResponseTimeout(const Duration(minutes: 5))
        .withReasoning('high').responseTimeout, const Duration(minutes: 5));
  });

  test('Native schema request and explicit unsupported-parameter fallback', () async {
    final payloads = <Map>[];
    final provider = OpenAiCompatibleChatProvider(client: MockClient((req) async {
      final body = jsonDecode(req.body) as Map;
      payloads.add(body);
      if (payloads.length == 1) {
        return http.Response(jsonEncode({'error': {
          'code': 'unsupported_value', 'param': 'response_format',
        }}), 400);
      }
      return http.Response.bytes(utf8.encode(jsonEncode({'choices': [
        {'message': {'content': response()}},
      ]})), 200, headers: {'content-type': 'application/json; charset=utf-8'});
    }));
    final book = await BookGenerator(provider).generate(
      instructions: 'Create', configuration: const AiConfiguration(
        baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o', apiKey: 'test'),
      settings: settings,
    );
    expect(book.title, source.title);
    expect(payloads, hasLength(2));
    expect(payloads.first['response_format']['json_schema']['strict'], true);
    expect(payloads.last.containsKey('response_format'), false);
  });

  test('Book Creator routing persists independently of narrative tasks', () async {
    SharedPreferences.setMockInitialValues({});
    final routing = AiTaskRouting();
    addTearDown(routing.dispose);
    await routing.initialize();
    expect(routing.generationFor(AiNarrativeTask.bookCreator).maxOutputTokens,
        16384);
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
