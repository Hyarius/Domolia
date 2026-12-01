/// Output syntax for the RAW theatrical narrator. The local decoder
/// validates the actual markers; no extra model pass is needed.
const theatricalNarratorProtocol = '''
SCRIPT THÉÂTRAL (syntaxe technique uniquement). L'intervention du joueur a déjà eu lieu. Donne la réponse du monde.
@Nom seul sur une ligne, puis uniquement ses paroles à la ligne.
* seul sur une ligne, puis le récit à la ligne.
--- seul marque une ellipse. Chaque bloc contient du texte.''';

/// Added only for Suggestions/Automatic; absent in Disabled mode.
const theatricalIllustrationInstruction =
    'Pour une arrivée, découverte ou scène visuelle marquante, propose '
    'au plus un [IMAGE] sur sa propre ligne, puis une description brève '
    'et visible. Pas de répétition. N’invente ni fait, secrets, possession '
    'ni action du joueur. Sinon, aucun [IMAGE].';
