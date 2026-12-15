# Làm Thêm · Planning et disponibilités

Le calendrier affiche la semaine et le mois. Les plages hebdomadaires sont communes à toutes les activités et s’expriment en heure du Vietnam. Une exception datée remplace le planning de cette seule journée. Une exception vide bloque ses disponibilités. Le bouton « Dùng lại lịch hằng tuần » retire l’exception.

Les créneaux sont des intervalles `[début, fin[`. Deux plages peuvent se toucher. Une plage qui traverse minuit est divisée entre deux jours. L’heure `24:00` est admise comme fin. L’agenda conserve les missions réservées et retire leurs heures des plages libres, y compris lorsqu’une journée est bloquée.

## Disponibilité immédiate

Sur l’accueil, le travailleur choisit une heure de fin en heure du Vietnam. Il peut aller jusqu’à minuit. La validation demande une position ponctuelle. Si l’accès à la position est refusé, l’activation échoue et le calendrier reste accessible. Le bouton d’arrêt retire la position. Une disponibilité arrivée à échéance est inactive, y compris si le navigateur est fermé.

`20261215050000_lamthem_live_availability.sql` conserve cet état à part dans `lamthem.live_availability`. Les RPC utilisent l’identité de l’appelant et renvoient seulement son identifiant et l’heure de fin. Le schéma `lamthem` reste privé. Les invitations et les réservations réelles relèvent des lots suivants.

### Suppression des positions expirées

`20261215053000_lamthem_live_availability_cleanup.sql` ajoute un index par échéance et une fonction privée de nettoyage réservée au rôle de maintenance. Elle supprime jusqu’à 500 positions par passage, des échéances les plus anciennes aux plus récentes. Elle laisse la prochaine exécution traiter les lignes verrouillées. La réponse contient uniquement le nombre de lignes supprimées.

Après les migrations et avant de publier l’interface, exécuter `supabase/operations/enable_lamthem_live_availability_cleanup.sql` explicitement dans la base cible. Utiliser le rôle de maintenance qui a appliqué les migrations. Le script exige les droits de nettoyage et vérifie que le rôle peut travailler hors des politiques RLS réservées aux utilisateurs. Il crée une seule tâche `lamthem_live_availability_cleanup`. La tâche existante est conservée si sa configuration correspond. Toute divergence interrompt l’activation. Le script laisse les tâches HOME AI en place.

Le passage toutes les cinq minutes représente 288 exécutions par jour au rythme prévu. Vérifier le premier succès dans `cron.job_run_details` et le nombre de positions expirées sans afficher les coordonnées. Une position peut rester après son échéance pendant une panne, un verrou ou un retard de traitement. Vérifier aussi la rétention de l’historique Cron dans la base cible. [Documentation Supabase Cron](https://supabase.com/docs/guides/cron)

```sql
select j.active, j.schedule, r.status, r.start_time, r.end_time
from cron.job as j
left join lateral (
  select status, start_time, end_time
  from cron.job_run_details
  where jobid = j.jobid
  order by start_time desc
  limit 1
) as r on true
where j.jobname = 'lamthem_live_availability_cleanup';

select count(*) as expired_positions, min(ends_at) as oldest_expiration
from lamthem.live_availability
where ends_at <= statement_timestamp();
```

Pour la recette, appliquer les migrations Làm Thêm dans une base isolée, puis exécuter `032_lamthem_live_availability.sql` et `033_lamthem_live_availability_cleanup.sql`. Tester le refus d’accès à la position dans un navigateur. Pour retirer le nettoyage, exécuter d’abord `20261215053000_lamthem_live_availability_cleanup.down.sql`. Ce script retire la tâche Làm Thêm, la fonction et l’index. Ensuite, `20261215050000_lamthem_live_availability.down.sql` peut retirer les objets de disponibilité immédiate si la table est vide.

## Migration et contrôle

`20261215040500_lamthem_phase_4_schedule.sql` ajoute `lamthem.schedule_rules` et expose deux RPC sous l’identité de l’appelant. La RLS autorise uniquement le propriétaire. Le schéma `lamthem` reste privé. Le serveur valide les plages et compare l’état précédent sous un verrou de la ligne du profil, afin qu’une sauvegarde périmée n’écrase pas une modification concurrente. La date du serveur est évaluée dans `Asia/Ho_Chi_Minh`.

La clé étrangère cible `lamthem.profiles`. La migration tente le verrou nécessaire avec `NOWAIT` en fin de transaction. Un conflit annule toute la migration. Les tests SQL `031_lamthem_schedule.sql` s’exécutent sur une base isolée après les migrations des phases 2 et 3.

## Retour arrière

Si des règles existent, republier l’interface de la phase 3 avec `PRESERVE_HOME_AI=true` en conservant la migration et les lignes de planning. Si les écritures doivent être suspendues, révoquer l’exécution de `public.lamthem_set_schedule(uuid, text, jsonb, jsonb)` pour `authenticated`.

`20261215040500_lamthem_phase_4_schedule.down.sql` retire les seuls objets de la phase 4 sur une cible vide. Le script s’arrête en présence de règles, y compris de journées bloquées, et utilise `NOWAIT` pour les verrous. L’historique de la migration ne doit être retiré qu’après un retour arrière SQL réussi.
