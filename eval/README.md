# Évaluation de la préversion

Les tests Chromium traversent le parcours de production avec des réponses de transport contrôlées. Les rapports du répertoire reports proviennent d’inférences CPU réelles. Le corpus contient neuf situations. Le rappel lointain utilise un historique préparé de 36 tours. Ce protocole ne constitue pas une partie de 36 tours générés de bout en bout.

## Narration

Le pilote Qwen2.5-3B-Instruct Q4_K_M a rejeté ses cinq essais. Il modifiait les citations, se trompait de détenteur ou refusait le passage à la relecture. Le système attribue désormais des identifiants aux extraits et conserve directement le texte original. Les rapports conservent les textes du narrateur même quand le tour a été rejeté.

Lors du deuxième essai, Qwen3-4B-Instruct-2507 a produit un texte pour la scène du guichet mais y a imposé au joueur une conclusion et une intention. Des fiches existantes ont aussi été recopiées dans la liste des découvertes. Ces observations ont motivé un contrôle de l’autonomie et la reconnaissance explicite d’une fiche déjà connue. Les interruptions du serveur local figurent parmi les résultats. Un passage publié par le moteur peut encore mériter une mauvaise appréciation littéraire.

Pour reproduire, exposer un modèle via Chat Completions, indiquer DOMOLIA_EVAL_BASE, DOMOLIA_EVAL_MODEL et, si nécessaire, DOMOLIA_EVAL_KEY. Exécuter `node eval/live.mjs`. DOMOLIA_EVAL_CASES sélectionne les identifiants de scenarios.json, DOMOLIA_EVAL_OUTPUT désigne la sortie. Les essais locaux utilisent llama.cpp b12738, une graine de 41 et une température de 0,1. Les rapports identifient le rôle, la latence et la sortie. Pour une lecture humaine en aveugle, masquer le modèle, comparer deux réponses à la même initiative et annoter la phrase qui fait préférer l’une d’elles. Les dimensions sont le naturel, la réponse à la demande, la voix, la continuité, les répétitions et le contrôle du joueur. Aucune appréciation humaine indépendante n’a été recueillie.

## Illustration

La couverture originale sert de portrait de référence à Alma. Le scénario demande qu’elle tende une enveloppe et que sa tasse rouge repose sur le comptoir. Le prompt de production est reproductible avec `node eval/visuel/prompt.mjs`. Le moteur local SD-Turbo, poids Green-Sky sd_turbo-f16-q8_0, utilise le portrait en entrée, 384 × 512 pixels, graine 41, Euler A, quatre étapes, force 0,7 et CFG 1. Le fichier visuel/scene.webp conserve le résultat. Cette épreuve utilise le compilateur de prompt de production et un moteur local en ligne de commande. Le chemin HTTP OpenRouter avec référence est couvert séparément par le test mobile.

À la lecture de l’image, les cheveux gris, les lunettes et le ciré ocre restent reconnaissables. La position du bras a changé, mais la remise de l’enveloppe et la tasse posée ne sont pas lisibles. **Scène rejetée pour l’action et les accessoires.** Le contrôle multimodal de l’application est configurable. Sa fiabilité sur des appels commerciaux et la préférence humaine entre modèles restent à mesurer.

## Dernière série ciblée

`reports/final.json` conserve trois essais Qwen3 après les premières corrections. À la question du guichet, Alma indique midi puis développe une intrigue qui alourdit la réponse. La scène du secret est rejetée après la seconde relecture. Le rappel retrouve Écume-47 mais invente aussi Mareille-23, et la relecture du modèle l’accepte. À la suite de ce dernier résultat, le moteur contrôle localement les identifiants concurrents sans source lors d’une demande de rappel d’un code établi. Un test rejoue la divergence exacte. Ce garde-fou porte sur les codes alphanumériques, la cohérence générale continue de dépendre de la qualité du modèle choisi.
