# Làm Thêm · Cahier fonctionnel V1

Révision du 16 décembre 2026 des règles de localisation, de matching et de départ de `Lam-Them-V1.pdf`. Cette révision remplace les passages correspondants du cahier d’origine.

## Disponibilité et matching

**Sẵn sàng làm việc** enregistre une position GPS ponctuelle avec l’autorisation du travailleur. La position sert de référence jusqu’à l’heure de fin ou l’arrêt manuel. Le système n’actualise pas la position en arrière-plan. Les coordonnées expirées sont exclues de la recherche dès l’expiration et le nettoyage périodique existant les supprime ensuite.

| Mission | Source de disponibilité et de distance |
| --- | --- |
| Immédiate sur une journée | Position GPS enregistrée et disponibilité immédiate valide sur tous les créneaux. |
| Planifiée | Adresse de référence géolocalisée et planning futur. Une exception datée prime sur la règle hebdomadaire. Une journée bloquée est indisponible. |
| Mixte | Premier créneau immédiat aujourd’hui selon l’heure du Vietnam. Les créneaux suivants utilisent le planning et le point de référence. |

La même équipe doit pouvoir effectuer chaque créneau. Un chevauchement avec une mission confirmée écarte le profil. Le matching vérifie l’activité, le rayon ajustable à partir de 5 km, le minimum par activité et les exigences indispensables vérifiables. Le forfait est comparé à sa rémunération horaire individuelle équivalente. Le demandeur conserve les modes automatique, manuel et favoris. Les candidats sont classés par leur seule moyenne d’étoiles comme travailleurs. Un nouveau profil porte la mention **Mới**.

Le demandeur voit une distance approximative à vol d’oiseau. Pour une mission mixte, chaque référence doit être dans le rayon applicable. La plus grande des deux distances est affichée. En cas de position nécessaire manquante, l’application explique le blocage. L’éligibilité indique une compatibilité horaire et géographique. L’heure d’arrivée dépend du trajet réel.

Les règles d’itinéraire, de temps de trajet, de marge ou de fenêtre de départ sont abandonnées pour le matching V1. La compatibilité routière entre missions est reportée hors de ce filtrage.

## Départ d’une mission acceptée · phase de gestion des missions

Après acceptation, le travailleur pourra appuyer sur **Tôi bắt đầu đi** (« Je prends la route »). Cette action, et elle seule, pourra demander une position GPS ponctuelle avec son autorisation, calculer un itinéraire vers la mission et transmettre une durée de trajet et une heure d’arrivée estimées au demandeur.

Le demandeur verra **Đang trên đường**, l’heure de départ et les estimations disponibles. Les coordonnées du travailleur restent privées. L’application n’affiche aucun suivi sur une carte, ne recalcule pas l’itinéraire et n’effectue pas de surveillance GPS en arrière-plan. Les coordonnées de départ ne sont gardées que le temps nécessaire au calcul.

En cas de refus du GPS ou d’indisponibilité du service, le travailleur pourra signaler son départ avec son heure et sans estimation de trajet. L’arrivée reste confirmée manuellement. Une mission sur plusieurs jours utilise une seule confirmation d’arrivée, le premier jour.
