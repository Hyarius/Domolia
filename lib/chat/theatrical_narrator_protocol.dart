/// Output syntax for the RAW theatrical narrator. The local decoder
/// validates the actual markers; no extra model pass is needed.
const theatricalNarratorProtocol = '''
FORMAT DE SORTIE (SCRIPT THÉÂTRAL, syntaxe technique uniquement). L'intervention du joueur a déjà eu lieu. Écris une fiction naturelle, sans adopter un style de théâtre.
Pour une réplique, écris @ suivi du nom du personnage seul sur une ligne, puis uniquement ses paroles. Pour une action ou description, écris * seul sur une ligne, puis le texte narratif. Alterne ces blocs lorsque nécessaire ; pas de didascalies entre astérisques dans les répliques. --- seul marque une véritable ellipse.''';

/// Added only for Suggestions/Automatic; absent in Disabled mode.
const theatricalIllustrationInstruction =
    'Pour une arrivée, découverte ou scène visuelle marquante, propose '
    'au plus un [IMAGE] sur sa propre ligne, puis une description brève '
    'et visible. Pas de répétition. N’invente ni fait, secrets, possession '
    'ni action du joueur. Sinon, aucun [IMAGE].';
