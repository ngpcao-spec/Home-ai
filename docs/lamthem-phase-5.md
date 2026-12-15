# Làm Thêm · Phase 05 — Demande IA

Cette étape suit la ligne 05 de PLAN-RECETTE.csv. Elle couvre la saisie, l’assistance facultative, la correction et la confirmation d’une demande privée. Une demande confirmée ne déclenche aucune recherche ni invitation à cette étape.

## Parcours et données

- Le formulaire s’ouvre depuis « Tìm người » ou le microphone dans Trang chủ. Dans Công việc → Đã đăng, le propriétaire retrouve ses brouillons et ses demandes confirmées.
- Les brouillons acceptent les champs inconnus. La confirmation exige l’activité, l’effectif, le type de mission, l’adresse, les créneaux complets et le tarif. Le même effectif s’applique à tous les créneaux. Les deux types de mission sont sélectionnés par le demandeur. Le seuil de recherche entre immédiat et planifié figure parmi les arbitrages de la phase suivante.
- Les dates et heures suivent Asia/Ho_Chi_Minh. Pour finir à minuit, sélectionner 00:00 comme fin. Pour continuer après minuit, ajouter un créneau à la date suivante. Les créneaux non chevauchants peuvent se suivre sans intervalle.
- Le navigateur calcule la durée et les montants en minutes et VND entiers. PostgreSQL recalcule le récapitulatif des demandes confirmées sur les créneaux matérialisés. Les divisions s’arrondissent au VND le plus proche. Le total est la rémunération individuelle multipliée par le nombre de personnes.
- Le récapitulatif peut être corrigé avant confirmation. Une demande confirmée est consultable. « Dùng lại yêu cầu » ouvre une nouvelle copie éditable avec un identifiant distinct.
- Le compte et le catalogue sont ceux des phases précédentes. Les données et adresses sont privées, limitées au propriétaire via RPC et RLS. Le résumé de la liste omet l’adresse et la description.

## Recette locale

Exécuter les commandes de vérification du dépôt.

~~~sh
npm ci
npm run lint
npm test
npm run build
~~~

Pour tester la persistance, préparer une base isolée avec les dépendances historiques de Làm Thêm des phases 2 à 4, puis les migrations de disponibilité immédiate et de nettoyage GPS. Appliquer ensuite uniquement la migration 20261215071906_lamthem_phase_5_recruitment.sql à cette base. Exécuter supabase/tests/034_lamthem_phase5_recruitment.sql dans l’environnement isolé. Le script de test annule ses écritures.

Le build d’authentification isolée utilise LAMTHEM_AUTH_SANDBOX=true avec un serveur OAuth et PostgREST local compatible. Le build par défaut conserve la démonstration locale.

## Assistance et conditions de publication

Après autorisation de mise en production, valider le schéma et ses politiques RLS sur l’environnement cible, puis appliquer la migration dédiée. Elle acquiert en fin de transaction les verrous NOWAIT nécessaires aux références vers lamthem.profiles et lamthem.activities. En cas de conflit, la transaction entière échoue.

Déployer uniquement la fonction lamthem-parse-request pour l’assistance. Elle valide elle-même le jeton avec Supabase Auth avant d’appeler l’API. Elle utilise le quota propre au compte, à la journée locale, commun à la dictée et à l’analyse. Le formulaire manuel et la sauvegarde restent disponibles lorsque la fonction ou le fournisseur est indisponible.

Configurer dans les secrets Supabase les variables suivantes.

- LAMTHEM_OPENAI_API_KEY contient une clé dédiée au projet OpenAI choisi pour Làm Thêm.
- LAMTHEM_OPENAI_MODEL désigne un modèle compatible avec les sorties structurées de l’API Responses.
- LAMTHEM_OPENAI_TRANSCRIPTION_MODEL désigne un modèle de transcription acceptant le vietnamien.
- LAMTHEM_AI_DAILY_LIMIT fixe de 1 à 100 tentatives par compte et par jour. La valeur par défaut est 10.
- LAMTHEM_ASSIST_ORIGINS ajoute, le cas échéant, les origines de recette séparées par des virgules à l’origine GitHub Pages autorisée.

La seule donnée libre transmise pour l’analyse est la description soumise à la demande de l’utilisateur. Les métadonnées transmises sont la date locale, le catalogue et les noms courts des lieux autorisés. Les champs d’adresse exacte saisis dans le formulaire demeurent en base. Les enregistrements audio sont temporaires et ne partent vers la transcription qu’après « Gửi để chép lời ». Les journaux de la fonction contiennent des métriques techniques de l’appel fournisseur. Le total des jetons ou la durée audio, selon le retour du modèle, permettent d’estimer le coût avec le tarif du modèle configuré.

La recette distante doit vérifier les flux de bout en bout sur un compte de test autorisé et le micro sur iPhone et iPad physiques. Pour GitHub Pages, utiliser le mode PRESERVE_HOME_AI et comparer les fichiers HOME AI à la production avant publication. La marque de build de Làm Thêm doit suivre la nouvelle version.

## Retour arrière

En cas de régression, rétablir les fichiers statiques de Làm Thêm du dernier déploiement validé et désactiver la fonction Edge dédiée si elle est en cause. Une fois des demandes enregistrées, conserver la migration et les données. Le script supabase/rollbacks/20261215071906_lamthem_phase_5_recruitment.down.sql est réservé à un schéma de demandes vide, contrôle effectué dans la transaction.
