# Recette visuelle Studio Jade Glass V2

## Périmètre

La V2 porte sur l’accueil connecté. Les actions Tìm việc et Tìm người utilisent les parcours existants. Les autres écrans, l’authentification, Supabase, les règles de matching, les notifications, les Cron et HOME AI sont préservés. La V2 est livrée dans une préproduction isolée avec un compte travailleur et un compte demandeur de démonstration. La production sert la révision `1d25fd1`. [Préproduction Studio Jade Glass V2](https://ngpcao-spec.github.io/lamthem-studio-jade-preview/studio-jade-glass-v2/lamthem/)

## Référence et méthode

La maquette approuvée est le fichier de 720 × 1 280 px associé à la révision `f438439`. Pour comparer les surfaces au même format, les 64 premières lignes de pixels de la barre d’état de la maquette ont été exclues du cadre de mesure. Le rendu est capturé à 720 × 1 216 px sans navigateur autour. Les captures d’usage sont réalisées séparément à 390 × 844, 320 × 760, 1 194 × 834 et 1 440 × 900. [Maquette originale](../studio-jade-glass-reference.jpg)

La carte `comp-spec` décrit 46 régions et huit plaques. Elle relève la palette, les dimensions et les ancres typographiques. La hauteur de capitale mesurée pour le titre est de 32,2 px. La famille de l’application, Be Vietnam Pro, couvre les caractères vietnamiens du titre. La police classée première par mesure de silhouette ne dispose pas du sous-ensemble vietnamien dans la distribution vérifiée. [Carte des régions](regions.json) · [Spécification d’accueil](DESIGN.md)

| Région | Début vertical maquette | Début vertical V2 |
| --- | ---: | ---: |
| Bandeau | 97 px | 97 px |
| Indicateurs | 421–422 px | 424 px |
| Cartes principales | 538 px | 540 px |
| Titre des prochaines missions | 753 px | 759 px |
| Première mission | 806 px | 806 px |
| Seconde mission | 946 px | 944 px |
| Capsule | 1 063 px | 1 069 px |

## Comparaison Impeccable

`comp-diff` mesure 79 % sur l’ensemble du cadre, avec 70 % en structure, 84 % en couleur et 79 % en détail. Ces mesures comparent les pixels. Elles aident à repérer des écarts et ne constituent pas une validation visuelle. [Côte à côte à dimensions égales](https://ngpcao-spec.github.io/lamthem-studio-jade-preview/studio-jade-glass-v2/revue/comparatif.png)

| Zone contrôlée | Score régional | Lecture de la comparaison |
| --- | ---: | --- |
| Fond | 70 % | Les courbes réfractées sont visibles près de l’en-tête et au pied. La lumière et la courbure diffèrent légèrement de la maquette. |
| Bandeau | 82 % | Enceinte translucide et ensemble calendrier, plateau, tasse et plante recréés. Le titre et les heures restent du texte. |
| Capsules des indicateurs | 60 % pour la plaque de référence | Verre dépoli et reflets conservés. Les icônes, légendes et valeurs servent les trois indicateurs réels. |
| Carte jade et loupe | 66 % et 64 % | La loupe est une illustration indépendante. Le thème jade foncé et son reflet restent lisibles sous le libellé du parcours travailleur. |
| Carte claire et personnes | 77 % et 69 % | Les deux bustes translucides sont séparés de la carte claire et de ses reflets. |
| Missions | 57 % et 58 % | Les deux cartes empilées gardent l’intitulé, le lieu, l’horaire et le statut associés à la mission. Le tarif est affiché séparément du statut. |
| Capsule de navigation | 49 % | La capsule est visible et reste flottante. Sa plaque est comparée à une maquette qui contient cinq icônes, face aux quatre onglets réels et au badge rouge. |

Les trois indicateurs de l’application sont Sẵn sàng, Lời mời mới et Công việc sắp tới. La localisation, les dates, le statut et les montants suivent les données fournies au parcours. L’heure du jour est affichée lorsqu’une plage unique existe. Les points de pagination de la maquette n’ont pas de commande correspondante. Le calendrier et les demandes publiées restent accessibles sous les prochaines missions. Sur grande largeur, le dock peut passer devant une partie de la deuxième mission au premier écran. Elle se consulte en faisant défiler la liste.

## Illustrations

Huit WebP de 371 550 octets au total proviennent de rendus ImageGen indépendants. Ils comprennent le fond, le bandeau, le panneau dépoli, les deux faces de carte, la loupe, les personnages et la capsule. La loupe et les personnages ont un canal alpha natif. Le contrôle de provenance trouve les prompts des plaques. Les zones interactives sont des éléments HTML. [Illustrations et métadonnées](../../../../lamthem/assets/studio-jade/glass-v2)

Le contrôle formel des plaques reste ouvert. Impeccable signale à tort la zone de fond peu contrastée comme un rééchantillonnage de la maquette. Le fond provient d’une génération distincte, conservée dans les preuves locales. La validation visuelle des plaques et de l’ensemble est réservée à la personne qui a approuvé la maquette.

## Revue de finition

La revue indépendante Impeccable a demandé de dégager la première mission sur les fenêtres larges, d’aligner les deux cartes d’action, de rendre les pastilles métier et de statut plus lisibles, puis d’ajuster la sélection de l’onglet actif et la ligne de base des compteurs. Les captures ont été reprises après ces corrections. Le dernier verdict est `ship` pour présenter cette préproduction à la validation visuelle. Le visa des plaques et l’approbation du propriétaire restent ouverts.

## Recette fonctionnelle

- Les quatre profils navigateur vérifient les deux parcours de l’accueil, la liste verticale, l’ouverture d’une mission, Xem tất cả, les invitations, le calendrier et la messagerie. La première mission reste entièrement au-dessus de la capsule sur iPad paysage et ordinateur dans les fenêtres testées.
- Le tarif tient sur une ligne à 320 px. Les chiffres d’invitations et de missions partagent une ligne de base. Le focus clavier, l’état vide, les cibles tactiles et le compteur rouge ont été vérifiés.
- Lint, 751 tests Node 24 et build sandbox réussis. Le contrôle de build sous Node 20 a comparé les 120 fichiers HOME AI aux fichiers servis et les a trouvés identiques octet pour octet.
- Les captures iPhone et iPad sont des captures d’émulation. La réduction du mouvement est activée pendant ces essais. [Accueil complet sur iPhone émulé](https://ngpcao-spec.github.io/lamthem-studio-jade-preview/studio-jade-glass-v2/revue/iphone-complet.png)
