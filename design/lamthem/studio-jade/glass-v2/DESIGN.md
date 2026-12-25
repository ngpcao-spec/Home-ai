---
name: "Làm Thêm · Studio Jade Glass V2"
description: "Matières et composants de la prévisualisation de l’accueil connecté de Làm Thêm."
colors:
  mineral-ground: "#D6EBE8"
  ink: "#101820"
  hero-ink: "#101D21"
  metadata-ink: "#35534E"
  jade-focus: "#005D50"
  jade-stroke: "#50AF94"
  on-jade: "#F9FFFD"
  mission-pill: "#C9E9DD"
  mission-pill-ink: "#124D3C"
  dock-ink: "#183731"
  dock-current-ink: "#005D4B"
  dock-wash: "rgb(230 247 242 / 42%)"
  dock-reduced: "#E9F6F1"
typography:
  hero-title:
    fontFamily: '"Be Vietnam Pro", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "clamp(20px, calc(42 * var(--home-unit)), 42px)"
    fontWeight: 800
    lineHeight: 1.12
    letterSpacing: "-.038em"
  action-title:
    fontSize: "clamp(15px, calc(31 * var(--home-unit)), 31px)"
    fontWeight: 800
    lineHeight: 1.12
    letterSpacing: "-.03em"
  recruitment-action-title:
    fontSize: "clamp(15px, calc(29 * var(--home-unit)), 29px)"
    fontWeight: 800
    lineHeight: 1.12
    letterSpacing: "-.03em"
  status-count:
    fontSize: "clamp(16px, calc(28 * var(--home-unit)), 28px)"
    fontWeight: 800
    lineHeight: 1.13
    fontFeature: '"tnum"'
  mission-title:
    fontSize: "clamp(12px, calc(22 * var(--home-unit)), 22px)"
    fontWeight: 800
    lineHeight: 1.22
  dock-label:
    fontSize: "clamp(11px, calc(18 * var(--home-unit)), 18px)"
    fontWeight: 600
    lineHeight: 1.16
  dock-current-label:
    fontSize: "clamp(11px, calc(18 * var(--home-unit)), 18px)"
    fontWeight: 700
    lineHeight: 1.16
rounded:
  hero: "calc(52 * var(--home-unit))"
  action: "calc(47 * var(--home-unit))"
  indicator: "calc(28 * var(--home-unit))"
  mission: "calc(29 * var(--home-unit))"
  capsule: "999px"
spacing:
  home-edge: "clamp(10px, calc(24 * var(--home-unit)), 24px)"
  home-gap: "clamp(12px, calc(24 * var(--home-unit)), 24px)"
  dock-gap: "clamp(10px, calc(25 * var(--home-unit)), 25px)"
components:
  hero:
    rounded: "{rounded.hero}"
    typography: "{typography.hero-title}"
    textColor: "{colors.hero-ink}"
  worker-action:
    rounded: "{rounded.action}"
    typography: "{typography.action-title}"
    textColor: "{colors.on-jade}"
  recruitment-action:
    rounded: "{rounded.action}"
    typography: "{typography.recruitment-action-title}"
    textColor: "{colors.ink}"
  availability:
    rounded: "{rounded.indicator}"
    textColor: "{colors.ink}"
  indicator:
    rounded: "{rounded.indicator}"
    typography: "{typography.status-count}"
    textColor: "{colors.ink}"
  mission-row:
    rounded: "{rounded.mission}"
    typography: "{typography.mission-title}"
    textColor: "{colors.ink}"
  mission-state:
    rounded: "{rounded.capsule}"
    backgroundColor: "{colors.mission-pill}"
    textColor: "{colors.mission-pill-ink}"
    padding: "2px 7px"
  dock:
    rounded: "{rounded.capsule}"
    typography: "{typography.dock-label}"
    backgroundColor: "{colors.dock-wash}"
    textColor: "{colors.dock-ink}"
  dock-current:
    rounded: "{rounded.capsule}"
    typography: "{typography.dock-current-label}"
    textColor: "{colors.dock-current-ink}"
---

# Làm Thêm · Studio Jade Glass V2

## Overview

**Studio Jade Glass V2**

Un calendrier en jade sur un plateau de métal donne son relief à l’accueil connecté. Les courbes réfractées se prolongent dans le fond minéral, autour des cartes et au pied de la capsule. La partie claire à gauche du calendrier accueille le titre vietnamien sur deux lignes.

La composition transpose 46 régions mesurées sur les 720 × 1 216 px de la maquette approuvée, sous la barre d’état du téléphone. Ce document décrit la prévisualisation V2 de l’accueil. Les écrans de mission, le profil et le calendrier relèvent de la charte Studio Jade Glass. [Maquette approuvée d’origine](../studio-jade-glass-reference.jpg) · [Régions mesurées](regions.json) · [Charte Studio Jade Glass](../DESIGN.md) · [Contrat de direction](../../../../.impeccable/surfaces/lamthem.md)

- Calendrier stable à droite, texte HTML et trait jade à gauche.
- Trois indicateurs du compte, deux actions illustrées et une liste verticale de missions pleine largeur.
- Verre dépoli pour les surfaces de lecture, reflets plus marqués sur le bandeau et la capsule.

## Colors

Le graphite porte les titres. Le vert minéral sert aux légendes et aux métadonnées sur verre clair. Sur la carte jade foncé « Tìm việc », le titre et le texte d’aide sont presque blancs. La pastille de statut utilise une encre verte foncée sur un fond jade pâle. Le jade foncé dessine le contour de focus de 2 px.

## Typography

Be Vietnam Pro est conservée après comparaison des mesures typographiques de la maquette. Les fontes locales en graisses 400, 600 et 800 couvrent les diacritiques vietnamiens. Le titre du bandeau et les titres d’action utilisent le 800 avec un interligne serré. Les compteurs utilisent des chiffres tabulaires. Les libellés de navigation utilisent le 600 et la destination active utilise le 700. [Licence SIL OFL](../../../../lamthem/assets/studio-jade/be-vietnam-pro-OFL.txt) · [Déclaration des fontes](../../../../lamthem/src/jade-tokens.css)

## Layout

L’en-tête aligne la marque à gauche et la localisation et la cloche à droite. Le contenu est centré et plafonné à 720 px. L’unité `--home-unit` suit la largeur de la fenêtre jusqu’à 1 px. À partir de 760 px de large et jusqu’à 1 000 px de haut, la hauteur visible détermine la largeur du conteneur, entre 490 et 690 px, et l’unité de mise à l’échelle, entre 0,60 et 0,86 px. Les trois indicateurs et les deux actions gardent leurs colonnes. Les missions occupent toute la largeur disponible.

La capsule flotte au bas de la fenêtre. Son emplacement tient compte des zones de sécurité et de la hauteur occupée par le clavier. Le contenu réserve de la place sous les dernières lignes. [Styles de l’accueil](../../../../lamthem/src/studio-jade.css)

## Elevation & Depth

Les reflets des grandes surfaces viennent des plaques WebP. La même plaque dépolie habille les indicateurs et les lignes de mission. Sur une ligne, `border-image` conserve l’épaisseur visuelle des bords quand la largeur varie. Les ombres CSS renforcent le détachement des cartes et de la capsule.

La capsule combine une plaque de verre, un fond translucide et un flou dynamique de 14 px sur les navigateurs compatibles. La préférence de réduction de transparence désactive le flou et rend le fond opaque. Le focus visible et le pictogramme plein de la destination active complètent le fond de sélection. En couleurs forcées, le contour actif prend la couleur système `Highlight`.

### Visuels

Les huit WebP de cette prévisualisation proviennent de générations ImageGen et totalisent 371 550 octets. Chaque fichier possède un relevé de provenance `.webp.json` adjacent. [Visuels et provenance](../../../../lamthem/assets/studio-jade/glass-v2/)

| Nature | Fichiers | Rôle |
| --- | --- | --- |
| Plaques de décor et de matière | `ground.webp`, `hero.webp` | Fond minéral plein écran et enceinte de verre au format 686:304, avec le calendrier à droite |
| Plaques de surface | `panel-frost.webp`, `action-jade.webp`, `action-light.webp`, `dock.webp` | Verre dépoli des indicateurs et des missions, matière des deux actions et capsule |
| Objets détourés avec canal alpha | `work-art.webp`, `people-art.webp` | Loupe et duo de silhouettes en verre, posés au-dessus de leurs plaques respectives |

## Shapes

Les angles du bandeau, des actions, des indicateurs et des missions suivent l’unité de mise à l’échelle de l’accueil. Les tuiles d’icône ont un rayon de 34 %. La barre de navigation et les pastilles de statut adoptent une forme de capsule.

## Components

- **Bandeau.** Le titre « Việc làm theo lịch của bạn » est aligné à gauche. Si une seule plage est disponible aujourd’hui, ses horaires figurent dans le bandeau et dans le raccourci vers le calendrier.
- **Indicateurs.** « Sẵn sàng » signale la disponibilité et permet de l’activer. « Lời mời mới » et « Công việc sắp tới » ouvrent les listes du compte. Le tiret indique une valeur indisponible et le zéro un compte connu.
- **Actions.** « Tìm việc » ouvre le parcours professionnel du compte. « Tìm người » ouvre le recrutement. Chaque carte associe un bouton entier, son texte HTML et son objet décoratif.
- **Missions.** Chaque ligne ouvre le détail. Elle présente le titre, la zone et le créneau selon les données disponibles, avec le statut et la rémunération réelle à droite. « Xem tất cả » ouvre les missions confirmées. Le raccourci « Lịch rảnh của bạn » et les demandes publiées suivent la liste. Les états de chargement, d’erreur et de liste vide sont libellés.
- **Navigation.** « Trang chủ », « Công việc », « Tin nhắn » et « Cá nhân » occupent quatre emplacements. `aria-current`, le pictogramme plein et le libellé en gras désignent la destination active. Le badge de « Tin nhắn » reflète les messages non lus du compte. [Structure de la navigation](../../../../lamthem/src/components/shell.js)

[Composants de l’accueil](../../../../lamthem/src/screens/home.js) · [Données du compte](../../../../lamthem/src/account-app.js)

## Do's and Don'ts

### À appliquer

- Conserver le titre, les commandes, les montants et les statuts dans le HTML. Utiliser les valeurs du compte et signaler les états en attente, vides et en erreur.
- Comparer un rendu de la prévisualisation à 720 × 1 216 px au cadrage de la maquette sous la barre d’état. Vérifier aussi le téléphone étroit et la tablette, les libellés longs, le focus, les zones de sécurité et les préférences de transparence et de mouvement.

### Garde-fous

- Réserver les plaques et les objets détourés aux matières et aux illustrations. Les éléments interactifs correspondent aux actions disponibles dans Làm Thêm.
- Appliquer la direction V2 à l’accueil connecté. Garder les commandes de disponibilité et de recrutement raccordées aux parcours du compte.
