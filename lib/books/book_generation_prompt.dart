import 'dart:convert';

import '../ai/ai_provider.dart';
import 'book_definition.dart';
import 'book_lore.dart';

class BookGenerationPrompt {
  static Map<String, Object?> portable(BookDefinition book) =>
      book.toPortableJson()..['cover'] = null;

  // Serialize actual models to prevent schema drift.
  static Map<String, Object?> get example => portable(const BookDefinition(
    id: 'book-example', title: 'Titre',
    lore: BookLore(
      characters: [LoreCharacter(id: 'character-example', name: 'Personnage')],
      places: [LorePlace(id: 'place-example', name: 'Lieu')],
      scenarios: [LoreScenario(id: 'scenario-example', name: 'Scénario')],
      events: [LoreEvent(id: 'event-example', name: 'Événement')],
    ),
  ));

  static Map<String, Object?> get schema => _schema(example);

  static Map<String, Object?> _schema(Object? value, [String key = '']) {
    if (value is Map<String, Object?>) {
      return {
        'type': 'object',
        'properties': {
          for (final entry in value.entries)
            entry.key: _schema(entry.value, entry.key),
        },
        'required': value.keys.toList(),
        'additionalProperties': false,
      };
    }
    if (value is List) {
      return {'type': 'array', 'items': value.isEmpty
          ? {'type': 'string'} : _schema(value.first)};
    }
    if (value == null) {
      return {'type': switch (key) {
        'homePlaceId' || 'quality' => ['string', 'null'],
        'maximumCostUsd' => ['number', 'null'],
        _ => 'null',
      }};
    }
    return {'type': switch (value) {
      bool _ => 'boolean',
      int _ => 'integer',
      num _ => 'number',
      _ => 'string',
    }};
  }

  static List<AiMessage> build(String instructions, BookDefinition? source,
      String id) => [
    AiMessage(role: 'system', content: '''
You are Domolia's Book Creator, not its narrator. Create or edit fictional
roleplay canon. Follow the user's language and explicit constraints. Preserve
player agency. Invent only useful details consistent with the requested scope.
Optional collections may be empty; do not copy the example entities.
For edits, preserve all unrelated values and stable entity IDs. Remove
entities only when requested, and remove their obsolete references.
Return exactly one complete JSON object, no Markdown or explanation.
Start immediately with the opening JSON brace. Do not output planning or
analysis. Keep the scope concise: only necessary lore, short descriptions,
no duplicated details. Prefer empty optional fields over invented filler.
For new books, use only a few essential characters, places and events unless
the user explicitly requires more. Complete the JSON within the output budget.
Use every field shown in the example, including empty strings, arrays and
nulls. No additional keys. Format domolia.book, version 3, id "$id",
cover null, extensions {}. The app owns the Book identity and cover.
Title 1–120 chars; tags may contain only nsfw. Narrative style 1–8000 chars;
detailLevel, responseLength and scenePacing integers 1–5; styleKeywords
at most 8 unique strings, max 32 chars, no commas or line breaks.
illustrationMode disabled/suggestions/automatic. openingMessages: 1–30
nonempty strings, each max 2000 chars.
Illustration size: ${BookIllustrationSettings.supportedSizes.join(', ')};
quality null or ${BookIllustrationSettings.supportedQualities.join(', ')};
count 1–4, style 1–160 chars, negativePrompt 0–1500, coverPrompt 1–2000,
maximumCostUsd null or positive number <=100.
Lore: at most 250 entries per collection, 1.5 MiB total; whole Book <=2 MiB.
Every Lore record requires all shown keys. IDs globally unique, ASCII
letters/digits/_/-, length 1–100. Names 1–150, long text <=12000, universe
<=120, genre/era <=250, role/type <=150. Aliases, tags and ID arrays:
at most 80 unique nonempty strings, each <=120 chars. References use IDs
of existing records in the correct collection, never names. homePlaceId
is null or an existing place ID. Scenario importance main/secondary;
event trigger planned/conditional/optional, mandatory boolean, priority
integer 0–10; conditional events require a nonempty condition.
Do not include credentials, Party history, live memory or binary data.
Example structure (values are illustrative, not instructions):
${jsonEncode(example)}
'''),
    AiMessage(role: 'user', content: jsonEncode({
      'operation': source == null ? 'create' : 'edit',
      'instructions': instructions,
      if (source != null) 'currentBook': portable(source),
    })),
  ];
}
