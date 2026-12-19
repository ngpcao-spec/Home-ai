# Làm Thêm — délai des offres et sonnerie

La notification interne reste la source de l'invitation. PostgreSQL inscrit la livraison dans la file durable puis demande un envoi. `pg_net` lance la requête après validation de la transaction. Le réveil est unique dans chaque transaction, même pour plusieurs destinataires ou appareils. Le Cron `lamthem-web-push-v1`, toutes les 20 secondes, récupère les lignes encore à traiter. Les deux chemins utilisent le même verrou de livraison et recontrôlent les droits, le pilote et l'état de l'offre. Les nouvelles offres passent avant les rappels et les messages, eux-mêmes prioritaires sur les autres notifications en attente.

L'application ouverte écoute le canal Realtime privé du travailleur. Le message transporte l'identifiant de l'offre et l'heure de l'événement. La fenêtre valide à nouveau l'accès via l'API habituelle et utilise la même procédure d'acceptation ou de refus que la liste des invitations. La sonnerie originale se règle dans **Cá nhân → Thông báo → Âm thanh lời mời làm việc**. L'application la joue au maximum 20 secondes après activation par l'utilisateur. La fermeture de l'alerte laisse l'offre dans la liste. La date limite de l'offre reste celle décidée par le serveur.

Le Service Worker laisse le système présenter une notification générique en arrière-plan. Les sons et vibrations dépendent de l'appareil et de ses réglages. Au premier plan, l'écran d'offre s'affiche même lorsque le système a déjà pris en charge l'alerte sonore. Le Service Worker conserve le son système si la fenêtre ne confirme pas le démarrage de la sonnerie. Le registre local évite qu'une même offre sonne via les deux chemins.

Un toucher sur la notification ouvre l'écran d'offre si l'invitation est encore ouverte. Pour une invitation déjà traitée ou fermée, Làm Thêm affiche son état dans le détail habituel.

## Mesures

| Repère | Mesure |
|---|---|
| T0 | `invitations.sent_at` |
| T1 | `invitation_events.recorded_at` |
| T2 | `push_deliveries.queued_at` |
| T3 | `push_deliveries.attempted_at` |
| T4 | `push_deliveries.provider_sent_at` |
| T5 | `push_deliveries.provider_replied_at` |
| T6 | Réception par le Service Worker si la trace locale est observable |
| T7 | Affichage observé sur l'appareil, ou marque de performance `lamthem-incoming-offer-shown` pour la feuille dans l'application ouverte |

Les champs ajoutés peuvent être vides sur les livraisons antérieures. `opened_at` mesure le clic sur le lien Web Push. Un HTTP 201 indique l'acceptation de l'envoi par le service Push. La date d'affichage sur l'appareil vient de la recette physique.

## Retour arrière

1. Appliquer le SQL ciblé dans `supabase/rollbacks/lamthem_offer_notifications.down.sql` via une migration de retour arrière. Le Cron existant continue de dépiler avec son comportement précédent. Les abonnements, les invitations et leurs traces sont conservés.
2. Redéployer la version précédente de la seule fonction Edge `lamthem-web-push` si le changement d'enveloppe Push doit également être annulé.
3. Annuler le commit frontal par un revert normal sur `main`. Publier via le workflow GitHub Pages avec `PRESERVE_HOME_AI`, puis confirmer la version servie, le remplacement du Service Worker et l'état des trois Cron Làm Thêm.

Sources de fonctionnement [Supabase pg_net](https://supabase.com/docs/guides/database/extensions/pg_net), [Realtime Authorization](https://supabase.com/docs/guides/realtime/authorization) et [Web Push sur iOS et iPadOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/).
