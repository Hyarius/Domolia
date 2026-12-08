# Domolia 3 — infrastructure V1

Reprise du code Flutter de Domolia V1 (7b63e7e3579d). L'infrastructure V1 est conservée : profils IA chiffrés, client OpenAI-compatible et ChatGPT, catalogue, test de connexion, logs, mise à jour Android et publication signée.

La bibliothèque simplifiée stocke uniquement un titre et une conversation brute par livre. Aucun moteur narratif, formatage, image, outil ni prompt système ajouté par l'application. Les données des anciens livres ne sont ni lues ni supprimées : le nouveau fichier de bibliothèque est distinct. L'identifiant Android V1 est conservé pour retrouver les profils sécurisés et la signature permanente. Le canal de mise à jour V3 est initialisé depuis le canal de compilation, indépendamment de l'ancien canal.

## Vérification
```sh
flutter create --no-pub --platforms=android --org=fr.domolia --project-name=domolia .
python3 tool/configure_android_updates.py
python3 tool/install_launcher_icon.py
flutter pub get
flutter analyze
flutter test
```

Ouvrir Paramètres > Intelligence artificielle. Un nouveau profil OpenRouter peut être créé sans réutiliser une clé d'un autre fournisseur. Renseigner la clé, charger le catalogue, choisir un modèle et tester la connexion (appel potentiellement facturé). Ouvrir un livre puis envoyer un message. Le mode streaming réutilise le transport V1. Les tours ne sont enregistrés que lorsqu'une réponse complète a été reçue et sauvegardée. Les tests utilisent des fournisseurs simulés, pas de clé réelle.
