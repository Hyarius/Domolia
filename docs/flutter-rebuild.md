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

## Limites de création de Livres

Un clic déclenche une seule requête (sans réparation automatique). Le budget demandé est plafonné à 8192 tokens, y compris pour un ancien réglage. Le transport surveille le raisonnement (2048 caractères ou 512 fragments), le premier texte (45 secondes) et la durée totale (120 secondes) et annule la connexion HTTP. OpenRouter et OpenUncensored reçoivent leurs paramètres documentés de désactivation du raisonnement en mode automatique (`reasoning.enabled: false` et `reasoning_effort: none`) ; aucun paramètre non documenté n’est envoyé aux autres fournisseurs génériques. La prise en compte effective par chaque modèle et fournisseur amont reste à vérifier. La limite locale en caractères ne constitue pas un compteur de tokens. ChatGPT via abonnement ne prend pas en charge le champ de budget de sortie ; les garde-fous locaux s’appliquent. Un brouillon invalide n’est jamais sauvegardé ni relancé sans action du joueur. Les coûts déjà engagés en amont restent facturables.
