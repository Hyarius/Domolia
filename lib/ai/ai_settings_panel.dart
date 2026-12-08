import 'package:material_ui/material_ui.dart';
import 'ai_controller.dart';
import 'ai_provider.dart';

class AiSettingsPanel extends StatefulWidget {
  const AiSettingsPanel({super.key, required this.controller});
  final AiConnectionController controller;
  @override
  State<AiSettingsPanel> createState() => _AiSettingsPanelState();
}
class _AiSettingsPanelState extends State<AiSettingsPanel> {
  final _base = TextEditingController();
  final _model = TextEditingController();
  final _key = TextEditingController();
  String? _error;
  bool _ready = false;
  bool _working = false;
  AiConnectionController get ai => widget.controller;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    await ai.initialize();
    if (!mounted) return;
    _reload();
    setState(() => _ready = true);
  }
  void _reload() {
    _base.text = ai.baseUrl;
    _model.text = ai.model;
    _key.clear();
  }

  @override
  void dispose() {
    _base.dispose();
    _model.dispose();
    _key.dispose();
    super.dispose();
  }

  Future<void> _run(Future<void> Function() action) async {
    if (_working || ai.busy) return;
    setState(() { _working = true; _error = null; });
    try {
      await action();
    } catch (_) {
      if (mounted) setState(() => _error = 'Opération impossible. Vérifiez la configuration.');
    } finally {
      if (mounted) setState(() => _working = false);
    }
  }

  Future<bool> _save() async {
    if (ai.selectedKind != AiProviderKind.customAi) return true;
    final next = Uri.tryParse(_base.text.trim());
    final old = Uri.tryParse(ai.baseUrl);
    if (ai.hasKey && _key.text.trim().isEmpty && next?.origin != old?.origin) {
      setState(() => _error = 'Pour changer de fournisseur, créez un nouveau profil ou saisissez sa propre clé.');
      return false;
    }
    final success = await ai.save(_base.text, _model.text, _key.text);
    if (success && mounted) _reload();
    return success;
  }

  Future<void> _addRouter() => _run(() async {
    if (!await ai.createProfile('OpenRouter')) return;
    await ai.save('https://openrouter.ai/api/v1', 'openrouter/auto', '');
    if (mounted) _reload();
  });

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: ai,
    builder: (context, _) {
      if (!_ready) return const Center(child: CircularProgressIndicator());
      final locked = ai.busy || _working;
      final custom = ai.selectedKind == AiProviderKind.customAi;
      return PopScope(
        canPop: !locked,
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            const Text('Profils de connexion', style: TextStyle(fontWeight: FontWeight.w600)),
            const SizedBox(height: 12),
            DropdownButton<String>(
              isExpanded: true,
              value: ai.selectedProfileId,
              items: [
                for (final profile in ai.profiles)
                  DropdownMenuItem(value: profile.id, child: Text(profile.name)),
              ],
              onChanged: locked ? null : (id) {
                if (id != null) {
                  _run(() async {
                    await ai.selectProfile(id);
                    if (mounted) _reload();
                  });
                }
              },
            ),
            OutlinedButton.icon(
              onPressed: locked ? null : _addRouter,
              icon: const Icon(Icons.add),
              label: const Text('Ajouter un profil OpenRouter'),
            ),
            const SizedBox(height: 12),
            DropdownButton<AiProviderKind>(
              value: ai.selectedKind, isExpanded: true,
              items: const [
                DropdownMenuItem(value: AiProviderKind.customAi, child: Text('API compatible OpenAI')),
                DropdownMenuItem(value: AiProviderKind.chatGpt, child: Text('Compte ChatGPT')),
              ],
              onChanged: locked ? null : (kind) {
                if (kind != null) {
                  _run(() async {
                    await ai.setProviderKind(kind);
                    if (mounted) _reload();
                  });
                }
              },
            ),
            if (custom) ...[
              const SizedBox(height: 12),
              TextField(controller: _base, enabled: !locked, autocorrect: false,
                decoration: const InputDecoration(labelText: 'URL de l’API')),
              const SizedBox(height: 12),
              TextField(controller: _key, enabled: !locked, obscureText: true,
                autocorrect: false, enableSuggestions: false,
                decoration: InputDecoration(labelText: 'Clé API',
                  helperText: ai.hasKey ? 'Clé enregistrée (vide pour la conserver)' : 'Clé non renseignée')),
              const SizedBox(height: 12),
              TextField(controller: _model, enabled: !locked, autocorrect: false,
                decoration: const InputDecoration(labelText: 'Identifiant du modèle')),
              TextButton(onPressed: locked || !ai.hasKey ? null : () => _run(() async {
                await ai.removeKey();
                if (mounted) _reload();
              }), child: const Text('Supprimer la clé')),
              FilledButton(onPressed: locked ? null : () => _run(() async { await _save(); }),
                child: const Text('Enregistrer')),
            ] else ...[
              OutlinedButton(onPressed: locked ? null : () => _run(ai.connectChatGpt),
                child: const Text('Connecter ChatGPT')),
              TextButton(onPressed: locked ? null : () => _run(ai.disconnectChatGpt),
                child: const Text('Déconnecter ChatGPT')),
              Text('Modèle : ${ai.model}'),
            ],
            const SizedBox(height: 16),
            OutlinedButton.icon(
              onPressed: locked ? null : () => _run(() async {
                if (await _save()) await ai.loadModels();
                if (mounted) _reload();
              }),
              icon: const Icon(Icons.list),
              label: const Text('Charger les modèles'),
            ),
            if (ai.models.isNotEmpty)
              DropdownButton<String>(
                isExpanded: true,
                value: ai.models.any((m) => m.id == _model.text) ? _model.text : null,
                hint: const Text('Choisir un modèle'),
                items: [
                  for (final model in ai.models)
                    DropdownMenuItem(value: model.id, child: Text(model.id, overflow: TextOverflow.ellipsis)),
                ],
                onChanged: locked ? null : (id) {
                  if (id == null) return;
                  _run(() async {
                    if (custom) {
                      _model.text = id;
                      await _save();
                    } else {
                      await ai.selectChatGptModel(id);
                      if (mounted) _reload();
                    }
                  });
                },
              ),
            const SizedBox(height: 12),
            FilledButton.tonalIcon(
              onPressed: locked ? null : () => _run(() async {
                if (await _save()) await ai.testConnection();
              }),
              icon: const Icon(Icons.wifi_tethering),
              label: const Text('Tester la connexion'),
            ),
            const Text('Le test peut consommer des crédits.', style: TextStyle(fontSize: 12)),
            if (locked) const LinearProgressIndicator(),
            const SizedBox(height: 12),
            Text(switch (ai.status) {
              AiConnectionStatus.untested => 'Connexion non testée',
              AiConnectionStatus.testing => 'Test en cours',
              AiConnectionStatus.connected => 'Connexion réussie',
              AiConnectionStatus.invalid => 'Échec de connexion',
            }),
            if (ai.testReply != null) SelectableText(ai.testReply!),
            if (ai.statusError != null) SelectableText(ai.statusError!),
            if (ai.message != null) Text(ai.message!),
            if (_error != null) Text(_error!),
          ],
        ),
      );
    },
  );
}
