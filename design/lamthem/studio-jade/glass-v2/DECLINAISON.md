# Déclinaison Studio Jade Glass V2

La référence est l’accueil approuvé au commit `336f057a3f5cac29637f5abbce6600bc6ad957dc`. L’accueil garde sa composition et ses illustrations. Sur l’iPhone émulé en 390 × 844, les captures de référence et de la déclinaison ont la même empreinte SHA-256. La production auditée sert le commit `1d25fd193925fe70dd3ef9ce71b9bb1bdb1c106c` et son bundle Làm Thêm `88e2cc24570d4695`. [Accueil V2 de référence](https://ngpcao-spec.github.io/lamthem-studio-jade-preview/studio-jade-glass-v2/lamthem/) · [Déploiement GitHub Pages de référence](https://api.github.com/repos/ngpcao-spec/Home-ai/deployments/8807683101/statuses)

[Préproduction](https://ngpcao-spec.github.io/lamthem-studio-jade-preview/studio-jade-glass-complet/lamthem/) · [Captures avant et après](https://ngpcao-spec.github.io/lamthem-studio-jade-preview/studio-jade-glass-complet/revue/) · [SHA source servi](https://ngpcao-spec.github.io/lamthem-studio-jade-preview/studio-jade-glass-complet/release.json)

## Composition et périmètre

| Écrans | Traitement visuel |
| --- | --- |
| Travaux, demandes publiées, invitations et historique | Fond minéral, filtres en capsule, statut et montant lisibles sur les plaques dépolies, illustrations de métier existantes |
| Mission et offre entrante | Visuel conservé, statut près du titre, regroupement des faits et des horaires, accès aux actions prévues par le statut |
| Calendrier et disponibilités | Calendrier sur plaque, distinction des jours actifs et du jour courant, plages sélectionnées lisibles, éditeurs existants pour les créneaux et les exceptions |
| Messages et notifications | Conversations sur plaques, état non lu visible, compteur rouge conservé, bulles et zone de saisie sur des fonds de lecture denses |
| Profil et paramètres | Identité et évaluations regroupées, accès aux réglages, contrôles, sélecteurs et dialogues harmonisés |
| Parcours associés | Inscription professionnelle, recrutement, confidentialité du trajet, messages de chargement, d’absence de données et d’erreur |

La matière part de `ground.webp`, `panel-frost.webp`, `action-jade.webp` et `dock.webp`. Les plaques conservent leur bord lumineux sur des cartes de dimensions différentes. Les champs et les messages utilisent des surfaces plus denses. Le flou dynamique reste réservé à la navigation. Les boutons conservent un focus visible et les sélections ont un état textuel ou une marque. [Charte V2 et provenance](DESIGN.md)

## Revue Impeccable

La déclinaison applique le mode Operate à partir des captures approuvées. Le contrôle du premier écran des invitations confirme que la carte et son bouton tiennent dans la fenêtre à 390 × 844 et 1 440 × 900. Le bouton répond dans les deux formats. Le contrôle du détail de mission a révélé un recouvrement initial de 5 px par la capsule sur iPhone émulé. La réserve de défilement tient compte de la hauteur de la capsule et le contrôle repasse.

Le détecteur signale la hiérarchie des titres de la page de confidentialité et deux effets colorés provenant de la feuille commune. La hiérarchie de cette page a été renforcée. La page rendue utilise le fond minéral en image et une ombre légère sous la carte. Les deux signaux concernant les effets hérités restent consignés.

**Verdict de la revue indépendante — ship pour la préproduction.** La seconde revue confirme les six corrections. Les deux états du calendrier se distinguent par leur forme et leur contraste. À 320 px, « Nhắn tin » et « Lưu lịch » restent visibles au-dessus de la capsule, avec le récapitulatif du créneau et l’accès aux heures personnalisées. Les panneaux suivent leurs contours sur iPad. L’en-tête des travaux, les bulles photo et les valeurs du profil sont alignés.

## Recette

| Contrôle | Résultat |
| --- | --- |
| `npm run lint`, `npm run build` | OK. Build authentifié de référence vérifié sous Node 20. |
| `npm test`, Node 24 | 751 tests réussis. |
| `npm test`, Node 20 | 734 réussis. Les deux échecs reproduits sur le SHA de référence sont l’import TypeScript de KYC et le WebSocket natif attendu par le test Supabase. |
| Parcours navigateur avec données fictives | 21 écrans et états sur chacun des cinq formats. iPhone 390 px, Android 320 px, iPad portrait et paysage, ordinateur. Aucun débordement horizontal, aucune erreur JavaScript ni requête hors de l’origine. |
| Invitations et messagerie | Erreur d’invitation provoquée en recette, reprise, acceptation, détail de mission, photo de conversation, saisie sur deux lignes, envoi et mise à jour du compteur. |
| Disponibilités, profil et assistants | Navigation calendrier, changement de vue, sélection d’un créneau, profil, notifications, accès aux réglages et premières étapes des deux assistants. |
| Accessibilité ciblée | Focus clavier et retour sur la page de confidentialité. État sélectionné visible en couleurs forcées. |
| PRESERVE_HOME_AI | Les 120 fichiers du build HOME AI correspondent octet pour octet à la production. Le diff source reste dans Làm Thêm, son build et les fichiers de design et de préproduction. |

La préproduction utilise les deux rôles fictifs « Người làm » et « Người thuê ». L’authentification Google réelle, le Web Push réel, les mesures de fluidité et la lecture en plein soleil restent à vérifier sur appareils physiques. L’administration reste sur son entrée dédiée en production. Aucun accès réel ni scénario impliquant des données Supabase n’est exécuté depuis la préproduction.

### Chargement local à froid

Le CSS commun passe de 130 436 à 146 040 octets non compressés. À l’accueil, le nombre de ressources reste de 77 et celui des illustrations de 12. L’ouverture directe des invitations déclenche 74 ressources contre 70 dans la version de référence. Les plaques du fond, du panneau, de l’action jade et de la navigation sont des fichiers déjà utilisés par l’accueil. Les mesures ont été prises en Chromium sur le serveur statique local. Elles servent à comparer les ressources et ne mesurent pas la fluidité sur appareil.

## Après validation finale

1. Relever `origin/main`, confirmer le SHA Pages réellement servi et revalider la comparaison des 120 fichiers HOME AI. Examiner le diff complet depuis `main` et intégrer la branche dans un seul commit de refonte pour faciliter le retour arrière. La première préproduction et les commits V1 et V2 restent consultables.
2. Déployer avec `Deploy static site to GitHub Pages`. Sur un push vers `main`, vérifier que le journal indique `PRESERVE_HOME_AI=true`. En déclenchement manuel autorisé, choisir `preserve_home_ai=true` et `publish_lamthem=true`. [Workflow de publication](../../../../.github/workflows/deploy-pages.yml)
3. Confirmer le SHA du déploiement réussi et la version CSS réellement servie. Comparer de nouveau les fichiers HOME AI. Vérifier dans la PWA existante l’accueil, les onglets, le service worker borné à `/Home-ai/lamthem/`, le cache et la connexion Google avec les comptes autorisés.

En cas de régression bloquante, annuler le commit unique de refonte avec `git revert`, relancer le même workflow de préservation et contrôler le SHA et les empreintes servies. Les données et les abonnements restent dans le backend existant. Pour retirer uniquement cette préproduction, annuler son commit sur la branche `preview` du dépôt de préproduction.