import 'dart:convert';

import 'package:material_ui/material_ui.dart';

import '../ai/ai_controller.dart';
import '../ai/ai_task_routing.dart';
import 'book_definition.dart';
import 'book_generation_controller.dart';
import 'book_generation_prompt.dart';

/// The caller owns persistence. A failed save keeps the draft open.
class BookGenerationPage extends StatefulWidget {
  const BookGenerationPage({super.key, required this.ai,
    required this.routing, required this.onApply, this.source});
  final AiConnectionController ai;
  final AiTaskRouting routing;
  final BookDefinition? source;
  final Future<void> Function(BookDefinition) onApply;

  @override
  State<BookGenerationPage> createState() => _BookGenerationPageState();
}

class _BookGenerationPageState extends State<BookGenerationPage> {
  late final BookGenerationController _controller;
  final _instructions = TextEditingController();
  String? _profile;
  String? _error;
  bool _ready = false;
  bool _applying = false;

  @override
  void initState() {
    super.initState();
    _controller = BookGenerationController(ai: widget.ai,
      routing: widget.routing, source: widget.source)..addListener(_changed);
    _load();
  }

  void _changed() {
    if (mounted) setState(() {});
  }

  Future<void> _load() async {
    try {
      await widget.ai.initialize();
      await widget.routing.initialize();
      if (!mounted) return;
      setState(() {
        _profile = widget.routing.profileFor(AiNarrativeTask.bookCreator)
            ?? widget.ai.selectedProfileId;
        _ready = true;
        _error = null;
      });
    } catch (_) {
      if (mounted) setState(() => _error = 'Configuration IA inaccessible.');
    }
  }

  @override
  void dispose() {
    _controller.removeListener(_changed);
    _controller.dispose();
    _instructions.dispose();
    super.dispose();
  }

  Future<void> _generate() async {
    final profile = _profile;
    final prompt = _instructions.text.trim();
    if (profile == null || prompt.isEmpty) return;
    // Hide the keyboard so the resulting draft and actions remain visible.
    FocusScope.of(context).unfocus();
    setState(() => _error = null);
    final previous = _controller.draft;
    await _controller.generate(prompt, profile);
    if (mounted && !identical(previous, _controller.draft)) {
      setState(_instructions.clear);
    }
  }

  Future<void> _apply() async {
    final draft = _controller.draft;
    if (draft == null || _controller.busy || _applying) return;
    setState(() { _applying = true; _error = null; });
    try {
      await widget.onApply(draft);
      if (mounted) Navigator.pop(context, draft);
    } catch (_) {
      if (mounted) {
        setState(() {
          _applying = false;
          _error = 'Impossible de sauvegarder le Livre. Le brouillon est conservé.';
        });
      }
    }
  }

  Widget _preview(BookDefinition draft) {
    final before = widget.source == null
        ? <String, Object?>{} : BookGenerationPrompt.portable(widget.source!);
    final after = BookGenerationPrompt.portable(draft);
    final oldLore = before['lore'] as Map? ?? {};
    final newLore = after['lore'] as Map;
    const sections = {
      'title': 'Titre', 'tags': 'Tags', 'narrative': 'Narration',
      'openingMessages': 'Ouvertures', 'illustration': 'Illustrations',
    };
    const lore = {
      'global': 'Lore global', 'characters': 'Personnages',
      'places': 'Lieux', 'scenarios': 'Scénarios', 'events': 'Événements',
    };
    Widget section(String title, Object? oldValue, Object? newValue) {
      final changed = jsonEncode(oldValue) != jsonEncode(newValue);
      String? counts;
      if (oldValue is List && newValue is List &&
          [...oldValue, ...newValue].every((item) => item is Map &&
              item['id'] is String)) {
        final oldById = {for (final item in oldValue) item['id']: item};
        final newById = {for (final item in newValue) item['id']: item};
        final added = newById.keys.where((id) => !oldById.containsKey(id)).length;
        final removed = oldById.keys.where((id) => !newById.containsKey(id)).length;
        final modified = newById.keys.where((id) => oldById.containsKey(id) &&
            jsonEncode(oldById[id]) != jsonEncode(newById[id])).length;
        if (changed) {
          counts = '$added ajout(s), $removed suppression(s), '
              '$modified modification(s)';
        }
      }
      return ExpansionTile(
        title: Text(title),
        subtitle: Text(counts ?? (widget.source == null ? 'Nouveau'
            : changed ? 'Modifié' : 'Inchangé')),
        children: [
          if (widget.source != null && changed)
            _jsonBlock('Avant', oldValue),
          _jsonBlock('Proposition', newValue),
        ],
      );
    }
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const Divider(),
      Text(draft.title, style: Theme.of(context).textTheme.titleLarge),
      const Text('Vérifiez les sections avant de sauvegarder.'),
      for (final item in sections.entries)
        section(item.value, before[item.key], after[item.key]),
      for (final item in lore.entries)
        section(item.value, oldLore[item.key], newLore[item.key]),
    ]);
  }

  Widget _jsonBlock(String title, Object? value) => Padding(
    padding: const EdgeInsets.all(12),
    child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Text(title, style: const TextStyle(fontWeight: FontWeight.bold)),
      SelectableText(const JsonEncoder.withIndent('  ').convert(value)),
    ]),
  );

  Future<void> _viewExchanges() => showModalBottomSheet<void>(
    context: context, isScrollControlled: true, showDragHandle: true,
    builder: (sheetContext) => SafeArea(
      child: FractionallySizedBox(heightFactor: 0.88,
        child: AnimatedBuilder(animation: _controller, builder: (context, _) {
          final exchanges = _controller.exchanges;
          return Column(children: [
            Padding(padding: const EdgeInsets.symmetric(horizontal: 16),
              child: Row(children: [
                const Expanded(child: Text('Appels IA du Livre',
                  style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold))),
                IconButton(tooltip: 'Fermer',
                  onPressed: () => Navigator.pop(sheetContext),
                  icon: const Icon(Icons.close)),
              ])),
            const Padding(padding: EdgeInsets.all(12),
              child: Text('Requêtes et réponses réelles, clés API masquées. '
                'Le Lore et ses secrets peuvent être visibles. '
                'Ces traces restent dans cet écran.')),
            if (_controller.busy) const LinearProgressIndicator(),
            if (_controller.error != null)
              Padding(padding: const EdgeInsets.all(12),
                child: Text(_controller.error!)),
            Expanded(child: exchanges.isEmpty
              ? const Center(child: Text('Aucun échange HTTP capturé.'))
              : ListView.builder(itemCount: exchanges.length,
                  itemBuilder: (context, index) {
                    final exchange = exchanges[index];
                    final status = exchange.cancelled ? 'Annulé'
                        : exchange.completedAtUtc == null ? 'En cours'
                        : exchange.error != null || (exchange.statusCode ?? 0) >= 400
                            ? 'Échec' : 'Terminé';
                    return ExpansionTile(
                      key: ValueKey('bookGenerationExchange-$index'),
                      title: Text('Appel ${index + 1} · ${exchange.stage}'),
                      subtitle: Text('${exchange.provider} · $status · '
                          'HTTP ${exchange.statusCode ?? "—"} · '
                          '${exchange.totalResponseBytes} octets'),
                      childrenPadding: const EdgeInsets.all(16),
                      children: [SelectableText(exchange.exportJson(),
                        key: ValueKey('bookGenerationExchangeBody-$index'))],
                    );
                  })),
          ]);
        }))),
  );

  @override
  Widget build(BuildContext context) {
    final busy = _controller.busy || _applying;
    final profiles = widget.ai.profiles.where((p) =>
        p.model.isNotEmpty && !AiConnectionController.isImageModel(p.model))
        .toList();
    final chosen = profiles.any((p) => p.id == _profile) ? _profile : null;
    final draft = _controller.draft;
    final error = _error ?? _controller.error;
    return PopScope(
      canPop: !_applying,
      child: Scaffold(
        appBar: AppBar(title: Text(widget.source == null
            ? 'Créer un Livre avec l’IA' : 'Modifier le Livre avec l’IA'),
          actions: [IconButton(key: const ValueKey('bookGenerationTrace'),
            tooltip: 'Voir les échanges IA', onPressed: _viewExchanges,
            icon: const Icon(Icons.receipt_long))]),
        body: SafeArea(child: ListView(
          key: const ValueKey('bookGenerationScroll'),
          padding: const EdgeInsets.all(16),
          children: [
            if (!_ready && _error == null) const LinearProgressIndicator(),
            if (!_ready && _error != null)
              OutlinedButton(onPressed: _load, child: const Text('Réessayer')),
            if (_ready) ...[
              DropdownButtonFormField<String>(
                key: ValueKey('bookGenerationProfile-$chosen'),
                initialValue: chosen, isExpanded: true,
                decoration: const InputDecoration(labelText: 'Profil IA'),
                items: [for (final p in profiles)
                  DropdownMenuItem(value: p.id, child: Text(p.name,
                    overflow: TextOverflow.ellipsis))],
                onChanged: busy ? null : (value) =>
                    setState(() => _profile = value),
              ),
              if (chosen == null)
                const Text('Configurez ou sélectionnez un profil IA textuel.'),
              const SizedBox(height: 12),
              Text('Les instructions et le canon sont envoyés au fournisseur. '
                  'Une seule requête, budget de sortie demandé : '
                  '${widget.routing.generationFor(AiNarrativeTask.bookCreator).bookCreatorBudget} '
                  'tokens maximum. Aucune correction automatique. '
                  'Le fournisseur peut facturer les tokens déjà générés. '
                  'Si le modèle bloque, la génération est interrompue.'),
              const SizedBox(height: 12),
              TextField(
                key: const ValueKey('bookGenerationInstructions'),
                controller: _instructions, enabled: !busy,
                minLines: 5, maxLines: 12,
                decoration: InputDecoration(
                  labelText: draft == null ? 'Décrivez votre Livre'
                      : 'Instructions supplémentaires',
                  border: const OutlineInputBorder(),
                ),
                onChanged: (_) => setState(() {}),
              ),
              const SizedBox(height: 12),
              FilledButton.icon(
                key: const ValueKey('bookGenerationRun'),
                onPressed: busy || chosen == null ||
                    _instructions.text.trim().isEmpty ? null : _generate,
                icon: const Icon(Icons.auto_awesome),
                label: Text(draft == null ? 'Générer le Livre' : 'Affiner avec l’IA'),
              ),
              if (_controller.busy) ...[
                const LinearProgressIndicator(),
                Text('Génération 1/1 · '
                    '${DateTime.now().difference(_controller.startedAt!).inSeconds} s · '
                    '${_controller.exchanges.fold<int>(0, (total, e) => total + e.totalResponseBytes)} octets reçus'),
                TextButton(onPressed: _viewExchanges,
                  child: const Text('Voir les échanges IA')),
                TextButton(onPressed: _controller.cancel,
                  child: const Text('Annuler la génération')),
              ],
              if (draft != null) ...[
                _preview(draft),
                const SizedBox(height: 12),
                FilledButton(
                  key: const ValueKey('bookGenerationApply'),
                  onPressed: busy ? null : _apply,
                  child: Text(_applying ? 'Enregistrement…' : 'Appliquer'),
                ),
              ],
            ],
            if (error != null) Padding(padding: const EdgeInsets.all(8),
              child: Text(error, style: TextStyle(
                color: Theme.of(context).colorScheme.error))),
            TextButton(onPressed: _applying ? null : () => Navigator.pop(context),
              child: const Text('Annuler sans sauvegarder')),
          ],
        )),
      ),
    );
  }
}
