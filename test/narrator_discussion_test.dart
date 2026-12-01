import 'package:domolia/ai/ai_provider.dart';
import 'package:domolia/chat/chat_controller.dart';
import 'package:domolia/chat/chat_exports.dart';
import 'package:domolia/chat/chat_protocol.dart';
import 'package:domolia/chat/narrator_discussion.dart';
import 'package:flutter_test/flutter_test.dart';

class _DiscussionProvider implements AiChatProvider {
  final requests = <List<AiMessage>>[];

  @override
  Future<List<AiModel>> listModels(AiConfiguration config) async => [];

  @override
  Future<String> complete(AiConfiguration config, {
    required List<AiMessage> messages, int maxTokens = 1200,
  }) async {
    requests.add(messages);
    return 'Le passage suggère une réponse concise.';
  }
}

void main() {
  test('Discussion does not alter narrative and is present in both exports',
      () async {
    final provider = _DiscussionProvider();
    final persisted = <NarratorDiscussionEntry>[];
    final chat = NarrativeChatController(
      provider: provider,
      configuration: () => const AiConfiguration(
        baseUrl: 'https://example.org/v1', model: 'test', apiKey: 'fake',
      ),
      onPersistDiscussion: (entry) async => persisted.add(entry),
    );
    addTearDown(chat.dispose);
    chat.restoreTimeline(const [
      ChatEntry(id: 1, speaker: ChatSpeaker.player, name: 'Vous',
        text: 'Bonjour.'),
      ChatEntry(id: 2, speaker: ChatSpeaker.character, name: 'Léa',
        text: 'Salut.'),
    ]);
    final before = chat.timeline;
    await chat.askNarrator('Pourquoi cette réponse ?');
    expect(chat.timeline, before);
    expect(chat.rawGenerations, isEmpty);
    expect(chat.discussionBusy, isFalse);
    expect(provider.requests, hasLength(1));
    expect(provider.requests.single.first.content, contains('hors-jeu'));
    expect(persisted, hasLength(2));
    final entry = chat.narratorDiscussion.single;
    expect(entry.anchorEventId, 2);
    expect(entry.anchorText, 'Salut.');
    expect(entry.answer, 'Le passage suggère une réponse concise.');
    expect(persisted.first.id, entry.id);
    expect(NarratorDiscussionEntry.fromJson(entry.toJson()).answer,
        entry.answer);

    final conversation = exportConversation(chat.timeline,
        narratorDiscussion: chat.narratorDiscussion);
    final trace = exportAiPipelineTrace(chat.timeline, const [], const [],
        narratorDiscussion: chat.narratorDiscussion);
    expect(conversation['narratorDiscussion'], [entry.toJson()]);
    expect(trace['narratorDiscussion'], [entry.toJson()]);
    expect(conversation['exportedEvents'], 2);

    await chat.askNarrator('Et ensuite ?');
    expect(provider.requests.last.last.content, contains('Pourquoi cette réponse ?'));
    expect(chat.timeline, before);
    expect(chat.narratorDiscussion, hasLength(2));
  });
}
