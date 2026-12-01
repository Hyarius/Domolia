import 'chat/raw_generation.dart';
import 'dart:async';
import 'dart:ui';

import 'package:flutter/foundation.dart';

import 'package:cupertino_ui/cupertino_ui.dart' as cupertino_ui;
import 'package:flutter_localizations/flutter_localizations.dart' as flutter_l10n;
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import 'theme/domolia_theme.dart';
import 'chat/chat_controller.dart';
import 'chat/narrator_discussion.dart';
import 'chat/chat_protocol.dart';
import 'chat/group_chat_page.dart';
import 'chat/conversation_settings_page.dart';
import 'chat/narrator_settings.dart';
import 'books/book_definition.dart';
import 'books/book_session.dart';
import 'books/book_library_controller.dart';
import 'books/book_library_page.dart';
import 'books/book_editor_page.dart';
import 'books/book_store.dart';
import 'memory/live_memory_coordinator.dart';
import 'memory/live_memory_page.dart';
import 'ai/ai_controller.dart';
import 'ai/ai_settings_panel.dart';
import 'ai/ai_task_routing.dart';
import 'ai/ai_diagnostics.dart';
import 'ai/ai_usage.dart';
import 'ai/ai_diagnostic_settings.dart';
import 'ai/ai_provider.dart';
import 'ai/openuncensored_api.dart';
import 'ai/openuncensored_controller.dart';
import 'ai/openuncensored_vault.dart';
import 'ai/openuncensored_credits_page.dart';
import 'ai/ai_storage.dart';
import 'ai/chatgpt_auth.dart';
import 'ai/chatgpt_responses.dart';
import 'updates/update_service.dart';
import 'updates/update_io.dart';
import 'updates/update_widgets.dart';
import 'logging/app_logger.dart';
import 'logging/app_logs_page.dart';
import 'illustration/illustration_controller.dart';
import 'illustration/illustration_records.dart';
import 'illustration/image_preferences.dart';
import 'illustration/image_settings_page.dart';
import 'settings/app_reset.dart';

void main() {
  runZonedGuarded(() async {
    WidgetsFlutterBinding.ensureInitialized();
    await AppLogger.initialize();
    final flutterHandler = FlutterError.onError;
    FlutterError.onError = (details) {
      AppLogger.error('Exception Flutter', component: 'flutter',
          error: details.exception, stackTrace: details.stack);
      flutterHandler?.call(details);
    };
    final platformHandler = PlatformDispatcher.instance.onError;
    PlatformDispatcher.instance.onError = (error, stackTrace) {
      AppLogger.error('Exception non interceptée', component: 'platform',
          error: error, stackTrace: stackTrace);
      return platformHandler?.call(error, stackTrace) ?? false;
    };
    AppLogger.info('Démarrage de Domolia', component: 'app');
    runApp(const DomoliaApp());
  }, (error, stackTrace) {
    AppLogger.error('Exception asynchrone non interceptée', component: 'zone',
        error: error, stackTrace: stackTrace);
  });
}

class DomoliaApp extends StatelessWidget {
  const DomoliaApp({
    super.key,
    this.updateController,
    this.aiController,
    this.creditsController,
    this.chatController,
    this.narratorSettingsController,
    this.bookLibraryController,
    this.onResetApp,
  });

  final UpdateController? updateController;
  final AiConnectionController? aiController;
  final OuCreditsController? creditsController;
  final NarrativeChatController? chatController;
  final NarratorSettingsController? narratorSettingsController;
  final BookLibraryController? bookLibraryController;
  final Future<void> Function()? onResetApp;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Domolia',
      debugShowCheckedModeBanner: false,
      theme: DomoliaTheme.dark,
      locale: const Locale('fr'),
      supportedLocales: const [Locale('fr')],
      localizationsDelegates: const [
        GlobalMaterialLocalizations.delegate,
        flutter_l10n.GlobalWidgetsLocalizations.delegate,
        cupertino_ui.GlobalCupertinoLocalizations.delegate,
      ],
      home: HomePage(
        updates: updateController,
        ai: aiController,
        credits: creditsController,
        chat: chatController,
        narratorSettings: narratorSettingsController,
        books: bookLibraryController,
        onResetApp: onResetApp,
      ),
    );
  }
}

enum _Page { home, books, book, chat, about, settings, updates, ai, aiProviders, diagnostics, logs, conversationSettings, memory, imageSettings }

class HomePage extends StatefulWidget {
  const HomePage({
    super.key,
    this.updates,
    this.ai,
    this.credits,
    this.chat,
    this.narratorSettings,
    this.books,
    this.onResetApp,
  });
  final UpdateController? updates;
  final AiConnectionController? ai;
  final OuCreditsController? credits;
  final NarrativeChatController? chat;
  final NarratorSettingsController? narratorSettings;
  final BookLibraryController? books;
  final Future<void> Function()? onResetApp;

  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> with WidgetsBindingObserver {
  _Page _page = _Page.home;
  final List<_Page> _history = [];
  final GlobalKey<ScaffoldState> _scaffoldKey = GlobalKey<ScaffoldState>();
  GlobalKey<BookEditorPageState> _bookEditorKey = GlobalKey<BookEditorPageState>();
  bool _leavingBook = false;
  bool _resetting = false;
  int _settingsTabIndex = 0;
  late final UpdateController _updates;
  late final bool _ownsUpdates;
  final AiExchangeRecorder _aiDiagnostics = AiExchangeRecorder();
  final AiTaskRouting _taskRouting = AiTaskRouting();
  final ImagePreferences _imagePreferences = ImagePreferences();
  IllustrationController? _illustrations;
  String? _imageSettingsSessionId;
  late final AiConnectionController _ai;
  late final OuCreditsController _credits;
  late final bool _ownsCredits;
  late final bool _ownsAi;
  late NarrativeChatController _chat;
  LiveMemoryCoordinator? _liveMemory;
  late final bool _ownsChat;
  late final NarratorSettingsController _narratorSettings;
  late final bool _ownsNarratorSettings;
  late final BookLibraryController _books;
  late final bool _ownsBooks;
  String? _selectedBookId;
  String? _activeBookTitle;
  String? _activeSessionTitle;
  String? _activeSessionId;
  Future<void> Function()? _awaitSessionWrites;
  List<BookSession> _recentSessions = const [];
  bool _recentLoading = true;
  String? _recentError;

  @override
  void initState() {
    super.initState();
    _ownsUpdates = widget.updates == null;
    WidgetsBinding.instance.addObserver(this);
    _updates = widget.updates ?? createProductionUpdateController(
      canAutoInstall: () => mounted &&
          WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed &&
          (_page == _Page.home || _page == _Page.updates) && !_chat.busy,
    );
    _ownsAi = widget.ai == null;
    _ai = widget.ai ?? AiConnectionController(
      store: SecureAiProfileStore(),
      provider: OpenAiCompatibleChatProvider(diagnostics: _aiDiagnostics),
      chatGpt: ChatGptAuthService(store: SecureChatGptSessionStore()),
      chatGptProvider: ChatGptResponsesProvider(diagnostics: _aiDiagnostics),
    );
    _ownsCredits = widget.credits == null;
    _credits = widget.credits ?? OuCreditsController(
      api: OpenUncensoredApi(), vault: SecureOuVaultStore(),
      ai: _ai, routing: _taskRouting,
    );
    _ownsNarratorSettings = widget.narratorSettings == null;
    _narratorSettings = widget.narratorSettings ?? NarratorSettingsController(
      store: LocalNarratorSettingsStore(),
    );
    _ownsBooks = widget.books == null;
    _books = widget.books ?? BookLibraryController(
      store: SqliteBookStore(),
      legacyNarrator: _narratorSettings.store,
    );
    _ownsChat = widget.chat == null;
    _chat = widget.chat ?? NarrativeChatController(
      provider: _ai.provider,
      configuration: () => null,
      structuredStreamingEnabled: true,
      diagnostics: _aiDiagnostics,
    );
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        unawaited(_updates.initialize());
        unawaited(_credits.initialize());
        unawaited(_refreshRecent());
      }
    });
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) unawaited(_updates.checkAutomatically());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    if (_ownsUpdates) _updates.dispose();
    if (_ownsChat) _chat.dispose();
    _liveMemory?.dispose();
    _illustrations?.dispose();
    _imagePreferences.dispose();
    if (_ownsNarratorSettings) _narratorSettings.dispose();
    if (_ownsBooks) {
      if (_books.store is SqliteBookStore) {
        unawaited((_books.store as SqliteBookStore).close());
      }
      _books.dispose();
    }
    if (_ownsCredits) _credits.dispose();
    if (_ownsAi) _ai.dispose();
    _taskRouting.dispose();
    super.dispose();
  }

  // La liste des releases reste accessible avant la première publication
  // dev-latest (par exemple pour les APK de préversion des branches).
  static final Uri _allReleasesUrl = Uri.parse(
    'https://github.com/Hyarius/Domolia/releases',
  );

  Future<void> _openUrl(Uri url) async {
    final opened = await launchUrl(url, mode: LaunchMode.externalApplication);
    if (!opened && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Impossible d’ouvrir les versions sur GitHub.')),
      );
    }
  }

  void _checkForUpdates() {
    // Manual checks always have a visible result; startup auto-checks do not.
    unawaited(_updates.checkNow());
    showDialog<void>(
      context: context,
      builder: (_) => UpdateCheckDialog(controller: _updates),
    );
  }

  Future<void> _refreshRecent() async {
    if (mounted) {
      setState(() {
        _recentLoading = true;
        _recentError = null;
      });
    }
    try {
      final sessions = await _books.recentSessions();
      if (!mounted) {
        return;
      }
      setState(() {
        _recentError = _books.error;
        _recentSessions = _books.error == null ? sessions : const [];
        _recentLoading = false;
      });
    } catch (failure, stackTrace) {
      AppLogger.error('Chargement des Parties récentes échoué',
          component: 'books', error: failure, stackTrace: stackTrace);
      if (mounted) {
        setState(() {
          _recentError = 'Impossible de charger les Parties récentes.';
          _recentLoading = false;
        });
      }
    }
  }

  Future<void> _retryRecent() async {
    await _books.retry();
    if (mounted) {
      await _refreshRecent();
    }
  }

  void _openConversationSettings() {
    if (_activeSessionId == null || _selectedBookId == null) return;
    unawaited(_navigateTo(_Page.conversationSettings));
  }

  void _openBooks() {
    unawaited(_books.initialize());
    unawaited(_navigateTo(_Page.books));
  }

  int _bookEditorInitialTab = 0;

  void _openBook(BookDefinition book, {int initialTab = 0}) {
    unawaited(_ai.initialize());
    setState(() {
      _history.add(_page);
      _selectedBookId = book.id;
      _bookEditorInitialTab = initialTab;
      _bookEditorKey = GlobalKey<BookEditorPageState>();
      _page = _Page.book;
    });
  }

  void _openCurrentBookLore() {
    final bookId = _selectedBookId;
    final book = bookId == null ? null : _books.byId(bookId);
    if (book != null) _openBook(book, initialTab: 1);
  }

  Future<void> _createBookFromHome() async {
    try {
      await _books.initialize();
      final book = await _books.create();
      if (mounted) _openBook(book);
    } catch (error, stackTrace) {
      AppLogger.error('Création du Livre échouée', component: 'books',
          error: error, stackTrace: stackTrace);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
          content: Text('Impossible de créer ce Livre. Réessayez.'),
        ));
      }
    }
  }

  // The shell owns screen history. Dialogs and drawers still use Navigator.
  Future<bool> _canLeaveCurrentPage() async {
    if (_page != _Page.book) return true;
    if (_leavingBook) return false;
    _leavingBook = true;
    try {
      return await (_bookEditorKey.currentState?.prepareToLeave() ??
          Future<bool>.value(true));
    } finally {
      _leavingBook = false;
    }
  }

  Future<void> _navigateTo(_Page next) async {
    if (_page == next || !await _canLeaveCurrentPage() || !mounted) return;
    if (next == _Page.books) unawaited(_books.initialize());
    if (next == _Page.home) unawaited(_refreshRecent());
    setState(() {
      if (next == _Page.home) {
        _history.clear();
      } else {
        _history.add(_page);
      }
      _page = next;
    });
    if (next == _Page.home || next == _Page.updates) unawaited(_updates.checkAutomatically());
  }

  Future<void> _goBack() async {
    if (_history.isEmpty) return;
    // Android usually hides the IME before forwarding Back to Flutter.
    if (MediaQuery.viewInsetsOf(context).bottom > 0) {
      FocusManager.instance.primaryFocus?.unfocus();
      return;
    }
    if (!await _canLeaveCurrentPage() || !mounted || _history.isEmpty) return;
    setState(() => _page = _history.removeLast());
    if (_page == _Page.home || _page == _Page.updates) unawaited(_updates.checkAutomatically());
    if (_page == _Page.chat &&
        _activeSessionId != null && _selectedBookId != null) {
      // The Book may have been edited/reset without restarting this Party.
      final current = await _books.session(_activeSessionId!);
      if (mounted && _page == _Page.chat) {
        _chat.setIllustrationMode(
          current?.illustrationModeOverride ??
              _books.byId(_selectedBookId!)?.illustrationMode ??
              IllustrationMode.disabled,
        );
      }
    }
    if (_page == _Page.home) unawaited(_refreshRecent());
  }

  Future<void> _openBookSession(
      BookDefinition book, BookSession session) async {
    try {
      await _ai.initialize();
      await _taskRouting.initialize();
      if (!mounted) return;
      void Function(AiExchange)? captureIllustrationExchange;
      if (_ownsChat) {
        Future<NarrativeAiEndpoint> endpointForId(
            String id, AiNarrativeTask task) async {
          final binding = await _ai.connectionForProfile(id);
          final current = await _books.session(session.id);
          final settings = _taskRouting.generationFor(task)
              .merged(current?.generationOverrides[task]);
          settings.validate();
          final reasoning = binding.provider is ChatGptResponsesProvider
              ? settings.effectiveEffort(task, binding.configuration.model)
              : null;
          return NarrativeAiEndpoint(
            provider: binding.provider,
            configuration: binding.configuration.withReasoning(reasoning),
            maxOutputTokens: settings.maxOutputTokens,
            toolCallingEnabled: task == AiNarrativeTask.narrator &&
                binding.provider is AiToolCallingChatProvider &&
                (current?.toolCallingEnabled ?? false) &&
                _ai.profiles.any((p) => p.id == id &&
                    p.toolCallingCompatibility ==
                        AiToolCallingCompatibility.supported),
          );
        }

        Future<String> narratorProfileId() async {
          final current = await _books.session(session.id);
          // Party override > Book binding > application default.
          final chosen = current?.aiProfileId ??
              await _books.profileFor(book.id) ??
              _taskRouting.profileFor(AiNarrativeTask.narrator);
          if (chosen == null || chosen.isEmpty) {
            throw const AiProviderException(
              'Choisissez une configuration IA pour le narrateur.',
            );
          }
          return chosen;
        }

        _chat.dispose();
        _liveMemory?.dispose();
        final storage = _books.store;
        Future<void> writes = Future<void>.value();
        _awaitSessionWrites = () => writes;
        final AiUsageStore? usageStore =
            storage is AiUsageStore ? storage as AiUsageStore : null;
        final creditedNarratorExchanges = <int>{};
        void persistExchange(AiExchange exchange, {bool recordUsage = true}) {
          // Freeze the payload before it enters the async SQLite write queue.
          // Image requests have a separate usage ledger and must not be
          // double-counted as narration or as paid image operations.
          final diagnosticJson = exchange.exportJson();
          final usage = recordUsage
              ? AiUsageRecord.fromExchange(session.id, exchange) : null;
          writes = writes.then((_) async {
            if (usage != null && usageStore != null) {
              await usageStore.putUsage(usage);
            }
            final retention =
                await const AiDiagnosticsRetentionPreferences().limit();
            if (retention == 0) return;
            await _books.saveDiagnostic(
              StoredAiDiagnostic(
                id: 'exchange-${exchange.createdAtUtc.microsecondsSinceEpoch}',
                sessionId: session.id,
                createdAtUtc: exchange.createdAtUtc,
                content: diagnosticJson,
              ),
              retention,
            );
          }).catchError((Object failure, StackTrace stackTrace) {
            AppLogger.error('Diagnostic IA non enregistré',
                component: 'diagnostics', error: failure,
                stackTrace: stackTrace);
          });
        }
        void captureExchange(AiExchange exchange) {
          // A tool round is one billed LLM request, not one fee per tool.
          if ((exchange.stage == 'narrator_structured' ||
              exchange.stage == 'narrator_discussion' ||
              (exchange.stage?.startsWith('narrator_tool_round_') ?? false)) &&
              creditedNarratorExchanges.add(
                  exchange.createdAtUtc.microsecondsSinceEpoch)) {
            final key = _credits.active;
            if (key != null) unawaited(_credits.refresh(key.id));
          }
          persistExchange(exchange);
        }
        captureIllustrationExchange = (exchange) =>
            persistExchange(exchange, recordUsage: false);
        _liveMemory = storage is LiveMemoryStore &&
                storage is NarrativeSnapshotStore
            ? LiveMemoryCoordinator(
                sessionId: session.id,
                store: storage as LiveMemoryStore,
                diagnostics: _aiDiagnostics,
                onExchangeCaptured: captureExchange,
                isEnabled: () async =>
                    (await _books.session(session.id))?.memoryEnabled == true,
                resolveConnection: () async {
                  final current = await _books.session(session.id);
                  if (current == null || !current.memoryEnabled) return null;
                  final chosen = current.memoryProfileId ??
                      _taskRouting.profileFor(AiNarrativeTask.memory);
                  if (chosen == '#disabled') return null;
                  final id = chosen == null || chosen == '#narrator'
                      ? await narratorProfileId() : chosen;
                  final endpoint = await endpointForId(
                      id, AiNarrativeTask.memory);
                  return LiveMemoryAiEndpoint(endpoint.provider,
                      endpoint.configuration,
                      maxTokens: endpoint.maxOutputTokens ?? 1024);
                },
              )
            : null;
        if (_liveMemory != null) await _liveMemory!.refresh();
        _chat = NarrativeChatController(
          provider: _ai.provider,
          configuration: () => null,
          narrator: book.narrator,
          // Book settings can change while this Party remains open.
          narratorProvider: () => (_books.byId(book.id) ?? book).narrator,
          structuredStreamingEnabled: true,
          illustrationMode: session.illustrationModeOverride ??
              book.illustrationMode,
          loreProvider: () => _books.byId(book.id)?.lore ?? book.lore,
          diagnostics: _aiDiagnostics,
          memory: _liveMemory,
          initialOptimizedLore: session.optimizedLore,
          initialOptimizedLoreHash: session.optimizedLoreHash,
          resolveConnection: () async =>
              endpointForId(
                  await narratorProfileId(), AiNarrativeTask.narrator),
          onOptimizedLore: (hash, compact) {
            final pending = writes.then((_) =>
                _books.saveOptimizedLore(session.id, hash, compact));
            writes = pending.then((_) {}, onError: (Object error) {
              AppLogger.warning('Lore compact non sauvegardé', component: 'lore');
            });
            return pending;
          },
          onPersistState: (events, List<RawGeneration> generations) {
            final pending = writes.then((_) => _books.saveSessionState(
              session.copyWith(timeline: events), generations,
            ));
            // Keep the next autosave queue usable after a failed transaction,
            // but propagate the actual failure to the active generation.
            writes = pending.then((_) {}, onError: (
                Object failure, StackTrace trace) {
              AppLogger.error('Snapshot narratif non enregistré',
                  component: 'books', error: failure, stackTrace: trace);
            });
            return pending;
          },
          onTimelineChanged: (events) {
            // Serialize writes, so a slower prior write cannot override
            // the latest conversation snapshot.
            writes = writes.then((_) => _books.saveSession(
              session.copyWith(timeline: events),
            )).catchError((Object failure, StackTrace stackTrace) {
              AppLogger.error('Sauvegarde de Partie échouée',
                component: 'books', error: failure, stackTrace: stackTrace);
            });
          },
          onExchangeCaptured: captureExchange,
          onPersistDiscussion: storage is NarratorDiscussionStore
              ? (entry) {
                  final pending = writes.then((_) =>
                      (storage as NarratorDiscussionStore)
                          .putNarratorDiscussion(session.id, entry));
                  writes = pending.then((_) {}, onError: (Object error) {
                    AppLogger.warning('Discussion hors-jeu non sauvegardée',
                        component: 'books');
                  });
                  return pending;
                }
              : null,
        );
        if (storage is NarratorDiscussionStore) {
          final discussion = await (storage as NarratorDiscussionStore)
              .loadNarratorDiscussion(session.id);
          if (!mounted) return;
          _chat.restoreNarratorDiscussion(discussion);
        }
      }
      final rawGenerations = await _books.rawGenerations(session.id);
      if (!mounted) return;
      _chat.restoreTimeline(session.timeline, rawGenerations: rawGenerations);
      _chat.beginConversation();
      _illustrations?.dispose();
      _illustrations = null;
      if (_books.store is IllustrationRecordStore && _ownsChat) {
        final store = _books.store as IllustrationRecordStore;
        final illustrationController = IllustrationController(
          sessionId: session.id,
          ai: _ai,
          preferences: _imagePreferences,
          records: store,
          timeline: () => _chat.timeline,
          lore: () => _books.byId(book.id)?.lore ?? book.lore,
          bookAllowsNsfw: () => (_books.byId(book.id) ?? book).nsfw,
          visualSettings: () => _books.byId(book.id)?.illustrationSettings ??
              book.illustrationSettings,
          memory: () => _liveMemory?.facts ?? const [],
          onAcceptVisualFacts: (facts) async {
            await _liveMemory?.acceptVisualFacts(facts);
          },
          awaitNarrativeWrites: () => _awaitSessionWrites?.call()
              ?? Future<void>.value(),
          files: LocalIllustrationFiles(),
          usage: store is AiUsageStore ? store as AiUsageStore : null,
          diagnostics: _aiDiagnostics,
          onExchangeCaptured: captureIllustrationExchange,
          onOpenUncensoredCharge: () {
            final active = _credits.active;
            if (active != null) unawaited(_credits.refresh(active.id));
          },
        );
        try {
          await illustrationController.initialize();
          _illustrations = illustrationController;
        } catch (_) {
          illustrationController.dispose();
          // The narrative remains usable if image storage is unavailable.
          AppLogger.warning('Chargement des illustrations indisponible',
              component: 'illustrations');
        }
      }
      setState(() {
        _selectedBookId = book.id;
        _activeBookTitle = book.title;
        _activeSessionTitle = session.title;
        _activeSessionId = session.id;
        _history.add(_page);
        _page = _Page.chat;
      });
    } catch (failure, stackTrace) {
      AppLogger.error('Ouverture de Partie échouée', component: 'books',
          error: failure, stackTrace: stackTrace);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Impossible d’ouvrir cette partie.')),
      );
    }
  }

  void _openImageSettings({String? sessionId}) {
    _imageSettingsSessionId = sessionId;
    unawaited(_navigateTo(_Page.imageSettings));
  }

  void _openAiSettings() {
    unawaited(_credits.initialize());
    unawaited(_navigateTo(_Page.ai));
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: _history.isEmpty,
      onPopInvokedWithResult: (didPop, result) {
        if (!didPop) unawaited(_goBack());
      },
      child: AnimatedBuilder(
      animation: _updates,
      builder: (context, _) => Scaffold(
      key: _scaffoldKey,
      appBar: AppBar(
        leading: _history.isNotEmpty
            ? IconButton(
                key: const ValueKey('appBack'),
                tooltip: 'Retour',
                icon: const Icon(Icons.arrow_back_rounded),
                onPressed: () => unawaited(_goBack()),
              )
            : null,
        title: const Text(
          'DOMOLIA',
          style: TextStyle(
            fontWeight: FontWeight.w700,
            letterSpacing: 3,
            color: DomoliaColors.goldLight,
          ),
        ),
        actions: [
          if (_page == _Page.chat && _selectedBookId != null)
            IconButton(
              key: const ValueKey('chatBookLoreAppBar'),
              tooltip: 'Lore du Livre',
              onPressed: _openCurrentBookLore,
              icon: const Icon(Icons.auto_stories_outlined),
            ),
          if (_page == _Page.chat)
            IconButton(
              key: const ValueKey('chatSettingsAppBar'),
              tooltip: 'Paramètres de la conversation',
              onPressed: _openConversationSettings,
              icon: const Icon(Icons.tune_rounded),
            ),
        ],
      ),
      bottomNavigationBar: {_Page.home, _Page.books, _Page.settings}.contains(_page)
          ? NavigationBar(
              key: const ValueKey('mainNavigation'),
              selectedIndex: _page == _Page.home ? 0 : _page == _Page.books ? 1 : 2,
              onDestinationSelected: (index) {
                if (index == 0) unawaited(_navigateTo(_Page.home));
                if (index == 1) _openBooks();
                if (index == 2) unawaited(_navigateTo(_Page.settings));
              },
              destinations: const [
                NavigationDestination(
                  key: ValueKey('navHome'),
                  icon: Icon(Icons.home_outlined), label: 'Accueil',
                ),
                NavigationDestination(
                  key: ValueKey('navBooks'),
                  icon: Icon(Icons.library_books_outlined), label: 'Livres',
                ),
                NavigationDestination(
                  key: ValueKey('navSettings'),
                  icon: Icon(Icons.settings_outlined), label: 'Paramètres',
                ),
              ],
            )
          : null,
      body: Column(children: [
        if (_updates.phase == UpdatePhase.downloading)
          UpdateProgressStrip(controller: _updates),
        Expanded(child: _page == _Page.home ? _buildHome()
          : _page == _Page.books ? BookLibraryPage(
              library: _books, onOpen: _openBook,
              ai: _ai, taskRouting: _taskRouting,
            )
          : _page == _Page.book && _selectedBookId != null &&
                  _books.byId(_selectedBookId!) != null
              ? BookEditorPage(
                  key: _bookEditorKey,
                  book: _books.byId(_selectedBookId!)!,
                  initialTab: _bookEditorInitialTab,
                  imagePreferences: _imagePreferences,
                  library: _books,
                  ai: _ai,
                  taskRouting: _taskRouting,
                  onPlay: _openBookSession,
                )
          : _page == _Page.chat ? GroupChatPage(
              controller: _chat,
              illustrations: _illustrations,
              onOpenImageSettings: () => _openImageSettings(sessionId: _activeSessionId),
              onOpenSettings: _openConversationSettings,
              bookTitle: _activeBookTitle,
              sessionTitle: _activeSessionTitle,
              onLoadDiagnostics: () async {
                final id = _activeSessionId;
                if (id == null) return <StoredAiDiagnostic>[];
                await _awaitSessionWrites?.call();
                return _books.diagnostics(id);
              },
            )
          : _page == _Page.memory && _liveMemory != null
              ? LiveMemoryPage(
                  memory: _liveMemory!,
                  onBack: () => unawaited(_goBack()),
                )
          : _page == _Page.conversationSettings &&
                  _activeSessionId != null && _selectedBookId != null
              ? ConversationSettingsPage(
                  key: ValueKey(_activeSessionId),
                  library: _books,
                  ai: _ai,
                  chat: _chat,
                  taskRouting: _taskRouting,
                  imagePreferences: _imagePreferences,
                  onAwaitSessionWrites: _awaitSessionWrites,
                  onOpenMemory: _liveMemory == null ? null :
                      () => unawaited(_navigateTo(_Page.memory)),
                  bookId: _selectedBookId!,
                  sessionId: _activeSessionId!,
                  bookTitle: _activeBookTitle,
                  sessionTitle: _activeSessionTitle,
                  onLoadAiUsage: () async {
                    final id = _activeSessionId;
                    final store = _books.store;
                    if (id == null || store is! AiUsageStore) {
                      return <AiUsageRecord>[];
                    }
                    await _awaitSessionWrites?.call();
                    return (store as AiUsageStore).loadUsage(id);
                  },
                  onLoadAiDiagnostics: () async {
                    final id = _activeSessionId;
                    if (id == null) return <StoredAiDiagnostic>[];
                    await _awaitSessionWrites?.call();
                    return _books.diagnostics(id);
                  },
                  onPurgeAiDiagnostics: () async {
                    final id = _activeSessionId;
                    if (id == null) return;
                    await _awaitSessionWrites?.call();
                    await _books.clearDiagnostics(id);
                  },
                  onBack: () => unawaited(_goBack()),
                  showBackButton: false,
                )
          : _page == _Page.about ? _buildAbout()
          : _page == _Page.settings ? _buildSettings()
          : _page == _Page.updates ? UpdateSettingsPanel(
              controller: _updates,
              onViewAllVersions: () => _openUrl(_allReleasesUrl),
              onCheckManually: _checkForUpdates,
            )
          : _page == _Page.ai ? OpenUncensoredCreditsPage(
              controller: _credits,
              onBack: () => unawaited(_goBack()),
              showBackButton: false,
              onOpenAiProfiles: () => unawaited(_navigateTo(_Page.aiProviders)),
            )
          : _page == _Page.imageSettings ? ImageSettingsPage(
              ai: _ai,
              preferences: _imagePreferences,
              sessionId: _imageSettingsSessionId,
              showBackButton: false,
              onBack: () => unawaited(_goBack()),
            )
          : _page == _Page.aiProviders ? AiSettingsPanel(
              controller: _ai,
              taskRouting: _taskRouting,
              showBackButton: false,
              onBack: () => unawaited(_goBack()),
            )
          : _page == _Page.diagnostics ? AiDiagnosticsSettingsPage(
              onBack: () => unawaited(_goBack()),
              showBackButton: false,
              onPrune: _books.pruneDiagnostics,
            )
          : _page == _Page.logs ? AppLogsPage()
          : _buildSettings()),
      ]),
    ),
    ));
  }

  Future<void> _resetApp() async {
    if (_resetting) return;
    if (_chat.busy || _credits.busy ||
        _illustrations?.hasInFlight == true ||
        _updates.phase == UpdatePhase.downloading) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
        content: Text('Une opération est en cours. Terminez-la avant '
            'de réinitialiser Domolia.'),
      ));
      return;
    }
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Réinitialiser Domolia ?'),
        content: const Text(
          'Les paramètres de Domolia (IA, narrateur, illustrations, '
          'mises à jour et préférences par Partie) reviendront à leurs '
          'valeurs par défaut. OpenUncensored sera sélectionné '
          'automatiquement.\n\n'
          'Vos Livres, Parties, mémoires, illustrations, diagnostics, '
          'fichiers et toutes vos clés API enregistrées seront conservés. '
          'Aucun crédit ne sera acheté ou consommé.',
        ),
        actions: [
          TextButton(
            key: const ValueKey('resetAppCancel'),
            onPressed: () => Navigator.pop(dialogContext, false),
            child: const Text('Annuler'),
          ),
          FilledButton(
            key: const ValueKey('resetAppConfirm'),
            onPressed: () => Navigator.pop(dialogContext, true),
            child: const Text('Réinitialiser les réglages'),
          ),
        ],
      ),
    ) ?? false;
    if (!confirmed || !mounted) return;
    setState(() => _resetting = true);
    try {
      if (widget.onResetApp != null) {
        await widget.onResetApp!();
      } else {
        // Settings only: never close, erase or migrate the library database.
        // The reset service preserves all books, sessions and API secrets.
        await AppResetService().reset();
      }
      if (mounted && widget.onResetApp == null) {
        // Recreate settings controllers from defaults without changing
        // the persisted books, sessions or illustration files.
        runApp(DomoliaApp(key: UniqueKey()));
      }
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
          content: Text('Réinitialisation des réglages incomplète. '
              'Vos Livres, Parties et clés API sont conservés. '
              'Relancez Domolia avant de réessayer.'),
        ));
      }
    } finally {
      if (mounted) setState(() => _resetting = false);
    }
  }

  // Keep the three everyday settings domains separate. Diagnostic and
  // destructive actions are intentionally absent from the default tab.
  Widget _buildSettings() => DefaultTabController(
    key: const ValueKey('settingsTabs'),
    length: 3,
    initialIndex: _settingsTabIndex,
    child: SafeArea(
      child: Column(children: [
        const Padding(
          padding: EdgeInsets.fromLTRB(20, 16, 20, 8),
          child: Align(
            alignment: Alignment.centerLeft,
            child: Text('Paramètres', style: TextStyle(
              color: DomoliaColors.goldLight, fontSize: 25,
              fontWeight: FontWeight.bold,
            )),
          ),
        ),
        TabBar(
          isScrollable: false,
          onTap: (index) => _settingsTabIndex = index,
          tabs: const [
            Tab(key: ValueKey('settingsTabAi'), text: 'IA'),
            Tab(key: ValueKey('settingsTabApp'), text: 'Application'),
            Tab(key: ValueKey('settingsTabAdvanced'), text: 'Diagnostic'),
          ],
        ),
        Expanded(child: TabBarView(
          physics: const NeverScrollableScrollPhysics(),
          children: [
            ListView(padding: const EdgeInsets.all(20), children: [
              const Text('Connexions et génération', style: TextStyle(
                color: DomoliaColors.goldLight, fontSize: 18)),
              const SizedBox(height: DomoliaSpacing.compact),
              ListTile(
                leading: const Icon(Icons.hub_outlined),
                key: const ValueKey('settingsAiProviders'),
                title: const Text('Profils IA'),
                subtitle: const Text('Connexions et modèles utilisés par les tâches'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => unawaited(_navigateTo(_Page.aiProviders)),
              ),
              const Divider(),
              ListTile(
                leading: const Icon(Icons.brush_outlined),
                key: const ValueKey('settingsImages'),
                title: const Text('Génération d’images'),
                subtitle: const Text('Modèle et préférences visuelles'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => _openImageSettings(),
              ),
              const Divider(),
              ListTile(
                leading: const Icon(Icons.account_balance_wallet_outlined),
                title: const Text('Crédits IA'),
                subtitle: const Text('Solde et clés OpenUncensored'),
                trailing: const Icon(Icons.chevron_right),
                onTap: _openAiSettings,
              ),
            ]),
            ListView(padding: const EdgeInsets.all(20), children: [
              const Text('Application', style: TextStyle(
                color: DomoliaColors.goldLight, fontSize: 18)),
              const SizedBox(height: DomoliaSpacing.compact),
              ListTile(
                leading: const Icon(Icons.system_update_alt_rounded),
                title: const Text('Mises à jour'),
                subtitle: const Text('Version et canal de distribution'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => unawaited(_navigateTo(_Page.updates)),
              ),
              const Divider(),
              ListTile(
                leading: const Icon(Icons.info_outline_rounded),
                title: const Text('À propos'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => unawaited(_navigateTo(_Page.about)),
              ),
            ]),
            ListView(padding: const EdgeInsets.all(20), children: [
              const Text('Journal et maintenance', style: TextStyle(
                color: DomoliaColors.goldLight, fontSize: 18)),
              const Text(
                'Ces outils sont destinés au dépannage ; ils ne sont pas '
                'nécessaires pour jouer.',
                style: TextStyle(color: DomoliaColors.muted),
              ),
              const SizedBox(height: DomoliaSpacing.compact),
              ListTile(
                leading: const Icon(Icons.article_outlined),
                key: const ValueKey('settingsLogs'),
                title: const Text('Journal de l’application'),
                subtitle: const Text('Événements et appels IA, sans contenu privé'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => unawaited(_navigateTo(_Page.logs)),
              ),
              const Divider(),
              ListTile(
                leading: const Icon(Icons.bug_report_outlined),
                title: const Text('Traces IA'),
                subtitle: const Text('Conservation des requêtes par Partie'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => unawaited(_navigateTo(_Page.diagnostics)),
              ),
              const Divider(),
              ListTile(
                key: const ValueKey('settingsFactoryReset'),
                leading: const Icon(Icons.restart_alt_rounded,
                    color: Colors.redAccent),
                title: const Text('Réinitialiser les réglages'),
                subtitle: const Text('Sans supprimer les Livres ni les clés'),
                trailing: _resetting
                    ? const SizedBox(width: 20, height: 20,
                        child: CircularProgressIndicator(strokeWidth: 2))
                    : const Icon(Icons.chevron_right),
                onTap: _resetting ? null : () => unawaited(_resetApp()),
              ),
            ]),
          ],
        )),
      ]),
    ),
  );

  Widget _buildHome() {
    return SafeArea(
      child: SingleChildScrollView(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 600),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(20, 20, 20, 44),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(children: [
                    Image.asset('assets/images/domolia_emblem.png',
                      width: 64, height: 64, semanticLabel: 'Emblème Domolia'),
                    const SizedBox(width: 16),
                    const Expanded(child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Bienvenue dans Domolia', style: TextStyle(
                          color: DomoliaColors.goldLight,
                          fontSize: 23, fontWeight: FontWeight.bold)),
                        SizedBox(height: 4),
                        Text('Votre prochaine aventure commence ici.',
                          style: TextStyle(color: DomoliaColors.cream)),
                      ],
                    )),
                  ]),
                  const SizedBox(height: DomoliaSpacing.section),
                  const Text('Mes Livres', style: TextStyle(
                    color: DomoliaColors.goldLight, fontSize: 21,
                    fontWeight: FontWeight.bold)),
                  const SizedBox(height: DomoliaSpacing.compact),
                  const Text('Explorez vos univers ou créez une nouvelle histoire.',
                    style: TextStyle(color: DomoliaColors.muted)),
                  const SizedBox(height: DomoliaSpacing.field),
                  FilledButton.icon(
                    key: const ValueKey('homeBooks'),
                    onPressed: _openBooks,
                    icon: const Icon(Icons.library_books_outlined),
                    label: const Text('Ouvrir ma bibliothèque'),
                  ),
                  const SizedBox(height: DomoliaSpacing.compact),
                  OutlinedButton.icon(
                    key: const ValueKey('homeCreateBook'),
                    onPressed: _recentLoading || _recentError != null
                        ? null : _createBookFromHome,
                    icon: const Icon(Icons.add_rounded),
                    label: const Text('Créer un Livre'),
                  ),
                  const SizedBox(height: DomoliaSpacing.section),
                  const _GoldSeparator(),
                  const SizedBox(height: DomoliaSpacing.section),
                  const Text('Mes Parties', style: TextStyle(
                    color: DomoliaColors.goldLight, fontSize: 21,
                    fontWeight: FontWeight.bold)),
                  const SizedBox(height: DomoliaSpacing.compact),
                  if (_recentLoading)
                    const _DomoliaPanel(
                      child: Row(children: [
                        Icon(Icons.hourglass_empty_rounded,
                          color: DomoliaColors.gold),
                        SizedBox(width: DomoliaSpacing.field),
                        Expanded(child: Text('Chargement de vos Parties...',
                          style: TextStyle(color: DomoliaColors.cream))),
                      ]),
                    )
                  else if (_recentError != null)
                    _DomoliaPanel(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text('Bibliothèque indisponible',
                            style: TextStyle(color: DomoliaColors.goldLight,
                                fontWeight: FontWeight.bold)),
                          const SizedBox(height: DomoliaSpacing.compact),
                          Text(_recentError!),
                          const SizedBox(height: DomoliaSpacing.field),
                          OutlinedButton.icon(
                            key: const ValueKey('homeRetryLibrary'),
                            onPressed: () => unawaited(_retryRecent()),
                            icon: const Icon(Icons.refresh_rounded),
                            label: const Text('Réessayer'),
                          ),
                        ],
                      ),
                    )
                  else if (_recentSessions.isEmpty)
                    const _DomoliaPanel(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Icon(Icons.auto_stories_outlined,
                            color: DomoliaColors.goldDark, size: 30),
                          SizedBox(height: DomoliaSpacing.compact),
                          Text('Aucune aventure commencée',
                            style: TextStyle(color: DomoliaColors.goldLight,
                              fontWeight: FontWeight.bold)),
                          SizedBox(height: 6),
                          Text('Ouvrez un Livre pour commencer une Partie. '
                            'Vous pourrez ensuite la retrouver ici.',
                            style: TextStyle(color: DomoliaColors.cream)),
                        ],
                      ),
                    ),
                  if (!_recentLoading && _recentError == null)
                    for (final session in _recentSessions)
                      Card(
                      color: DomoliaColors.surface,
                      child: ListTile(
                        key: ValueKey('recentSession-${session.id}'),
                        leading: const Icon(Icons.auto_stories_outlined,
                          color: DomoliaColors.gold),
                        title: Text(session.title, maxLines: 2,
                          overflow: TextOverflow.ellipsis),
                        subtitle: Text(
                          _books.byId(session.bookId)?.title ?? 'Livre indisponible',
                          maxLines: 1, overflow: TextOverflow.ellipsis),
                        trailing: const Icon(Icons.chevron_right),
                        onTap: () {
                          final book = _books.byId(session.bookId);
                          if (book != null) {
                            unawaited(_openBookSession(book, session));
                          } else {
                            ScaffoldMessenger.of(context).showSnackBar(
                              const SnackBar(content:
                                Text('Ce Livre n’est plus disponible.')));
                          }
                        },
                      ),
                    ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildAbout() {
    return SafeArea(
      child: SingleChildScrollView(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 560),
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const SizedBox(height: 24),
                  const Icon(
                    Icons.auto_stories_rounded,
                    color: DomoliaColors.gold,
                    size: 54,
                  ),
                  const SizedBox(height: 24),
                  const Text(
                    'À propos de Domolia',
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      color: DomoliaColors.goldLight,
                      fontSize: 26,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 24),
                  const _DomoliaPanel(
                    child: Text(
                      'Domolia est une application de jeu de rôle narratif '
                      'assisté par IA. Créez des Livres, définissez vos univers '
                      'et vivez des Parties qui évoluent avec vos choix.',
                      style: TextStyle(
                        color: DomoliaColors.cream,
                        height: 1.6,
                      ),
                    ),
                  ),
                  const SizedBox(height: 24),
                  OutlinedButton.icon(
                    onPressed: () => _openUrl(_allReleasesUrl),
                    icon: const Icon(Icons.open_in_new_rounded),
                    label: const Text('Voir le projet sur GitHub'),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _DomoliaPanel extends StatelessWidget {
  const _DomoliaPanel({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: BoxDecoration(
        color: DomoliaColors.surface,
        border: Border.all(color: DomoliaColors.border),
        borderRadius: BorderRadius.circular(18),
      ),
      padding: const EdgeInsets.all(22),
      child: child,
    );
  }
}

class _GoldSeparator extends StatelessWidget {
  const _GoldSeparator();

  @override
  Widget build(BuildContext context) {
    return const Row(
      children: [
        Expanded(child: Divider(color: DomoliaColors.goldDark)),
        Padding(
          padding: EdgeInsets.symmetric(horizontal: 14),
          child: Icon(
            Icons.auto_awesome_rounded,
            color: DomoliaColors.gold,
            size: 18,
          ),
        ),
        Expanded(child: Divider(color: DomoliaColors.goldDark)),
      ],
    );
  }
}
