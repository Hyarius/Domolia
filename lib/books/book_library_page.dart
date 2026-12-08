import 'dart:convert';

import 'package:file_picker/file_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../theme/domolia_theme.dart';
import '../ai/ai_controller.dart';
import '../ai/ai_task_routing.dart';
import 'book_generation_page.dart';
import 'book_definition.dart';
import 'book_export.dart';
import 'book_library_controller.dart';

/// Responsive grid of installed books. File sharing is explicitly initiated
/// by the player; no private sessions or AI settings are exported.
class BookLibraryPage extends StatefulWidget {
  const BookLibraryPage({
    super.key,
    required this.library,
    required this.onOpen,
    this.ai, this.taskRouting,
  });

  final BookLibraryController library;
  final AiConnectionController? ai;
  final AiTaskRouting? taskRouting;
  final ValueChanged<BookDefinition> onOpen;

  @override
  State<BookLibraryPage> createState() => _BookLibraryPageState();
}

class _BookLibraryPageState extends State<BookLibraryPage> {
  final _search = TextEditingController();
  bool _sortAlphabetically = false;

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  @override
  void initState() {
    super.initState();
    widget.library.initialize();
  }

  void _message(String value) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(value)));
  }

  Future<void> _create() async {
    try {
      final book = await widget.library.create();
      widget.onOpen(book);
    } catch (_) {
      _message('Impossible de créer le Livre.');
    }
  }

  Future<void> _createWithAi() async {
    final ai = widget.ai;
    final routing = widget.taskRouting;
    if (ai == null || routing == null) return;
    final book = await Navigator.push<BookDefinition>(context,
      MaterialPageRoute(builder: (_) => BookGenerationPage(
        ai: ai, routing: routing,
        onApply: (draft) async {
          if (await widget.library.store.findBook(draft.id) != null) {
            throw StateError('Identifiant de Livre déjà utilisé.');
          }
          await widget.library.save(draft);
        },
      )));
    if (mounted && book != null) widget.onOpen(book);
  }

  Future<void> _import() async {
    try {
      final selection = await FilePicker.platform.pickFiles(
        type: FileType.custom,
        allowedExtensions: ['json'],
        withData: true,
      );
      if (selection == null || selection.files.isEmpty) return;
      final item = selection.files.single;
      if (item.size > BookDefinition.maxJsonBytes ||
          item.bytes == null) {
        throw const FormatException('Fichier trop volumineux ou inaccessible.');
      }
      final book = await widget.library.importBook(
        utf8.decode(item.bytes!, allowMalformed: false),
      );
      if (mounted) {
        _message('Livre importé. Sélectionnez votre connexion IA.');
        widget.onOpen(book);
      }
    } catch (error) {
      _message(error is FormatException ? error.message :
          'Impossible d’importer le fichier JSON.');
    }
  }

  Future<void> _delete(BookDefinition book) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: const Text('Supprimer ce Livre ?'),
        content: Text(
          '« ${book.title} » et toutes ses parties locales seront supprimés.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialog, false),
            child: const Text('Annuler'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dialog, true),
            child: const Text('Supprimer'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    try {
      await widget.library.remove(book.id);
    } catch (_) {
      _message('Impossible de supprimer le Livre.');
    }
  }

  Future<void> _migrateLegacy() async {
    try {
      final book = await widget.library.createFromLegacy();
      if (book != null) widget.onOpen(book);
    } catch (_) {
      _message('Migration de l’ancien narrateur impossible.');
    }
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: widget.library,
      builder: (context, _) {
        final allBooks = widget.library.books;
        final query = _search.text.trim().toLowerCase();
        final books = allBooks.where((book) =>
            book.title.toLowerCase().contains(query)).toList();
        if (_sortAlphabetically) {
          books.sort((a, b) => a.title.toLowerCase().compareTo(b.title.toLowerCase()));
        }
        return SafeArea(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(18, 18, 18, 16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('Livres', style: TextStyle(
                      fontSize: 26, fontWeight: FontWeight.bold,
                      color: DomoliaColors.goldLight,
                    )),
                    const SizedBox(height: 4),
                    Text('${allBooks.length} ${allBooks.length == 1 ? 'livre' : 'livres'}',
                      style: const TextStyle(color: DomoliaColors.muted)),
                    const SizedBox(height: DomoliaSpacing.field),
                    Wrap(spacing: 12, runSpacing: 12, children: [
                      FilledButton.icon(
                        key: const ValueKey('bookCreate'),
                        onPressed: widget.library.initialized && widget.library.error == null
                            ? _create : null,
                        icon: const Icon(Icons.add_rounded),
                        label: const Text('Créer un Livre'),
                      ),
                      if (widget.ai != null && widget.taskRouting != null)
                        OutlinedButton.icon(
                          key: const ValueKey('bookCreateAi'),
                          onPressed: widget.library.initialized &&
                              widget.library.error == null ? _createWithAi : null,
                          icon: const Icon(Icons.auto_awesome),
                          label: const Text('Créer avec l’IA'),
                        ),
                      OutlinedButton.icon(
                        key: const ValueKey('bookImport'),
                        onPressed: widget.library.initialized && widget.library.error == null
                            ? _import : null,
                        icon: const Icon(Icons.file_upload_outlined),
                        label: const Text('Importer JSON'),
                      ),
                    ]),
                    if (allBooks.length > 1 || _search.text.isNotEmpty) ...[
                      const SizedBox(height: DomoliaSpacing.field),
                      Row(children: [
                        Expanded(child: TextField(
                          key: const ValueKey('booksSearch'),
                          controller: _search,
                          onChanged: (_) => setState(() {}),
                          decoration: InputDecoration(
                            hintText: 'Rechercher un livre',
                            prefixIcon: const Icon(Icons.search_rounded),
                            suffixIcon: _search.text.isEmpty ? null : IconButton(
                              tooltip: 'Effacer la recherche',
                              icon: const Icon(Icons.close),
                              onPressed: () => setState(_search.clear),
                            ),
                          ),
                        )),
                        const SizedBox(width: 8),
                        IconButton(
                          tooltip: _sortAlphabetically ? 'Ordre de la bibliothèque' : 'Trier par titre',
                          icon: Icon(_sortAlphabetically ? Icons.sort_by_alpha : Icons.sort),
                          onPressed: () => setState(() => _sortAlphabetically = !_sortAlphabetically),
                        ),
                      ]),
                    ],
                    if (widget.library.legacyAvailable) ...[
                      const SizedBox(height: DomoliaSpacing.compact),
                      ListTile(
                        leading: const Icon(Icons.auto_stories_outlined),
                        title: const Text('Récupérer mon ancien narrateur'),
                        subtitle: const Text(
                          'Créer une seule fois un Livre depuis vos anciens réglages.',
                        ),
                        onTap: _migrateLegacy,
                      ),
                    ],
                  ],
                ),
              ),
              Expanded(
                child: !widget.library.initialized
                    ? const Center(child: CircularProgressIndicator())
                    : widget.library.error != null
                        ? Center(child: Padding(
                            padding: const EdgeInsets.all(24),
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                const Icon(Icons.error_outline,
                                  size: 46, color: DomoliaColors.goldDark),
                                const SizedBox(height: DomoliaSpacing.field),
                                Text(widget.library.error!,
                                  textAlign: TextAlign.center),
                                const SizedBox(height: DomoliaSpacing.field),
                                OutlinedButton.icon(
                                  key: const ValueKey('booksRetry'),
                                  onPressed: widget.library.retry,
                                  icon: const Icon(Icons.refresh_rounded),
                                  label: const Text('Réessayer'),
                                ),
                              ],
                            ),
                          ))
                        : books.isEmpty && allBooks.isNotEmpty
                        ? const Center(child: Text('Aucun livre ne correspond à la recherche.'))
                        : books.isEmpty
                        ? Center(child: Padding(
                            padding: const EdgeInsets.all(24),
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                const Icon(Icons.menu_book_outlined,
                                  size: 74, color: DomoliaColors.goldDark),
                                const SizedBox(height: 18),
                                const Text('Votre bibliothèque est vide',
                                  style: TextStyle(fontSize: 20,
                                    color: DomoliaColors.goldLight)),
                                const SizedBox(height: 10),
                                const Text(
                                  'Créez votre premier Livre ou importez '
                                  'une histoire partagée au format JSON.',
                                  textAlign: TextAlign.center,
                                ),
                                if (widget.library.error != null)
                                  Padding(padding: const EdgeInsets.all(12),
                                    child: Text(widget.library.error!)),
                              ],
                            ),
                          ))
                        : GridView.builder(
                            key: const ValueKey('booksGrid'),
                            padding: const EdgeInsets.all(16),
                            gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                               // Preserve full-sized action targets on narrow phones.
                               crossAxisCount: MediaQuery.sizeOf(context).width < 385
                                   ? 1
                                   : ((MediaQuery.sizeOf(context).width - 20) ~/ 182),
                               mainAxisSpacing: 16,
                               crossAxisSpacing: 12,
                               childAspectRatio: MediaQuery.sizeOf(context).width < 385
                                   ? 0.86 : 0.75,
                             ),
                             itemCount: books.length,
                            itemBuilder: (context, index) {
                              final book = books[index];
                              return Card(
                                key: ValueKey('book-${book.id}'),
                                color: DomoliaColors.surface,
                                clipBehavior: Clip.antiAlias,
                                child: Column(children: [
                                  Expanded(
                                    child: InkWell(
                                      onTap: () => widget.onOpen(book),
                                      child: SizedBox(
                                        width: double.infinity,
                                        child: BookCover(book: book),
                                      ),
                                    ),
                                  ),
                                  Padding(
                                    padding: const EdgeInsets.fromLTRB(8, 8, 8, 0),
                                    child: Text(book.title,
                                      maxLines: 2,
                                      overflow: TextOverflow.ellipsis,
                                      textAlign: TextAlign.center,
                                      style: const TextStyle(
                                        fontSize: 16,
                                        fontWeight: FontWeight.bold,
                                        color: DomoliaColors.goldLight,
                                      )),
                                  ),
                                  Wrap(
                                     alignment: WrapAlignment.center,
                                     children: [
                                       IconButton(
                                        tooltip: 'Ouvrir ${book.title}',
                                        onPressed: () => widget.onOpen(book),
                                        constraints: const BoxConstraints(minWidth: 48, minHeight: 48),
                                        padding: EdgeInsets.zero,
                                        icon: const Icon(Icons.tune_rounded),
                                      ),
                                      IconButton(
                                        tooltip: 'Exporter ${book.title}',
                                        onPressed: () => exportBookFile(book, _message),
                                        constraints: const BoxConstraints(minWidth: 48, minHeight: 48),
                                        padding: EdgeInsets.zero,
                                        icon: const Icon(Icons.file_download_outlined),
                                      ),
                                      IconButton(
                                        tooltip: 'Supprimer ${book.title}',
                                        onPressed: () => _delete(book),
                                        constraints: const BoxConstraints(minWidth: 48, minHeight: 48),
                                        padding: EdgeInsets.zero,
                                        icon: const Icon(Icons.delete_outline),
                                      ),
                                    ],
                                  ),
                                ]),
                              );
                            },
                          ),
              ),
            ],
          ),
        );
      },
    );
  }
}

class BookCover extends StatelessWidget {
  const BookCover({super.key, required this.book});
  final BookDefinition book;

  @override
  Widget build(BuildContext context) {
    if (book.coverBase64 != null) {
      return Image.memory(
        base64Decode(book.coverBase64!),
        fit: BoxFit.cover,
        gaplessPlayback: true,
        semanticLabel: 'Couverture de ${book.title}',
      );
    }
    return ColoredBox(
      color: DomoliaColors.raisedSurface,
      child: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.auto_stories_rounded,
              size: 58, color: DomoliaColors.goldDark),
            const SizedBox(height: 12),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 8),
              child: Text(book.title, textAlign: TextAlign.center,
                maxLines: 3, overflow: TextOverflow.ellipsis,
                style: const TextStyle(color: DomoliaColors.goldLight)),
            ),
          ],
        ),
      ),
    );
  }
}
