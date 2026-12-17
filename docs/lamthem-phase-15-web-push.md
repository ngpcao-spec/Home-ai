# Làm Thêm · Web Push

Le plan de recette rattache les notifications au **lot 08**. Cette livraison utilise le nom de travail **phase 15**. La boîte de réception existante continue à afficher les événements métier avec ou sans autorisation système.

## Installation et consentement

Le manifeste fixe l’identité `/Home-ai/lamthem/`, un démarrage dans ce périmètre et l’affichage autonome. Le Service Worker Làm Thêm reste sous la même route. Il prend les mises à jour sans cache intermédiaire. Il n’intercepte aucune requête et ne stocke aucune page, photo, adresse, donnée de compte ou donnée bancaire. Les modules de l’application restent versionnés par le build. Le retour Google utilise l’URL de base Làm Thêm. [Guide WebKit pour iOS et iPadOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)

Dans **Cá nhân → Thông báo**, **Bật thông báo** déclenche la demande système. Safari sur iPhone et iPad utilise directement l’abonnement à partir du geste. L’interface détecte les capacités réelles et présente l’aide d’installation sur les appareils Apple mobiles hors écran d’accueil. Il faut iOS ou iPadOS 16.4 au minimum pour la réception depuis une application web ajoutée à l’écran d’accueil. La disponibilité dépend également de la configuration du navigateur et du système. [Conditions et mécanismes Apple](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers)

Une installation possède une identité et un abonnement associés à un seul compte et à sa session. Le compte peut gérer plusieurs appareils depuis le profil et désactiver l’un d’eux. La limite technique est de 10 abonnements actifs et 30 inscriptions par compte sur 24 heures. Une inscription répétée avec les mêmes paramètres renvoie la même liaison. Si le compte change, la liaison locale est supprimée avant d’afficher la nouvelle session.

La déconnexion hors ligne enlève la session Làm Thêm et désarme les notifications locales. Une capacité aléatoire, qui ne donne que le droit de révoquer cette liaison, est conservée jusqu’au retour du réseau. Le serveur mémorise seulement son empreinte. La révocation efface les clés et l’URL de la ligne de l’appareil. Un push déjà confié au fournisseur peut encore atteindre le navigateur. Le Service Worker vérifie la liaison locale et l’échéance avant tout affichage.

## Événement, file et réception

Les événements déjà utilisés par la boîte interne alimentent une file technique à la validation de la transaction. La migration ne reprend aucun événement historique. Les recettes identifiées par les registres existants restent exclues, sauf les invitations et messages des deux participants d’un dossier de pilote expressément inscrit par l’opérateur. Aucun rappel historique ne reçoit cette exception. Une erreur de mise en file journalise un code technique et laisse réussir l’action métier. Les invitations, messages et règlements restent consultables via leurs parcours habituels.

| Source interne | Événements relayés |
| --- | --- |
| Historique des invitations | Nouvelle invitation, confirmation travailleur, acceptation côté demandeur, fermeture, recrutement complet |
| Rappels publiés | H-24, H-2, H-1 et H-30, avec les échéances et conditions existantes |
| Missions et paiements | Annulation par le travailleur, départ, arrivée, réalisation déclarée, déclaration de paiement, réception confirmée et problèmes nécessitant une action |
| Conversations | Nouveau message, avec ou sans photo. Un envoi système au plus par conversation, destinataire et fenêtre de 30 secondes. |
| Évaluations | Fenêtre ouverte et publication, selon l’échéance de phase 13. Une note confidentielle ne figure jamais dans le push. |

La file associe une identité d’envoi à une liaison d’appareil et à une source. Le verrou PostgreSQL `FOR UPDATE SKIP LOCKED` et un bail de 90 secondes empêchent deux traitements simultanés de la même ligne. Pour une tentative ambiguë, l’identité et le `Topic` restent stables. Le navigateur mémorise les références récemment affichées pendant leur validité. L’expiration du bail permet une nouvelle tentative après interruption du traitement.

Les rappels respectent `relevant_until`, la reconfirmation et les réservations. Une invitation en attente respecte l’échéance métier et un maximum technique de six heures depuis son événement. Les départs et arrivées restent utiles 30 minutes. Les autres informations sont envoyées dans la journée. Les fenêtres d’évaluation utilisent leur date limite. La file écarte notamment les invitations fermées, les chats déjà lus et les rappels devenus inutiles. La vérification métier intervient au retrait du lot, avant les appels réseau. Ces durées techniques ne modifient aucun délai métier.

Les réponses 404 et 410 désactivent un abonnement. Une limitation 429, une absence de réponse, une erreur réseau et les erreurs transitoires sont retentées dans la limite de trois tentatives par livraison et de son échéance, avec prise en compte de `Retry-After`. Les autres refus sont terminaux. La dernière mesure HTTP et l’ouverture autorisée sont consultables dans **Chi phí và hiệu suất**. Une réponse 2xx signifie que le service push a accepté le message. L’affichage, l’ouverture et la lecture sont des événements différents. [Transport Web Push RFC 8030](https://www.rfc-editor.org/info/rfc8030/)

Le prestataire de push reçoit uniquement une demande à une destination HTTPS sur une liste bornée de services connus FCM, Mozilla ou Apple. La validation s’effectue à l’inscription et avant l’appel HTTP. Le transport refuse les redirections. Aucun texte de conversation, lieu précis, détail financier ou nom ne figure dans la charge utile. Le Service Worker compose les libellés vietnamiens à partir de types prédéfinis. Le clic ouvre une référence opaque dans Làm Thêm. Le serveur vérifie le compte et la participation. Une session absente passe par Google avant la résolution. L’ouverture ne déclenche aucune acceptation ni action de paiement. [VAPID RFC 8292](https://www.rfc-editor.org/info/rfc8292/)


## Configuration et publication du pilote

Le serveur limite le pilote à deux comptes Google identifiés et vérifiés. Les tables privées imposent cette limite à l’inscription, à la file, au retrait et à l’ouverture des références. Un autre compte ne reçoit aucune clé du pilote. L’interrupteur global démarre à l’arrêt.

La clé privée P-256 et le secret de déclenchement sont chiffrés dans Supabase Vault. La clé publique est servie aux comptes du pilote par le RPC d’appareil. La fonction Edge utilise `web-push@3.6.7` et le sujet HTTPS Làm Thêm. Elle crée une seule paire sur demande de l’opérateur et réutilise une paire déjà valide. Le journal cryptographique de la dépendance doit rester désactivé. [Supabase Vault](https://supabase.com/docs/guides/database/vault)

1. Comparer le SHA Pages et les migrations appliquées. Appliquer uniquement la [migration Web Push](../supabase/migrations/20261217140557_lamthem_phase_15_web_push.sql). Inscrire les identifiants vérifiés des deux comptes dans `lamthem.push_pilot_accounts`. La migration ne programme aucune tâche.
2. Depuis le contexte PostgreSQL de l’opérateur, générer dans Vault `lamthem_push_dispatch_key` avec 32 octets aléatoires encodés en hexadécimal et définir `lamthem_push_project_url` sur l’URL officielle du projet. La file réseau ne reçoit qu’un ticket signé et valable 90 secondes. La fonction consomme ce ticket une seule fois et vérifie sa signature avant lecture de la paire.
3. Déployer `lamthem-web-push`. Pour créer la paire, appeler `select lamthem.push_submit('bootstrap')` sous le rôle opérateur. Appeler ensuite `select lamthem.push_submit('probe')`. La fonction vérifie le passage PostgreSQL → Edge, la cohérence de la paire et le chiffrement Web Push avec le transport neutralisé. Vérifier `configured` et `transportVerified` dans la réponse. La clé privée ne figure pas dans cette réponse.
4. Publier la PWA avec `PRESERVE_HOME_AI`, contrôler le SHA servi, puis activer `lamthem.push_settings.enabled`. Quand les contrôles passent et les deux comptes sont listés, lancer le [script d’activation](../supabase/ops/lamthem-phase-15-push-schedule.sql). La seule tâche, `lamthem_web_push`, vérifie toutes les 20 secondes si la file contient du travail. À vide, elle ne réveille pas l’Edge. Un passage traite au plus 50 livraisons. Le premier envoi et les reprises fonctionnent sans page ouverte. À cette fréquence, l’index subit environ 129 600 contrôles sur 30 jours. [Supabase Cron](https://supabase.com/docs/guides/functions/schedule-functions)
5. Relever le code HTTP de la fonction, la création de l’événement, l’acceptation par le fournisseur, l’affichage physique et l’ouverture. Une mesure physique exige un vrai appareil et un vrai envoi. [Tarification des invocations Edge](https://supabase.com/docs/guides/platform/manage-your-usage/edge-function-invocations)

Le [retour arrière ciblé](../supabase/rollbacks/20261217140557_lamthem_phase_15_web_push.down.sql) arrête la seule tâche du pilote et met ses tentatives en attente hors service. Il préserve les abonnements, y compris lors d’une nouvelle ouverture de la PWA, ainsi que la boîte interne, les historiques et les tâches existantes. Une livraison déjà acceptée par le fournisseur peut rester en attente jusqu’à son TTL. La rotation de la paire VAPID est une opération distincte, suivie d’une nouvelle activation par appareil.

## Recette à réaliser par Téo

1. Sur iPhone puis iPad sous iOS ou iPadOS 16.4 ou plus récent, ouvrir Làm Thêm dans Safari. Choisir **Partager → Sur l’écran d’accueil**, ajouter l’icône et démarrer depuis celle-ci. Sur Android, ouvrir Làm Thêm dans Chrome et choisir **Installer l’application** ou **Ajouter à l’écran d’accueil**. Vérifier que l’icône ouvre bien Làm Thêm.
2. Avec le compte de recette, ouvrir **Cá nhân → Thông báo**, toucher **Bật thông báo** et autoriser la demande système. Vérifier qu’aucune demande ne s’affiche avant ce geste. Répéter sur le deuxième appareil du même compte et vérifier les appareils listés.
3. Faire créer une invitation puis un message par le second compte de recette. Tester avec l’application ouverte, en arrière-plan, puis après l’avoir fermée et verrouillé l’écran. Noter séparément l’état réseau, le mode Concentration, les heures d’envoi et d’affichage, l’appareil et la version du système. Vérifier que seules des formulations génériques sont visibles.
4. Toucher une notification et vérifier la bonne mission ou conversation. Pour une invitation fermée, vérifier que l’état fermé s’affiche. Déconnecter l’utilisateur puis ouvrir une notification avec un autre compte. Vérifier que la ressource reste protégée et que l’ancien compte ne reçoit plus rien sur cette installation.
5. Désactiver via **Tắt thông báo trên thiết bị này**. Vérifier que l’autre appareil reste actif et que la boîte interne fonctionne toujours. Refaire un tour avec l’autorisation système refusée, puis avec la permission rétablie dans les réglages.
