/// Output syntax for the RAW theatrical narrator. The local decoder
/// validates the actual markers; no extra model pass is needed.
const theatricalNarratorProtocol = '''
SCRIPT THÉÂTRAL
Écris chaque bloc narratif après une ligne *. Garde les gestes, les sons et le
décor dans ces blocs. Pour une réplique, écris @Nom sur sa propre ligne,
puis commence chaque ligne de paroles ou de SMS par >. Répète @Nom à chaque
nouvelle prise de parole après un bloc narratif. --- seul marque une ellipse.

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
