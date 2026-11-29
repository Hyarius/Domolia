/// Output syntax for the RAW theatrical narrator. The local decoder
/// validates the actual markers; no extra model pass is needed.
const theatricalNarratorProtocol = '''
SCRIPT THÉÂTRAL
L’intervention du joueur a déjà eu lieu. Marque chaque bloc de narration
(gestes, sons, décor) par une ligne *. Écris @Nom à chaque prise de parole,
puis > devant chaque ligne de dialogue ou SMS. --- seul marque une ellipse.

*
Le téléphone vibre.
@Camille
> Dis toujours.
''';

/// Added only for Suggestions/Automatic; absent in Disabled mode.
const theatricalIllustrationInstruction =
    'Pour une arrivée, découverte ou scène visuelle marquante, propose '
    'au plus un [IMAGE] sur sa propre ligne, puis une description brève '
    'et visible. Pas de répétition. N’invente ni fait, secrets, possession '
    'ni action du joueur. Sinon, aucun [IMAGE].';
