# Domolia V2

Domolia est une liseuse de fiction interactive pour Android 9 et versions ultérieures. Un Livre définit un univers. Chaque Partie en prend un instantané et conserve sa propre histoire. Le paquet Android est `fr.domolia.editions`.

## Première partie

1. Installer l’APK de préversion. Ouvrir **Réglages** et enregistrer une clé chez le fournisseur choisi.
2. Choisir les modèles par rôle, ou charger la sélection OpenRouter puis enregistrer. L’envoi d’une initiative déclenche plusieurs appels facturés par le fournisseur. Les compteurs et les coûts déclarés sont accessibles dans **Activité IA**.
3. Depuis **Bibliothèque**, ouvrir *La dernière levée*, commencer une partie et demander à Alma à quelle heure part le courrier.
4. Dans **Mémoire**, ouvrir la source d’un fait. Dans **Coulisses**, demander pourquoi le personnage a répondu ainsi. Pour explorer une autre issue, utiliser **Reprendre / modifier**.
5. Pour son propre univers, choisir **Créer un livre** ou décrire une idée à l’atelier IA. Relire les différences puis enregistrer.

## Développement

Le domaine et la présentation sont des modules ES embarqués. La coquille Android fournit le transport HTTPS, Android Keystore et la remise des exports au sélecteur de documents. Aucune clé fournisseur n’est intégrée.

- `npm test` exécute les tests de domaine et de transport.
- `npm ci --prefix tests/browser`, puis `cd tests/browser && npx playwright install chromium`. Depuis la racine, `node tests/browser/mobile.cjs` exerce le parcours mobile. Une installation de Chromium existante peut être indiquée via `CHROMIUM`.
- `npm run serve` ouvre la prévisualisation web sur le port 4173. Dans un navigateur les clés restent en mémoire et les appels dépendent du CORS du fournisseur.
- Avec Java 21, Android SDK Platform 35 et Build Tools 35.0.0, `bash scripts/build-android.sh` produit et vérifie l’APK dans `build/android/dist`. Une compilation locale utilise une clé de préversion locale. Le canal GitHub utilise la clé permanente du dépôt.
- `bash scripts/android-smoke.sh` installe l’APK sur un appareil ADB et vérifie que la bibliothèque est accessible à l’écran.

## Documents de revue

- [Vision, décisions et diagrammes](docs/v2/conception.md)
- [Contrats de stockage et comportement de reprise](docs/v2/stockage.md)
- [Évaluations et limites observées](eval/README.md)
