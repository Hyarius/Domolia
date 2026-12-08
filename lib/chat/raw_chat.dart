import '../ai/ai_provider.dart';
import '../ai/ai_controller.dart';

/// No system prompt, narrative transformation, tool call or automatic retry.
Future<String> requestText(AiConnectionBinding binding, List<AiMessage> messages,
    {required void Function(String) onText}) async {
  final configuration = binding.configuration.withResponseTimeout(
      const Duration(seconds: 120));
  final provider = binding.provider;
  String result;
  if (provider is AiStreamingChatProvider) {
    final buffer = StringBuffer();
    await for (final chunk in (provider as AiStreamingChatProvider).streamChat(
      configuration, messages: messages, maxTokens: 4096,
    )) {
      buffer.write(chunk.text);
      onText(buffer.toString());
    }
    result = buffer.toString();
  } else {
    result = await provider.complete(configuration, messages: messages, maxTokens: 4096);
    onText(result);
  }
  if (result.trim().isEmpty) {
    throw const AiProviderException('Le modèle n’a renvoyé aucun texte.');
  }
  return result;
}
