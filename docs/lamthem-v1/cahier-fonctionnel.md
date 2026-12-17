# Làm Thêm · Cahier fonctionnel V1

Révision du 17 décembre 2026 des règles de localisation, de matching et de départ de `Lam-Them-V1.pdf`. Cette révision remplace les passages correspondants du cahier d’origine.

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

Après acceptation, **Tôi bắt đầu đi** enregistre le départ. Lorsque le fournisseur est disponible, le travailleur peut ensuite accepter de partager une position GPS ponctuelle avec Google Maps pour calculer un trajet en deux-roues motorisé (`TWO_WHEELER`). Le partage reste facultatif à chaque départ.

Le demandeur voit **Đang trên đường**, l’heure du départ et, dans la fiche ouverte au moment du calcul, la distance routière, la durée et l’heure d’arrivée estimées, avec l’attribution Google Maps et l’avertissement deux-roues. Les résultats disparaissent en quittant la fiche ou en actualisant la page. Les coordonnées du travailleur restent privées et servent uniquement au calcul ponctuel. Aucun suivi sur carte, relevé en arrière-plan ni recalcul n’est effectué.

Sans GPS ni service autorisé, ou après épuisement du plafond mensuel Làm Thêm, le départ reste possible et l’estimation est indiquée comme indisponible. La mise en service de Google Maps attend un accès contractuellement autorisé pour Nha Trang. L’arrivée reste manuelle et n’est déclarée qu’une fois le premier jour d’une mission sur plusieurs jours.
