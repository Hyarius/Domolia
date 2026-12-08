import 'dart:convert';
import 'dart:io';
import '../ai/ai_provider.dart';
import '../storage/domolia_storage_paths.dart';

class Book {
  const Book({required this.id, required this.title, this.messages = const []});
  final String id;
  final String title;
  final List<AiMessage> messages;

  Book withMessages(List<AiMessage> value) =>
      Book(id: id, title: title, messages: List.unmodifiable(value));

  Map<String, Object> toJson() => {
    'id': id, 'title': title,
    'messages': [
      for (final m in messages) {'role': m.role, 'content': m.content},
    ],
  };

  factory Book.fromJson(Map<String, dynamic> json) {
    final raw = json['messages'] as List;
    final messages = <AiMessage>[];
    for (final value in raw) {
      final item = value as Map;
      final role = item['role'] as String;
      if (role != 'user' && role != 'assistant') {
        throw const FormatException('Rôle invalide.');
      }
      messages.add(AiMessage(role: role, content: item['content'] as String));
    }
    return Book(id: json['id'] as String, title: json['title'] as String,
        messages: List.unmodifiable(messages));
  }
}

abstract interface class LibraryStore {
  Future<List<Book>> read();
  Future<void> write(List<Book> books);
}

class FileLibraryStore implements LibraryStore {
  FileLibraryStore({Future<Directory> Function()? directory})
      : _directory = directory ?? DomoliaStoragePaths.getSupportDirectory;
  final Future<Directory> Function() _directory;
  Future<File> _file() async {
    final folder = await _directory();
    await folder.create(recursive: true);
    return File('${folder.path}/domolia-v3-library.json');
  }
  @override
  Future<List<Book>> read() async {
    final file = await _file();
    if (!await file.exists()) return [];
    final data = jsonDecode(await file.readAsString()) as List;
    return [
      for (final value in data) Book.fromJson(value as Map<String, dynamic>),
    ];
  }
  @override
  Future<void> write(List<Book> books) async {
    final file = await _file();
    final pending = File('${file.path}.tmp');
    await pending.writeAsString(jsonEncode(books.map((b) => b.toJson()).toList()), flush: true);
    await pending.rename(file.path);
  }
}
