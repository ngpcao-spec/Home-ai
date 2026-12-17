# Làm Thêm · Évaluations mutuelles

La phase 13 couvre les avis du lot officiel **11 — Paiements et avis**. Chaque partie peut laisser une note entière de 1 à 5 étoiles par affectation. Une confirmation explicite rend la note immuable.

## Ouverture et délai

| État de l’affectation | Accès à l’évaluation et point de départ |
| --- | --- |
| Réalisation confirmée, paiement reçu, en attente ou contesté | Ouverture à l’heure serveur de la confirmation de réalisation. Pour plusieurs jours, le dernier créneau doit être terminé. |
| Invitation non acceptée ou refusée, annulation avant commencement | Aucun accès à l’évaluation. |
| Interruption après commencement confirmée par les deux parties | Ouverture à l’heure de la réponse par laquelle la seconde partie entérine l’interruption. |
| Réalisation contestée ou interruption non résolue | Évaluation en attente. La future administration devra enregistrer le moment où sa décision établit la réalisation ou entérine l’interruption. |

Le délai de 48 h est individuel et indépendant du règlement. Déclaration, contestation et réception du paiement laissent l’échéance identique. Les missions existantes conservent leurs horodatages historiques. Une fenêtre échue reste fermée. Une fenêtre encore ouverte conserve uniquement son temps restant. Les dates sont affichées en heure du Vietnam.

Les participants accèdent à l’avis depuis la mission dans **Công việc**. Deux notes deviennent visibles simultanément au second envoi. Une note seule devient visible à l’échéance. Le centre de notifications l’affiche à sa prochaine consultation. L’échéance passe sans envoi automatique.

## Profil, matching et confidentialité

Chaque moyenne se calcule à partir des notes publiées pour son seul rôle. **Cá nhân** affiche la note comme travailleur, la note comme demandeur, leurs compteurs et **Mới** pour le rôle sans avis. Le matching utilise la moyenne travailleur avant arrondi, puis l’UUID technique en cas d’égalité. Une vague automatique réserve toujours une invitation à un nouveau travailleur éligible quand il y en a un.

La table des avis et le registre de recette sont privés et protégés par RLS. Les RPC vérifient la session, l’affectation, les participants, l’état de réalisation et l’heure serveur. Le verrou sur l’affectation sérialise les dépôts et les transitions de la mission. La base garantit l’unicité par auteur et par rôle. Une répétition à l’identique retourne la note existante. Le profil, les compteurs, le matching et les notifications ne voient la note reçue qu’après publication. [RLS Supabase](https://supabase.com/docs/guides/database/postgres/row-level-security)

## Missions de recette

Le registre propre aux évaluations complète les exclusions déjà enregistrées par la phase 12 et conserve les données financières. La procédure d’inscription vérifie les références exactes, le propriétaire et la liste d’invitations. L’identification ne repose ni sur le libellé ni sur une règle générale liée au compte.

Les avis d’une recette restent bloqués, sauf pour l’invitation privée explicitement autorisée dans le registre. Cette exception permet une recette avec les deux participants Google autorisés. Le serveur inscrit un marqueur de recette sur chaque note créée dans ce parcours. Ce marqueur et les registres sont consultés pour exclure les avis fictifs des moyennes, du compteur, de **Mới**, du matching et des notifications générales. L’écran privé porte le libellé **Đánh giá thử nghiệm**. Les lectures par un tiers restent interdites.

## Publication et retour arrière

1. Vérifier le SHA publié et le registre Supabase. Appliquer uniquement la migration `20261217103332_lamthem_phase_13_review_recipes.sql` si elle est absente.
2. Contrôler les références et exécuter `supabase/operations/register_lamthem_phase_13_review_recipes.sql` sur le projet de production avant d’installer les RPC. Cette opération écrit uniquement le registre des avis.
3. Vérifier que toutes les recettes établies sont couvertes. Appliquer uniquement `20261217103345_lamthem_phase_13_reviews.sql`. Elle valide les points d’intégration des missions et du matching et annule sa transaction si la définition attendue a changé.
4. Vérifier le backend puis publier l’interface sous `PRESERVE_HOME_AI`. Pour la recette hébergée, utiliser uniquement l’invitation autorisée et les deux participants validés. Contrôler les deux projections de réputation avant et après.
5. En cas de retour arrière, exécuter `supabase/rollbacks/20261217103345_lamthem_phase_13_reviews.down.sql` pour suspendre les écritures, puis republier le build antérieur de Làm Thêm si nécessaire. Les notes, leurs états et les données de mission et de règlement restent conservés. Une correction peut rétablir les deux permissions `EXECUTE` de la migration.

Le changement est couvert dans `supabase/tests/verify-lamthem-phase13.mjs` par A à X et les 13 contrôles complémentaires. Les tests incluent une échéance contrôlée, de vraies connexions concurrentes dans une base isolée, des accès SQL directs et l’exclusion d’une recette après publication privée. L’interface est couverte par `test/lamthem-reviews.test.mjs`. [Fonctions Supabase](https://supabase.com/docs/guides/database/functions)