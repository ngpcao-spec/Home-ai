# Làm Thêm · Phase 05 — Demande IA

Cette étape suit la ligne 05 de PLAN-RECETTE.csv. Elle couvre la saisie, l’assistance facultative, la correction et la confirmation d’une demande privée. Une demande confirmée ne déclenche aucune recherche ni invitation à cette étape.

## Parcours et données

- Le formulaire s’ouvre depuis « Tìm người » ou le microphone dans Trang chủ. Dans Công việc → Đã đăng, le propriétaire retrouve ses brouillons et ses demandes confirmées.
- Les brouillons acceptent les champs inconnus. La confirmation exige l’activité, l’effectif, le type de mission, l’adresse, les créneaux complets et le tarif. Le même effectif s’applique à tous les créneaux. Le mode immédiat exige que tous les créneaux commencent aujourd’hui selon le calendrier vietnamien. Le seuil horaire de recherche relève des arbitrages de la phase suivante.
- Les dates et heures suivent Asia/Ho_Chi_Minh. Pour finir à minuit, sélectionner 00:00 comme fin. Pour continuer après minuit, ajouter un créneau à la date suivante. Les créneaux non chevauchants peuvent se suivre sans intervalle.
- Le navigateur calcule la durée et les montants en minutes et VND entiers. PostgreSQL recalcule le récapitulatif des demandes confirmées sur les créneaux matérialisés. Les divisions s’arrondissent au VND le plus proche. Le total est la rémunération individuelle multipliée par le nombre de personnes. Quand des horaires explicites ou une durée explicite permettent un calcul provisoire, le formulaire l’indique. La confirmation exige les dates et horaires complets.
- Le récapitulatif peut être corrigé avant confirmation. Une demande confirmée est consultable. « Dùng lại yêu cầu » ouvre une nouvelle copie éditable avec un identifiant distinct.
- Le compte et le catalogue sont ceux des phases précédentes. Les données et adresses sont privées, limitées au propriétaire via RPC et RLS. Les points d’entrée REST utilisent les droits de l’appelant. Les fonctions internes du schéma privé vérifient l’identité du propriétaire. Le résumé de la liste omet l’adresse et la description.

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

Le secret serveur LAMTHEM_OPENAI_API_KEY a priorité. Si ce nom est absent dans le projet de production Supabase eaoefvnpqymngiwiwuff, la fonction utilise le secret OPENAI_API_KEY existant, dont l’usage a été autorisé pour Làm Thêm. Pour les autres environnements, renseigner une clé autorisée dans LAMTHEM_OPENAI_API_KEY via Edge Functions → Secrets. [Secrets Supabase](https://supabase.com/dashboard/project/eaoefvnpqymngiwiwuff/functions/secrets)

- L’analyse utilise gpt-6-luna via Responses avec le schéma JSON strict et reasoning.effort à none. Le réglage serveur LAMTHEM_OPENAI_REASONING_EFFORT peut passer à low pour une comparaison explicite si le premier résultat est insuffisant.
- La dictée utilise gpt-transcribe avec languages[]=vi via l’API de transcription de fichiers. L’enregistrement WebM, MP4 ou Ogg est choisi selon le navigateur et le texte JSON rendu reste modifiable. MediaRecorder demande un microphone autorisé en contexte HTTPS. [Guide de transcription OpenAI](https://developers.openai.com/api/docs/guides/speech-to-text) · [Compatibilité du microphone](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)
- Si les réglages facultatifs LAMTHEM_OPENAI_MODEL et LAMTHEM_OPENAI_TRANSCRIPTION_MODEL sont présents, leurs valeurs doivent correspondre aux deux modèles validés.
- LAMTHEM_AI_DAILY_LIMIT fixe de 1 à 100 tentatives par compte et par jour. La valeur par défaut est 10. Cette limite protège les appels techniques.
- LAMTHEM_ASSIST_ORIGINS ajoute, le cas échéant, les origines de recette séparées par des virgules à l’origine GitHub Pages autorisée.

La seule donnée libre transmise pour l’analyse est la description soumise à la demande de l’utilisateur. Les métadonnées transmises sont le catalogue et la date locale. Le serveur masque les adresses et alias enregistrés ainsi que les coordonnées, contacts et mentions courantes de données bancaires ou de connexion. Les champs d’adresse exacte saisis à part demeurent dans Làm Thêm. Les enregistrements audio sont temporaires et partent vers la transcription après « Gửi để chép lời ». Le formulaire invite à limiter la dictée au contenu professionnel. Les journaux identifient l’opération par le composant lamthem-parse-request et associent un identifiant aléatoire au modèle, à la durée, à l’issue et aux unités de facturation retournées. Pour un modèle facturé à la minute, utiliser la durée audio et signaler les mesures de jetons indisponibles.

Pour chaque appel de recette réel, associer son identifiant de requête aux métriques du journal et vérifier les champs obtenus. Calculer le coût écrit à partir des jetons entrants, des jetons entrants mis en cache et des jetons sortants. Pour la dictée, appliquer le tarif à la durée facturée. Si la durée n’est pas retournée, utiliser la durée connue du fichier de recette et indiquer qu’il s’agit d’une estimation. Cumuler dictée et analyse pour le coût vocal et distinguer les temps serveur des temps de saisie sur appareil. [Tarifs OpenAI](https://developers.openai.com/api/docs/pricing)

La recette distante doit vérifier les flux de bout en bout sur un compte de test autorisé et le micro sur iPhone et iPad physiques. Pour GitHub Pages, utiliser le mode PRESERVE_HOME_AI et comparer les fichiers HOME AI à la production avant publication. Après le déploiement, comparer les fichiers Làm Thêm servis à l’artefact de la révision choisie.

## Nettoyage de la recette

Pour chaque demande fictive créée en production, noter son UUID, l’UUID du demandeur de test et un marqueur unique placé dans les consignes de la demande. Vérifier ces trois éléments avant tout effacement. Effectuer le nettoyage dans une transaction, uniquement dans lamthem.jobs, en exigeant la correspondance exacte du triplet UUID de demande, UUID du propriétaire et consignes. Demander la ligne supprimée avec RETURNING id et annuler si le nombre de lignes diffère du nombre attendu. Les créneaux et l’adresse de ces seuls UUID suivent leurs clés étrangères avec suppression en cascade.

## Retour arrière

En cas de régression, préparer un commit de restauration limité aux fichiers lamthem/ du dernier déploiement validé, comparer l’artefact HOME AI et republier avec PRESERVE_HOME_AI et désactiver la fonction Edge dédiée si elle est en cause. Une fois des demandes enregistrées, conserver la migration et les données. Le script supabase/rollbacks/20261215071906_lamthem_phase_5_recruitment.down.sql est réservé à un schéma de demandes vide, contrôle effectué dans la transaction.
