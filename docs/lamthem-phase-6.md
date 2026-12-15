# Làm Thêm · Phase 06 · Filtrage et classement

## Parcours local

Ouvrir une demande confirmée dans **Công việc → Đã đăng**, puis choisir **Tìm người phù hợp**. Le rayon initial est de 5 km. Le demandeur peut choisir le mode et relancer avec un rayon de 1, 3, 5, 10, 15 ou 20 km. L’option **Cả Nha Trang** utilise la limite géographique validée dans le schéma privé. Le mode manuel conserve les sélections durant la consultation. Le mode favoris démarre dans la liste du demandeur. Le bouton **Tìm ngoài danh sách yêu thích** autorise explicitement l’élargissement pour la recherche en cours.

Le cœur d’un résultat ajoute ou retire un profil dans la liste personnelle. **Cá nhân → Người yêu thích** affiche cette liste et permet de retirer un profil en dehors d’une recherche.

Une demande confirmée et un point de mission appartiennent à la même version. Dans le cas d’une adresse existante sans point, se placer à l’adresse de la mission et confirmer la position du téléphone. Dans **Cá nhân → Thông tin cá nhân → Địa chỉ tham chiếu**, le travailleur peut saisir son adresse et confirmer la position sur place. Ces opérations sont ponctuelles. Elles sont indépendantes de la disponibilité immédiate et des règles du calendrier. Une nouvelle version de demande nécessite sa propre confirmation du point.

Le plan de recette réserve l’envoi et l’acceptation des invitations à la phase 07. La phase 06 prépare jusqu’à deux profils par place libre en automatique. Une place de cette sélection revient à un nouveau profil éligible si le vivier en contient un. La sélection manuelle est tenue en mémoire dans la vue. Une recherche lit les créneaux déjà réservés et conserve l’état des missions.

## Filtres et données

- Le serveur authentifie le compte avec Supabase Auth. La recherche vérifie le propriétaire, la confirmation, l’activité encore active et l’intégrité des créneaux avant de lire le vivier.
- Le code utilise l’identifiant d’activité du catalogue. Il écarte le demandeur, les activités désactivées et les suspensions présentes dans la projection privée.
- Pour une demande immédiate, la position provient du mode **Sẵn sàng làm việc** encore actif. Son expiration est vérifiée à la lecture. Les créneaux doivent finir au plus tard à l’heure de fin déclarée. Le contrôle de la position reprend la fenêtre de prise de mesure de la phase 4.
- Pour une demande planifiée, le point vient de l’adresse de référence du travailleur. Une règle datée remplace la règle hebdomadaire, y compris lorsqu’elle bloque la journée. La couverture utilise l’union des plages adjacentes. Le même profil doit couvrir tous les créneaux en heure vietnamienne.
- Toute réservation confirmée qui chevauche un créneau exclut le candidat. Les bornes sont semi-ouvertes. Les réservations immédiatement voisines des créneaux demandés nécessitent un contrôle de trajet. Les réservations passées sont écartées de ce calcul.
- La présélection utilise une bande de latitude suivie d’une distance géodésique. Le profil doit respecter le rayon de recherche et son propre rayon de déplacement. Le navigateur reçoit une distance arrondie par tranches de 500 m.
- Le tarif est comparé par activité. Pour un forfait, PostgreSQL compare les produits en décimal exact à partir des secondes réellement travaillées. Un minimum absent accepte le montant proposé.
- Le texte libre d’une exigence indispensable nécessite une preuve autorisée correspondant à la version de la demande. Un résultat négatif écarte le profil. Une preuve absente compte comme non vérifiée. Les critères de ce type restent à alimenter depuis une source autorisée.
- Les profils notés sont triés par moyenne travailleur décroissante. Le UUID interne départage une égalité exacte par ordre croissant. L’identifiant visible est dérivé de la demande et du profil. Les nouveaux sont groupés à part et affichent **Mới**.

## Trajets

Amazon Location fournit une matrice d’itinéraires compatible en principe avec GrabMaps au Vietnam. La fonction Làm Thêm utilise un adaptateur autonome et le contrat de l’API Routes v2. Une recherche déduplique ses paires identiques et regroupe les trajets par origine ou destination commune, direction et heure de départ. Le service est appelé après les filtres SQL. Le nombre de paires par recherche est plafonné par la configuration du serveur. Le coût est calculé par paire et dépend de la catégorie tarifaire de l’appel. Singapour prévoit 0,0005 USD par paire Core et 0,0015 USD par paire Advanced au tarif public observé le 15 décembre 2026. [Tarifs AWS par région](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonLocationService/current/ap-southeast-1/index.json) · [Règles de facturation](https://docs.aws.amazon.com/location/latest/developerguide/routes-pricing.html)

Pour une mission immédiate, la durée d’itinéraire doit tenir avant le début du premier créneau, en tenant compte de la réservation qui le précède lorsqu’elle existe. Pour une mission planifiée, l’intervalle entre deux créneaux confirme ou écarte les trajets liés à une réservation voisine. Une paire exacte au même point indique un lieu commun. Un fournisseur indisponible, un horaire invalide ou un point absent laisse le contrôle en attente. Si une journée planifiée manque d’heure de départ vérifiable avant son premier créneau, le profil reste en attente de vérification. Ce cas apparaît séparément dans le résultat et n’engage aucun appel cartographique pour ce profil.

Le cahier laisse à confirmer le seuil général entre immédiat et planifié, la durée de trajet maximale éventuelle et les missions mêlant des créneaux immédiats et futurs. Le moteur utilise les fenêtres réellement disponibles et renvoie un état explicite pour les missions mixtes. L’activation d’Amazon Location demande un identifiant autorisé pour `geo-routes:CalculateRouteMatrix`, un mode de transport validé et un plafond de paires. Une clé limitée à des référents web peut être incompatible avec un appel Edge. La compatibilité effective et les droits du projet HOME AI restent à vérifier dans un essai distinct. [GrabMaps](https://docs.aws.amazon.com/location/latest/developerguide/GrabMaps.html) · [Droits et restrictions des clés AWS](https://docs.aws.amazon.com/location/latest/developerguide/using-apikeys.html)

## Frontière d’accès

La fonction Edge `lamthem-match-workers` vérifie l’identité avant un seul appel SQL groupé. Le rôle serveur est le seul à pouvoir appeler le point d’entrée SQL de matching. Le schéma métier reste privé et les tables nouvelles activent la RLS forcée. Les RPC de position effectuent une vérification de propriétaire. Le navigateur reçoit des cartes paginées avec nom affichable, photo autorisée, activité, note, nombre d’avis, distance approximative et estimation disponible. Les comptes anonymes et les demandes d’un tiers sont refusés. Les journaux contiennent des durées et des compteurs agrégés.

Les réservations confirmées, suspensions et notes sont des projections de lecture. Leurs producteurs appartiennent aux fonctionnalités correspondantes. Les favoris sont enregistrés dans `lamthem.match_favorites` par les RPC de phase 6. L’ajout vérifie le compte et sa demande confirmée et utilise l’identifiant opaque du résultat. Le listing retourne seulement les favoris du compte sous la forme d’identifiants opaques et de noms affichables. Les contrôles de trajet utilisent `LAMTHEM_MATCH_ROUTE_KEY`, `LAMTHEM_MATCH_ROUTE_REGION`, `LAMTHEM_MATCH_TRAVEL_MODE` et `LAMTHEM_MATCH_ROUTE_PAIR_LIMIT`. Le matcher est indépendant des modèles d’assistance de phase 5.

## Rejouer la recette

Exécuter `npm run lint`, `npm test` et `npm run build`. Le build isolé avec `LAMTHEM_AUTH_SANDBOX=true` permet de tester le parcours mobile avec des identités et des trajets simulés.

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

Le jeu accepte 100, 1 000 et 10 000 travailleurs. Pour inspecter les étapes internes, utiliser `auto_explain` avec les instructions imbriquées sur la base isolée. Les étapes partageant une même requête, leurs durées de plan peuvent se recouvrir.

La recette physique du microphone sur iPhone prévue en phase 5 reste à faire par Téo. Les contrôles de cette phase utilisent des trajets simulés. Ils servent aussi à vérifier le repli explicite lorsque le fournisseur ne répond pas.

## Retour arrière

Préparer la révision précédente des seuls fichiers Làm Thêm avec le contrôle `PRESERVE_HOME_AI`. Le script SQL d’annulation est réservé à des tables de phase 6 vides. S’il existe déjà des données, utiliser une correction compatible qui les préserve.
