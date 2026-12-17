# Làm Thêm · Évaluations mutuelles

La phase 13 couvre les avis du lot officiel **11 — Paiements et avis**. Les cahiers envisageaient des appréciations et un commentaire facultatif. La décision V1 retient une note entière de 1 à 5 étoiles. Les cahiers laissaient ouvert le point de départ des 48 heures. Le délai démarre à la clôture financière normale de chaque affectation.

## Parcours des participants

- Après la déclaration de réalisation, sa confirmation, la déclaration de paiement et la confirmation de réception, chaque participant peut évaluer l’autre dans **Công việc**. L’ouverture suit la clôture de l’affectation, indépendamment de l’état des autres membres de l’équipe.
- Une seule note par sens couvre tous les créneaux de l’affectation. L’écran propose cinq étoiles sans choix préalable et une confirmation explicite. Une note envoyée reste en lecture seule.
- Deux notes sont publiées ensemble dès le second envoi. Une note seule devient visible à la date limite. Une affectation sans note à l’échéance reste sans avis. Une nouvelle note est refusée à partir de l’instant limite, même si une requête reçue avant l’échéance a dû attendre le verrou PostgreSQL.
- Les heures visibles utilisent **Asia/Ho_Chi_Minh**. Le centre de notifications propose le lien vers l’avis à l’ouverture, puis lors de la publication. Les notifications d’évaluation sont affichées dans l’application et dédupliquées par affectation et type d’événement.
- Les affectations annulées, interrompues ou contestées restent hors du parcours normal. Un désaccord de règlement bloque donc actuellement l’accès à l’avis. La future règle administrative déterminera le traitement de ces situations.

## Calcul, profil et matching

Chaque moyenne est la somme des notes publiées du rôle divisée par leur nombre. **Cá nhân** affiche séparément la note reçue comme travailleur et comme demandeur, avec le nombre de notes et **Mới** quand ce rôle est encore sans évaluation. L’écran arrondit la moyenne à une décimale. Le matching utilise la moyenne PostgreSQL du rôle travailleur avant arrondi. À moyenne égale, l’ordre stable suit l’UUID technique du travailleur. Une vague automatique continue de réserver une invitation à un nouveau travailleur éligible quand il y en a un.

Le profil et le matching lisent la même source. La sélection regroupe les notes des candidats déjà éligibles en une opération SQL. Une note publiée par échéance entre dans le matching dès la prochaine recherche, même si personne n’ouvre le profil. La fermeture du chat suit sa propre échéance.

## Cloisonnement et publication

`lamthem.reviews` est privée et applique RLS. Les rôles clients ne peuvent lire ou écrire ces lignes directement. Les RPC authentifiées déduisent les participants et le rôle évalué à partir de l’affectation autorisée. Elles renvoient la note de son auteur. La contrepartie reçoit cette note à partir de sa date de publication. Le profil, les compteurs, le matching et le centre de notifications appliquent le même seuil serveur. [RLS Supabase](https://supabase.com/docs/guides/database/postgres/row-level-security)

PostgreSQL verrouille la ligne de l’affectation avant de vérifier l’échéance et d’inscrire l’avis. Le second envoi inscrit la même heure de publication pour les deux avis dans une transaction. La contrainte d’unicité couvre l’affectation et l’auteur ainsi que l’affectation et le rôle évalué. Une nouvelle tentative de la même note renvoie le résultat existant. Une autre valeur est refusée. [Verrous PostgreSQL 17](https://www.postgresql.org/docs/17/explicit-locking.html)

Quand il n’y a qu’une note, la date limite est inscrite dès l’envoi. Aucune tâche planifiée ne modifie l’avis. La mise en visibilité est déterminée à chaque lecture selon l’heure serveur. Le lot n’introduit aucun appel hors de Supabase.

## Recettes et mise en service ultérieure

Le registre privé `lamthem.payment_recipe_jobs` exclut les missions certifiées de l’ouverture des avis et du calcul des moyennes. Les deux anciens paiements fictifs confirmés se trouvent déjà dans ce registre. Parmi les autres demandes repérées, cinq missions des comptes autorisés sont à inscrire après revalidation et accord avant un éventuel déploiement. Deux libellés de phase 9 restent à confirmer. La note de recette donne les références exactes. Les futurs essais d’évaluation utilisent des profils fictifs en environnement isolé.

La migration à préparer est `20261217095110_lamthem_phase_13_reviews.sql`. Au moment d’une éventuelle publication, vérifier le registre Supabase et la version de `lamthem.match_snapshot`. La migration contrôle les fragments qu’elle remplace et s’interrompt si la définition attendue a changé. Vérifier les RPC du profil, du matching et des notifications, puis publier l’interface selon `PRESERVE_HOME_AI`. [Fonctions Supabase](https://supabase.com/docs/guides/database/functions)

## Retour arrière ciblé

Le script `supabase/rollbacks/20261217095110_lamthem_phase_13_reviews.down.sql` suspend les deux points d’entrée d’écriture du rôle authentifié. Les avis stockés, leurs dates de publication, les lectures et les moyennes restent disponibles. Revenir au build Làm Thêm précédent selon `PRESERVE_HOME_AI` si le problème touche l’interface. Pour reprendre les écritures après correction, rétablir les deux permissions `EXECUTE` de la migration.

## Recette reproductible

La suite `supabase/tests/verify-lamthem-phase13.mjs` utilise les migrations et les jeux fictifs du projet dans un PostgreSQL isolé. Elle contrôle les 24 scénarios A à X, la limite à la microseconde, les appels concurrents sur trois connexions actives, les accès directs et la préservation des avis lors de la suspension des envois. `test/lamthem-reviews.test.mjs` vérifie l’écran, les liens privés et la récupération après perte de la réponse serveur.