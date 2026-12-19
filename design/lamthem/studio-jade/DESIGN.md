# Làm Thêm · Studio Jade

Làm Thêm aide les travailleurs à organiser leurs disponibilités et les demandeurs à constituer une équipe. L’interface en vietnamien présente les horaires, le statut et les actions de chaque mission. [Maquette validée](jade_studio_three_screen_app_mockup.png)

## Couleurs et typographie

| Usage | Valeur |
| --- | --- |
| Accent et actions principales | Jade `#087F6C` |
| Texte et actions secondaires sur fond clair | Jade foncé `#005D50` |
| Sélections, raccourcis et surfaces secondaires | Jade clair `#DDEFE9` |
| Fond | Minéral `#EFF5F2` |
| Surfaces | `#FAFCFB` |
| Texte principal | Graphite `#101820` |
| Texte secondaire | `#60716D` |
| Séparateurs | `#D9E5E0` |
| Contrôles nécessitant un contour visible | `#9BB7AD` |
| Statuts | Confirmation `#176443`, avertissement `#805719`, erreur `#912F30` |

Le statut comporte un libellé en toutes circonstances. Les styles des titres et des CTA utilisent Be Vietnam Pro 800. Les libellés de groupes utilisent le 600 et le texte courant le 400. Les trois WOFF2 locaux couvrent les accents vietnamiens composés et décomposés. La pile de secours utilise la police système. [Licence SIL OFL](../../../lamthem/assets/studio-jade/be-vietnam-pro-OFL.txt) · [Famille d’origine](https://github.com/google/fonts/tree/ff5f6bca9517e1875f133deba6cc680c1212a936/ofl/bevietnampro)

Les échelles d’espacement partent de 4 px, avec des arrondis de 11, 16 et 24 px. Les contrôles principaux offrent 44 px de hauteur minimale. Les états tactiles utilisent 160 ms, les transitions de panneaux et de l’illustration 240 ms. Les préférences de réduction du mouvement sont respectées. Les surfaces et seuils de transition reposent sur des variables partagées avec l’administration. [Tokens CSS](../../../lamthem/src/jade-tokens.css) · [Styles Studio Jade](../../../lamthem/src/studio-jade.css)

## Composition

- **Trang chủ.** Le calendrier 3D apparaît dans un bandeau court et arrondi. Sa plaque affiche l’horaire quand le profil dispose d’une seule plage libre aujourd’hui. Trois raccourcis présentent la disponibilité immédiate, les invitations ouvertes et les missions confirmées des 30 prochains jours, à partir des réservations du compte. **Tìm việc** ouvre les invitations. **Tìm người** ouvre le choix guidé de l’activité. Le carrousel présente la première plage restante de chaque mission. **Xem tất cả** ouvre la liste complète et **Lịch rảnh của bạn** donne accès au calendrier.
- **Disponibilités.** Le planning journalier et hebdomadaire reste disponible depuis l’accueil et le profil. L’éditeur regroupe des raccourcis sous **Sáng**, **Chiều** et **Tối**. Le récapitulatif ouvre la saisie libre sous **Giờ tùy chỉnh**. Les exceptions et le passage de minuit restent pris en charge.
- **Công việc.** Le détail présente l’illustration de bord à bord sur téléphone, suivie du titre, du statut, du tarif, du lieu et des horaires. Pour les missions acceptées avec consignes, le contact suit les consignes et précède les conditions complètes. Une invitation ouverte présente les conditions avant la réponse. Les photos illustratives sont légendées.
- **Tin nhắn.** Les discussions avec messages non lus et les missions reçues donnent accès à la conversation correspondante. Le demandeur retrouve ses autres conversations depuis ses demandes publiées. Texte, photos et état de connexion suivent la présentation Studio Jade.
- **Cá nhân.** Profil, notes, revenus, activités, disponibilités et notifications utilisent les mêmes composants et repères. L’administration garde son entrée distincte et adopte les mêmes couleurs et la même police.

**Trợ lý tuyển dụng.** Une grille de réponses à deux colonnes regroupe les choix brefs sur téléphone. Le libellé vietnamien et l’icône désignent l’action. Les activités initiales, les demandes fréquentes et les habitudes privées ont des libellés distincts. Le catalogue est filtré localement par nom, catégorie ou synonyme. Une description écrite peut être ajoutée à la révision de la demande. Les champs personnalisés apparaissent à la demande. Les horaires affichent trois cartes fixes, avec les heures en chiffres tabulaires et un libellé pour chaque créneau déjà commencé ou dépassé. Les actions de retour et de brouillon gardent le même emplacement sous les réponses rapides.

**Hồ sơ người làm.** La photo et le nom ouvrent la fiche depuis le résultat de matching. La compatibilité, la distance à vol d’oiseau et les avis publiés précèdent les activités déclarées. La sélection et les favoris gardent leurs propres contrôles. Le retour rétablit la position dans la liste.

Sur téléphone et tablette, l’accueil conserve cet ordre de lecture. Le carrousel laisse entrevoir la carte suivante sur téléphone et affiche davantage de cartes sur tablette. En paysage, le bandeau et les cartes d’action se resserrent pour montrer les prochaines missions dès l’ouverture. À partir de 680 px, le calendrier et le profil utilisent deux colonnes. La navigation basse respecte la zone de sécurité et le clavier.

## Illustrations et identité

Le logo SVG original associe deux éléments inspirés de la lettre L. Les icônes locales à 180, 192 et 512 px en dérivent. Le favicon réutilise le logo vectoriel.

Le calendrier, les 13 natures mortes de catégories et les scènes illustratives du café ont été générés pour cette direction graphique. Les scènes de café représentent des lieux et des personnes fictifs. Chaque asset est statique dans `lamthem/assets/studio-jade/`. L’accueil mobile réutilise le bandeau de 780 px chargé à la connexion. La version large est disponible en 1 330 px. Les miniatures de catégorie et la vignette de disponibilité immédiate sont différées. [Illustrations](../../../lamthem/assets/studio-jade/) · [Logo](../../../lamthem/icons/studio-jade-mark.svg)

Les catégories sont associées par leurs codes existants. Une correspondance d’illustration à partir d’un intitulé connu sert uniquement à choisir le visuel lorsque le serveur ne fournit pas de code. Une icône fonctionnelle reste disponible pour les autres activités.

## PWA

La production conserve l’identifiant `/Home-ai/lamthem/`, `start_url`, `scope` et `display: standalone`. Les icônes et la couleur du manifeste changent. L’authentification et les mécanismes de reprise de session sont ceux de la version de référence. Le build versionne les feuilles de style et les modules pour que le navigateur charge une version cohérente. [Manifeste](../../../lamthem/manifest.webmanifest)

## Inscription professionnelle

La page d’accueil utilise le pictogramme de dossier et conserve la composition Studio Jade. Les cinq étapes réutilisent le panneau du recrutement. Le fond jade clair, la coche et l’état tactile indiquent les activités et créneaux choisis. La progression garde la même couleur dans WebKit et Chromium. Le bouton principal reste accessible lors du défilement de la liste.

Les sept jours restent sélectionnables individuellement. Les groupes de jours préparent la sélection et le créneau choisi s’applique aux jours affichés. Le récapitulatif place les jours et leurs heures côte à côte. Les captures de recette emploient des profils fictifs. Aucun nouvel asset visuel.
