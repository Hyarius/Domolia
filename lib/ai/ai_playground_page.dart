import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../theme/domolia_theme.dart';
import 'ai_controller.dart';
import 'ai_playground_controller.dart';
import 'ai_provider.dart';

class AiPlaygroundPage extends StatefulWidget {
  const AiPlaygroundPage({
    super.key,
    required this.profileName,
    required this.resolveConnection,
  });

  final String profileName;
  final Future<AiConnectionBinding> Function() resolveConnection;

  @override
  State<AiPlaygroundPage> createState() => _AiPlaygroundPageState();
}

class _AiPlaygroundPageState extends State<AiPlaygroundPage> {
  late final _chat = AiPlaygroundController(
    resolveConnection: widget.resolveConnection,
  );
  final _input = TextEditingController();
  final _scroll = ScrollController();

  @override
  void initState() {
    super.initState();
    _chat.addListener(_scrollToEnd);
  }

  void _scrollToEnd() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && _scroll.hasClients) {
        _scroll.jumpTo(_scroll.position.maxScrollExtent);
      }
    });
  }

  void _send() {
    final text = _input.text.trim();
    if (text.isEmpty || text.length > 4000) return;
    _input.clear();
    setState(() {});
    unawaited(_chat.send(text));
  }

  @override
  void dispose() {
    _chat.removeListener(_scrollToEnd);
    _chat.dispose();
    _input.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Widget _message(AiMessage message) {
    final player = message.role == 'user';
    return Align(
      alignment: player ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        constraints: const BoxConstraints(maxWidth: 620),
        margin: const EdgeInsets.only(bottom: 16),
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: player ? DomoliaColors.raisedSurface : DomoliaColors.surface,
          border: Border.all(color: DomoliaColors.border),
          borderRadius: BorderRadius.circular(16),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(player ? 'Vous' : 'IA',
              style: const TextStyle(
                color: DomoliaColors.goldLight, fontWeight: FontWeight.w600,
              )),
            const SizedBox(height: 8),
            SelectableText(message.content,
              style: const TextStyle(fontSize: 16, height: 1.5)),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _chat,
      builder: (context, _) => Scaffold(
        appBar: AppBar(
          title: const Text('Conversation de test'),
          actions: [
            IconButton(
              tooltip: 'Effacer la conversation de test',
              onPressed: _chat.busy ? null : _chat.clear,
              icon: const Icon(Icons.refresh_rounded),
            ),
          ],
        ),
        body: SafeArea(
          child: Column(
            children: [
              Container(
                width: double.infinity,
                color: DomoliaColors.surface,
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(widget.profileName,
                      style: const TextStyle(fontWeight: FontWeight.bold)),
                    if (_chat.model != null) Text(_chat.model!,
                      style: const TextStyle(color: DomoliaColors.muted)),
                    const SizedBox(height: 6),
                    const Text(
                      'Échange direct, sans narrateur ni mémoire de Livre. '
                      'La conversation de test n’est pas sauvegardée. '
                      'Chaque envoi peut consommer des crédits.',
                      style: TextStyle(color: DomoliaColors.muted, fontSize: 13),
                    ),
                  ],
                ),
              ),
              Expanded(child: ListView(
                controller: _scroll,
                padding: const EdgeInsets.all(16),
                children: [
                  if (_chat.messages.isEmpty && _chat.pending == null)
                    const Padding(
                      padding: EdgeInsets.symmetric(vertical: 36),
                      child: Text('Envoyez un message pour vérifier votre IA.',
                        textAlign: TextAlign.center),
                    ),
                  for (final message in _chat.messages) _message(message),
                  if (_chat.pending != null)
                    _message(AiMessage(role: 'user', content: _chat.pending!)),
                  if (_chat.draft.isNotEmpty)
                    _message(AiMessage(role: 'assistant', content: _chat.draft)),
                  if (_chat.busy && _chat.draft.isEmpty)
                    const Padding(
                      padding: EdgeInsets.symmetric(vertical: 12),
                      child: LinearProgressIndicator(),
                    ),
                  if (_chat.error != null)
                    Text(_chat.error!, style: TextStyle(
                      color: Theme.of(context).colorScheme.error)),
                  if (_chat.pending != null && !_chat.busy)
                    Wrap(spacing: 12, children: [
                      TextButton(
                        onPressed: () => unawaited(_chat.retry()),
                        child: const Text('Réessayer'),
                      ),
                      TextButton(
                        onPressed: _chat.discardPending,
                        child: const Text('Abandonner ce message'),
                      ),
                    ]),
                ],
              )),
              if (_chat.promptTokens != null || _chat.completionTokens != null)
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  child: Text(
                    ['Tokens :', _chat.promptTokens ?? '—', 'entrée /',
                      _chat.completionTokens ?? '—', 'sortie'].join(' '),
                    style: const TextStyle(color: DomoliaColors.muted, fontSize: 12),
                  ),
                ),
              Padding(
                padding: const EdgeInsets.all(16),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Expanded(child: TextField(
                      key: const ValueKey('aiPlaygroundInput'),
                      controller: _input,
                      enabled: !_chat.busy && _chat.pending == null,
                      minLines: 1,
                      maxLines: 4,
                      onChanged: (_) => setState(() {}),
                      decoration: const InputDecoration(hintText: 'Votre message'),
                    )),
                    const SizedBox(width: 8),
                    _chat.busy
                        ? IconButton.filled(
                            tooltip: 'Arrêter',
                            onPressed: _chat.stop,
                            icon: const Icon(Icons.stop_rounded))
                        : IconButton.filled(
                            key: const ValueKey('aiPlaygroundSend'),
                            tooltip: 'Envoyer',
                            onPressed: _chat.pending != null ||
                                _input.text.trim().isEmpty ||
                                _input.text.length > 4000 ? null : _send,
                            icon: const Icon(Icons.arrow_upward_rounded)),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
