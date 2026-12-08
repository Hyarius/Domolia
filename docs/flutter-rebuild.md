# Reconstruction Flutter de Domolia

Base : dernière révision Flutter V1, 7b63e7e3579d. Cette branche préserve ses livres, parties, mémoire, narrateur, illustrations, stockage SQLite, profils et mises à jour signées. Elle ne contient pas la coquille Java/JS de la V2.

## Première tranche

- Palette plus sobre, navigation et accueil modernisés, emblème historique conservé.
- Profil OpenRouter dédié, endpoint HTTPS et modèle auto préremplis, clé distincte.
- Protection des clés lors du changement de domaine, catalogue filtrant les sorties non textuelles.
- Normalisation des réponses SSE inattendues, arrêt au marqueur terminal, rejet des réponses tronquées ou en erreur.
- Tests simulés pour le transport et l'isolation des clés.
- Bibliothèque avec recherche et tri, lecture plus aérée et largeur de ligne adaptée aux grands écrans.
- Les réponses tardives d’une génération annulée ne peuvent plus écraser l’état d’une génération relancée. Test de régression ajouté.
- Conversation de test directe, accessible depuis les profils IA : texte brut, historique de session, streaming, arrêt et reprise, sans pipeline narratif ni modification des Livres. Tests indépendants.

## Suite de reconstruction à valider

- Revoir chaque écran (bibliothèque, éditeur, lecture, mémoire, réglages, illustrations) et ses états vide/chargement/erreur.
- Séparer la génération narrative de la présentation et réduire la dépendance au JSONificateur.
- Valider les transactions, la reprise des parties et les migrations V1 sans perte.
- Tester la continuité sur plusieurs scènes, les providers avec et sans outils, et la génération d'images.
- Exécuter flutter analyze, flutter test et la compilation Android signée ; effectuer une vérification réelle sur téléphone avec une clé fournie par le propriétaire.

Aucune clé réelle ni secret ajouté. Ne pas fusionner avant validation.
