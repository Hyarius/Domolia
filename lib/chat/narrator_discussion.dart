/// One out-of-character question, independent of the playable timeline.
class NarratorDiscussionEntry {
  const NarratorDiscussionEntry({
    required this.id,
    required this.createdAtUtc,
    required this.question,
    this.anchorEventId,
    this.anchorText,
    this.answer,
    this.error,
  });

  final String id, question;
  final DateTime createdAtUtc;
  final int? anchorEventId;
  final String? anchorText, answer, error;

  NarratorDiscussionEntry completed({String? answer, String? error}) =>
      NarratorDiscussionEntry(
        id: id, createdAtUtc: createdAtUtc, question: question,
        anchorEventId: anchorEventId, anchorText: anchorText,
        answer: answer, error: error,
      );

  Map<String, dynamic> toJson() => {
    'id': id,
    'createdAtUtc': createdAtUtc.toIso8601String(),
    'question': question,
    if (anchorEventId != null) 'anchorEventId': anchorEventId,
    if (anchorText != null) 'anchorText': anchorText,
    'answer': answer,
    'error': error,
  };

  factory NarratorDiscussionEntry.fromJson(Map<String, dynamic> json) =>
      NarratorDiscussionEntry(
        id: json['id'] as String,
        createdAtUtc: DateTime.parse(json['createdAtUtc'] as String),
        question: json['question'] as String,
        anchorEventId: json['anchorEventId'] as int?,
        anchorText: json['anchorText'] as String?,
        answer: json['answer'] as String?,
        error: json['error'] as String?,
      );
}

/// Optional persistence, separate from the narrative and HTTP diagnostics.
abstract interface class NarratorDiscussionStore {
  Future<List<NarratorDiscussionEntry>> loadNarratorDiscussion(String sessionId);
  Future<void> putNarratorDiscussion(
      String sessionId, NarratorDiscussionEntry entry);
}
