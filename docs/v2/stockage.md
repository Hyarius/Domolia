# Contrats V2

Un Livre au format minimal se lit ainsi.

```json
{"version":2,"premise":"Une seule cabine téléphonique fonctionne encore.","cast":[{"id":"lou","name":"Lou"}]}
```

Le validateur exécutable est dans `app/domain.js`. Les champs texte facultatifs sont title, lore, voice, art et cover. Les listes rules, places, groups, relations, history, threads, secrets et openings contiennent des textes. Les fiches de cast exigent id et name. Elles peuvent préciser identity, appearance, motives, voice, knowledge, secrets et references. Ces trois derniers champs sont des listes. Les références désignent des médias locaux ou une couverture embarquée.

| Collection IndexedDB | Rôle et invariant |
|---|---|
| books | Identifiant stable, révision, définition et opérations d’origine. Un brouillon doit toujours indiquer la révision sur laquelle il repose. |
| drafts | Proposition indépendante. Un échec du fournisseur conserve la version publiée. |
| runs | Instantané du canon, tours ordonnés, corrections ancrées, coulisses et illustrations. Chaque écriture vérifie la révision attendue dans la transaction. |
| media | Octets d’image en URL de données. Le média généré et son rattachement à la partie sont validés ensemble. |
| ops, calls | Cycle de l’opération et requêtes associées, incluant les essais rejetés. Une opération abandonnée au redémarrage devient interrompue. |
| settings | Routage et préférences. Les clés des services passent par le coffre Android. |

La mémoire conserve le détenteur, les témoins, le type, la clé d’état, le passage et sa citation exacte. Une opinion relève de son détenteur. Les faits objectifs restent accessibles au directeur. Une clé d’état répétée produit une succession explicite. Une variante copie le préfixe et les corrections déjà présentes à cet instant. Les coulisses et les images postérieures restent consultables dans la partie originale.

Une reprise réseau relance une nouvelle opération depuis les entrées enregistrées si la révision correspond encore. Les appels déjà facturés peuvent donc être facturés à nouveau. L’application montre les deux opérations. Le ZIP exporte les rubriques cochées et conserve les fichiers visuels séparément. Les traces HTTP brutes, facultatives, peuvent révéler tout le contexte narratif envoyé.
