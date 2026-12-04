/**
 * Schémas JSON stricts des sorties de l'IA (sorties structurées de l'API).
 * L'arbitre décide, l'app applique : ces schémas sont le contrat entre les deux.
 *
 * Contrainte des sorties structurées : pas de schémas récursifs, objets fermés.
 * On préfère donc un format « plat » (op + champs nullables) à une union de 20 types.
 */
import { z } from 'zod'

export const DIFFICULTIES = ['trivial', 'facile', 'moyen', 'difficile', 'tres_difficile', 'quasi_impossible'] as const
export const ABILITY_ENUM = ['FOR', 'DEX', 'CON', 'INT', 'SAG', 'CHA'] as const

export const CHANGE_OPS = [
  'pv', // target: 'pj' ou id PNJ ; amount: +/- PV ; text: cause
  'objet_gagne', // item: objet ; amount: quantité
  'objet_perdu', // target: id d'objet de l'inventaire ; amount: quantité ; text: perdu|donné|détruit|utilisé|volé|lâché
  'objet_ameliore', // target: id d'objet ; item: nouvelles propriétés (nom, rareté, bonus…)
  'equiper', // target: id d'objet ; text: emplacement
  'argent', // amount: +/- monnaie ; text: raison
  'xp', // amount
  'deplacement', // target: id de lieu de la bible (ou null pour un sous-lieu mineur) ; text: nom du lieu précis ; amount: minutes de trajet
  'etat_ajout', // target: 'pj' ou id PNJ ; text: état (empoisonné, à terre…)
  'etat_retrait',
  'attitude', // target: id PNJ ; text: nouvelle attitude (UN MOT de la liste) ; cause dans 'raison'
  'rencontre', // target: id PNJ/monstre de la bible OU 'figurant:<slug>' ; text: nom affiché
  'statut_pnj', // target: id PNJ ; text: vivant|blessé|mort|parti
  'pnj_apprend', // target: id PNJ ; text: fait appris
  'horloge', // target: id d'horloge ; amount: segments (+/-)
  'quete_ajout', // target: id de quête de la bible (ou null) ; text: nom ; item: null ; raison: objectif ; amount: segments d'horloge
  'quete_statut', // target: id de quête ; text: active|terminee|echouee|abandonnee
  'reputation', // target: id de faction ; amount: +/- (−5 à +5)
  'ressource', // target: provisions|lumiere|munitions|fatigue ; amount: +/-
  'groupe', // target: id PNJ ; amount: 1 = rejoint, 0 = quitte
  'secret_revele', // target: id de secret de la bible
  'plan', // target: id de plan ; text: accès utilisé
  'ajout_monde', // text: nom ; raison: description ; target: type (pnj, lieu, objet…) — soumis au réglage Strict/Souple
] as const

export type ChangeOp = (typeof CHANGE_OPS)[number]

export const ItemSpecSchema = z.object({
  name: z.string(),
  category: z.enum(['arme', 'armure', 'bijou', 'outil', 'consommable', 'relique', 'munition', 'divers']),
  rarity: z.enum(['basique', 'ameliore', 'rare', 'epique', 'legendaire']),
  kind: z.string().nullable().describe('arme : « une main », « deux mains », « distance »'),
  value: z.number(),
  damage: z.string().nullable().describe('dé de dégâts, ex. 1d8'),
  ac_bonus: z.number().nullable(),
  bonus_skill: z.string().nullable(),
  bonus_value: z.number().nullable(),
  drawback: z.string().nullable(),
  description: z.string().nullable(),
  world_id: z.string().nullable().describe('identifiant objet:… de la bible si l’objet en vient'),
})
export type ItemSpec = z.infer<typeof ItemSpecSchema>

export const ChangeSchema = z.object({
  op: z.enum(CHANGE_OPS),
  target: z.string().nullable(),
  amount: z.number().nullable(),
  text: z.string().nullable(),
  raison: z.string().nullable(),
  item: ItemSpecSchema.nullable(),
})
export type Change = z.infer<typeof ChangeSchema>

export const CombatantSpecSchema = z.object({
  ref_id: z.string().nullable().describe('id monstre:… ou pnj:… de la bible, ou null pour un figurant'),
  name: z.string(),
  side: z.enum(['allie', 'ennemi']),
  level: z.number(),
  hp: z.number(),
  ac: z.number(),
  speed: z.number().describe('en cases de 1,5 m, 6 par défaut'),
  dex: z.number().describe('modificateur de Dextérité'),
  attacks: z.array(z.object({ name: z.string(), bonus: z.number(), damage: z.string(), range: z.number(), long_range: z.number().nullable() })),
  x: z.number(),
  y: z.number(),
  personality: z.enum(['bete_sauvage', 'tacticien', 'lache', 'fanatique', 'soldat']),
  morale: z.number().describe('fraction de PV sous laquelle il fuit ou se rend (0 = jamais)'),
})

export const CombatSetupSchema = z.object({
  description: z.string(),
  width: z.number(),
  height: z.number(),
  light: z.enum(['jour', 'penombre', 'nuit']),
  terrain: z.array(
    z.object({
      kind: z.enum(['mur', 'eau', 'decombres', 'obstacle', 'escalier', 'trou', 'couvert', 'hauteur', 'piege', 'difficile']),
      x: z.number(),
      y: z.number(),
      w: z.number(),
      h: z.number(),
    }),
  ),
  player_x: z.number(),
  player_y: z.number(),
  combatants: z.array(CombatantSpecSchema),
  quick: z.boolean().describe('true pour une escarmouche mineure résolue automatiquement'),
})
export type CombatSetup = z.infer<typeof CombatSetupSchema>

export const ArbiterSchema = z.object({
  decision: z.enum(['resoudre', 'clarifier', 'refuser']),
  question: z.string().nullable().describe('UNE question courte si l’action est ambiguë'),
  refus: z.string().nullable().describe('raison du refus (ex. « Ton personnage ne possède pas de corde »)'),
  alternative: z.string().nullable(),
  action: z.string().describe('ce que tente le personnage, reformulé à la 3e personne'),
  jet: z.object({
    requis: z.boolean(),
    competence: z.string().nullable(),
    caracteristique: z.enum(ABILITY_ENUM).nullable(),
    difficulte: z.enum(DIFFICULTIES).nullable(),
    avantage: z.enum(['avantage', 'desavantage']).nullable(),
    raison: z.string().nullable(),
  }),
  reussite: z.object({ faits: z.array(z.string()), changements: z.array(ChangeSchema) }),
  echec: z.object({
    faits: z.array(z.string()),
    consequence: z.enum(['alerte', 'perte_de_temps', 'objet_perdu', 'blessure', 'pnj_vexe', 'menace_avance', 'etat_negatif', 'aucune']),
    changements: z.array(ChangeSchema),
  }),
  toujours: z.array(ChangeSchema).describe('changements appliqués quel que soit le résultat'),
  minutes: z.number().describe('temps de jeu écoulé par l’action'),
  pnj_concernes: z.array(z.string()),
  dialogue: z.boolean(),
  tension: z.number().describe('0 (calme) à 10 (paroxysme) après ce tour'),
  combat: CombatSetupSchema.nullable(),
})
export type ArbiterOutput = z.infer<typeof ArbiterSchema>

/** Fin de tour envoyée par le narrateur (outil `fin_de_tour`). */
export const TurnEndSchema = z.object({
  zone: z.string().describe('région et moment en petites capitales, ex. « LE LARGE · NUIT »'),
  lieu: z.string().describe('nom du lieu précis'),
  suggestions: z.array(
    z.object({
      texte: z.string(),
      competence: z.string().nullable(),
      difficulte: z.enum(DIFFICULTIES).nullable().describe('difficulté exacte du jet si le joueur choisit cette suggestion ; null si aucun jet'),
      type: z.enum(['prudente', 'audacieuse', 'inattendue']),
    }),
  ),
})
export type TurnEnd = z.infer<typeof TurnEndSchema>

const MemoryItemSchema = z.object({ texte: z.string(), mots_cles: z.array(z.string()), entites: z.array(z.string()) })

/** Souvenirs et tournures d'un texte, extraits par le modèle économique (et plus par le narrateur). */
export const MemoryOutSchema = z.object({
  souvenirs: z.array(MemoryItemSchema).describe('0 à 3 faits marquants et durables'),
  tournures: z.array(z.string()).describe('2 à 5 expressions marquantes employées dans le texte'),
})
export type MemoryOut = z.infer<typeof MemoryOutSchema>

export const CheckSchema = z.object({
  contradictions: z.array(
    z.object({
      type: z.enum(['mort_qui_parle', 'objet_absent', 'arme_differente', 'connaissance_impossible', 'nom_ou_apparence', 'lieu_incoherent', 'nombre_ennemis', 'degats_incoherents', 'langue_etrangere', 'resultat_modifie', 'action_du_joueur', 'autre']),
      detail: z.string(),
      citation: z.string().describe('passage exact du texte contrôlé, copié mot pour mot'),
    }),
  ),
})
export type CheckOutput = z.infer<typeof CheckSchema>

/** Relecture d'une narration en un seul appel économique : contrôle de continuité + souvenirs + tournures. */
export const ReviewSchema = CheckSchema.extend(MemoryOutSchema.shape)
export type ReviewOutput = z.infer<typeof ReviewSchema>

/** Correction ciblée : remplacements de passages exacts (au lieu d'une réécriture complète). */
export const PatchSchema = z.object({
  remplacements: z.array(z.object({ avant: z.string().describe('passage exact à remplacer'), apres: z.string().describe('passage corrigé') })),
})

export const SummarySchema = z.object({
  resume: z.string(),
  pnj: z.array(z.object({ id: z.string(), humeur: z.string(), sait: z.array(z.string()), pense_du_joueur: z.string() })),
  chronologie: z.array(z.string()),
})

export const DirectorSchema = z.object({
  actes: z.array(z.object({ titre: z.string(), but: z.string() })),
  menaces: z.array(z.object({ id: z.string(), nom: z.string(), but: z.string(), segments: z.number(), issue: z.string(), etapes: z.array(z.string()) })),
  secrets: z.array(z.string()),
  accroches: z.array(z.string()),
  etape: z.string().describe('consigne courte pour le narrateur sur la situation de départ'),
  lieu_depart: z.string().describe('id du lieu de départ dans la bible'),
  pnj_depart: z.array(z.string()),
})
export type DirectorOutput = z.infer<typeof DirectorSchema>

export const EnemyTurnSchema = z.object({
  option: z.number().describe('index de l’option choisie dans la liste fournie'),
  intention: z.string().describe('une phrase sur l’intention, du point de vue du monstre'),
})

export const CombatEndSchema = z.object({
  resume: z.string(),
  narration: z.string(),
  butin_ids: z.array(z.string()).describe('ids d’objets choisis dans la liste de butin proposée'),
  souvenirs: z.array(z.object({ texte: z.string(), mots_cles: z.array(z.string()), entites: z.array(z.string()) })),
})

export const PreviouslySchema = z.object({ lignes: z.array(z.string()) })

export const CharacterGenSchema = z.object({
  name: z.string(),
  appearance: z.string(),
  className: z.string(),
  background: z.string(),
})

export const WorldEntriesSchema = z.object({
  entrees: z.array(z.object({ id: z.string(), nom: z.string(), champs: z.array(z.object({ cle: z.string(), valeur: z.string() })) })),
})
