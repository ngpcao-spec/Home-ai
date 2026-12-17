# Studio Jade · Recette et livraison

## Versions

| Élément | Révision |
| --- | --- |
| Production Làm Thêm | `b6c795f9b4051f5518f6016cf2c432f77c32c000` |
| Branche avant réception de la maquette | `ba9c900086a6404b9fb254f7cfdc27e264c48db1` |
| Code servi en préproduction | `819a3df3ccfb509bd76f776e0535672484003197` |
| Artefact GitHub Pages dédié à la préproduction | `d68f798` |

[Production actuelle](https://ngpcao-spec.github.io/Home-ai/lamthem/) · [Déploiement de référence](https://github.com/ngpcao-spec/Home-ai/actions/runs/50081871538) · [Préproduction Studio Jade](https://ngpcao-spec.github.io/lamthem-studio-jade-preview/lamthem/) · [SHA servi en préproduction](https://ngpcao-spec.github.io/lamthem-studio-jade-preview/release.json)

La préproduction utilise le frontend construit en mode sandbox avec des comptes fictifs. La bannière **Dữ liệu minh họa** permet de changer de rôle. Les modifications y restent dans le navigateur. Le stockage de session et l’identifiant PWA de cet aperçu sont propres à la préproduction.

## Parcours

| Parcours | Résultat | Preuve ou limite |
| --- | --- | --- |
| Accueil, travail, messages et profil | **OK** | Playwright avec WebKit iPhone/iPad et Chromium Android/ordinateur. Les vues s’ouvrent dans les quatre destinations. |
| Création de demande | **OK** pour le formulaire | Le texte saisi à l’accueil est repris dans l’éditeur avec le catalogue de recette. Enregistrement connecté à la base **NON VÉRIFIÉ**. |
| Recherche de travail | **OK** | Entrée **Tìm việc**, liste des invitations et travail accepté. Les annonces publiques ne font pas partie du catalogue de données existant. |
| Recherche de travailleurs et matching | **OK** en tests JavaScript | Couverture existante des filtres, des modes automatique, manuel et favoris. Recette bout en bout du recrutement connecté **NON VÉRIFIÉE**. |
| Invitation, notification et acceptation | **OK** avec données fictives | La notification ouvre l’invitation du compte. Une confirmation explicite est requise. L’acceptation affiche la confirmation de réservation. |
| Disponibilités | **OK** | Ouverture depuis l’accueil, choix du jeudi, plage du soir sélectionnée, ajout d’une plage à 06 h, correction à 06 h 15, sauvegarde et réouverture. Les tests JavaScript couvrent le chevauchement et minuit. |
| Détail de mission | **OK** | Image illustrative identifiée, statut individuel, lieu, heures, rémunération et ouverture de **Nhắn tin** depuis une affectation acceptée. |
| Départ, trajet indicatif et GPS | **OK** en tests JavaScript | Les fonctions existantes et le calcul serveur restent utilisés. GPS d’un téléphone et nouvelles transitions de mission dans l’environnement connecté **NON VÉRIFIÉS**. |
| Messagerie et photos | **OK** avec données fictives | Historique, photo décodée, long message envoyé, prévisualisation et envoi d’une image via le parcours existant, puis simulation de perte de réseau. Realtime hébergé et stockage privé réels **NON VÉRIFIÉS**. |
| Historique, règlement, revenus et évaluations | **OK** en tests JavaScript | CSS Studio Jade dans les vues existantes. Échange complet entre deux comptes hébergés **NON VÉRIFIÉ**. |
| Notifications et PWA | **OK** en simulation | Manifeste, portée du worker, aller-retour OAuth simulé, activation volontaire, conservation de la session et désactivation. Réception Web Push réelle, autorisation Google réelle et lancement sur iPhone/iPad physiques **NON VÉRIFIÉS** sur la refonte. |
| États vide et erreur | **OK** en tests JavaScript | Les suites conservent les états de chargement, d’échec et d’absence de résultats. Les scénarios navigateur couvrent aussi une description longue et la perte de réseau pendant le chat. |
| Administration | **OK** en tests JavaScript | Habillage partagé. Session administrateur hébergée **NON VÉRIFIÉE** sur la refonte. |
| Stringee | **NON VÉRIFIÉ** dans la recette | Intégration et état du pilote préservés. |

Les captures utilisent des données fictives et des navigateurs émulés. Les cinq formats contrôlés sont l’iPhone 390 × 844, l’iPad 834 × 1194 et 1194 × 834, l’Android 412 × 892 et l’ordinateur 1440 × 1000. Les cinq vues contrôlées par format sont l’accueil, les disponibilités, la mission, la messagerie et le profil. Aucun débordement horizontal relevé.

[Résultats Playwright sur la préproduction](preuves/navigateurs.json) · [Captures et comparaison](AUDIT-IMPECCABLE.md)

## Build et performances

| Contrôle | Résultat |
| --- | --- |
| `npm run lint` | **OK** |
| `npm test` avec Node 24 | **712 réussis, 0 échec** |
| Suite Node 20 | **695 réussis, 2 échecs préexistants**, reproduits sur le SHA de référence. Import TypeScript de KYC et WebSocket attendu par le test Supabase. |
| Build sandbox Node 20 et build auth de vérification | **OK** |
| Scope Làm Thêm et HOME AI | **OK** · 120 fichiers HOME AI identiques à la production en mode `PRESERVE_HOME_AI`. |

Le build regroupe les feuilles de style de l’application pour le chargement. Les styles du code source restent séparés pour que l’administration puisse utiliser les mêmes tokens. La compilation Windows tient compte des chemins natifs renvoyés par Node 20 afin de garder le code de démonstration hors du bundle auth.

| Écran de connexion, médianes de 7 chargements par version | Avant | Studio Jade |
| --- | ---: | ---: |
| Premier contenu visible | 116 ms | 96 ms |
| Plus grand contenu affiché | 316 ms | 312 ms |
| Temps de chargement | 252 ms | 240 ms |
| Ressources encodées | 932 426 octets | 740 496 octets |
| Requêtes | 53 | 57 |

Chromium Edge, fenêtre 390 × 844, nouveau contexte à chaque essai, serveur local sans compression. Le volume baisse de 20,6 %. Les nouveaux modules et les graisses de Be Vietnam Pro expliquent les requêtes supplémentaires. La différence de LCP reste petite dans ces conditions. Les illustrations totalisent 206 230 octets pour 16 WebP. Le bandeau mobile pèse 22 036 octets. Le chargement de toutes les illustrations sur chaque écran et la fluidité sur Android physique n’ont pas été mesurés.

[Mesures brutes](preuves/performance.json) · [Comparaison HOME AI](preuves/parite-home-ai.json) · [Contrôles PWA](preuves/pwa.txt)

## Publication et retour arrière

1. Après validation du propriétaire, contrôler la branche de refonte face au dernier `main` et exécuter le build auth Node 20.
2. Publier via le workflow GitHub Pages existant avec `PRESERVE_HOME_AI`. Vérifier l’identité des 120 fichiers protégés et le SHA du build Làm Thêm servi.
3. Sur téléphone, relancer depuis l’icône et vérifier les quatre onglets, Google, les invitations et la messagerie. Sur un appareil Apple compatible, contrôler **Cá nhân → Thông báo → Bật thông báo** après reconnexion, puis un essai Web Push du pilote autorisé. WebKit réserve la demande d’autorisation à une action directe dans la web app ajoutée à l’écran d’accueil. [Documentation WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)
4. Si le déploiement doit être retiré, révoquer le changement par un commit de réversion ciblé sur `main` et laisser le workflow redéployer. Vérifier le SHA de réversion et le contexte autonome. Le retour arrière reste applicatif. La refonte n’introduit aucune migration.

La réinstallation de la PWA de production n’est pas prévue pour la mise à jour graphique. Son identifiant et son périmètre restent les mêmes. Le correctif précédent isole la fenêtre de connexion Google pour que Làm Thêm puisse récupérer la session dans le contexte autonome. La recette en simulation ne permet pas de confirmer le comportement de l’iPhone signalé par Téo.
