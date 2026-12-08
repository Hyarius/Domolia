import '../ai/openrouter.dart';
import '../ai/settings.dart';

class Conversation {
  Conversation(this.provider);
  final ChatProvider provider;
  final List<ChatMessage> _messages = [];
  bool _busy = false;
  bool get busy => _busy;
  List<ChatMessage> get messages => List.unmodifiable(_messages);

  void clear() {
    if (_busy) throw const AiException('Une réponse est en cours.');
    _messages.clear();
  }

  Future<Completion> send(AiSettings settings, String text) async {
    if (_busy) throw const AiException('Une réponse est en cours.');
    if (text.trim().isEmpty) throw const AiException('Message vide.');
    if (settings.key.trim().isEmpty || settings.model.trim().isEmpty) {
      throw const AiException('Renseignez la clé API et le modèle.');
    }
    final next = [..._messages, ChatMessage('user', text)];
    _busy = true;
    try {
      final answer = await provider.complete(
        key: settings.key,
        model: settings.model,
        messages: List.unmodifiable(next),
      );
      if (answer.text.trim().isEmpty) {
        throw const AiException('Le modèle n’a renvoyé aucun texte.');
      }
      _messages
        ..add(next.last)
        ..add(ChatMessage('assistant', answer.text));
      return answer;
    } finally {
      _busy = false;
    }
  }
}
