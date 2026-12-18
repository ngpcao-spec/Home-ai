# Studio Jade · Revue Impeccable

[Revue de finition et comparatifs avant/après](FINITIONS.md)

Impeccable **4.13.8** a servi à inventorier la présentation existante, mesurer 19 zones de la maquette, comparer les captures à la référence et analyser les fichiers HTML et CSS de la refonte. Le détecteur statique a retourné zéro signalement. Les captures ci-dessous montrent les composants réellement rendus avec les données fictives de la préproduction. [Zones de comparaison](regions.json) · [Maquette validée](jade_studio_three_screen_app_mockup.png)

| Écran | iPhone émulé | iPad portrait émulé | iPad paysage émulé |
| --- | --- | --- | --- |
| Accueil | [Capture](captures/iphone-accueil.webp) | [Capture](captures/ipad-portrait-accueil.webp) | [Capture](captures/ipad-paysage-accueil.webp) |
| Disponibilités | [Capture](captures/iphone-disponibilites.webp) | [Capture](captures/ipad-portrait-disponibilites.webp) | [Capture](captures/ipad-paysage-disponibilites.webp) |
| Mission | [Capture](captures/iphone-mission.webp) | [Capture](captures/ipad-portrait-mission.webp) | [Capture](captures/ipad-paysage-mission.webp) |
| Messagerie | [Capture](captures/iphone-messagerie.webp) | [Capture](captures/ipad-portrait-messagerie.webp) | [Capture](captures/ipad-paysage-messagerie.webp) |

## Corrections issues de la revue

- Le bandeau remplit sa colonne sans déborder sur iPhone. L’iPad conserve une seconde colonne utile, avec la disponibilité immédiate et la recherche de travailleurs.
- Les disponibilités en plein écran conservent les quatre accès sur mobile. La saisie libre reste accessible sous les groupes horaires de la référence.
- Sur mobile, le détail reprend la photo en largeur, la ligne d’informations clés, la fiche et **Nhắn tin**. Le bouton est visible avant le bloc de suivi lorsque la hauteur le permet. La photo est identifiée comme illustrative.
- Le focus des contrôles, les libellés d’état et les contrastes du texte ont été vérifiés. Blanc sur jade donne **4,93:1**, jade foncé sur jade clair **6,56:1**, graphite sur minéral **16,20:1**. Les sous-titres de petite taille sur jade clair utilisent le jade foncé.
- Les accents vietnamiens couvrent les caractères composés et décomposés. Les transitions sont désactivées avec `prefers-reduced-motion`.

## Écarts visibles

La comparaison automatique reprojette chaque écran issu de la planche 1 280 × 853 sur le viewport de recette 390 × 844. Les différences de photo, de données et de positionnement pèsent dans le résultat. Le diagnostic visuel reste associé aux captures complètes.

| Écran | Score Impeccable | Écart à examiner |
| --- | ---: | --- |
| [Accueil](captures/comparaison-accueil.webp) | 0,63 / 1 | Le bandeau reprend le calendrier jade et le plateau argenté. Une mission réservée et la disponibilité immédiate remplacent le décor de plusieurs annonces fictives. Le titre et les actions sont du HTML. |
| [Disponibilités](captures/comparaison-disponibilites.webp) | 0,70 / 1 | Les trois groupes de la référence sont présents. Le volet **Giờ tùy chỉnh** et les contrôles tactiles agrandis modifient la hauteur. |
| [Mission](captures/comparaison-mission.webp) | 0,57 / 1 | La photo montre un comptoir fictif sans personne identifiable. La fiche contient l’horaire, le tarif et les exigences du contrat. Les écrans réels peuvent être plus longs que la référence illustrative. |

Le seuil automatique d’Impeccable est de **0,75** pour cette comparaison. Les trois écarts restent visibles, particulièrement sur la mission. La validation graphique finale revient au propriétaire sur la préproduction. [Charte et provenance des assets](DESIGN.md) · [Recette et limites](RECETTE.md)
