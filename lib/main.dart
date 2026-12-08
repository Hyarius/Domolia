import 'dart:async';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_localizations/flutter_localizations.dart' as l10n;
import 'package:url_launcher/url_launcher.dart';

import 'ai/ai_controller.dart';
import 'ai/ai_diagnostics.dart';
import 'ai/ai_provider.dart';
import 'ai/ai_settings_panel.dart';
import 'ai/ai_storage.dart';
import 'ai/chatgpt_auth.dart';
import 'ai/chatgpt_responses.dart';
import 'books/library.dart';
import 'chat/raw_chat.dart';
import 'logging/app_logger.dart';
import 'logging/app_logs_page.dart';
import 'theme/domolia_theme.dart';
import 'updates/update_io.dart';
import 'updates/update_service.dart';
import 'updates/update_widgets.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await AppLogger.initialize();
  AppLogger.info('Démarrage de Domolia V3');
  runApp(const DomoliaApp());
}

class DomoliaApp extends StatelessWidget {
  const DomoliaApp({super.key, this.ai, this.updates, this.library});
  final AiConnectionController? ai;
  final UpdateController? updates;
  final LibraryStore? library;
  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'Domolia', debugShowCheckedModeBanner: false,
    theme: DomoliaTheme.dark,
    locale: const Locale('fr'), supportedLocales: const [Locale('fr')],
    localizationsDelegates: const [
      GlobalMaterialLocalizations.delegate,
      l10n.GlobalWidgetsLocalizations.delegate,
      l10n.GlobalCupertinoLocalizations.delegate,
    ],
    home: LibraryPage(ai: ai, updates: updates, library: library),
  );
}

class LibraryPage extends StatefulWidget {
  const LibraryPage({super.key, this.ai, this.updates, this.library});
  final AiConnectionController? ai;
  final UpdateController? updates;
  final LibraryStore? library;
  @override
  State<LibraryPage> createState() => _LibraryPageState();
}

class _LibraryPageState extends State<LibraryPage> with WidgetsBindingObserver {
  final _diagnostics = AiExchangeRecorder();
  late final AiConnectionController _ai;
  late final UpdateController _updates;
  late final LibraryStore _store;
  List<Book> _books = [];
  bool _loading = true;
  bool _open = false;
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _store = widget.library ?? FileLibraryStore();
    _ai = widget.ai ?? AiConnectionController(
      store: SecureAiProfileStore(),
      provider: OpenAiCompatibleChatProvider(diagnostics: _diagnostics),
      chatGpt: ChatGptAuthService(store: SecureChatGptSessionStore()),
      chatGptProvider: ChatGptResponsesProvider(diagnostics: _diagnostics),
      initialProfile: const AiProfile(id: 'default', name: 'OpenRouter',
        baseUrl: 'https://openrouter.ai/api/v1', model: 'openrouter/auto', apiKey: ''),
    );
    _updates = widget.updates ?? createProductionUpdateController(
      canAutoInstall: () => mounted && !_open && !_saving &&
        WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed,
    );
    unawaited(_ai.initialize());
    unawaited(_load());
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) unawaited(_updates.initialize());
    });
  }

  Future<void> _load() async {
    try {
      final result = await _store.read();
      if (mounted) setState(() { _books = result; _error = null; _loading = false; });
    } catch (_) {
      if (mounted) setState(() { _error = 'Impossible de lire la bibliothèque.'; _loading = false; });
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) unawaited(_updates.checkAutomatically());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    if (widget.ai == null) _ai.dispose();
    if (widget.updates == null) _updates.dispose();
    super.dispose();
  }

  Future<void> _commit(List<Book> books) async {
    await _store.write(books);
    if (mounted) setState(() => _books = books);
  }

  Future<void> _create() async {
    if (_saving || _error != null || _open) return;
    var name = '';
    final title = await showDialog<String>(context: context, builder: (ctx) => AlertDialog(
      title: const Text('Nouveau livre'),
      content: TextField(autofocus: true, onChanged: (value) => name = value,
        decoration: const InputDecoration(labelText: 'Titre')),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Annuler')),
        FilledButton(onPressed: () => Navigator.pop(ctx, name.trim()), child: const Text('Créer')),
      ],
    ));
    if (!mounted || title == null || title.isEmpty) return;
    final book = Book(id: DateTime.now().microsecondsSinceEpoch.toString(), title: title);
    setState(() => _saving = true);
    try {
      await _commit([..._books, book]);
    } catch (_) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Enregistrement impossible.')));
      return;
    } finally {
      if (mounted) setState(() => _saving = false);
    }
    if (mounted) await _book(book);
  }

  Future<void> _route(Widget page) async {
    if (_open || !mounted) return;
    _open = true;
    try {
      await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => page));
    } finally {
      _open = false;
      if (mounted) unawaited(_updates.checkAutomatically());
    }
  }

  Future<void> _book(Book book) => _route(BookPage(
    book: book, ai: _ai, diagnostics: _diagnostics,
    save: (next) => _commit([for (final value in _books) value.id == next.id ? next : value]),
  ));

  Future<void> _settings() => _route(SettingsPage(ai: _ai, updates: _updates));

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Domolia'), actions: [
      IconButton(tooltip: 'Paramètres', onPressed: _settings, icon: const Icon(Icons.settings_outlined)),
    ]),
    floatingActionButton: _loading || _error != null || _saving ? null :
      FloatingActionButton.extended(onPressed: _create, icon: const Icon(Icons.add), label: const Text('Nouveau livre')),
    body: SafeArea(child: Column(children: [
      AnimatedBuilder(animation: _updates, builder: (_, child) =>
        _updates.phase == UpdatePhase.downloading ? UpdateProgressStrip(controller: _updates) : const SizedBox.shrink()),
      Expanded(child: Padding(padding: const EdgeInsets.symmetric(horizontal: 20), child:
        _loading ? const Center(child: CircularProgressIndicator()) :
        _error != null ? Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
          Text(_error!), TextButton(onPressed: _load, child: const Text('Réessayer')),
        ])) :
        Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const SizedBox(height: 16),
          Text('Bibliothèque', style: Theme.of(context).textTheme.headlineMedium),
          const SizedBox(height: 8),
          Text('${_books.length} livre(s)', style: Theme.of(context).textTheme.bodySmall),
          const SizedBox(height: 20),
          Expanded(child: _books.isEmpty
            ? const Center(child: Text('Créez un livre pour commencer une conversation.'))
            : ListView.separated(
              padding: const EdgeInsets.only(bottom: 100),
              itemCount: _books.length,
              separatorBuilder: (_, _) => const Divider(height: 1),
              itemBuilder: (_, i) {
                final book = _books[i];
                return ListTile(
                  contentPadding: const EdgeInsets.symmetric(vertical: 8),
                  leading: const Icon(Icons.menu_book_outlined),
                  title: Text(book.title),
                  subtitle: Text('${book.messages.length} messages'),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: _saving ? null : () => _book(book),
                );
              },
            )),
        ]),
      )),
    ])),
  );
}

class BookPage extends StatefulWidget {
  const BookPage({super.key, required this.book, required this.ai,
    required this.diagnostics, required this.save});
  final Book book;
  final AiConnectionController ai;
  final AiExchangeRecorder diagnostics;
  final Future<void> Function(Book) save;
  @override
  State<BookPage> createState() => _BookPageState();
}
class _BookPageState extends State<BookPage> {
  late Book _book = widget.book;
  final _draft = TextEditingController();
  final _scroll = ScrollController();
  String? _pending;
  String _reply = '';
  String? _error;
  bool get _busy => _pending != null;
  void _bottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && _scroll.hasClients) _scroll.jumpTo(_scroll.position.maxScrollExtent);
    });
  }
  Future<void> _send() async {
    if (_busy || _draft.text.trim().isEmpty) return;
    final input = _draft.text;
    setState(() { _pending = input; _reply = ''; _error = null; });
    _bottom();
    AiExchange? exchange;
    try {
      await widget.ai.initialize();
      final binding = await widget.ai.activeConnection;
      final history = [..._book.messages, AiMessage(role: 'user', content: input)];
      final result = await widget.diagnostics.captureDuring(
        () => requestText(binding, history, onText: (text) {
          if (mounted) { setState(() => _reply = text); _bottom(); }
        }),
        (value) { exchange = value; value.stage = 'conversation'; },
      );
      final next = _book.withMessages([...history, AiMessage(role: 'assistant', content: result)]);
      await widget.save(next);
      exchange?.complete();
      if (mounted) setState(() { _book = next; _draft.clear(); });
    } on AiProviderException catch (error) {
      exchange?.complete(error: error.userMessage);
      if (mounted) setState(() => _error = error.userMessage);
    } catch (_) {
      exchange?.complete(error: 'Échec de la conversation ou de son enregistrement.');
      if (mounted) setState(() => _error = 'Impossible de terminer ou d’enregistrer la réponse.');
    } finally {
      if (mounted) {
        setState(() { _pending = null; _reply = ''; });
        _bottom();
      }
    }
  }
  @override
  void dispose() { _draft.dispose(); _scroll.dispose(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    final messages = [
      ..._book.messages,
      if (_pending != null) AiMessage(role: 'user', content: _pending!),
      if (_reply.isNotEmpty) AiMessage(role: 'assistant', content: _reply),
    ];
    return PopScope(canPop: !_busy, child: Scaffold(
      appBar: AppBar(title: Text(_book.title)),
      body: SafeArea(child: Column(children: [
        AnimatedBuilder(animation: widget.ai, builder: (_, child) =>
          widget.ai.initialized ? Padding(padding: const EdgeInsets.all(8),
            child: Text(widget.ai.model, style: Theme.of(context).textTheme.bodySmall)) : const SizedBox.shrink()),
        Expanded(child: messages.isEmpty
          ? const Center(child: Text('Écrivez votre premier message.'))
          : ListView.builder(controller: _scroll, padding: const EdgeInsets.all(16),
            itemCount: messages.length, itemBuilder: (_, index) {
              final m = messages[index];
              final user = m.role == 'user';
              return Align(
                alignment: user ? Alignment.centerRight : Alignment.centerLeft,
                child: Container(
                  constraints: const BoxConstraints(maxWidth: 560),
                  margin: const EdgeInsets.only(bottom: 16),
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: user ? DomoliaColors.raisedSurface : DomoliaColors.surface,
                    borderRadius: BorderRadius.circular(14),
                  ),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
                    Text(user ? 'Vous' : 'IA', style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 12)),
                    const SizedBox(height: 6),
                    SelectableText(m.content),
                  ]),
                ),
              );
            })),
        if (_busy) const LinearProgressIndicator(),
        if (_error != null) Padding(padding: const EdgeInsets.all(12), child: Text(_error!)),
        Padding(padding: const EdgeInsets.all(12), child: Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
          Expanded(child: TextField(controller: _draft, enabled: !_busy, minLines: 1, maxLines: 5,
            decoration: const InputDecoration(hintText: 'Votre message'))),
          IconButton(tooltip: 'Envoyer', onPressed: _busy ? null : _send, icon: const Icon(Icons.send_rounded)),
        ])),
      ])),
    ));
  }
}

class SettingsPage extends StatelessWidget {
  const SettingsPage({super.key, required this.ai, required this.updates});
  final AiConnectionController ai;
  final UpdateController updates;
  void _show(BuildContext context, String title, Widget body) {
    Navigator.of(context).push(MaterialPageRoute<void>(
      builder: (_) => Scaffold(appBar: AppBar(title: Text(title)), body: SafeArea(child: body))));
  }
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Paramètres')),
    body: SafeArea(child: ListView(padding: const EdgeInsets.all(12), children: [
      ListTile(leading: const Icon(Icons.smart_toy_outlined), title: const Text('Intelligence artificielle'),
        subtitle: const Text('Profils, clé API, modèles et connexion'), trailing: const Icon(Icons.chevron_right),
        onTap: () => _show(context, 'Intelligence artificielle', AiSettingsPanel(controller: ai))),
      ListTile(leading: const Icon(Icons.system_update_alt), title: const Text('Mises à jour'),
        subtitle: const Text('Version et canal de publication'), trailing: const Icon(Icons.chevron_right),
        onTap: () => _show(context, 'Mises à jour', AnimatedBuilder(animation: updates, builder: (ctx, _) =>
          UpdateSettingsPanel(controller: updates,
            onCheckManually: () {
              unawaited(updates.checkNow());
              showDialog<void>(context: ctx, builder: (_) => UpdateCheckDialog(controller: updates));
            },
            onViewAllVersions: () => launchUrl(Uri.parse('https://github.com/Hyarius/Domolia/releases'), mode: LaunchMode.externalApplication),
          )))),
      ListTile(leading: const Icon(Icons.article_outlined), title: const Text('Journaux'),
        subtitle: const Text('Diagnostic des appels et erreurs'), trailing: const Icon(Icons.chevron_right),
        onTap: () => _show(context, 'Journaux', const AppLogsPage())),
    ])),
  );
}
