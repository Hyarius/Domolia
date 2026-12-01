// ignore_for_file: prefer_interpolation_to_compose_strings
import 'dart:convert';

import 'package:crypto/crypto.dart';
import '../ai/ai_provider.dart';
import '../books/book_lore.dart';
import '../books/book_definition.dart';
import '../chat/chat_protocol.dart';
import '../memory/live_memory.dart';

/// A historical snapshot. Never use events following the selected intent.
class VisualScene {
  const VisualScene({
    required this.intentId, required this.playerEventId,
    required this.sourceHash, required this.description,
    required this.excerpts, required this.characters,
    required this.places, required this.memoryFacts,
    required this.restrictions,
    this.partyCharacters = const {},
    this.chronology = const [],
    this.worldContext = '',
    this.visualIdentities = const {},
  });
  final int intentId, playerEventId;
  final String sourceHash, description;
  final List<String> excerpts, memoryFacts, restrictions;
  final List<LoreCharacter> characters;
  final List<LorePlace> places;
  /// Characters discovered during a Party without a canonical Lore entry.
  final Map<String, String> partyCharacters;
  /// Speaker-labelled, bounded recent turns ending immediately before the
  /// selected [IMAGE] marker. Keep these separate from timeless Lore.
  final List<String> chronology;
  /// Public world basics only. Never include author secrets or future turns.
  final String worldContext;
  final Map<String, List<String>> visualIdentities;

  String get evidence => [
    'INSTANT À ILLUSTRER (prioritaire) : ' + description,
    'La pose et le mouvement doivent correspondre à cet instant exact.',
    if (chronology.isNotEmpty)
      'CONTINUITÉ AVANT CET INSTANT (chronologique, pas des actions à cumuler) :',
    ...chronology.map((e) => 'Tour : ' + e),
    if (chronology.isEmpty) ...excerpts.map((e) => 'Scène : ' + e),
    if (worldContext.isNotEmpty) 'Univers (contexte, pas une action) : ' + worldContext,
    ...characters.map((e) => 'Personnage canonique ' + e.id + ' (' + e.name +
        ') — apparence : ' + VisualSceneSelector._short(e.appearance) +
        (e.description.trim().isEmpty ? '' :
          ' ; description : ' + VisualSceneSelector._short(e.description)) +
        ' ; rôle : ' + e.role),
    ...partyCharacters.entries.map((e) => 'Identité de Partie connue (présence à vérifier) ' + e.key + ' (' + e.value + ')'),
    ...places.map((e) => 'Lieu canonique ' + e.id + ' (' + e.name + ') : ' +
        VisualSceneSelector._short(e.description) + ' ; éléments : ' +
        VisualSceneSelector._short(e.features)),
    for (final entry in visualIdentities.entries)
      if (entry.value.isNotEmpty)
        'Identité visuelle stable confirmée (' + entry.key + ') : ' +
            entry.value.map(VisualSceneSelector._short).join(' ; '),
    ...memoryFacts.map((e) => 'Mémoire visuelle confirmée : ' + e),
    ...restrictions.map((e) => 'Élément non établi / incertain : ' + e),
  ].join('\n');
}

class VisualSceneSelector {
  const VisualSceneSelector();

  VisualScene select({
    required ChatIllustrationIntent intent,
    required List<ChatTimelineEvent> timeline,
    required BookLore lore,
    Iterable<LiveMemoryFact> memory = const [],
  }) {
    final position = timeline.indexWhere(
        (e) => e is ChatIllustrationIntent && e.id == intent.id);
    if (position < 0) throw StateError('Intention disparue.');
    final found = timeline[position] as ChatIllustrationIntent;
    if (found.playerEventId != intent.playerEventId ||
        found.description != intent.description) {
      throw StateError('Intention modifiée.');
    }
    final previous = timeline.take(position).toList();
    final boundary = previous.lastIndexWhere((e) => e is ChatSceneChange);
    final sceneMessages = previous.skip(boundary + 1)
        .whereType<ChatEntry>().toList();
    // Ten turns preserve a short physical action spanning several messages,
    // while staying bounded for inexpensive director calls.
    final messages = sceneMessages.reversed.take(10).toList().reversed.toList();
    final excerpts = <String>[];
    final chronology = <String>[];
    final restrictions = <String>[];
    for (final message in messages) {
      final value = _recentExcerpt(message.text.trim());
      if (value.isEmpty) continue;
      if (_uncertain(value)) {
        restrictions.add(value);
      } else {
        excerpts.add(value);
        final speaker = message.speaker == ChatSpeaker.player
            ? 'Joueur' : message.speaker == ChatSpeaker.narrator
                ? 'Narrateur' : message.name;
        chronology.add(speaker + ' : ' + value);
      }
    }
    // The [IMAGE] intent is a committed player-facing request. Keep it
    // unchanged even when it mentions uncertainty or a conditional event.
    // Historical context may be qualified, but must never veto the slot.
    final description = found.description;
    final visible = [description, ...excerpts].join('\n');
    // A named actor may have been introduced earlier in the same continuous
    // scene, even if the final short instruction only uses a pronoun.
    final sceneNames = sceneMessages.reversed.take(24)
        .map((e) => e.text).join('\n');
    // Earlier dialogue is context, not evidence that a character is still
    // physically present. Prefer the selected instant and recent turns.
    final relevantText = visible;
    // A named speaker supplies an identity hint even when all dialogue and
    // descriptions refer to that character only by pronouns.
    final recentSpeakerNames = messages
        .where((e) => e.speaker == ChatSpeaker.character)
        .map((e) => e.name.trim().toLowerCase()).toSet();
    bool matchesSpeaker(LoreCharacter character) =>
        [character.name, ...character.aliases].any((name) =>
            recentSpeakerNames.contains(name.trim().toLowerCase()));
    final characters = <LoreCharacter>[
      for (final c in lore.characters)
        if (_mentioned(relevantText, [c.name, ...c.aliases]) ||
            matchesSpeaker(c)) c,
    ].take(5).toList();
    // Recover a single previously introduced character for a pronoun-only
    // instant, without promoting every historical mention into the cast.
    if (characters.isEmpty) {
      final earlier = lore.characters.where(
          (c) => _mentioned(sceneNames, [c.name, ...c.aliases])).toList();
      if (earlier.length == 1) characters.add(earlier.single);
    }
    final partyCharacters = <String, String>{};
    final allSpeakers = sceneMessages
        .where((e) => e.speaker == ChatSpeaker.character)
        .toList().reversed.toList();
    final recentSpeakers = allSpeakers.where((entry) =>
        messages.contains(entry) ||
        _mentioned(description, [entry.name])).toList();
    final speakers = recentSpeakers.isNotEmpty
        ? recentSpeakers : allSpeakers.take(1);
    for (final entry in speakers) {
      final name = entry.name.trim();
      if (name.isEmpty || name.length > 90) continue;
      final id = 'party:' + _slug(name);
      if (id == 'party:') continue;
      if (lore.characters.any((c) => [c.name, ...c.aliases].any(
          (alias) => alias.trim().toLowerCase() == name.toLowerCase()))) {
        continue;
      }
      partyCharacters.putIfAbsent(id, () => name);
      if (partyCharacters.length >= 5) break;
    }
    // A turn-level fact extracted from the full reply can reveal a later bubble
    // in that very reply. The visible prefix already contains the earlier beats.
    final laterInTurn = timeline.skip(position + 1)
        .takeWhile((e) => !(e is ChatEntry && e.speaker == ChatSpeaker.player))
        .any((e) => e is ChatEntry || e is ChatIllustrationIntent);
    final knownMemory = memory.where((fact) =>
        fact.sourceTurnId < intent.playerEventId ||
        (fact.sourceTurnId == intent.playerEventId &&
            (!laterInTurn || fact.sourceSide == 'player')));
    // Names from confirmed Party memory also identify visually described
    // characters who have not spoken in this scene.
    for (final fact in knownMemory) {
      if (partyCharacters.length >= 5) {
        break;
      }
      if (fact.category != 'character' ||
          !fact.entityId.startsWith('party:') ||
          fact.certainty != 'confirmed' ||
          fact.visibility != 'player' ||
          !_mentioned(relevantText, [fact.label])) {
        continue;
      }
      if (characters.any((c) => c.id == fact.loreId ||
          [c.name, ...c.aliases].any((name) =>
              name.trim().toLowerCase() == fact.label.trim().toLowerCase()))) {
        continue;
      }
      partyCharacters.putIfAbsent(fact.entityId, () => fact.label);
    }
    final places = <LorePlace>[
      for (final p in lore.places)
        if (_mentioned(relevantText, [p.name, ...p.aliases])) p,
    ].take(4).toList();
    // The current room may have been established before the ten recent
    // messages. A scene separator bounds history; recover only an
    // unambiguous place from the same scene, without bringing back every
    // location merely visited earlier.
    if (places.isEmpty) {
      final earlierPlaces = lore.places.where(
          (p) => _mentioned(sceneNames, [p.name, ...p.aliases])).toList();
      if (earlierPlaces.length == 1) places.add(earlierPlaces.single);
    }
    String? canonicalActorId(LiveMemoryFact fact) {
      if (fact.category != 'character') return null;
      final direct = characters.where((c) =>
          c.id == fact.entityId || c.id == fact.loreId).toList();
      if (direct.length == 1) return direct.single.id;
      // Resolve an old Party label only when the canonical match is unique.
      if (fact.entityId.startsWith('party:')) {
        final named = characters.where((c) => [c.name, ...c.aliases].any(
            (name) => name.trim().toLowerCase() ==
                fact.label.trim().toLowerCase())).toList();
        if (named.length == 1) return named.single.id;
      }
      return partyCharacters.containsKey(fact.entityId) ? fact.entityId : null;
    }
    final eligibleMemory = knownMemory.where((m) =>
        m.certainty == 'confirmed' && m.visibility == 'player' &&
        !_uncertain(m.text) &&
        (_mentioned(relevantText, [m.label]) ||
         (m.category == 'character' &&
             canonicalActorId(m) != null) ||
         (m.category == 'place' &&
             places.any((p) => p.id == m.entityId)))).toList()
      ..sort((a, b) {
        // Prefer recent clothing/pose/appearance, then other confirmed facts.
        final aVisual = a.field == 'visual_identity' ? 2 :
            a.field.startsWith('visual_') ? 1 : 0;
        final bVisual = b.field == 'visual_identity' ? 2 :
            b.field.startsWith('visual_') ? 1 : 0;
        if (aVisual != bVisual) return bVisual.compareTo(aVisual);
        return b.sourceTurnId.compareTo(a.sourceTurnId);
      });
    final facts = <String>[
      for (final m in eligibleMemory.take(10))
        m.label + ' (' + m.field + ') : ' + _short(m.text),
    ];
    final stableEvidence = jsonEncode({
      'intent': [found.id, found.playerEventId, found.description],
      'history': previous.map((e) {
        if (e is ChatEntry) return [e.id, e.speaker.name, e.text];
        return [e.id, e.runtimeType.toString()];
      }).toList(),
    });
    return VisualScene(
      intentId: found.id, playerEventId: found.playerEventId,
      sourceHash: sha256.convert(utf8.encode(stableEvidence)).toString(),
      description: description, excerpts: List.unmodifiable(excerpts),
      characters: List.unmodifiable(characters),
      places: List.unmodifiable(places),
      memoryFacts: List.unmodifiable(facts),
      restrictions: List.unmodifiable(restrictions),
      partyCharacters: Map.unmodifiable(partyCharacters),
      chronology: List.unmodifiable(chronology),
      visualIdentities: Map.unmodifiable({
        for (final actorId in [...characters.map((c) => c.id), ...partyCharacters.keys])
          actorId: List<String>.unmodifiable(eligibleMemory
              .where((m) => canonicalActorId(m) == actorId &&
                  m.field == 'visual_identity')
              .map((m) => m.text)),
      }),
      worldContext: [
        lore.global.universe.trim(),
        lore.global.era.trim(),
      ].where((e) => e.isNotEmpty).join(' ; '),
    );
  }

  static String _slug(String value) {
    final ascii = value.toLowerCase()
        .replaceAll(RegExp(r'[àâä]'), 'a')
        .replaceAll(RegExp(r'[éèêë]'), 'e')
        .replaceAll(RegExp(r'[îï]'), 'i')
        .replaceAll(RegExp(r'[ôö]'), 'o')
        .replaceAll(RegExp(r'[ùûü]'), 'u')
        .replaceAll('ç', 'c');
    return ascii.replaceAll(RegExp(r'[^a-z0-9]+'), '-')
        .replaceAll(RegExp(r'^-|-$'), '');
  }

  static bool _mentioned(String text, Iterable<String> names) =>
      names.any((name) => name.trim().length >= 2 &&
          RegExp(r'(^|[^A-Za-zÀ-ÿ0-9])' + RegExp.escape(name.trim()) +
              r'($|[^A-Za-zÀ-ÿ0-9])', caseSensitive: false)
              .hasMatch(text));

  /// A conservative quarantine; not a general semantic truth checker.
  static bool _uncertain(String value) => RegExp(
      r'(rumeur|on raconte|on prétend|non accepté|pas accepté|'
      r'propos[ée] mais|conditionnel|si jamais|pourrait|'
      r'dossier scellé|enveloppe scellée|secret|'
      r'n.a pas encore|ne possède pas)',
      caseSensitive: false).hasMatch(value);

  // Long narrative messages often establish a place at the beginning and
  // finish with the precise physical action that an image must capture.
  // Preserve both instead of chopping off the latest movement.
  static String _recentExcerpt(String value) =>
      value.length <= 600 ? value
          : value.substring(0, 160) + ' […] ' +
              value.substring(value.length - 420);

  static String _short(String value) =>
      value.length <= 600 ? value : value.substring(0, 600);
}

/// Bounded, visual-only shot description. Source evidence stays in the
/// director request; the image model receives no transcript or dialogue.
/// An IA proposal, not a committed detail until the player approves it.
class VisualCharacterAppearance {
  const VisualCharacterAppearance({
    required this.id, required this.identity, required this.current,
  });
  final String id, identity, current;

  static VisualCharacterAppearance parse(Object? value, VisualScene scene) {
    if (value is! Map<String, dynamic> ||
        value.keys.toSet().difference(const {'id','identity','current'})
            .isNotEmpty ||
        value['id'] is! String) {
      throw const FormatException('Apparence de personnage invalide.');
    }
    final id = value['id'] as String;
    final allowed = {
      ...scene.characters.map((c) => c.id),
      ...scene.partyCharacters.keys,
    };
    if (!allowed.contains(id)) {
      throw const FormatException('Personnage visuel inconnu.');
    }
    String field(Object? text) {
      if (text == null || text == '') return '';
      if (text is! String || text.length > 800) {
        throw const FormatException('Description d’apparence invalide.');
      }
      return VisualDirection._visualField(text, scene);
    }
    return VisualCharacterAppearance(id: id,
        identity: field(value['identity']), current: field(value['current']));
  }
}

class VisualDirection {
  const VisualDirection({
    required this.prompt,
    this.negativePrompt = '',
    this.appearances = const [],
  });

  /// Written directly by the director for the image model, not assembled from
  /// an intermediate shot checklist or the raw narrative transcript.
  final String prompt, negativePrompt;

  /// Optional visual proposals, explicitly approved before becoming Party
  /// memory. These metadata never appear as technical fields in the prompt.
  final List<VisualCharacterAppearance> appearances;

  factory VisualDirection.parse(String raw, VisualScene scene) {
    // Tolerate one Markdown JSON fence, not arbitrary surrounding prose.
    var source = raw.trim();
    if (source.startsWith('```')) {
      final fenced = RegExp(
        r'^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$',
        caseSensitive: false,
      ).firstMatch(source);
      if (fenced == null) {
        throw const FormatException('Réponse de direction artistique non JSON.');
      }
      source = fenced.group(1)!.trim();
    }

    Map<String, dynamic> data;
    try {
      data = jsonDecode(source) as Map<String, dynamic>;
    } catch (_) {
      throw const FormatException('Réponse de direction artistique non JSON.');
    }
    if (data.keys.toSet().difference(
          const {'prompt', 'negativePrompt', 'appearances'},
        ).isNotEmpty ||
        data['prompt'] is! String ||
        (data['negativePrompt'] != null &&
            data['negativePrompt'] is! String)) {
      throw const FormatException('Structure de mise en scène invalide.');
    }

    final prompt = _validateVisualText(
      data['prompt'] as String, scene, maxLength: 6000,
    );
    if (prompt.length < 30) {
      throw const FormatException('Description visuelle trop courte.');
    }
    final negative = data['negativePrompt'] as String? ?? '';
    if (negative.length > 1500 ||
        RegExp(r'[\r\n]').hasMatch(negative)) {
      throw const FormatException('Exclusions visuelles invalides.');
    }

    // Appearance proposals are optional metadata. A malformed, oversized or
    // unknown actor must never invalidate an otherwise valid image prompt.
    final appearances = <VisualCharacterAppearance>[];
    final seenAppearanceIds = <String>{};
    final rawAppearances = data['appearances'];
    if (rawAppearances is List) {
      for (final item in rawAppearances.take(5)) {
        try {
          final appearance = VisualCharacterAppearance.parse(item, scene);
          if (seenAppearanceIds.add(appearance.id)) {
            appearances.add(appearance);
          }
        } on FormatException {
          // Ignore only this proposal, not the director's visual prompt.
        }
      }
    }
    return VisualDirection(
      prompt: prompt,
      negativePrompt: negative.trim(),
      appearances: List.unmodifiable(appearances),
    );
  }

  static String _validateVisualText(String value, VisualScene scene,
      {required int maxLength}) {
    final text = value.trim();
    if (text.isEmpty || text.length > maxLength ||
        RegExp(
          r'(\[NARRATION\]|\[PERSONNAGE|\[IMAGE\]|'
          r'texte établi\s*:|mémoire confirmée\s*:)',
          caseSensitive: false,
        ).hasMatch(text) ||
        RegExp(r'[«»“”]').hasMatch(text)) {
      throw const FormatException('Description visuelle invalide.');
    }
    // A visual prompt must not reproduce character dialogue from the story.
    final normalized = text.toLowerCase();
    for (final excerpt in scene.excerpts) {
      for (final quote in RegExp(r'«([^»]+)»|“([^”]+)”|"([^"]+)"')
          .allMatches(excerpt)) {
        final spoken = (quote.group(1) ?? quote.group(2) ??
            quote.group(3) ?? '').trim().toLowerCase();
        if (spoken.length >= 12 && normalized.contains(spoken)) {
          throw const FormatException('Dialogue recopié dans la description.');
        }
      }
    }
    return text;
  }

  static String _visualField(Object? value, VisualScene scene) {
    if (value is! String || RegExp(r'[\r\n]').hasMatch(value)) {
      throw const FormatException('Description d’apparence invalide.');
    }
    return _validateVisualText(value, scene, maxLength: 800);
  }
}

class VisualDirector {
  const VisualDirector();
  Future<VisualDirection> direct({
    required VisualScene scene,
    required AiChatProvider provider,
    required AiConfiguration connection,
    String style = 'illustration cinématographique',
    String negativePrompt = '',
    bool nsfw = false,
  }) async {
    final raw = await provider.complete(connection, maxTokens: 1500,
      messages: [
        const AiMessage(role: 'system', content: '''
RÔLE
Tu es le metteur en scène d'UNE image fixe, pas un narrateur.
Écris un prompt visuel COURT, directement lisible par un modèle d'image.
Le champ prompt est une liste sur une seule ligne : un mot-clé ou groupe
nominal par élément, séparateur unique « ; ». Pas de phrase narrative.
Exemple : plan moyen ; veste verte ; cheveux courts ; lumière latérale ;
encrage noir ; trames de gris.

SOURCE DE VÉRITÉ
L'INSTANT À ILLUSTRER est prioritaire. La chronologie ne sert qu'à
reconstituer le lieu, les personnes et la continuité avant cet instant.
Le Lore fixe les identités et les faits ; les identités visuelles confirmées
complètent le Lore. Ne remplace jamais un trait établi par une invention.
Une proposition ou un souvenir incertain n'est pas un fait.
N'illustre jamais plusieurs instants à la fois.
En cas de contradiction sur la pose, suis l'instant demandé plutôt qu'une
ancienne mémoire visual_current. Une pose ancienne n'est pas permanente.

COMPOSITION
Ouvre le prompt par le sujet principal et le geste ou l’expression à saisir.
Si le passage est surtout sonore, parlé ou introspectif, cadre les signes
visibles qui accompagnent cet instant. Reprends le dernier état physique
établi avant le passage pour ce qui n’a pas changé.
Choisis une distance et un point de vue qui rendent le sujet lisible.
Une vue subjective ne montre pas le dos du spectateur. Précise les positions
et les contacts physiques utiles à la pose : qui touche quoi, avec quelle main.

PERSONNAGES ET DÉCOR
Pour chaque personne visible, garde les traits établis utiles au cadrage :
âge apparent, visage, cheveux, silhouette et tenue.
Les caractéristiques physiques nécessaires mais inconnues peuvent être
proposées sobrement, uniquement pour une identité encore non documentée.
Une identité connue reste la même quels que soient le cadrage et le style.
Quelques repères suffisent pour situer la scène. Pour un seuil,
une porte et son encadrement suffisent. Un palier d’immeuble ne doit pas devenir un porche extérieur.
Respecte le décor connu ; si le lieu est inconnu, un fond blanc peut convenir
en style manga. En style réaliste, préfère un arrière-plan discret.

DIRECTION ARTISTIQUE
Suis le STYLE VISUEL demandé. Traduis-le en choix concrets de composition,
de rendu, de contraste et de lumière. Un cadrage proche, une expression
lisible ou une silhouette claire peuvent donner du caractère à l’image.
Fais passer le ton du passage par l’expression et le cadrage, sans modifier
l’action, les vêtements ou le décor établis pour produire un effet.
Écris uniquement des mots-clés ou groupes nominaux séparés par des
points-virgules. Garde ensemble les traits, la tenue et la pose de chaque
personne. Exemple : plan rapproché ; cheveux noirs courts ; lunettes rondes ;
veste verte ; main droite sur la poignée ; palier intérieur ; aquarelle.
Pas de répétition, pas de synonymes décoratifs, pas de virgule comme séparateur.
Un style monochrome reste monochrome ; une couleur canonique ne doit pas
introduire de couleur dans le rendu demandé.
Décris chaque personne visible avec son apparence canonique et les traits
confirmés en mémoire. Ne confonds pas identité stable, tenue et pose.
N’utilise aucun nom propre ni identifiant dans le prompt positif.
Réserve les exclusions à negativePrompt. Garde le prompt positif entièrement
visuel, sans pensées, sons, dialogue, typographie ni indications techniques.

SORTIE
Réponds UNIQUEMENT en JSON :
{"prompt":"cadrage ; sujet et apparence ; pose ; décor ; lumière ; style",
 "negativePrompt":"liste dédoublonnée de quelques exclusions, ou chaîne vide",
 "appearances":[{"id":"ID autorisé","identity":"physique stable",
                 "current":"tenue et pose"}]}
Renseigne "appearances" pour chaque personne visible identifiée par un ID.
Dans "identity", propose des traits stables uniquement si aucune identité
visuelle n'est encore connue. Sinon laisse ce champ vide.
Dans "current", indique les vêtements et accessoires visibles de cet instant,
sans pose. Les deux champs sont indépendants, 800 caractères maximum chacun.
N'utilise que les IDs autorisés et seulement pour les acteurs visibles.
N'ajoute ni Markdown, ni dialogue, ni texte visible ni pensées.
Pas de titre, pas de longues listes, pas d'instructions techniques.
'''),
        AiMessage(role: 'user',
          content: scene.evidence +
              (nsfw ? '\n' + BookDefinition.adultContentPreference : '') +
              '\nSTYLE VISUEL : ' + style +
              (negativePrompt.trim().isEmpty ? '' :
                  '\nEXCLUSIONS DU LIVRE : ' + negativePrompt) +
              '\nIDs autorisés : ' +
              [...scene.characters.map((c) => c.id),
                ...scene.partyCharacters.keys].join(', ')),
      ]);
    return VisualDirection.parse(raw, scene);
  }
}

/// Format the positive prompt as visual groups, keeping provider exclusions
/// in their separate field.
String normalizeImageKeywords(String text) {
  final seen = <String>{};
  return text
      .split(RegExp(r';|[\r\n]+|[.!?](?=\s|$)|,(?=\s)'))
      .map((part) => part.trim())
      .where((part) => part.isNotEmpty && seen.add(part.toLowerCase()))
      .join('; ');
}

String validatedImagePrompt(VisualScene scene, VisualDirection direction,
    {String style = 'illustration cinématographique',
     String negativePrompt = ''}) {
  if (style.trim().isEmpty || style.length > 160 ||
      negativePrompt.length > 1500) {
    throw const FormatException('Style invalide.');
  }
  final description = VisualDirection._validateVisualText(
      direction.prompt, scene, maxLength: 6000);
  if (description.length < 30) {
    throw const FormatException('Description visuelle trop courte.');
  }
  final parts = <String>[];
  void add(String text) {
    for (final group in normalizeImageKeywords(text).split('; ')) {
      if (group.isEmpty ||
          parts.any((part) => part.toLowerCase() == group.toLowerCase())) {
        continue;
      }
      parts.add(group);
    }
  }

  add(description);
  for (final appearance in direction.appearances) {
    for (final character in scene.characters) {
      if (character.id == appearance.id) add(character.appearance);
    }
    for (final identity in scene.visualIdentities[appearance.id] ?? const <String>[]) {
      add(identity);
    }
    final knownIdentity = scene.visualIdentities[appearance.id] ?? const <String>[];
    final knownCanon = scene.characters.any((c) =>
        c.id == appearance.id && c.appearance.trim().isNotEmpty);
    if (!knownCanon && knownIdentity.isEmpty) add(appearance.identity);
    add(appearance.current);
  }
  add(style);
  return VisualDirection._validateVisualText(
      parts.join('; '), scene, maxLength: 6000);
}
