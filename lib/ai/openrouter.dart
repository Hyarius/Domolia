import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

class ChatMessage {
  const ChatMessage(this.role, this.content);
  final String role;
  final String content;

  Map<String, String> toJson() => {'role': role, 'content': content};
}

class Completion {
  const Completion(this.text, {this.truncated = false});
  final String text;
  final bool truncated;
}

class AiException implements Exception {
  const AiException(this.message);
  final String message;
  @override
  String toString() => message;
}

abstract interface class ChatProvider {
  Future<Completion> complete({
    required String key,
    required String model,
    required List<ChatMessage> messages,
  });
}

class OpenRouter implements ChatProvider {
  OpenRouter({http.Client Function()? clientFactory})
      : _clientFactory = clientFactory ?? http.Client.new;
  final http.Client Function() _clientFactory;

  static final _endpoint =
      Uri.https('openrouter.ai', '/api/v1/chat/completions');

  @override
  Future<Completion> complete({
    required String key,
    required String model,
    required List<ChatMessage> messages,
  }) async {
    if (key.trim().isEmpty || model.trim().isEmpty) {
      throw const AiException('Renseignez la clé API et le modèle.');
    }
    final client = _clientFactory();
    try {
      final request = http.Request('POST', _endpoint)
        ..followRedirects = false
        ..headers.addAll({
          'Authorization': 'Bearer ${key.trim()}',
          'Content-Type': 'application/json',
        })
        ..body = jsonEncode({
          'model': model.trim(),
          'messages': messages.map((message) => message.toJson()).toList(),
          'stream': false,
        });
      final response = await client
          .send(request)
          .then(http.Response.fromStream)
          .timeout(const Duration(minutes: 3));
      return decode(response.statusCode, response.bodyBytes);
    } on TimeoutException {
      throw const AiException('Délai de réponse dépassé.');
    } on AiException {
      rethrow;
    } catch (_) {
      throw const AiException('Connexion à OpenRouter impossible.');
    } finally {
      client.close();
    }
  }

  static Completion decode(int status, List<int> bytes) {
    if (status < 200 || status >= 300) {
      throw AiException(switch (status) {
        401 => 'Clé API refusée (HTTP 401).',
        402 => 'Crédits insuffisants (HTTP 402).',
        403 => 'Accès refusé (HTTP 403).',
        404 => 'Modèle introuvable (HTTP 404).',
        429 => 'Limite de débit atteinte (HTTP 429).',
        _ => 'Erreur OpenRouter (HTTP $status).',
      });
    }
    try {
      final data = jsonDecode(utf8.decode(bytes));
      if (data is! Map || data['error'] != null) {
        throw const AiException('Erreur retournée par OpenRouter.');
      }
      final choices = data['choices'];
      if (choices is! List || choices.isEmpty || choices.first is! Map) {
        throw const AiException('Réponse OpenRouter invalide.');
      }
      final choice = choices.first as Map;
      final message = choice['message'];
      if (choice['error'] != null || choice['finish_reason'] == 'error') {
        throw const AiException('Le fournisseur a interrompu la réponse.');
      }
      final content = message is Map ? message['content'] : null;
      if (content is! String || content.trim().isEmpty) {
        throw const AiException('Le modèle n’a renvoyé aucun texte.');
      }
      return Completion(content, truncated: choice['finish_reason'] == 'length');
    } on FormatException {
      throw const AiException('Réponse OpenRouter invalide.');
    }
  }
}
