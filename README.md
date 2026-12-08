# Domolia V3

Retour à Flutter/Dart, comme la V1. Cette première version est exclusivement un client textuel OpenRouter.

- Saisir une clé API OpenRouter et un identifiant de modèle (par défaut openrouter/auto).
- Les paramètres sont enregistrés dans Flutter Secure Storage (Android Keystore).
- Envoyer des messages, lire les réponses brutes et recommencer une conversation.
- Le contexte complet est envoyé à chaque tour ; pas de prompt système, d'image, de Markdown, de JSON narratif ni d'outil.
- La conversation reste en mémoire pendant la session. En cas d'échec, le brouillon et le contexte confirmé sont conservés.
- Les appels utilisent HTTPS, sans streaming pour cette première étape. Les réponses tronquées sont signalées.
- Les messages sont transmis à OpenRouter et au fournisseur du modèle ; des frais peuvent s'appliquer.

## Développement

```sh
flutter create --no-pub --platforms=android --org=fr.domolia.v3 --project-name=domolia .
python3 tool/configure_android.py
flutter pub get
flutter analyze
flutter test
flutter build apk --debug
```

La préversion Android utilise un identifiant distinct de la V1 et de la V2 pour ne pas écraser leurs données. Les tests simulent les appels IA : un essai avec une clé réelle demeure nécessaire.
