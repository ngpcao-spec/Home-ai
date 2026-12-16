# Làm Thêm · Phase 06 · Filtrage et classement

La décision V1 du 16 décembre 2026 est consignée dans le [cahier fonctionnel](lamthem-v1/cahier-fonctionnel.md), le [cahier technique](lamthem-v1/cahier-technique.md) et le [plan de recette](lamthem-v1/PLAN-RECETTE.csv).

## Parcours local

Ouvrir une demande confirmée dans **Công việc → Đã đăng**, puis choisir **Tìm người phù hợp**. Le rayon initial est de 5 km. Le demandeur peut choisir le mode et relancer avec un rayon de 1, 3, 5, 10, 15 ou 20 km. L’option **Cả Nha Trang** utilise la limite géographique validée dans le schéma privé. Le mode manuel conserve les sélections durant la consultation. Le mode favoris démarre dans la liste du demandeur. Le bouton **Tìm ngoài danh sách yêu thích** autorise explicitement l’élargissement pour la recherche en cours.

Le cœur d’un résultat ajoute ou retire un profil dans la liste personnelle. **Cá nhân → Người yêu thích** affiche cette liste et permet de retirer un profil en dehors d’une recherche.

Une demande confirmée et un point de mission appartiennent à la même version. Dans le cas d’une adresse existante sans point, se placer à l’adresse de la mission et confirmer la position du téléphone. Dans **Cá nhân → Thông tin cá nhân → Địa chỉ tham chiếu**, le travailleur peut saisir son adresse et confirmer la position sur place. Ces opérations sont ponctuelles. Elles sont indépendantes de la disponibilité immédiate et des règles du calendrier. Une nouvelle version de demande nécessite sa propre confirmation du point.

Le plan de recette réserve l’envoi et l’acceptation des invitations à la phase 07. La phase 06 prépare jusqu’à deux profils par place libre en automatique. Une place de cette sélection revient à un nouveau profil éligible si le vivier en contient un. La sélection manuelle est tenue en mémoire dans la vue. Une recherche lit les créneaux déjà réservés et conserve l’état des missions.

## Filtres et données

- Le serveur authentifie le compte avec Supabase Auth. La recherche vérifie le propriétaire, la confirmation, l’activité encore active et l’intégrité des créneaux avant de lire le vivier.
- Le code utilise l’identifiant d’activité du catalogue. Il écarte le demandeur, les activités désactivées et les suspensions présentes dans la projection privée.
- Pour une demande immédiate sur une journée, tous les créneaux utilisent la position ponctuelle du mode **Sẵn sàng làm việc**. Son expiration est vérifiée à la lecture, y compris avant le prochain passage de Cron. L’heure de fin de disponibilité doit couvrir chacun de ces créneaux.
- Pour une demande planifiée, le point vient de l’adresse de référence du travailleur. Une règle datée remplace la règle hebdomadaire, y compris lorsqu’elle bloque la journée. La couverture utilise l’union des plages adjacentes.
- Pour une demande immédiate qui commence aujourd’hui et se poursuit sur une autre date, le premier créneau dans l’ordre chronologique utilise la disponibilité immédiate. Tous les suivants utilisent le planning et le point de référence. Le même profil doit couvrir l’intégralité de la mission en heure vietnamienne.
- Toute réservation confirmée qui chevauche un créneau exclut le candidat. Les créneaux adjacents restent compatibles. Les bornes sont semi-ouvertes.
- La présélection utilise une bande de latitude suivie d’une distance géodésique. Chaque point applicable doit respecter le rayon de recherche et celui du travailleur. Pour une demande mixte, la distance informative est la plus grande des deux. Le navigateur reçoit une distance arrondie par tranches de 500 m.
- Le tarif est comparé par activité. Pour un forfait, PostgreSQL compare les produits en décimal exact à partir des secondes réellement travaillées. Un minimum absent accepte le montant proposé.
- Le texte libre d’une exigence indispensable nécessite une preuve autorisée correspondant à la version de la demande. Un résultat négatif écarte le profil. Une preuve absente compte comme non vérifiée. Les critères de ce type restent à alimenter depuis une source autorisée.
- Les profils notés sont triés par moyenne travailleur décroissante. Le UUID interne départage une égalité exacte par ordre croissant. L’identifiant visible est dérivé de la demande et du profil. Les nouveaux sont groupés à part et affichent **Mới**.

## Distance et données manquantes

Le matching V1 filtre à vol d’oiseau et affiche une distance approximative. Le calcul d’itinéraires, le temps de trajet, les fenêtres de départ et les limites de paires sont abandonnés pour ce parcours. La distance et la compatibilité des créneaux servent au recrutement. L’heure d’arrivée dépend du trajet réel.

Un point de mission absent déclenche une demande de confirmation explicite de la position sur place. Un profil sans point de référence requis reste hors des résultats et rejoint le compteur de positions manquantes. La phase de gestion des missions porte la future action ponctuelle **Tôi bắt đầu đi** décrite dans le cahier fonctionnel.

## Frontière d’accès

La fonction Edge `lamthem-match-workers` vérifie l’identité avant un seul appel SQL groupé. Le rôle serveur est le seul à pouvoir appeler le point d’entrée SQL de matching. Le schéma métier reste privé et les nouvelles tables activent la RLS forcée. Les RPC de position vérifient le propriétaire. Les coordonnées restent dans PostgreSQL. Le navigateur reçoit des cartes paginées avec nom affichable, photo autorisée, activité, note, nombre d’avis et distance approximative. Les comptes anonymes et les demandes d’un tiers sont refusés. Les journaux contiennent des durées et des compteurs agrégés.

Les réservations confirmées, suspensions et notes sont des projections de lecture. Leurs producteurs appartiennent aux fonctionnalités correspondantes. Les favoris sont enregistrés dans `lamthem.match_favorites` par les RPC de phase 6. L’ajout vérifie le compte et sa demande confirmée et utilise l’identifiant opaque du résultat. Le listing retourne les seuls favoris du compte, sous la forme d’identifiants opaques et de noms affichables. Le matching utilise uniquement Supabase Auth et PostgreSQL, avec zéro appel OpenAI et zéro appel d’itinéraire.

## Rejouer la recette

Exécuter `npm run lint`, `npm test` et `npm run build`. Le build isolé avec `LAMTHEM_AUTH_SANDBOX=true` permet de tester le parcours mobile avec des identités et des positions fictives. La recette réseau autorise uniquement l’authentification Supabase et le RPC de matching.

Dans PostgreSQL 17 isolé, appliquer les migrations Làm Thêm dans l’ordre, puis la migration de phase 6. Charger `supabase/tests/fixtures/lamthem_phase6_matching.sql` et exécuter `supabase/tests/035_lamthem_phase6_matching.sql` dans la même session. Les scénarios SQL annulent leurs écritures. Pour évaluer un volume, utiliser une transaction isolée.

~~~sql
begin;
set local lamthem.match_fixture = 'enabled';
select pg_temp.match_seed(1000, '2027-01-04 16:00:00+07');
analyze lamthem.worker_activities;
analyze lamthem.schedule_rules;
analyze lamthem.live_availability;
explain (analyze, buffers)
select lamthem.match_snapshot(pg_temp.match_id(900001), pg_temp.match_id(910001),
  '5000', 'manual', false, '2027-01-04 16:00:00+07');
rollback;
~~~

Le jeu accepte 30, 100, 1 000 et 10 000 travailleurs. Pour inspecter les étapes internes, utiliser `auto_explain` avec les instructions imbriquées sur la base isolée. Les étapes partageant une même requête, leurs durées de plan peuvent se recouvrir.

La recette physique du microphone sur iPhone prévue en phase 5 reste à faire par Téo. Les [critères V1](lamthem-v1/cahier-technique.md#critères-de-validation) distinguent le résultat vide des positions manquantes et couvrent les trois types de mission.

## Publication ciblée

Contrôler l’historique Supabase, appliquer la seule migration de phase 6 si elle manque et déployer `lamthem-match-workers`. Publier le front par GitHub Pages avec `PRESERVE_HOME_AI`. Comparer l’artefact au site servi et effectuer la recette avec un compte autorisé. La migration ajoute le contrôle de la première date immédiate dans la fonction de sauvegarde Làm Thêm existante. Les jobs de recette utilisent un marqueur unique et se nettoient selon la procédure de phase 5.

## Retour arrière

Préparer la révision précédente des seuls fichiers Làm Thêm avec le contrôle `PRESERVE_HOME_AI`. Le retour arrière SQL est réservé à des tables de phase 6 vides et à une base sans demande mixte. Il restaure le contrôle de date de phase 5. Avec des données collectées, utiliser une correction compatible qui les préserve.
