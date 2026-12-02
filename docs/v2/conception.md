# Domolia V2 · carnet de conception

## L'expérience à protéger

Lina a prêté une clé mardi. Si le joueur revient le vendredi, elle peut la réclamer. Son frère, absent mardi, peut demander à quoi elle sert. Si le joueur réécrit le prêt, la clé doit retrouver son état précédent et les illustrations du vendredi doivent rester sur l'ancienne branche. Ce cas traverse les trois frontières du produit : canon d'auteur, événements de partie et perspective d'un personnage.

## Décisions avant implémentation

| Question | Options et contreparties | Décision |
|---|---|---|
| Client Android | Compose donne accès aux composants natifs. Flutter offre son propre moteur de rendu. Une édition littéraire en HTML permet une composition typographique adaptative, des formulaires accessibles et les mêmes scénarios exécutables en navigateur. | Coquille Android Java, WebView d'assets embarqués, moteur métier en modules ES. Le réseau, les secrets et la remise de fichiers passent par Android. Pas de service hébergé par Domolia. |
| Tour de jeu | Un seul narrateur produit vite du texte mais mélange décisions, prose et faits. Un acteur par PNJ augmente les divergences et fragmente les dialogues. | Mise en scène structurée, prose libre, lecture critique et extraction sourcée avant publication. Révision ciblée si le critique repère une entorse. |
| Mémoire | Une fenêtre glissante perd le passé. Un index vectoriel rapproche des formulations mais ne tranche ni la date ni le détenteur d'une croyance. | Journal ordonné, faits typés, clés de succession, détenteurs et citations. Projection déterministe, recherche lexicale complémentaire sur l'historique. Évaluer les embeddings sur des rappels paraphrasés avant d'ajouter un modèle. |
| Stockage | SQLite natif imposerait de dupliquer la couche de test ou de traverser le pont pour chaque projection. Des fichiers indépendants exposent aux demi-écritures. | IndexedDB, objets séparés et transactions avec révisions attendues. Les opérations inachevées portent un état explicite au prochain lancement. |
| Illustration | Un prompt isolé dérive sur la tenue et la morphologie. Un portrait figé ne décrit pas l'action. | Plan visible structuré, fiche par sujet, état situé dans le temps, références image si le modèle les accepte. Contrôle multimodal optionnel suivi d'une décision du lecteur. |
| Écriture collaborative | Refaire tout un livre pour une retouche peut effacer des sections intactes. | Brief, proposition de changements par champ, contrôle structurel, comparaison avant application sous condition de révision. |
| Réécriture | Modifier un message en place laisserait des souvenirs futurs et détruirait le texte original. | Nouvelle partie dérivée du préfixe validé, nouvelle extraction puis poursuite. |

## Relations

```mermaid
classDiagram
Book "1" --> "*" Run : instantané au départ
Run "1" --> "*" Turn
Turn "1" --> "*" Fact : citation
Run "1" --> "*" Aside
Turn "1" --> "*" Illustration
Operation "1" --> "*" Call
Call --> Operation : diagnostic
```

```mermaid
sequenceDiagram
participant L as Lecteur
participant M as Moteur
participant F as Fournisseur
participant D as Stockage
L->>M: Proposer une action
M->>D: Journaliser et lire la révision
M->>F: Préparer la scène avec les perspectives
M->>F: Écrire le passage
M->>F: Contrôler et extraire les faits cités
opt Violation de continuité ou d'autonomie
M->>F: Réviser puis contrôler à nouveau
end
M->>D: Valider tour et souvenirs ensemble
D-->>L: Afficher le passage
```

## Interface sur téléphone

L'accueil est une bibliothèque éditoriale. La reprise de lecture précède les fiches des univers. Dans la liseuse, chaque initiative du lecteur précède un passage en caractères de livre. Le champ d'action reste à portée de pouce. Un menu donne accès à la mémoire, aux coulisses et au dossier de diagnostic. L'atelier ouvre une proposition à relire avant enregistrement. L'espace technique dispose de ses propres écrans.

## Investigation fournisseurs

Le contrat Chat Completions fournit du texte, un état de fin, des appels d'outil et parfois des compteurs. Le transport SSE doit assembler les événements avant de décoder les deltas, détecter les erreurs en cours de flux et rejeter une interruption. Le support du schéma varie selon le modèle et la route. Le catalogue image OpenRouter expose les entrées et les paramètres acceptés dont les références. Ces métadonnées et une requête réelle vérifient deux propriétés différentes. Un essai manuel utilise les identifiants du lecteur, les tests techniques des transcriptions synthétiques, et les évaluations littéraires des modèles identifiés.

- https://platform.openai.com/docs/api-reference/chat/create
- https://openrouter.ai/docs/api/reference/streaming
- https://openrouter.ai/docs/api/api-reference/images/list-image-models
- https://openrouter.ai/docs/api/api-reference/images/list-image-model-endpoints
- https://developer.android.com/privacy-and-security/keystore

## Critères de revue

Le prêt de la clé, la question directe, le mensonge connu d'un seul acteur, une conversation ordinaire, une reprise ancienne et deux scènes illustrées du même personnage servent de points de comparaison. L'intégrité transactionnelle se teste automatiquement. La qualité littéraire demande des passages à lire et une justification du jugement. Une validation visuelle demande à voir l'image et sa référence.

## Écrans de la préversion

Ces captures viennent du parcours de test en fenêtre mobile de 390 × 844. La lecture présente le texte synthétique du test d’interface.

![Bibliothèque sur téléphone](ecrans/bibliotheque.webp)
![Lecture sur téléphone](ecrans/lecture.webp)
