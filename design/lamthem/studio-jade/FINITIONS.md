# Studio Jade · Finition graphique

La préproduction sert `4e8f28338ca24906c6dfe78e82688cad633c3818`. [Préproduction](https://ngpcao-spec.github.io/lamthem-studio-jade-preview/lamthem/) · [Révision servie](https://ngpcao-spec.github.io/lamthem-studio-jade-preview/release.json) · [Maquette validée](jade_studio_three_screen_app_mockup.png)

## Comparaison avec la maquette

| Écran | Score avant | Score après | Gain | Captures |
| --- | ---: | ---: | ---: | --- |
| Détail de mission | 57,45 % | **75,43 %** | +17,98 points | [Avant et après](captures/finition/mission.webp) |
| Accueil | 65,47 % | **75,36 %** | +9,89 points | [Avant et après](captures/finition/accueil.webp) |
| Disponibilités | 70,24 % | **82,85 %** | +12,61 points | [Avant et après](captures/finition/disponibilites.webp) |

Impeccable 4.13.8 a comparé les captures WebKit à la maquette avec le même cadrage de référence, le même alignement `stretch` et le même viewport de 390 × 844. Les deux versions utilisent le même jeudi de recette et les mêmes données fictives. Les captures attendent les données, les images et les polices. Sur l’accueil, le score de 65,47 % est celui de cette nouvelle mesure de référence avec le bandeau chargé. Le [premier rapport](AUDIT-IMPECCABLE.md) affichait 63 %.

Les trois scores globaux dépassent 75 %. Impeccable classe les disponibilités comme un rendu correspondant à la maquette et signale encore des écarts localisés pour le détail de mission et l’accueil. La vraie disponibilité immédiate occupe la seconde ligne de l’accueil. Le détail conserve ses propres consignes, son intitulé et les conditions complètes de la mission.

## Changements

- **Détail de mission.** Photo de café bord à bord, titre et statut regroupés, montant horaire et créneau visibles d’emblée. Le bouton **Nhắn tin** suit les consignes lorsque la mission acceptée le permet. Les dates, l’adresse, le total individuel et les étapes de suivi restent accessibles. Une invitation ouverte présente ses conditions complètes avant la réponse.
- **Accueil.** Calendrier et plateau argenté repris aux proportions de la maquette. La plaque montre uniquement l’horaire disponible du jour quand il y en a un seul. Le café et la disponibilité immédiate ont des vignettes propres. Le nouveau bandeau mobile est réutilisé entre la connexion et l’accueil.
- **Disponibilités.** Les jours et les trois périodes suivent les proportions de la maquette. La coche accompagne la sélection. Le récapitulatif donne accès aux heures personnalisées, avec les mêmes règles de validation et de sauvegarde.

Les illustrations de finition ont été réalisées avec la génération d’images intégrée. Les références et briefs sont résumés ci-dessous.

| Asset | Composition demandée | Taille |
| --- | --- | ---: |
| [Bandeau mobile](../../../lamthem/assets/studio-jade/calendar-mobile.webp) | Calendrier émeraude, deux anneaux, plaque de verre laissée vierge pour le texte HTML, plateau ovale en argent et tasse à droite. Lumière fraîche et zone de texte dégagée à gauche. | 19 948 octets |
| [Photographie de mission](../../../lamthem/assets/studio-jade/mission-cafe.webp) | Personne fictive adulte en tenue de service, cadrage de trois quarts, mur minéral et machine chromée. Éclairage naturel et cadrage inspiré de la maquette. | 23 674 octets |
| [Disponibilité immédiate](../../../lamthem/assets/studio-jade/ready.webp) | Horloge métallique et repère jade translucide sur un socle argenté, sans coordonnées ni texte. | 3 430 octets |
| [Miniature café](../../../lamthem/assets/studio-jade/cafe-card.webp) | Recadrage optimisé de la scène de café déjà utilisée par Studio Jade. | 4 450 octets |

## Recette

La version hébergée a été ouverte sur six formats émulés, de 320 px à 1 440 px. La recette vérifie le calendrier, la sélection et la sauvegarde d’heures personnalisées, l’ouverture d’une invitation, son acceptation, les conditions de mission, la messagerie et les photos de recette. Le détecteur Impeccable statique n’a relevé aucun signalement. Lint et build sandbox réussis. La suite JavaScript sous Node 24 compte 712 tests réussis et zéro échec. Les appareils physiques et les comptes Google réels restent hors de cette recette fictive.

[Scores et réglages de comparaison](preuves/finition/scores.json) · [Mesures par format sur la préproduction](preuves/finition/vues.json) · [Parcours de recette](preuves/finition/parcours.json)

## Performances

| Écran de connexion, médianes de neuf chargements par version | Avant la finition | Après la finition |
| --- | ---: | ---: |
| Premier contenu visible | 108 ms | 112 ms |
| Plus grand contenu affiché | 328 ms | 312 ms |
| Temps de chargement | 258 ms | 277 ms |
| Ressources encodées | 741 133 octets | 746 769 octets |
| Requêtes | 57 | 57 |

La mesure utilise Chromium Edge sur 390 × 844, avec une session vierge par chargement et un serveur local sans compression. Le volume est supérieur de 0,8 % à la première version Studio Jade et reste inférieur de 19,9 % aux 932 426 octets relevés [avant la refonte](RECETTE.md). La photo de café du détail passe de 44 372 à 23 674 octets. Le premier passage, exécuté pendant les tests navigateur, a produit un LCP plus élevé. Le tableau donne la mesure dédiée exécutée séparément sur la version finale. [Mesures brutes](preuves/finition/performance.json)

La finition concerne le code visuel de Làm Thêm. La production sert toujours `b6c795f`. Les différences de branche restent hors du schéma, des politiques et des fonctions Supabase. La mise en production attend la validation du propriétaire.
