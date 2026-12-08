import 'package:material_ui/material_ui.dart';

import 'ai/openrouter.dart';
import 'ai/settings.dart';
import 'chat/conversation.dart';

void main() {
  runApp(DomoliaApp(store: SecureSettingsStore(), provider: OpenRouter()));
}

class DomoliaApp extends StatelessWidget {
  const DomoliaApp({super.key, required this.store, required this.provider});
  final SettingsStore store;
  final ChatProvider provider;

  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'Domolia V3',
    theme: ThemeData(
      useMaterial3: true,
      brightness: Brightness.dark,
      scaffoldBackgroundColor: const Color(0xFF061B10),
      colorScheme: const ColorScheme.dark(
        primary: Color(0xFFF6CC69),
        onPrimary: Color(0xFF132318),
        surface: Color(0xFF0D2A1B),
        onSurface: Color(0xFFF5EDD6),
      ),
      inputDecorationTheme: const InputDecorationTheme(
        border: OutlineInputBorder(),
      ),
    ),
    home: ChatPage(store: store, provider: provider),
  );
}

class ChatPage extends StatefulWidget {
  const ChatPage({super.key, required this.store, required this.provider});
  final SettingsStore store;
  final ChatProvider provider;

  @override
  State<ChatPage> createState() => _ChatPageState();
}

class _ChatPageState extends State<ChatPage> {
  late final Conversation _conversation;
  final _draft = TextEditingController();
  final _scroll = ScrollController();
  AiSettings _settings = const AiSettings();
  bool _loading = true;
  String? _pending;
  String? _status;

  @override
  void initState() {
    super.initState();
    _conversation = Conversation(widget.provider);
    _load();
  }

  Future<void> _load() async {
    try {
      final value = await widget.store.read();
      if (mounted) setState(() => _settings = value);
    } catch (_) {
      if (mounted) setState(() => _status = 'Impossible de lire les paramètres.');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _configure() async {
    final value = await Navigator.of(context).push<AiSettings>(
      MaterialPageRoute(
        builder: (_) => SettingsPage(store: widget.store, initial: _settings),
      ),
    );
    if (!mounted || value == null) return;
    setState(() {
      _settings = value;
      _status = null;
    });
  }

  void _toBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && _scroll.hasClients) {
        _scroll.jumpTo(_scroll.position.maxScrollExtent);
      }
    });
  }

  Future<void> _send() async {
    if (_conversation.busy || _pending != null) return;
    final text = _draft.text;
    if (text.trim().isEmpty) return;
    if (_settings.key.isEmpty) {
      setState(() => _status = 'Configurez votre clé OpenRouter.');
      return;
    }
    setState(() {
      _pending = text;
      _status = null;
    });
    _toBottom();
    try {
      final answer = await _conversation.send(_settings, text);
      if (!mounted) return;
      _draft.clear();
      if (answer.truncated) {
        _status = 'Réponse tronquée par la limite du modèle.';
      }
    } on AiException catch (error) {
      if (mounted) _status = error.message;
    } catch (_) {
      if (mounted) _status = 'Erreur inattendue.';
    } finally {
      if (mounted) {
        setState(() => _pending = null);
        _toBottom();
      }
    }
  }

  @override
  void dispose() {
    _draft.dispose();
    _scroll.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final busy = _pending != null;
    final messages = [
      ..._conversation.messages,
      if (_pending != null) ChatMessage('user', _pending!),
    ];
    return Scaffold(
      appBar: AppBar(
        title: const Text('Domolia V3'),
        actions: [
          IconButton(
            tooltip: 'Nouvelle conversation',
            onPressed: busy || _loading ? null : () {
              setState(() {
                _conversation.clear();
                _draft.clear();
                _status = null;
              });
            },
            icon: const Icon(Icons.add_comment_outlined),
          ),
          IconButton(
            tooltip: 'Paramètres OpenRouter',
            onPressed: busy || _loading ? null : _configure,
            icon: const Icon(Icons.settings),
          ),
        ],
      ),
      body: SafeArea(
        child: _loading
          ? const Center(child: CircularProgressIndicator())
          : Column(
            children: [
              Padding(
                padding: const EdgeInsets.all(12),
                child: Text(_settings.model),
              ),
              if (_settings.key.isEmpty)
                TextButton(
                  onPressed: _configure,
                  child: const Text('Configurer OpenRouter'),
                ),
              Expanded(
                child: ListView.builder(
                  controller: _scroll,
                  padding: const EdgeInsets.all(12),
                  itemCount: messages.length,
                  itemBuilder: (_, index) {
                    final message = messages[index];
                    return Card(
                      child: Padding(
                        padding: const EdgeInsets.all(12),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(message.role == 'user' ? 'Vous' : 'IA'),
                            const SizedBox(height: 8),
                            SelectableText(message.content),
                          ],
                        ),
                      ),
                    );
                  },
                ),
              ),
              if (busy) const LinearProgressIndicator(),
              if (_status != null)
                Padding(
                  padding: const EdgeInsets.all(12),
                  child: Text(_status!),
                ),
              Padding(
                padding: const EdgeInsets.all(12),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Expanded(
                      child: TextField(
                        key: const Key('message'),
                        controller: _draft,
                        enabled: !busy,
                        minLines: 1,
                        maxLines: 5,
                        decoration: const InputDecoration(hintText: 'Message'),
                      ),
                    ),
                    IconButton(
                      tooltip: 'Envoyer',
                      onPressed: busy ? null : _send,
                      icon: const Icon(Icons.send),
                    ),
                  ],
                ),
              ),
            ],
          ),
      ),
    );
  }
}

class SettingsPage extends StatefulWidget {
  const SettingsPage({super.key, required this.store, required this.initial});
  final SettingsStore store;
  final AiSettings initial;

  @override
  State<SettingsPage> createState() => _SettingsPageState();
}

class _SettingsPageState extends State<SettingsPage> {
  final _key = TextEditingController();
  late final TextEditingController _model;
  bool _saving = false;
  bool _remove = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _model = TextEditingController(text: widget.initial.model);
  }

  @override
  void dispose() {
    _key.dispose();
    _model.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (_saving) return;
    final model = _model.text.trim();
    if (model.isEmpty) {
      setState(() => _error = 'Renseignez un identifiant de modèle.');
      return;
    }
    final entered = _key.text.trim();
    final value = AiSettings(
      key: _remove ? '' : entered.isEmpty ? widget.initial.key : entered,
      model: model,
    );
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await widget.store.write(value);
      if (mounted) {
        Navigator.of(context).pop(value);
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          _saving = false;
          _error = 'Impossible d’enregistrer les paramètres de manière sécurisée.';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Paramètres OpenRouter')),
    body: SafeArea(
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          TextField(
            key: const Key('api-key'),
            controller: _key,
            obscureText: true,
            autocorrect: false,
            enableSuggestions: false,
            enabled: !_saving && !_remove,
            decoration: InputDecoration(
              labelText: 'Clé API',
              helperText: widget.initial.key.isEmpty
                ? 'Aucune clé enregistrée'
                : 'Clé enregistrée (laisser vide pour la conserver)',
            ),
          ),
          CheckboxListTile(
            title: const Text('Supprimer la clé enregistrée'),
            value: _remove,
            onChanged: _saving ? null : (value) => setState(() {
              _remove = value ?? false;
            }),
          ),
          const SizedBox(height: 16),
          TextField(
            key: const Key('model'),
            controller: _model,
            autocorrect: false,
            enabled: !_saving,
            decoration: const InputDecoration(
              labelText: 'Identifiant du modèle',
              hintText: 'openrouter/auto',
            ),
          ),
          const SizedBox(height: 16),
          const Text('Créez une clé sur openrouter.ai/keys. Les échanges peuvent être facturés par OpenRouter.'),
          const SizedBox(height: 16),
          if (_error != null) Text(_error!),
          FilledButton(
            onPressed: _saving ? null : _save,
            child: const Text('Enregistrer'),
          ),
        ],
      ),
    ),
  );
}
