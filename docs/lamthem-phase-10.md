# Làm Thêm · Phase 10 · Messagerie privée

## Périmètre

Le lot « Chat et appels » du [plan de recette](lamthem-v1/PLAN-RECETTE.csv) inclut le texte, les photos, la copie d’une consigne collective dans chaque fil et les appels audio. La recette locale de ce lot couvre le texte et les photos. Les maquettes 12 et 13 servent de référence pour l’accès depuis la fiche de mission, l’en-tête du correspondant, les bulles et la zone de saisie. Les quatre onglets restent en place.

Le code HOME AI a servi de référence pour l’accès depuis la mission, le rendu du texte échappé, le rattrapage des événements et la notification interne. Les règles de statut et les RPC de HOME AI appartiennent à son propre modèle de mission. Làm Thêm utilise le cycle d’affectation, la session isolée et le centre de notifications déjà en place dans son application.

## Conversations et échéance

Une affectation créée par l’acceptation obtient un seul fil. Le demandeur et son travailleur en sont les deux participants. La migration reprend les affectations acceptées existantes. La fiche **Công việc** donne accès à **Nhắn tin**. Depuis **Trang chủ**, la carte de prochaine mission mène à la même fiche.

La décision validée utilise la fin du **dernier créneau prévu** comme départ du délai de 48 heures. PostgreSQL refuse un nouvel envoi dès l’instant exact de l’échéance. Pour plusieurs jours, le premier créneau sert aux rappels existants et le dernier à la fermeture du chat. La clôture du chat laisse les états de réalisation et de paiement indépendants. Après annulation explicite, le fil est en lecture seule pour les deux anciens participants. Après fermeture, texte et photos restent consultables par ces deux comptes. La politique de conservation et l’accès du support en cas de litige restent à valider. Aucune purge automatique n’est mise en place.

## Texte, temps réel et consignes

Les RPC revalident la session et la participation à chaque action. Le texte est limité à 1 000 caractères après nettoyage des espaces. Le DOM échappe le contenu. Le navigateur affiche le message lorsque PostgreSQL l’a enregistré et conserve la clé d’envoi en cas de réponse perdue. Une reprise avec la même clé et le même contenu renvoie le reçu original. Le navigateur pagine par identifiant, par pages de 30 messages. Les accusés d’envoi et le curseur de rattrapage sont indépendants, ce qui permet de retrouver un message reçu avant un accusé portant un identifiant supérieur.

Une connexion utilise un seul canal Broadcast privé par compte pour le fil actif et les non-lus. Un message déclenche deux signaux légers, réservés aux comptes des deux participants. Les signaux contiennent uniquement des identifiants de fil et de message et le sens de l’événement. Les RPC restent la source de données. Le rattrapage démarre à la reconnexion ou après un signal. Une lecture avancée met à jour un curseur serveur. Le centre interne présente un élément par fil non lu et ouvre sa conversation. La déconnexion retire l’abonnement, vide le fil et révoque les URL locales des photos. [Autorisations Realtime](https://supabase.com/docs/guides/realtime/authorization) · [Broadcast Supabase](https://supabase.com/docs/guides/realtime/broadcast).

Le demandeur voit l’effectif destinataire avant confirmation d’une **consigne collective**. Un changement de l’audience force un nouveau contrôle et une confirmation explicite. Toutes les copies sont écrites dans une même transaction. Un échec annule le lot et une répétition identique retrouve le même reçu. Chaque réponse reste dans le fil individuel.

## Photos

Le navigateur prépare un aperçu et compresse en JPEG, jusqu’à 1 200 pixels sur le côté le plus long et 420 Kio avant transmission. Le choix de photos accepte JPEG, PNG, WebP et les images HEIC/HEIF que le navigateur sait décoder. L’Edge `lamthem-chat-photo` contrôle la session avec le JWT transmis au RPC, la participation, l’ouverture du chat, les dimensions, le type réel et la limite serveur de 480 Kio. Le décodeur refait un JPEG à partir des seuls pixels, ce qui retire EXIF et métadonnées GPS. La réservation associe la clé d’idempotence à l’empreinte du contenu.

Le bucket `lamthem-chat-photos` est privé. Les rôles applicatifs ne peuvent ni ouvrir ni signer les objets directement. L’Edge vérifie chaque lecture et renvoie les octets en `no-store`. Le navigateur crée une URL blob dans le fil courant et la révoque à sa fermeture. Une fermeture entre la réservation et la publication empêche l’apparition du message. Un échec après écriture du fichier peut laisser un objet de préparation privé. La même tentative peut reprendre cet objet tant que l’affectation autorise l’envoi. Pour le traitement manuel d’objets de préparation anciens, rapprocher les réservations de transfert de la table des messages et utiliser l’API Storage sur les seuls objets sans message après vérification. [Accès Storage](https://supabase.com/docs/guides/storage/security/access-control).

## Prérequis Stringee pour un lot d’activation distinct

Le client et le gestionnaire d’appels HOME AI montrent comment afficher un appel et utiliser un identifiant fournisseur séparé du numéro personnel. Les fonctions `issue-stringee-token` et `stringee-answer` vérifient les relations HOME AI dans `mission_calls` et `missions`.

L’activation propre à Làm Thêm demandera un échange de jetons et un enregistrement d’appel limités aux deux participants de l’affectation. Les deux côtés de l’appel devront contrôler la fenêtre officielle des missions confirmées ou en cours ainsi que la fermeture des échanges. Il faudra tester la séparation des callbacks signés et des identifiants, les permissions microphone, la coexistence avec HOME AI et la tarification du compte avant un essai entre comptes autorisés. Aucun bouton d’appel actif et aucun appel Stringee n’ont été ajoutés dans ce lot.

## Migration et retour arrière

La [migration dédiée](../supabase/migrations/20261217024310_lamthem_phase_10_private_chat.sql) prépare les tables, index, déclencheurs et RPC Làm Thêm, un bucket privé et des politiques limitées au nouveau bucket et au préfixe de canal Làm Thêm. Les verrous DDL utilisent `NOWAIT` en fin de transaction. Un conflit de verrou annule la migration. Les tâches Cron existantes et les politiques HOME AI sont indépendantes.

Pour une mise en service ultérieure autorisée, vérifier à nouveau le SQL et les politiques sur un environnement isolé Supabase avec Storage et Realtime. Publier ensuite uniquement l’Edge Làm Thêm et le frontend selon la procédure `PRESERVE_HOME_AI`. Si le projet utilise une vérification JWT interne pour cette Edge, vérifier avant publication la configuration du point d’entrée et l’autorisation via les RPC. Garder les valeurs Supabase côté serveur.

Le [script de pause](../supabase/operations/pause_lamthem_chat.sql) coupe les nouveaux envois en gardant les lectures autorisées. Le retour de l’interface peut repasser à la version précédente avec la base et le bucket conservés. Garder la migration, le bucket, les conversations, les photos et les reçus d’idempotence. Pour rétablir l’écriture, remettre `writes_enabled` à `true` après vérification.

## Recette et consommation

`npm run lint`, `npm test` et `npm run build` restent les commandes du dépôt. Le [banc SQL](../supabase/tests/verify-lamthem-phase10.mjs) reçoit une connexion à PostgreSQL isolé et une fabrique de connexions `open`. Le [banc Edge](../supabase/tests/edge/verify-lamthem-chat-photo.ts) passe sous Deno avec le véritable codec JPEG et un transport local. Les essais navigateur utilisent des profils fictifs et un simulateur WebSocket adossé aux écritures SQL de recette.

Un texte effectue une écriture RPC. Les lectures de rattrapage et le marqueur de lecture utilisent chacun un RPC quand nécessaire. Une photo requiert deux RPC pour réserver puis publier et une écriture Storage. Une lecture photo requiert un RPC d’accès et une lecture Storage. Deux événements Broadcast par message, auxquels s’ajoutent leurs remises aux connexions abonnées. L’infrastructure existante a été utilisée en environnement local. Aucun abonnement, appel d’IA, appel cartographique, appel Stringee ni Cron supplémentaire. [Prix Realtime](https://supabase.com/docs/guides/realtime/pricing) · [Prix Storage](https://supabase.com/docs/guides/storage/pricing) · [Tarifs Supabase et fonctions Edge](https://supabase.com/pricing).
