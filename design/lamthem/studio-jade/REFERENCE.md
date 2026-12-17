# Làm Thêm — Studio Jade
**Référence graphique validée le 17 décembre 2026.**
Refonte UI uniquement. Le PNG original `jade_studio_three_screen_app_mockup.png` est fourni dans la conversation ChatGPT ; il n'a pas encore été transféré dans GitHub. Ajouter le PNG original à côté de ce fichier avant de commencer l'implémentation. Ne pas confondre ce document avec la maquette originale.

## Identité approuvée
- Jade principal #087F6C ; fond minéral #EFF5F2 ; texte graphite #101820.
- Typographie Be Vietnam Pro (ou fallback performant supportant parfaitement le vietnamien).
- Illustration 3D sophistiquée : calendrier jade, créneau translucide, plateau argenté, éclairage studio, café. Illustrations statiques indépendantes du code et des données ; pas de capture d'écran comme interface.
- Surfaces claires, arrondis modérés, ombres discrètes, alignements précis. Pas de glassmorphism sur les textes.
- Mobile-first, PWA, iPad portrait/paysage, desktop.

## Trois écrans de la maquette
**Accueil :** logo Làm Thêm, localisation réelle et notifications ; bandeau « Việc làm theo lịch của bạn » et illustration calendrier jade ; deux actions Tìm việc et Tìm người ; accès Lịch rảnh của bạn ; liste Việc gần bạn si disponible dans le produit réel.
**Disponibilités :** sélection des jours, groupes Sáng / Chiều / Tối, créneaux, récapitulatif et Lưu lịch. Conserver le comportement métier réel et les plages configurables.
**Mission :** image pertinente lorsqu'elle existe, titre, statut, localisation, rémunération, horaires, description et actions adaptées au statut réel. Nhắn tin uniquement quand la messagerie est autorisée.
Navigation indicative : Trang chủ / Công việc / Tin nhắn / Cá nhân. Préserver tous les accès existants. Les exemples de la maquette sont fictifs et ne doivent pas être injectés en production.

## Impeccable obligatoire
Charger le skill Impeccable installé dans Codex et lire ses instructions. Direction déjà approuvée : appliquer le parcours de réalisation à partir d'une maquette validée, sans nouveau concours de styles. Si le skill manque, signaler le blocage et préparer son installation officielle avant de commencer. Documenter DESIGN.md, contrôler le rendu mobile/tablette, corriger les écarts et vérifier l'accessibilité et la performance.

## Garde-fous
Ne modifier que Làm Thêm, pas les autres applications Home-ai. Partir de l'état actuel de production après vérification du SHA. Travailler sur une branche dédiée et une version de test, sans publication en production sans validation. Préserver l'authentification Google, la recherche et le matching, le recrutement, les disponibilités, les missions, les permissions, la messagerie/photos, les évaluations, les notifications, le GPS ponctuel et l'estimation locale du trajet, les intégrations Stringee existantes et la PWA. Pas de modification backend pour une refonte visuelle. Pas d'API payante ou de génération dynamique d'images. Ne pas inventer de données. Vérifier les parcours avec des comptes de recette autorisés et sans contacter de vrais travailleurs.

## Livraison
Captures mobile/iPad, rapport de conformité visuelle et fonctionnelle, résultats OK/KO/non vérifié, performances, SHA, lien de test, procédures de mise en production et rollback. Attendre la validation avant publication.
