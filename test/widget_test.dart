import 'package:domolia/ai/openrouter.dart';
import 'package:domolia/ai/settings.dart';
import 'package:domolia/main.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';

class FakeStore implements SettingsStore {
  AiSettings value = const AiSettings();
  @override
  Future<AiSettings> read() async => value;
  @override
  Future<void> write(AiSettings settings) async { value = settings; }
}

class FakeProvider implements ChatProvider {
  final List<List<ChatMessage>> calls = [];
  @override
  Future<Completion> complete({
    required String key, required String model,
    required List<ChatMessage> messages,
  }) async {
    expect(key, 'fake-key');
    expect(model, 'test/model');
    calls.add(messages);
    if (calls.length == 2) throw const AiException('Clé API refusée (HTTP 401).');
    return const Completion('**Texte brut** <b>HTML</b>');
  }
}

void main() {
  testWidgets('configuration, raw chat, failure and reset', (tester) async {
    final store = FakeStore();
    final provider = FakeProvider();
    await tester.pumpWidget(DomoliaApp(store: store, provider: provider));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Configurer OpenRouter'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('api-key')), 'fake-key');
    await tester.enterText(find.byKey(const Key('model')), 'test/model');
    await tester.tap(find.text('Enregistrer'));
    await tester.pumpAndSettle();
    expect(store.value.key, 'fake-key');
    await tester.enterText(find.byKey(const Key('message')), 'Bonjour');
    await tester.tap(find.byTooltip('Envoyer'));
    await tester.pumpAndSettle();
    expect(find.text('**Texte brut** <b>HTML</b>'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('message')), 'Suite');
    await tester.tap(find.byTooltip('Envoyer'));
    await tester.pumpAndSettle();
    expect(find.text('Clé API refusée (HTTP 401).'), findsOneWidget);
    expect(provider.calls.last.map((m) => m.content), ['Bonjour','**Texte brut** <b>HTML</b>','Suite']);
    expect(tester.widget<TextField>(find.byKey(const Key('message'))).controller!.text, 'Suite');
    await tester.tap(find.byTooltip('Nouvelle conversation'));
    await tester.pumpAndSettle();
    expect(find.text('**Texte brut** <b>HTML</b>'), findsNothing);
  });
}
