// Généré par `pnpm story:build` à partir de stories/<slug>/story.yaml.
// Ne pas modifier à la main : éditer le YAML puis relancer le script.
import type { Story } from './schema';

export const BUILTIN_STORIES: Story[] = [
  {
    "schema_version": 1,
    "slug": "la-nuit-des-torches",
    "title": "La Nuit des Torches",
    "summary": "Week-end de camping à l'île Boulay pour les 30 ans de Prisca, au campement « Chez Awa ». À 22 h 40, une rafale éteint toutes les torches. Quatre minutes plus tard, la cagnotte du séjour a disparu.",
    "location": "Île Boulay",
    "duration_min": 35,
    "players": {
      "min": 4,
      "max": 6
    },
    "difficulty": 1,
    "access": "free",
    "casting": {
      "4": [
        "prisca",
        "dido",
        "awa",
        "junior"
      ],
      "5": [
        "prisca",
        "dido",
        "awa",
        "junior",
        "mariam"
      ],
      "6": [
        "prisca",
        "dido",
        "awa",
        "junior",
        "mariam",
        "serge"
      ]
    },
    "characters": [
      {
        "id": "prisca",
        "name": "Prisca Kouamé",
        "short_name": "Prisca",
        "role": "L'organisatrice",
        "public": "C'est son anniversaire et son week-end à l'île Boulay. Tout le monde sait que la cagnotte du séjour, 450 000 F, était rangée dans sa cabane.",
        "secret": "Avant le week-end, tu avais déjà emprunté 100 000 F dans la cagnotte pour payer le gâteau et le djembé. Tu comptais remettre l'argent après les cotisations de samedi.",
        "objective": "Retrouver la cagnotte avant que tout le monde découvre que tu avais déjà puisé dedans.",
        "relations": {
          "dido": "C'est toi qui l'as engagé pour la soirée",
          "junior": "Ton petit cousin",
          "awa": "Elle t'a loué le campement",
          "mariam": "Ta meilleure amie"
        },
        "starting_clues": [],
        "allow_duplicate": false,
        "art": {
          "skin": "#6b3f26",
          "hair": "puff",
          "top": "#e2492b",
          "bg": "#f0b24a"
        }
      },
      {
        "id": "dido",
        "name": "Didier « DJ Dido » Bamba",
        "short_name": "DJ Dido",
        "role": "Le DJ du camp",
        "public": "Il occupe le coin des enceintes depuis l'après-midi. Tout le monde a dansé sur ses morceaux avant que les torches s'éteignent.",
        "secret": "Tu es endetté et tu avais besoin de 450 000 F. Cet après-midi, tu as vidé les torches devant la cabane de Prisca. Quand la rafale a tout éteint, tu as filé avec la cagnotte grâce à ta lampe frontale verte et tu l'as cachée dans la housse de ton enceinte.",
        "objective": "Garder ta lampe verte hors de vue et faire croire que tu n'as pas bougé du coin des enceintes.",
        "relations": {
          "prisca": "Elle t'a engagé pour la soirée",
          "junior": "Le petit cousin qui t'admire",
          "serge": "Il te doit une bière"
        },
        "starting_clues": [],
        "allow_duplicate": false,
        "art": {
          "skin": "#4b2a18",
          "hair": "fade",
          "top": "#1d2a22",
          "bg": "#1fa39c",
          "lamp": true
        }
      },
      {
        "id": "awa",
        "name": "Awa Traoré",
        "short_name": "Awa",
        "role": "La gérante du campement",
        "public": "Elle gère le campement « Chez Awa » depuis dix ans. C'est elle qui a allumé les torches à la tombée de la nuit.",
        "secret": "Tu avais promis à Prisca de remplir les torches devant sa cabane, mais tu as repoussé la corvée à plus tard. Elles étaient presque vides avant la rafale.",
        "objective": "Faire croire que le campement est irréprochable et que la panne vient du vent.",
        "relations": {
          "prisca": "Sa cliente la plus fidèle",
          "dido": "Il loue ton coin des enceintes",
          "serge": "Un habitué du campement"
        },
        "starting_clues": [],
        "allow_duplicate": false,
        "art": {
          "skin": "#5a3420",
          "hair": "wrap",
          "top": "#3d7a45",
          "bg": "#e2492b"
        }
      },
      {
        "id": "junior",
        "name": "Junior N'Guessan",
        "short_name": "Junior",
        "role": "Le petit cousin de Prisca, 22 ans",
        "public": "Tout le monde sait que tu étais près du feu de camp quand les torches se sont éteintes.",
        "secret": "Tu n'étais pas au feu de camp. Tu parlais à Mariam sur la plage. En revenant, tu as vu une lampe verte devant la cabane de Prisca.",
        "objective": "Trouver le voleur sans révéler ton rendez-vous avec Mariam.",
        "relations": {
          "prisca": "Ta cousine",
          "mariam": "Il a un faible pour elle",
          "dido": "Il l'admire"
        },
        "starting_clues": [
          "c3"
        ],
        "allow_duplicate": false,
        "art": {
          "skin": "#6e4128",
          "hair": "short",
          "top": "#1fa39c",
          "bg": "#7fd3d0"
        }
      },
      {
        "id": "mariam",
        "name": "Mariam Koné",
        "short_name": "Mariam",
        "role": "La meilleure amie",
        "public": "La meilleure amie de Prisca, toujours partante pour un jeu de société. On l'a vue danser près du feu de camp avant la panne.",
        "secret": "À 22 h 40, tu n'étais pas près du feu : tu marchais sur la plage avec Junior. Tu n'as rien vu devant la cabane, mais tu ne veux pas que Prisca l'apprenne.",
        "objective": "Protéger ton alibi et celui de Junior.",
        "relations": {
          "prisca": "Sa meilleure amie depuis le lycée",
          "junior": "Son alibi",
          "dido": "Il passe ses morceaux préférés"
        },
        "starting_clues": [],
        "allow_duplicate": false,
        "art": {
          "skin": "#4f2d1b",
          "hair": "braids",
          "top": "#f0b24a",
          "bg": "#3d7a45"
        }
      },
      {
        "id": "serge",
        "name": "Serge Yapo",
        "short_name": "Serge",
        "role": "L'ex surprise",
        "public": "Personne ne s'attendait à le voir débarquer au campement. Il reste près du feu, à observer Prisca.",
        "secret": "Tu es venu au campement seulement pour demander pardon à Prisca. Tu fais partie du groupe WhatsApp du campement, mais tu n'as rien à voir avec la cagnotte.",
        "objective": "Trouver le bon moment pour parler à Prisca sans gâcher sa fête.",
        "relations": {
          "prisca": "Il tient à s'excuser auprès d'elle",
          "awa": "Elle t'a laissé entrer malgré l'heure",
          "dido": "Un ami de longue date"
        },
        "starting_clues": [],
        "allow_duplicate": false,
        "art": {
          "skin": "#3f2414",
          "hair": "locks",
          "top": "#f0e2c2",
          "bg": "#a9743f"
        }
      }
    ],
    "clues": [
      {
        "id": "c1",
        "title": "Alerte météo",
        "body": "Dans le groupe WhatsApp du campement : rafales de vent prévues vers 22 h 40. Awa, Didier et Serge sont dans ce groupe.",
        "scope": "public",
        "unlock": {
          "step": "s2"
        }
      },
      {
        "id": "c2",
        "title": "Les torches vides",
        "body": "Les deux torches devant la cabane de Prisca n'avaient presque plus de pétrole. Elles se sont éteintes les premières.",
        "scope": "public",
        "unlock": {
          "step": "s2"
        }
      },
      {
        "id": "c3",
        "title": "Une lumière verte",
        "body": "Dans le noir, tu as vu une petite lampe verte passer devant la cabane de Prisca.",
        "scope": {
          "player": "junior"
        },
        "unlock": {
          "step": "s2"
        }
      },
      {
        "id": "c4",
        "title": "Le coin du DJ",
        "body": "En fouillant le coin des enceintes : un bidon de pétrole vide et un chiffon imbibé. Quelqu'un a vidé les torches devant la cabane avant la panne. Sous une pile de câbles, une lampe frontale à LED vertes est encore allumée.",
        "scope": "public",
        "unlock": {
          "any": [
            {
              "host_action": "search_dj_corner"
            },
            {
              "after_min": 8
            }
          ]
        }
      },
      {
        "id": "c5",
        "title": "La housse de l'enceinte",
        "body": "À la fin du temps d'enquête, la housse de l'enceinte de Didier est étrangement lourde. À l'intérieur : la cagnotte du séjour, 450 000 F en liasses, encore dans son sac de toile.",
        "scope": "public",
        "unlock": {
          "any": [
            {
              "after_min": 12
            },
            {
              "step": "s3"
            }
          ]
        }
      }
    ],
    "steps": [
      {
        "id": "s1",
        "phase": "discovery",
        "label": "Découvrir son rôle",
        "mission": "Cache ton écran, retourne ta carte et lis ton secret en silence.",
        "duration_min": null,
        "exit": {
          "all_players_read_role": true
        },
        "events": [],
        "vote": null,
        "gm_notes": null,
        "sequence": []
      },
      {
        "id": "s2",
        "phase": "investigation",
        "label": "Enquêter",
        "mission": "Posez le téléphone. Demandez à chacun où il était à 22 h 40.",
        "duration_min": 12,
        "exit": {
          "timer": true,
          "host_next": true
        },
        "events": [
          "e1"
        ],
        "vote": null,
        "gm_notes": {
          "facts": [
            "L'alerte météo a été envoyée dans le groupe WhatsApp du campement : rafales de vent prévues vers 22 h 40. Awa, Didier et Serge en font partie.",
            "Les torches se sont éteintes à 22 h 40 et ont été rallumées à 22 h 44. La cagnotte, 450 000 F, était dans la cabane de Prisca juste avant.",
            "Les deux torches devant la cabane de Prisca avaient presque plus de pétrole : elles se sont éteintes les premières.",
            "Pour l'instant, personne ne peut confirmer où étaient Junior et Mariam quand les torches se sont éteintes.",
            "Serge est arrivé au campement dans la soirée pour parler à Prisca.",
            "Le groupe peut fouiller le coin des enceintes du DJ pour vérifier son matériel."
          ],
          "forbidden": [
            "housse de l'enceinte",
            "dans l'enceinte",
            "dans son enceinte",
            "enceinte de Didier",
            "enceinte de DJ Dido",
            "c'est le DJ",
            "c'est Didier",
            "Didier a pris",
            "Didier a volé",
            "Didier est le voleur",
            "le voleur est Didier",
            "le coupable est Didier",
            "Didier est coupable",
            "Didier a caché la cagnotte",
            "a caché la cagnotte",
            "a vidé les torches"
          ]
        },
        "sequence": []
      },
      {
        "id": "s3",
        "phase": "voting",
        "label": "Le conseil",
        "mission": "Chacun désigne en secret la personne qui a pris la cagnotte.",
        "duration_min": null,
        "exit": {
          "all_voted": true
        },
        "events": [],
        "vote": {
          "options": "characters",
          "reveal_votes": "after_close"
        },
        "gm_notes": null,
        "sequence": []
      },
      {
        "id": "s4",
        "phase": "reveal",
        "label": "La vérité",
        "mission": "L'hôte révèle la vérité devant tout le monde. Regardez l'écran ensemble.",
        "duration_min": null,
        "exit": {
          "host_reveal": true
        },
        "events": [],
        "vote": null,
        "gm_notes": null,
        "sequence": [
          "culprit",
          "timeline",
          "secrets"
        ]
      }
    ],
    "events": [
      {
        "id": "e1",
        "at_min": 2,
        "text": "Awa revient de la réserve : les deux torches devant la cabane de Prisca étaient presque vides. Qui s'en est approché cet après-midi ?",
        "ai_flavor": false
      }
    ],
    "host_actions": [
      {
        "id": "search_dj_corner",
        "label": "Fouiller le coin du DJ",
        "description": "Le groupe fouille le coin des enceintes de DJ Dido."
      }
    ],
    "gm_suggestions": [
      "Qui pouvait savoir pour le vent ?",
      "Rappelle-moi l'heure des faits",
      "Qui est le voleur ?",
      "Quel est le secret de Mariam ?"
    ],
    "gm_fallback": [
      "Je n'ai rien de plus là-dessus pour l'instant. Écoute bien qui change de sujet quand on parle de la cabane.",
      "Je ne peux pas inventer d'indice. Regardez ceux que vous avez déjà trouvés et confrontez vos versions.",
      "Pose la question à quelqu'un autour du feu : c'est souvent là que les langues se délient."
    ],
    "titles": [
      {
        "id": "lynx",
        "label": "Œil de lynx",
        "rule": "first_correct_vote"
      },
      {
        "id": "bluff",
        "label": "Reine du bluff",
        "rule": "most_accused_innocent"
      },
      {
        "id": "coupable",
        "label": "Le vrai coupable",
        "rule": "culprit_player"
      }
    ],
    "truth": {
      "culprit": "dido",
      "culprit_npc": false,
      "explanation": "Endetté, Didier avait lu l'alerte météo du groupe. Dans l'après-midi, il a vidé les torches devant la cabane de Prisca. Quand la rafale a tout éteint à 22 h 40, il a traversé la nuit avec sa lampe frontale verte, pris la cagnotte et l'a cachée dans la housse de son enceinte. À 22 h 44, il était déjà revenu près de ses platines.",
      "timeline": [
        {
          "at": "16:00",
          "text": "Didier vide les torches devant la cabane de Prisca et garde le bidon près de ses enceintes."
        },
        {
          "at": "22:30",
          "text": "Il relit l'alerte météo envoyée dans le groupe WhatsApp du campement."
        },
        {
          "at": "22:40",
          "text": "La rafale éteint les torches. Junior et Mariam sont sur la plage."
        },
        {
          "at": "22:41",
          "text": "La lampe verte passe devant la cabane de Prisca."
        },
        {
          "at": "22:44",
          "text": "Les torches sont rallumées. La cagnotte a disparu de la cabane."
        }
      ]
    }
  }
] as unknown as Story[];

export const BUILTIN_STORY_HASHES: Record<string, string> = {
  "la-nuit-des-torches": "a2d6f7fcc090118d68e7ba1d8897275dcc1131b741f61341e55a1bfa939fa1eb"
};

export const BUILTIN_STORY_SLUG = "la-nuit-des-torches";
export const BUILTIN_STORY: Story = BUILTIN_STORIES[0] as Story;
