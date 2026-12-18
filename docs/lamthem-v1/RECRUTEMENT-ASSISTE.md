# Làm Thêm · Recrutement assisté

## Références

- Branche dédiée **codex/lamthem-recruitment-assistant**, issue de la production **4e8f28338ca24906c6dfe78e82688cad633c3818**.
- Le checkout de départ contenait des travaux HOME AI. La branche a été créée dans un worktree séparé.
- La consultation en lecture seule de l’historique Supabase a retrouvé les migrations Làm Thêm jusqu’à **20261217140557**. La recette a utilisé PostgreSQL 17.6 isolé avec les migrations des phases précédentes.
- La référence visuelle reste le design Studio Jade. L’assistant utilise une question mise en évidence, des contrôles familiers et un récapitulatif dont chaque rubrique renvoie à sa modification. Une seule transition légère accompagne les questions et le réglage de réduction des animations est pris en charge. [Charte Studio Jade](../../design/lamthem/studio-jade/DESIGN.md)

## Parcours livré

**DÉVELOPPÉ.** Depuis **Tìm người**, la description initiale passe par le parseur vietnamien existant. Les valeurs interprétées sont conservées dans la demande et contrôlées par le code. L’utilisateur peut commencer sans description ou continuer après une erreur du service d’analyse. Les réponses structurées, les corrections et le budget sont traités dans le navigateur avec les règles du recrutement existant. Une réponse libre sur l’activité peut être interprétée à partir de son seul texte, sur demande explicite, si la recherche dans le catalogue reste infructueuse. L’enregistrement vocal réutilise la transcription vietnamienne et demande de relire le texte avant de l’utiliser.

Pour une demande datée qui ne précise pas une disponibilité immédiate, l’assistant présente **Lên lịch trước** et permet de modifier ce choix. Les exigences facultatives peuvent être écartées en un clic. Le résumé réunit les heures en heure du Vietnam, le mode de recrutement, le rayon et les montants individuels et totaux. Il lance le moteur de matching existant après confirmation. L’envoi des invitations conserve sa propre confirmation.

Les **Nhu cầu đã lưu** sont privés. Ils mémorisent des écarts de jours et des horaires, l’activité, l’effectif, la rémunération, le lieu, les exigences, les consignes et les préférences de recherche. La première nouvelle date redécale les créneaux, puis le récapitulatif permet d’ajuster chaque date et chaque horaire. Les textes d’origine et dates des anciennes missions ne sont pas recopiés dans les modèles. Le lieu choisi peut comprendre un point GPS obtenu après consentement. Le point reste réservé au propriétaire et au matching existant. Une adresse réutilisée sans point peut être confirmée par le parcours de localisation déjà en place.

**Tuyển lại** crée une nouvelle demande indépendante à partir des conditions de l’ancienne. Éditer la nouvelle demande ne modifie pas le modèle. Sa mise à jour est une action distincte. Les modèles peuvent être renommés, modifiés et supprimés. Un nom est unique par compte. Le modèle et l’ancienne mission n’ont aucun lien de suppression.

## Réponses rapides

L’activité, l’effectif, la date et les conditions déjà utilisées peuvent être choisis directement. Les options libres et les créneaux sur plusieurs jours restent accessibles depuis leur question. Une recherche sans résultat dans le catalogue peut être interprétée à la demande. Les montants suggérés proviennent uniquement des demandes confirmées de la personne connectée.

Le classement partagé compte une fois chaque demande confirmée dans les 30 derniers jours. L’identification de Nha Trang utilise la limite officielle si elle est disponible avec le point de la mission. Sinon, l’adresse ou la zone doit mentionner Nha Trang. Les brouillons, les modèles et les demandes de recette qualifiées restent hors du calcul. Les horaires sont regroupés en heure du Vietnam et un même horaire récurrent dans une mission compte une fois. Le cache partagé se rafraîchit à la demande, au plus toutes les 30 minutes, avec un verrou unique entre requêtes concurrentes.

Jusqu’à deux activités habituellement demandées par le compte précèdent les résultats partagés. La liste est complétée avec les activités actives configurées dans **Cài đặt → Gợi ý tuyển dụng ban đầu**. Les modifications exigent le droit de modifier les paramètres et un motif journalisé.

## Migration et protection

La migration crée uniquement une table dans le schéma privé de Làm Thêm et trois RPC de liste, enregistrement et suppression. RLS est activée et forcée. Le rôle authentifié n’a pas d’accès direct à la table. Les RPC limitent l’accès au compte propriétaire et contrôlent les valeurs, les créneaux, les versions et les rôles. La confirmation de mission reste soumise à la validation serveur déjà utilisée. Une révision et un identifiant stable protègent les modifications concurrentes et les reprises réseau. [Migration SQL](../../supabase/migrations/20261218052018_lamthem_saved_recruitment_needs.sql) · [Documentation Supabase sur les accès](https://supabase.com/docs/guides/database/postgres/row-level-security)

**PRESERVE_HOME_AI.** La comparaison d’artefacts a retrouvé les 120 fichiers protégés à l’octet près par rapport à l’instantané publié. Le diff applicatif est limité à Làm Thêm. Les fonctions Edge, les Cron, les abonnements Web Push, le service worker, l’administration et les réglages de production ont été préservés. Le retour en arrière applicatif consiste à servir de nouveau le frontend 4e8f283, tout en conservant les modèles créés si la migration est appliquée lors d’une future publication.

## Recette A à V

| Test | Contrôle |
| --- | --- |
| A | Une description courte conserve l’activité, l’effectif et la date. Elle commence par les horaires manquants. |
| B | Une description complète donne directement accès au récapitulatif. |
| C | « 2 hoặc 3 » demande de choisir l’effectif. |
| D | Parcours microphone et retour de transcription vietnamienne dans le navigateur avec média de test et transcription simulée. |
| E | Correction ciblée de l’effectif, du tarif et du lieu depuis le résumé. |
| F | 2 × 4 h × 35 000 ₫ donnent 140 000 ₫ par personne et 280 000 ₫ au total. |
| G | Le forfait de 100 000 ₫ par personne donne 300 000 ₫ pour trois personnes. |
| H | Déplacement d’un modèle sur plusieurs jours avec nouvelle date de départ. |
| I | Créneaux multiples dans la journée et fin à minuit contrôlés dans le navigateur, le domaine et PostgreSQL. |
| J | Enregistrement autonome d’un modèle. |
| K | Réutilisation depuis l’accueil et accès direct à la sélection de la nouvelle date. |
| L | Changement de date sans appel d’analyse. |
| M | Changements du tarif et de l’effectif sans analyse supplémentaire. |
| N | Le modèle reste inchangé après édition et recherche depuis la demande copiée. |
| O | Copie de l’historique dans le navigateur et nouvel identifiant de mission confirmé dans PostgreSQL. |
| P | Suppression du modèle dans le navigateur et conservation de la nouvelle demande dans PostgreSQL. |
| Q | Modèle retrouvé en changeant de session de recette et en le relisant dans PostgreSQL. |
| R | Refus d’une lecture pour le compte d’un autre, des appels anonymes et de la lecture directe de la table. |
| S | L’assistant guidé reste utilisable lors d’une simulation d’indisponibilité de l’IA. |
| T | Confirmation puis recherche dans le navigateur. Le moteur existant retrouve un candidat fictif dans chacun des trois modes sur PostgreSQL isolé. |
| U | Sauvegarde en concurrence et rejeu idempotent. Les compteurs de missions, invitations, réservations, rappels et envois push ne changent pas. |
| V | WebKit iPhone 13 et iPad, Chromium Android, aux dimensions émulées. |

## Mesures

Trois scénarios de référence donnent **4, 0 et 1 questions complémentaires**, soit **1,67 question** en moyenne sur cet échantillon. Le premier contrôle vocal réalise une transcription puis une analyse, après relecture. Les exemples courts et complets réalisent une analyse initiale chacun. Changements structurés, enregistrement, réutilisation simple et matching utilisent **0 appel IA**.

PostgreSQL local a mesuré environ **24 ms** pour la sauvegarde en présence d’un rejeu concurrent, **2,6 ms** pour la relecture et **6 à 26 ms** pour le matching des données fictives selon le mode et l’ordre de passage. Les médianes sur les trois appareils émulés sont de **74 ms** entre deux étapes, **85 ms** pour la réponse d’analyse simulée, **70 ms** pour la sauvegarde simulée et **101 ms** pour rouvrir un modèle. Elles ne représentent pas la latence du service IA ou de Supabase hébergé.

La recette a généré **0 USD** de frais API. Au tarif standard public, un appel d’exemple de 2 000 tokens entrants et 300 sortants coûte environ **0,00035 USD** avec GPT-6 Luna. Une transcription de 30 secondes coûte environ **0,00225 USD** au tarif public de GPT-Transcribe. Ce sont des estimations à partir d’hypothèses, sans mesure de consommation réelle. [Tarification GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) · [Tarification GPT-Transcribe](https://developers.openai.com/api/docs/models/gpt-transcribe)

## Version locale

Dans le worktree dédié avec Node 24, sous PowerShell exécuter ces commandes. Le serveur est limité à l’ordinateur de recette.

```powershell
npm ci
$env:LAMTHEM_AUTH_SANDBOX = 'true'
npm run build
node design/lamthem/studio-jade/package-preview.mjs ../aperçu-local (git rev-parse HEAD) --local
py -3 -m http.server 5187 --bind 127.0.0.1 --directory ../aperçu-local
```

[Ouvrir l’aperçu du demandeur](http://127.0.0.1:5187/lamthem/?persona=requester#/home). Le bandeau **Dữ liệu minh họa** identifie la recette. Les comptes, l’analyse, les photos de recette et les résultats visibles de la recherche sont fictifs dans cet aperçu. Les permissions, l’isolation des modèles, les créneaux et le matching ont été testés séparément sur PostgreSQL isolé.

Exemple à coller dans l’accueil pour accéder directement au récapitulatif, si l’horaire est encore disponible en heure du Vietnam.

> Tôi cần 2 bạn phục vụ ngày mai từ 18h đến 22h, trả 35.000 đồng một giờ, tại Quán mẫu, không có yêu cầu.

**VALIDÉ EN LOCAL.** Lint, build de recette et build auth Node 20 réussis. Node 24 compte 719 tests réussis. Node 20 en compte 702, avec deux échecs historiques. Les scénarios A à V et la recette visuelle Impeccable sont validés sur le périmètre local décrit.

**ÉCHEC PRÉEXISTANT.** La suite Node 20 conserve l’erreur d’import TypeScript de KYC et le WebSocket absent du test Supabase.

**NON VÉRIFIÉ.** Latence OpenAI facturée, dictée sur un appareil physique, session Google et Web Push de production pour cette branche. La production conserve la version Studio Jade de référence.
