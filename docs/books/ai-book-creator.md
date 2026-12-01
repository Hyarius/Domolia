# Création et modification de Livres avec l'IA

Depuis la bibliothèque, **Créer avec l'IA** ouvre le même assistant que
**Modifier avec l'IA** dans l'éditeur d'un Livre existant. Un prompt libre
décrit le canon à produire ou les changements à apporter. Le profil de
création et le budget de sortie sont configurables dans les paramètres IA,
indépendamment du Narrateur et de la Mémoire. Le profil choisi dans
l'assistant vaut pour cette génération uniquement.

## Contrat et cycle de vie

- BookGenerationPrompt dérive le contrat structurel des objets sérialisés
  du modèle portable courant et ajoute les contraintes métier.
- BookGenerator transmet les instructions et, pour une modification,
  le canon complet sans couverture binaire, ni réglages locaux, ni Parties.
  Les secrets du Lore font partie du canon et sont transmis au fournisseur;
  l'interface l'annonce avant la génération.
- Le résultat doit être un objet complet au format domolia.book v3.
  L'importeur et les validateurs existants restent la source de vérité.
  Deux réparations automatiques au maximum sont permises en cas de JSON
  invalide; les erreurs réseau, authentification ou refus ne sont pas
  automatiquement réessayés.
- La sortie structurée native est utilisée pour les modèles OpenAI API
  gpt-4o, gpt-4o-mini et gpt-4.1 connus compatibles. Un refus HTTP 400
  explicitement associé au paramètre de format déclenche un repli vers
  la génération textuelle. Les autres transports (dont ChatGPT OSS)
  utilisent le contrat JSON textuel et la même validation locale.
- BookGenerationController conserve un brouillon non persistant.
  Affiner repart du dernier brouillon valide. Annuler invalide le résultat
  d'une demande en cours et empêche les réparations suivantes; un appel
  réseau déjà émis peut néanmoins finir et être facturé.
- BookGenerationPage présente les sections et les différences avant/après.
  Appliquer est le seul acte qui écrit le brouillon. Une erreur de sauvegarde
  conserve le brouillon. Aucun historique de génération n'est stocké.
- L'application attribue l'identifiant d'un nouveau Livre et conserve
  celui et la couverture d'un Livre existant. Les identifiants de Lore
  doivent rester stables; les références sont validées localement. Un
  brouillon d'édition est rejeté si le Livre a changé entre-temps.
- L'éditeur synchronise les champs avec le brouillon sauvegardé.
  Les Parties, mémoires, connexions, illustrations et historiques restent
  dans leurs tables locales. Le format portable et le schéma SQLite
  ne changent pas.

Les tests utilisent des fournisseurs simulés, sans requête IA réelle.
La limite du budget de sortie ChatGPT OSS reste celle de son transport;
il ne faut pas la présenter comme une garantie de coût.

## Échanges IA et délais

Le bouton « Voir les échanges IA » ouvre les requêtes HTTP réelles et les réponses brutes (SSE ou JSON), avec les clés API masquées. Il est disponible pendant et après une génération, y compris si elle échoue. La tentative, le temps écoulé et les octets reçus sont affichés pendant la génération. Les traces de la dernière génération ou correction restent en mémoire uniquement dans cet écran ; elles peuvent contenir le canon et ses secrets. Les fournisseurs de streaming sont utilisés lorsque le schéma natif n'est pas disponible ; le schéma natif reste prioritaire. Les délais de réponse et d'inactivité du transport sont portés à cinq minutes pour la création de Livre uniquement. Les délais de narration ne changent pas. Annuler empêche l'application d'une réponse tardive, sans garantir l'interruption immédiate de la requête réseau.
