// ignore_for_file: prefer_interpolation_to_compose_strings, curly_braces_in_flow_control_structures
import 'dart:convert';
import 'dart:math';

import 'package:crypto/crypto.dart';
import 'package:flutter/foundation.dart';

import '../ai/ai_controller.dart';
import '../ai/ai_diagnostics.dart';
import '../ai/ai_provider.dart';
import '../ai/ai_usage.dart';
import '../books/book_lore.dart';
import '../books/book_definition.dart';
import '../chat/chat_protocol.dart';
import '../memory/live_memory.dart';
import 'illustration_records.dart';
import 'image_preferences.dart';
import 'image_providers.dart';
import 'visual_pipeline.dart';

typedef ImageProviderFactory = ImageGenerationProvider Function(String id);

/// The phase is set before each awaited operation so the chat has immediate
/// feedback, even when validation fails before a persisted job exists.
enum IllustrationActivity { preparing, directing, generating, saving }

/// One session, one timeline. No image request is started by its constructor,
/// initialization, narration, or an incoming [IMAGE] marker.
class IllustrationController extends ChangeNotifier {
  IllustrationController({
    required this.sessionId,
    required this.ai,
    required this.preferences,
    required this.records,
    required this.timeline,
    required this.lore,
    this.visualSettings,
    this.bookAllowsNsfw,
    required this.memory,
    required this.awaitNarrativeWrites,
    required this.files,
    this.usage,
    this.diagnostics,
    this.onExchangeCaptured,
    this.providerFactory,
    this.onOpenUncensoredCharge,
    this.onAcceptVisualFacts,
  });

  final String sessionId;
  final AiConnectionController ai;
  final ImagePreferences preferences;
  final IllustrationRecordStore records;
  final List<ChatTimelineEvent> Function() timeline;
  final BookLore Function() lore;
  final BookIllustrationSettings Function()? visualSettings;
  final bool Function()? bookAllowsNsfw;
  final Iterable<LiveMemoryFact> Function() memory;
  final Future<void> Function() awaitNarrativeWrites;
  final LocalIllustrationFiles files;
  final AiUsageStore? usage;
  /// Scoped text diagnostics: image direction must not replace narrator traces.
  final AiExchangeRecorder? diagnostics;
  final void Function(AiExchange)? onExchangeCaptured;
  final AiExchangeRecorder _imageHttpDiagnostics = AiExchangeRecorder();
  final ImageProviderFactory? providerFactory;
  final VoidCallback? onOpenUncensoredCharge;
  /// Persists only the appearances explicitly approved by the player.
  final Future<void> Function(List<LiveMemoryFact>)? onAcceptVisualFacts;

  final Map<int, StoredIllustration> _latest = {};
  final Set<int> _inFlight = {};
  final Map<int, IllustrationActivity> _activities = {};
  bool _closed = false;
  bool initialized = false;
  String? error;
  int? errorIntentId;

  /// The most recently started in-flight illustration, shown above the composer.
  String? get activityLabel {
    if (_activities.isEmpty) return null;
    switch (_activities.values.last) {
      case IllustrationActivity.preparing:
        return 'Illustrateur analyse la scène…';
      case IllustrationActivity.directing:
        return 'Illustrateur prépare la mise en scène…';
      case IllustrationActivity.generating:
        return 'Illustrateur dessine…';
      case IllustrationActivity.saving:
        return 'Illustrateur finalise l’image…';
    }
  }

  void dismissError() {
    if (error == null) return;
    error = null;
    errorIntentId = null;
    _notify();
  }

  StoredIllustration? forIntent(int id) {
    final record = _latest[id];
    if (record == null) return null;
    final events = timeline();
    final intent = events.whereType<ChatIllustrationIntent>()
        .where((e) => e.id == id).toList();
    if (intent.length != 1) return null;
    try {
      final source = const VisualSceneSelector().select(
          intent: intent.single, timeline: events, lore: const BookLore());
      return record.sourceHash == source.sourceHash ? record : null;
    } catch (_) {
      return null;
    }
  }
  bool isBusy(int id) => _inFlight.contains(id);
  bool get hasInFlight => _inFlight.isNotEmpty;

  void _notify() {
    if (!_closed) notifyListeners();
  }

  Future<void> initialize() async {
    final old = await records.listIllustrations(sessionId);
    final current = timeline().whereType<ChatIllustrationIntent>()
        .map((e) => e.id).toSet();
    for (final entry in old) {
      if (!current.contains(entry.intentId)) continue;
      // Unfinished jobs might have been billed before a process exit.
      _latest[entry.intentId] = entry.state == IllustrationJobState.preparing ||
              entry.state == IllustrationJobState.generating
          ? entry.copyWith(state: IllustrationJobState.failed,
              error: 'Opération interrompue ; vérifier vos crédits avant de réessayer.')
          : entry;
    }
    await files.pruneOrphans(await records.retainedIllustrationFiles());
    initialized = true;
    _notify();
  }

  int? get lastUnillustratedIntent {
    for (final event in timeline().reversed) {
      if (event is ChatIllustrationIntent &&
          event.state != IllustrationIntentState.cancelled &&
          event.state != IllustrationIntentState.ignored &&
          forIntent(event.id)?.state != IllustrationJobState.available) {
        return event.id;
      }
    }
    return null;
  }

  int? get lastAiMessageWithoutIntent {
    final events = timeline();
    for (var index = events.length - 1; index >= 0; index--) {
      final event = events[index];
      if (event is ChatEntry && event.speaker != ChatSpeaker.player &&
          event.text.trim().isNotEmpty &&
          (index + 1 == events.length ||
           events[index + 1] is! ChatIllustrationIntent)) return event.id;
    }
    return null;
  }

  ImageGenerationProvider _provider(String id, int playerEventId) =>
      providerFactory?.call(id) ?? (id == 'openai'
          ? OpenAiImageGenerationProvider(
              diagnostics: _imageHttpDiagnostics,
              onExchangeCaptured: onExchangeCaptured,
              playerEventId: playerEventId,
            )
          : OpenUncensoredImageGenerationProvider(
              diagnostics: _imageHttpDiagnostics,
              onExchangeCaptured: onExchangeCaptured,
              playerEventId: playerEventId,
            ));

  Future<VisualDirection> _directScene(
      VisualScene scene, AiConnectionBinding endpoint, {
      required String style, required String negativePrompt,
      }) async {
    final exchanges = <AiExchange>[];
    Object? failure;
    try {
      Future<VisualDirection> action() => const VisualDirector().direct(
        scene: scene, provider: endpoint.provider,
        connection: endpoint.configuration,
        style: style, negativePrompt: negativePrompt,
        nsfw: bookAllowsNsfw?.call() ?? false,
      );
      if (diagnostics == null) return await action();
      return await diagnostics!.captureDuring(action, exchanges.add);
    } catch (error) {
      failure = error;
      rethrow;
    } finally {
      for (final exchange in exchanges) {
        exchange
          ..stage = 'image_direction'
          ..playerEventId = scene.playerEventId;
        exchange.complete(error: failure?.toString());
        try {
          onExchangeCaptured?.call(exchange);
        } catch (_) {
          // Diagnostics never block or repeat an AI request.
        }
      }
    }
  }

  String _combinedNegativePrompt(
      VisualDirection direction, String bookNegativePrompt) {
    // The director often repeats the Book's exclusions. Preserve order and
    // distinct instructions without inflating the payload or positive prompt.
    final seen = <String>{};
    final parts = <String>[];
    for (final value in [direction.negativePrompt, bookNegativePrompt]) {
      for (final item in value.split(',')) {
        final part = item.trim();
        if (part.isEmpty || !seen.add(part.toLowerCase())) continue;
        parts.add(part);
      }
    }
    final combined = parts.join(', ');
    if (combined.length > 1500) {
      throw const FormatException('Exclusions visuelles trop longues.');
    }
    return combined;
  }

  List<Map<String, String>> _appearanceProposals(
      VisualDirection direction) => [
        for (final appearance in direction.appearances)
          {
            'id': appearance.id,
            'identity': appearance.identity,
            'current': appearance.current,
          },
      ];

  String _providerId(AiProfile profile) {
    if (profile.kind != AiProviderKind.customAi ||
        profile.apiKey.trim().isEmpty) {
      throw const ImageGenerationFailure(ImageFailureKind.authentication,
          'La génération d’image requiert une clé API personnelle, '
          'pas un jeton de connexion ChatGPT.');
    }
    final base = Uri.tryParse(profile.baseUrl);
    if (base == null || base.scheme != 'https') {
      throw const ImageGenerationFailure(ImageFailureKind.unsupported,
          'URL du fournisseur graphique non sécurisée.');
    }
    if (base.host == 'api.openai.com') return 'openai';
    if (base.host == 'api.openuncensored.com' ||
        base.host == 'openuncensored.com') return 'openuncensored';
    throw const ImageGenerationFailure(ImageFailureKind.unsupported,
        'Utilisez un profil API OpenAI ou OpenUncensored.');
  }

  /// Prepares a persistent image prompt without calling the image provider.
  /// Newly narrated [IMAGE] intents can be prepared automatically.
  Future<void> prepare(int intentId, {bool regenerate = false}) async {
    if (_closed || !_inFlight.add(intentId)) return;
    final previous = forIntent(intentId);
    if (previous?.state == IllustrationJobState.available ||
        (!regenerate && previous != null &&
         (previous.state == IllustrationJobState.ready ||
          previous.state == IllustrationJobState.approved))) {
      _inFlight.remove(intentId);
      return;
    }
    error = null;
    errorIntentId = null;
    _activities[intentId] = IllustrationActivity.preparing;
    _notify();
    final start = DateTime.now();
    var directorInvoked = false;
    var directorRecorded = false;
    try {
      await awaitNarrativeWrites();
      final all = timeline();
      final intents = all.whereType<ChatIllustrationIntent>()
          .where((event) => event.id == intentId).toList();
      if (intents.length != 1 ||
          intents.single.state == IllustrationIntentState.cancelled ||
          intents.single.state == IllustrationIntentState.ignored) {
        throw StateError('Emplacement d’image introuvable.');
      }
      final scene = const VisualSceneSelector().select(
          intent: intents.single, timeline: all,
          lore: lore(), memory: memory());
      final options = (await preferences.forSession(sessionId))
          .resolveProfiles(ai.profiles, nsfw: bookAllowsNsfw?.call() ?? false);
      if (options.directorProfileId.isEmpty) {
        throw StateError('Choisissez un metteur en scène IA dans les réglages.');
      }
      final art = visualSettings?.call() ?? const BookIllustrationSettings();
      final endpoint = await ai.connectionForProfile(options.directorProfileId);
      _activities[intentId] = IllustrationActivity.directing;
      _notify();
      directorInvoked = true;
      final direction = await _directScene(scene, endpoint,
          style: art.style, negativePrompt: art.negativePrompt);
      await _directionUsage(start: start, failed: false);
      directorRecorded = true;
      final prompt = validatedImagePrompt(scene, direction,
          style: art.style, negativePrompt: art.negativePrompt);
      final record = StoredIllustration(
        requestId: 'draft-' +
            DateTime.now().microsecondsSinceEpoch.toString() + '-' +
            Random.secure().nextInt(0x7fffffff).toString(),
        sessionId: sessionId, intentId: intentId,
        sourceHash: scene.sourceHash, state: IllustrationJobState.ready,
        provider: 'director', model: options.directorProfileId,
        createdAtUtc: DateTime.now().toUtc(),
        prompt: prompt, visualStyle: art.style,
        negativePrompt: _combinedNegativePrompt(
            direction, art.negativePrompt),
        appearanceProposals: _appearanceProposals(direction),
      );
      if (!await records.saveIllustrationIfCurrent(record)) {
        throw StateError('La scène a changé pendant la préparation.');
      }
      _latest[intentId] = record;
      _notify();
    } catch (failure) {
      if (directorInvoked && !directorRecorded) {
        await _directionUsage(start: start, failed: true);
      }
      error = failure is AiProviderException
          ? 'Metteur en scène IA : ${failure.userMessage}'
          : failure is StateError ? failure.message
          : failure is FormatException
          ? 'Description du metteur en scène invalide. '
              'Réessayez ou choisissez un autre modèle de texte.'
          : 'Préparation du prompt interrompue. '
              'Réessayez et vérifiez le profil du metteur en scène IA.';
      errorIntentId = intentId;
      _notify();
    } finally {
      _inFlight.remove(intentId);
      _activities.remove(intentId);
      _notify();
    }
  }

  /// An edit invalidates earlier approval and never starts an image request.
  Future<void> editPrompt(int intentId, String text) async {
    final record = forIntent(intentId);
    if (record == null ||
        !{IllustrationJobState.ready, IllustrationJobState.approved}
            .contains(record.state)) {
      throw StateError('Aucune description modifiable pour cette scène.');
    }
    final value = normalizeImageKeywords(text);
    if (value.length < 20 || value.length > 6000) {
      throw const FormatException('Le prompt doit contenir de 20 à 6000 caractères.');
    }
    final edited = record.copyWith(
        prompt: value, state: IllustrationJobState.ready,
        clearAppearanceProposals: true);
    if (!await records.saveIllustrationIfCurrent(edited)) {
      throw StateError('La scène a été modifiée ou supprimée.');
    }
    _latest[intentId] = edited;
    _notify();
  }

  /// Confirms the prompt and stores visual traits in Party Live Memory.
  /// Existing manual corrections are preserved by the memory coordinator.
  Future<void> approvePrompt(int intentId) async {
    final record = forIntent(intentId);
    if (record == null || record.state != IllustrationJobState.ready) {
      throw StateError('Aucun prompt en attente de validation.');
    }
    final scene = const VisualSceneSelector().select(
      intent: timeline().whereType<ChatIllustrationIntent>()
          .singleWhere((event) => event.id == intentId),
      timeline: timeline(), lore: lore(), memory: memory(),
    );
    final approved = record.copyWith(state: IllustrationJobState.approved);
    if (!await records.saveIllustrationIfCurrent(approved)) {
      throw StateError('La scène a été modifiée ou supprimée.');
    }
    _latest[intentId] = approved;
    _notify();
    await _rememberAppearances(scene, record);
  }

  Future<void> _rememberAppearances(
      VisualScene scene, StoredIllustration record) async {
    final proposals = <LiveMemoryFact>[];
    final allowed = {
      ...scene.partyCharacters.keys,
      ...scene.characters.map((c) => c.id),
    };
    void addAppearance(String actorId, String name,
        String identity, String current) {
      if (!allowed.contains(actorId)) return;
      for (final (field, value, kind) in [
        ('visual_identity', identity, 'stable'),
        ('visual_current', current, 'state'),
      ]) {
        if (value.trim().isEmpty || value.length > 800) continue;
        final known = scene.visualIdentities[actorId] ?? const <String>[];
        final normalized = normalizeImageKeywords(value);
        final knownGroups = normalizeImageKeywords(known.join('; '))
            .toLowerCase().split('; ').toSet();
        final additions = field == 'visual_identity'
            ? normalized.split('; ').where((group) =>
                !knownGroups.contains(group.toLowerCase())).join('; ')
            : normalized;
        if (additions.isEmpty) continue;
        final suffix = field == 'visual_current' ? 'current'
            : known.isEmpty ? 'identity'
            : 'identity:' + sha256.convert(utf8.encode(additions.toLowerCase()))
                .toString().substring(0, 12);
        proposals.add(LiveMemoryFact(
          id: 'visual:' + actorId + ':' + suffix,
          category: 'character', entityId: actorId, label: name,
          field: field, text: additions, kind: kind,
          certainty: 'confirmed', visibility: 'player', importance: 4,
          sourceTurnId: scene.playerEventId, sourceSide: 'manual',
          sourceQuote: 'Apparence validée dans un encart image',
        ));
      }
    }

    // Only the player's approval makes the director's visual proposals
    // canonical for this Party. Edits discard proposals rather than silently
    // confirming stale identity or clothing details.
    for (final appearance in record.appearanceProposals) {
      final actorId = appearance['id'] ?? '';
      final name = scene.partyCharacters[actorId] ??
          scene.characters.where((c) => c.id == actorId)
              .map((c) => c.name).firstOrNull;
      if (name == null) continue;
      addAppearance(actorId, name,
          appearance['identity'] ?? '', appearance['current'] ?? '');
    }

    // Human-readable image prompts must not expose internal character IDs.
    // Resolve names back to IDs only if the name identifies exactly one actor.
    final appearances = RegExp(
      r'^Apparence de ([^:\n]+) : (.+?) ; (.+?)\.$',
      multiLine: true,
    );
    for (final match in appearances.allMatches(record.prompt)) {
      final name = match.group(1)!.trim();
      final ids = <String>{
        for (final entry in scene.partyCharacters.entries)
          if (entry.value == name) entry.key,
        for (final character in scene.characters)
          if (character.name == name) character.id,
      };
      if (ids.length != 1) continue;
      addAppearance(ids.single, name, match.group(2)!, match.group(3)!);
    }

    // Older already-prepared prompts remain approvable after an update.
    final legacyAppearances = RegExp(
      r'^Personnage ([^ ]+) \(([^)]+)\) — identité : (.+) ; apparence actuelle : (.+)\.$',
      multiLine: true,
    );
    for (final match in legacyAppearances.allMatches(record.prompt)) {
      addAppearance(match.group(1)!, match.group(2)!,
          match.group(3)!, match.group(4)!);
    }
    if (proposals.isNotEmpty) await onAcceptVisualFacts?.call(proposals);
  }

  Future<void> generate(int intentId, {bool useDraft = false}) async {
    if (_closed || !_inFlight.add(intentId)) return;
    error = null;
    errorIntentId = null;
    _activities[intentId] = IllustrationActivity.preparing;
    _notify();
    StoredIllustration? current;
    final savedFiles = <String>[];
    var providerInvoked = false;
    var directorInvoked = false;
    var directorRecorded = false;
    final start = DateTime.now();
    try {
      await awaitNarrativeWrites();
      final intents = timeline().whereType<ChatIllustrationIntent>()
          .where((e) => e.id == intentId).toList();
      if (intents.length != 1 ||
          intents.first.state == IllustrationIntentState.ignored ||
          intents.first.state == IllustrationIntentState.cancelled) {
        throw StateError('Cette intention n’existe plus.');
      }
      final scene = const VisualSceneSelector().select(
        intent: intents.first, timeline: timeline(),
        lore: lore(), memory: memory(),
      );
      final prepared = forIntent(intentId);
      if (prepared?.state == IllustrationJobState.ready && !useDraft) {
        throw StateError('Validez la description avant de générer l’image.');
      }
      final preparedPrompt = prepared?.state == IllustrationJobState.approved ||
              (useDraft && prepared?.state == IllustrationJobState.ready)
          ? normalizeImageKeywords(prepared!.prompt) : null;
      final options = (await preferences.forSession(sessionId))
          .resolveProfiles(ai.profiles, nsfw: bookAllowsNsfw?.call() ?? false);
      options.validate();
      final art = visualSettings?.call() ?? const BookIllustrationSettings();
      art.validate();
      final profiles = ai.profiles.where((e) => e.id == options.profileId);
      if (profiles.isEmpty) {
        throw StateError(
            'Génération d’image non configurée : choisissez un profil '
            'graphique et un modèle dans les réglages IA.');
      }
      final profile = profiles.first;
      final providerId = _providerId(profile);
      final directorId = options.directorProfileId;
      if (directorId.isEmpty && preparedPrompt == null) {
        throw StateError(
            'Génération d’image non configurée : choisissez un metteur '
            'en scène IA dans les réglages graphiques.');
      }
      final directorConnection = preparedPrompt == null
          ? await ai.connectionForProfile(directorId) : null;
      final imageProvider = _provider(providerId, scene.playerEventId);
      // Price estimates are deliberately null until an actual, reliable
      // maximum cost is provided by the selected backend.
      if (art.maximumCostUsd != null) {
        throw StateError('Plafond strict impossible : coût maximal inconnu. '
            'Désactivez le plafond ou choisissez un modèle à prix garanti.');
      }
      final models = await imageProvider.listModels(profile.apiKey);
      final capability = selectImageModel(models, options.model,
          nsfw: providerId == 'openuncensored' && (bookAllowsNsfw?.call() ?? false));
      final effectiveQuality = providerId == 'openuncensored'
          ? null : art.quality;
      if (!capability.sizes.contains(art.size) ||
          art.count > capability.maximumImages ||
          (effectiveQuality != null &&
              !capability.qualities.contains(effectiveQuality))) {
        throw const ImageGenerationFailure(ImageFailureKind.unsupported,
            'Format, qualité ou quantité incompatible avec le modèle '
            'graphique. Modifiez les paramètres Images du Livre.');
      }
      final unique = 'request-' +
          DateTime.now().microsecondsSinceEpoch.toString() + '-' +
          Random.secure().nextInt(0x7fffffff).toString();
      current = StoredIllustration(
        requestId: unique, sessionId: sessionId, intentId: intentId,
        sourceHash: scene.sourceHash, state: IllustrationJobState.preparing,
        provider: providerId, model: capability.id,
        createdAtUtc: DateTime.now().toUtc(),
        prompt: preparedPrompt ?? '', visualStyle: art.style,
        negativePrompt: preparedPrompt != null
            ? prepared!.negativePrompt : '',
        appearanceProposals: preparedPrompt != null
            ? prepared!.appearanceProposals : const [],
      );
      if (!await records.saveIllustrationIfCurrent(current)) {
        throw StateError('Cette scène a été modifiée ou supprimée.');
      }
      _latest[intentId] = current;
      _activities[intentId] = IllustrationActivity.directing;
      _notify();

      late final String prompt;
      VisualDirection? direction;
      if (preparedPrompt != null) {
        prompt = preparedPrompt;
      } else {
        directorInvoked = true;
        direction = await _directScene(scene, directorConnection!,
            style: art.style, negativePrompt: art.negativePrompt);
        await _directionUsage(start: start, failed: false);
        directorRecorded = true;
        prompt = validatedImagePrompt(scene, direction,
            style: art.style, negativePrompt: art.negativePrompt);
      }
      current = current.copyWith(
          state: IllustrationJobState.generating, prompt: prompt,
          negativePrompt: direction == null
              ? prepared!.negativePrompt
              : _combinedNegativePrompt(direction, art.negativePrompt),
          appearanceProposals: direction == null
              ? prepared!.appearanceProposals
              : _appearanceProposals(direction));
      if (!await records.saveIllustrationIfCurrent(current)) {
        throw StateError('Scène invalidée avant la génération.');
      }
      _latest[intentId] = current;
      _activities[intentId] = IllustrationActivity.generating;
      _notify();

      providerInvoked = true;
      final result = await imageProvider.generate(
        ImageGenerationRequest(
          model: capability.id, prompt: prompt,
          negativePrompt: current.negativePrompt, size: art.size,
          quality: effectiveQuality, count: art.count,
        ),
        apiKey: profile.apiKey,
      );
      _activities[intentId] = IllustrationActivity.saving;
      _notify();
      for (var index = 0; index < result.images.length; index++) {
        final image = result.images[index];
        savedFiles.add(await files.save(unique + '-' + index.toString(),
            image.bytes, image.mimeType));
      }
      final completed = current.copyWith(
        state: IllustrationJobState.available,
        fileNames: List.unmodifiable(savedFiles),
        mimeType: result.images.first.mimeType,
        costUsd: result.costUsd,
      );
      if (!await records.saveIllustrationIfCurrent(completed)) {
        // In-flight HTTP results cannot attach to a rewritten history.
        for (final file in savedFiles) { await files.delete(file); }
        savedFiles.clear();
        _latest.remove(intentId);
        throw StateError('La scène a changé pendant la génération.');
      }
      current = completed;
      _latest[intentId] = completed;
      if (prepared?.state != IllustrationJobState.approved) {
        try {
          await _rememberAppearances(scene, completed);
        } catch (_) {
          error = 'Image disponible. Apparences non enregistrées dans la mémoire.';
          errorIntentId = intentId;
        }
      }
      if (providerId == 'openuncensored') onOpenUncensoredCharge?.call();
      await _usage(completed, failed: false, start: start);
    } catch (failure) {
      if (directorInvoked && !directorRecorded) {
        await _directionUsage(start: start, failed: true);
      }
      final message = failure is ImageGenerationFailure
          ? failure.message
          : failure is AiProviderException
          ? 'Metteur en scène IA : ${failure.userMessage}'
          : failure is FormatException
          ? 'Réponse du metteur en scène invalide. '
              'Réessayez ou choisissez un autre modèle de texte.'
          : failure is StateError ? failure.message
          : 'Erreur de génération. Vérifiez le fournisseur et les crédits.';
      error = message;
      errorIntentId = intentId;
      _notify();
      for (final file in savedFiles) { await files.delete(file); }
      if (current != null) {
        final failed = current.copyWith(
          state: IllustrationJobState.failed, error: message);
        if (await records.saveIllustrationIfCurrent(failed)) {
          _latest[intentId] = failed;
        } else {
          _latest.remove(intentId);
        }
        // A timeout does not prove that the image API was not billed.
        if (providerInvoked) await _usage(failed, failed: true, start: start);
      }
    } finally {
      _activities.remove(intentId);
      _inFlight.remove(intentId);
      _notify();
    }
  }

  Future<void> _directionUsage({
    required DateTime start, required bool failed,
  }) async {
    try {
      await usage?.putUsage(AiUsageRecord(
        id: 'direction-' + sessionId + '-' +
            start.microsecondsSinceEpoch.toString(),
        sessionId: sessionId, stage: 'image_direction',
      …15974 tokens truncated…rkers, stage directions, dialogue and scene changes', () {
    final events = parse(
      '[NARRATION]\nLa pluie tombe.\n'
      '[PERSONNAGE:Tomas|méfiant]\n« Bonsoir. »\n'
      '[SCENE]\n[NARRATION]\nLa rue est vide.',
    );
    expect(events, hasLength(4));
    final stage = events[0] as ChatLine;
    expect(stage.speaker, ChatSpeaker.narrator);
    expect(stage.text, 'La pluie tombe.');
    final dialogue = events[1] as ChatLine;
    expect(dialogue.speaker, ChatSpeaker.character);
    expect(dialogue.name, 'Tomas');
    expect(dialogue.status, 'méfiant');
    expect(dialogue.text, '« Bonsoir. »');
    expect(events[2], isA<ChatSceneChangeOutput>());
    expect((events[3] as ChatLine).text, 'La rue est vide.');
  });

  test('new script headers stay hidden while streaming and retain the voice', () {
    final decoder = TheatricalScriptDecoder();
    decoder.add('@L');
    expect(decoder.preview, isNull);
    decoder.add('iv|surprise\nVraiment ?');
    expect(decoder.preview!.name, 'Liv');
    final events = [...decoder.add('\n*\nElle plie la lettre.\n---\n*\nLe matin.'), ...decoder.finish()];
    expect((events.first as ChatLine).status, 'surprise');
    expect((events[1] as ChatLine).speaker, ChatSpeaker.narrator);
    expect(events[2], isA<ChatSceneChangeOutput>());
    expect((events.last as ChatLine).text, 'Le matin.');
  });

  test('SMS dialogue and unmarked prose stay in their own bubbles', () {
    final events = parse(
      'Le téléphone vibre.\n\n'
      '@Camille\n'
      '> Tu commences tôt.\n'
      '> Dis toujours.\n\n'
      'Trois points apparaissent à l’écran.\n\n'
      '> C’est pour aujourd’hui ?\n\n'
      'Le téléphone se verrouille.',
    ).whereType<ChatLine>().toList();
    expect(events.map((line) => line.speaker), [
      ChatSpeaker.narrator,
      ChatSpeaker.character,
      ChatSpeaker.narrator,
      ChatSpeaker.character,
      ChatSpeaker.narrator,
    ]);
    expect(events[1].text, 'Tu commences tôt.\nDis toujours.');
    expect(events[3].name, 'Camille');
    expect(events[3].text, 'C’est pour aujourd’hui ?');
  });

  test('streaming preview switches to narration as soon as prose starts', () {
    final decoder = TheatricalScriptDecoder();
    decoder.add('@Camille\n> Dis toujours.\n\nTrois points');
    expect(decoder.preview!.speaker, ChatSpeaker.narrator);
    expect(decoder.preview!.text, 'Trois points');
    decoder.add(' apparaissent.\n> C’est urgent ?');
    expect(decoder.preview!.speaker, ChatSpeaker.character);
    expect(decoder.preview!.text, 'C’est urgent ?');
  });

  test('narrator aliases start narration without swallowing the next SMS', () {
    final events = parse(
      '@Narrateur\nLe téléphone vibre.\n'
      '@Camille\n> Dis toujours.\n'
      '[CHARACTER:Narrator] L’écran s’éteint.',
    ).cast<ChatLine>();
    expect(events.map((line) => line.speaker), [
      ChatSpeaker.narrator,
      ChatSpeaker.character,
      ChatSpeaker.narrator,
    ]);
    expect(events[0].text, 'Le téléphone vibre.');
    expect(events[1].text, 'Dis toujours.');
    expect(events[2].text, 'L’écran s’éteint.');
  });

  test('an overly long status does not discard a valid reply', () {
    final events = parse('@Camille|${'a' * 51}\n> Dis toujours.');
    final reply = events.single as ChatLine;
    expect(reply.name, 'Camille');
    expect(reply.status, isNull);
    expect(reply.text, 'Dis toujours.');
  });

  test('inline gesture from a local model starts a narrator block', () {
    final events = parse('@Liv\nHuit francs.\n* Liv tend la main. ---');
    expect((events.first as ChatLine).name, 'Liv');
    expect((events.last as ChatLine).speaker, ChatSpeaker.narrator);
    expect((events.last as ChatLine).text, 'Liv tend la main.');
    expect(stripIllustrationBlocks('[IMAGE] Boutique.\n* Liv tend la main.'),
        '* Liv tend la main.');
  });

  test('unmarked stage direction after a quoted PNJ line is narration', () {
    final events = parse(
      '[PERSONNAGE:Léa Monel|essoufflée]\n'
      '« Soren ? On m’a rapporté quelque chose. »\n\n'
      'Elle garde une main sur sa sacoche, hésitant à l’ouvrir.',
      chunkSize: 1,
    );
    expect(events, hasLength(2));
    expect((events[0] as ChatLine).speaker, ChatSpeaker.character);
    expect((events[0] as ChatLine).name, 'Léa Monel');
    expect((events[0] as ChatLine).text, '« Soren ? On m’a rapporté quelque chose. »');
    expect((events[1] as ChatLine).speaker, ChatSpeaker.narrator);
    expect((events[1] as ChatLine).text,
        'Elle garde une main sur sa sacoche, hésitant à l’ouvrir.');
  });

  test('separate quoted paragraphs stay the same character', () {
    final events = parse(
      '[PERSONNAGE:Léa Monel]\n« Une première nouvelle. »\n\n'
      '« Et une seconde nouvelle. »',
      chunkSize: 2,
    );
    expect(events, hasLength(1));
    expect((events.single as ChatLine).speaker, ChatSpeaker.character);
    expect((events.single as ChatLine).text, contains('seconde nouvelle'));
  });

  test('preview hides incomplete headers and exposes partial dialogue', () {
    final decoder = TheatricalScriptDecoder();
    decoder.add('[PERSONN');
    expect(decoder.preview, isNull);
    decoder.add('AGE:Tomas]\nBon');
    expect(decoder.preview!.speaker, ChatSpeaker.character);
    expect(decoder.preview!.name, 'Tomas');
    expect(decoder.preview!.text, 'Bon');
    decoder.add('soir !');
    expect(decoder.preview!.text, 'Bonsoir !');
    expect((decoder.finish().single as ChatLine).text, 'Bonsoir !');
  });

  test('ordinary prose is one narrator block without invented attribution', () {
    final events = parse(
      "L'homme soutient votre regard un instant.\r\n"
      '\r\n— Vous aussi, répond Tomas, avez-vous remarqué l’horloge ?',
    );
    expect(events, hasLength(1));
    expect((events.single as ChatLine).speaker, ChatSpeaker.narrator);
    expect((events.single as ChatLine).text, contains('répond Tomas'));
  });

  test('inline scene headers work even when fragmented', () {
    final events = parse(
      '[NARRATION] Un volet claque.\n'
      '[PERSONNAGE : Éline Varre] Je vous attendais.',
      chunkSize: 3,
    );
    expect(events.whereType<ChatLine>(), hasLength(2));
    expect((events.last as ChatLine).name, 'Éline Varre');
  });

  test('legacy NDJSON is rejected, not interpreted or displayed as prose', () {
    expect(
      () => parse(
        '{"type":"message","speaker":"narrator",'
        '"name":"Narrateur","text":"La porte s’ouvre."}\n',
      ),
      throwsFormatException,
    );
    final decoder = TheatricalScriptDecoder();
    decoder.add('{');
    expect(decoder.preview, isNull);
  });

  test('mixed theatrical and JSON output is rejected', () {
    expect(
      () => parse(
        '[NARRATION]\nBonjour.\n'
        '{"type":"message","speaker":"narrator",'
        '"name":"Narrateur","text":"Test"}\n',
      ),
      throwsFormatException,
    );
  });

  test('the narrator cannot impersonate the player', () {
    for (final speaker in [
      '[JOUEUR]', '[PLAYER]', '[PERSONNAGE:Vous]', '@Joueur', '@Vous|surpris',
    ]) {
      expect(() => parse('$speaker\nJe vole la clef.'), throwsFormatException);
    }
  });

  test('unknown or unfinished tags are rejected', () {
    expect(() => parse('[PERSONNAGE:Tomas'), throwsFormatException);
    expect(() => parse('[INCONNU]\nTexte.'), throwsFormatException);
    expect(parse('[PERSONNAGE:Tomas]'), isEmpty);
  });

  test('excessive block length and event count are rejected', () {
    expect(() => parse("[NARRATION]\n${List.filled(6001, 'a').join()}"),
        throwsFormatException);
    expect(
      () => parse(List.generate(21, (i) => '[NARRATION]\n$i\n').join()),
      throwsFormatException,
    );
  });

  test('a scene header creates a scene event, not a bubble', () {
    final events = parse('[SCENE]\n[NARRATION]\nLa porte s’ouvre.');
    expect(events.first, isA<ChatSceneChangeOutput>());
    expect(events.whereType<ChatLine>(), hasLength(1));
  });
}
