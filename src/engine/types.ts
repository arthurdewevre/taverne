/**
 * Types du moteur de jeu.
 *
 * Le moteur (dossier `engine/`) ne dépend ni de React ni du navigateur :
 * il manipule des objets JSON simples. C'est ce qui permettra plus tard
 * d'ajouter le multijoueur (l'état de campagne pourrait vivre sur un serveur)
 * et ce qui permet au « joueur de test » de tourner en ligne de commande.
 */

// ---------------------------------------------------------------------------
// Caractéristiques, compétences, personnage
// ---------------------------------------------------------------------------

export type Ability = 'FOR' | 'DEX' | 'CON' | 'INT' | 'SAG' | 'CHA'
export const ABILITIES: Ability[] = ['FOR', 'DEX', 'CON', 'INT', 'SAG', 'CHA']

export type Abilities = Record<Ability, number>

/** Compétence du personnage : rang (bonus) + progression vers le rang suivant. */
export interface SkillState {
  rank: number // bonus de rang ajouté au modificateur de caractéristique
  progress: number // nombre d'usages accumulés
}

export type EquipSlot =
  | 'tete'
  | 'corps'
  | 'bras'
  | 'jambes'
  | 'cape'
  | 'anneau1'
  | 'anneau2'
  | 'collier'
  | 'main1'
  | 'main2'

export type ItemCategory = 'arme' | 'armure' | 'bijou' | 'outil' | 'consommable' | 'relique' | 'munition' | 'divers'
export type Rarity = 'basique' | 'ameliore' | 'rare' | 'epique' | 'legendaire'

export interface Item {
  id: string // identifiant stable (ex. « objet:epee-exile » ou « obj-ab12 »)
  name: string
  category: ItemCategory
  rarity: Rarity
  /** Pour les armes : « une main », « deux mains », « distance »… */
  kind?: string
  value: number // en monnaie du monde
  damage?: string // ex. « 1d8 »
  damageType?: string
  range?: number // en cases (distance). 1 = mêlée
  longRange?: number
  acBonus?: number // armure / bouclier
  bonuses?: Record<string, number> // ex. { Destruction: 2 }
  slot?: EquipSlot | 'mains' // emplacement d'équipement possible
  quantity: number
  drawback?: string // contrepartie (poids, bruit, malédiction…)
  description?: string
}

export interface Spell {
  id: string
  name: string
  school: SpellSchool
  rank: 'Novice' | 'Apprenti' | 'Adepte' | 'Expert' | 'Maître'
  dice: string // ex. « 1d4 »
  cost: number // points de magie
  range: number // en cases
  area?: { shape: 'cercle' | 'cone' | 'ligne'; size: number }
  save?: Ability // jet de sauvegarde de la cible
  effect: 'degats' | 'soin' | 'etat' | 'utilitaire'
  condition?: string // état infligé
  description: string
}

export type SpellSchool = 'Destruction' | 'Restauration' | 'Altération' | 'Illusion' | 'Invocation' | 'Divination'
export const SPELL_SCHOOLS: SpellSchool[] = ['Destruction', 'Restauration', 'Altération', 'Illusion', 'Invocation', 'Divination']

export interface Character {
  id: string
  name: string
  appearance: string
  className: string
  background: string
  level: number
  xp: number
  abilities: Abilities
  hp: number
  maxHp: number
  mp: number // points de magie
  maxMp: number
  skills: Record<string, SkillState>
  inventory: Item[]
  equipment: Partial<Record<EquipSlot, string>> // emplacement -> id d'objet
  spells: Spell[]
  money: number
  conditions: string[] // états : empoisonné, épuisé…
  resources: Resources
  deathSaves?: { success: number; failure: number }
  portrait?: string // initiales ou emoji : pas d'images générées par défaut
  /** Compagnon choisi à la création : il rejoint le groupe au début de chaque aventure. */
  companion?: CompanionSpec
  /** Réputation par monde (persiste d'une campagne à l'autre). */
  reputation: Record<string, Record<string, number>>
  createdAt: number
}

export type CompanionRole = 'combattant' | 'tireur' | 'eclaireur' | 'bete' | 'bete_lourde'

export interface CompanionSpec {
  name: string
  kind: 'humain' | 'animal'
  role: CompanionRole
  /** Qui est-ce, en une ou deux phrases (lien avec le personnage, apparence). */
  description: string
  personality: string
}

export interface Resources {
  provisions: number // rations
  light: number // heures de lumière (torches, huile)
  ammo: number // munitions génériques (flèches, carreaux)
  fatigue: number // 0 à 5 : 1 = désavantage aux jets physiques à partir de 2, etc.
}

// ---------------------------------------------------------------------------
// Bible du monde (section K / K bis)
// ---------------------------------------------------------------------------

export type EntryType =
  | 'plan'
  | 'dieu'
  | 'culte'
  | 'legende'
  | 'peuple'
  | 'langue'
  | 'pays'
  | 'ville'
  | 'lieu'
  | 'age'
  | 'evenement'
  | 'faction'
  | 'pnj'
  | 'monstre'
  | 'objet'
  | 'secret'
  | 'quete'
  | 'menace'

export interface WorldEntry {
  id: string // « type:identifiant »
  type: EntryType | string
  name: string
  fields: Record<string, string>
  /** Ajout de campagne non encore validé dans la bible principale. */
  pending?: boolean
}

export interface WorldBible {
  id: string
  version: number
  name: string
  hook: string
  /** Sections générales (identité, règles cosmiques, économie, ton du narrateur…). */
  general: Record<string, Record<string, string>>
  entries: Record<string, WorldEntry>
  theme: string // dark fantasy, sci-fi, western…
  createdAt: number
  updatedAt: number
  builtin?: boolean
}

// ---------------------------------------------------------------------------
// Campagne
// ---------------------------------------------------------------------------

export type Attitude =
  | 'HOSTILE'
  | 'VINDICATIF'
  | 'MÉFIANT'
  | 'NEUTRE'
  | 'CURIEUX'
  | 'AMICAL'
  | 'ATTACHÉ'
  | 'ADORÉ'
  | 'ÉPRIS'
  | 'CRAINTIF'
export const ATTITUDES: Attitude[] = ['HOSTILE', 'VINDICATIF', 'MÉFIANT', 'CRAINTIF', 'NEUTRE', 'CURIEUX', 'AMICAL', 'ATTACHÉ', 'ADORÉ', 'ÉPRIS']

export type EntityStatus = 'vivant' | 'blessé' | 'mort' | 'parti'

/** Fiche vivante d'un PNJ ou d'une créature dans la campagne (registre d'état). */
export interface NpcState {
  id: string // identifiant de la bible ou « figurant:xxx »
  name: string
  kind: 'pnj' | 'monstre' | 'figurant'
  attitude: Attitude
  status: EntityStatus
  location?: string // id de lieu
  knows: string[] // faits connus (section J : connaissance des PNJ)
  mood?: string
  opinion?: string // ce qu'il pense du joueur
  voice?: string // tics de langage
  inParty?: boolean
  hp?: number
  maxHp?: number
  ac?: number
  attacks?: Attack[]
  level?: number
  baseMonster?: string // créature de référence
  /** Compagnon de départ : ses chiffres suivent le niveau du personnage. */
  companionRole?: CompanionRole
  notes?: string
  metAtTurn: number
}

export interface Attack {
  name: string
  bonus: number
  damage: string
  range: number // cases
  longRange?: number
  damageType?: string
}

export interface Clock {
  id: string
  name: string
  segments: number
  filled: number
  kind: 'quete' | 'menace'
  /** Ce qui arrive quand l'horloge est pleine. */
  outcome: string
  steps?: string[]
  done?: boolean
}

export interface Quest {
  id: string
  name: string
  objective: string
  status: 'active' | 'terminee' | 'echouee' | 'abandonnee'
  clockId?: string
  giver?: string
  notes?: string
  startedAtTurn: number
}

export interface Memory {
  id: string
  turn: number
  text: string
  keywords: string[]
  entities: string[]
  manual?: boolean
  conflict?: string // souvenir en conflit signalé
  scope: 'campagne' | 'monde'
}

export interface JournalNote {
  id: string
  text: string
  tag: 'PNJ' | 'Lieu' | 'Quête' | 'Perso' | 'Autre'
  createdAt: number
}

export interface Suggestion {
  text: string
  skill: string | null // null = « Pas de lancer »
  /** Difficulté annoncée : c'est exactement celle du jet si le joueur choisit la suggestion. */
  difficulty?: RollResult['difficulty'] | null
  /** Ancien format (avant la V3.0.3) : simple indication de risque, sans lien avec le jet. */
  risk?: 'facile' | 'risqué' | 'très risqué'
  kind: 'prudente' | 'audacieuse' | 'inattendue'
}

/** Ligne d'événement système affichée dans le fil (« X a attaqué Y… »). */
export interface SystemEvent {
  kind: 'degats' | 'soin' | 'objet+' | 'objet-' | 'competence' | 'xp' | 'niveau' | 'lieu' | 'etat' | 'attitude' | 'horloge' | 'quete' | 'argent' | 'temps' | 'info' | 'refus' | 'mort' | 'ressource'
  text: string
}

export interface RollResult {
  skill: string | null
  ability: Ability
  modifier: number
  dc: number
  difficulty: Difficulty
  rolls: number[] // un ou deux d20 (avantage / désavantage)
  natural: number
  total: number
  success: boolean
  critical: 'nat20' | 'nat1' | null
  advantage: 'avantage' | 'desavantage' | null
}

export type Difficulty = 'trivial' | 'facile' | 'moyen' | 'difficile' | 'tres_difficile' | 'quasi_impossible'

export interface Turn {
  n: number // numéro de tour unique (section J : un seul compteur)
  action: string
  actionKind: 'libre' | 'suggestion' | 'debut' | 'combat'
  roll?: RollResult
  resultLabel: string // « Succès », « Échec », « NAT 1 », « Pas de lancer »…
  narration: string
  suggestions: Suggestion[] // les 3 suggestions sont conservées (L5)
  events: SystemEvent[]
  zone: string // « LE LARGE · NUIT »
  place: string // nom du lieu précis
  /** Heure du monde à la fin du tour (« Jour 1, 21 h 40 »), pour la chronologie. */
  clock?: string
  at: number
  /** Instantané avant le tour, pour annuler / régénérer / corriger. */
  before?: string
  debug?: TurnDebug
  checkAlerts?: string[]
  clarification?: boolean
  reported?: string // incohérence signalée par le joueur
  resolution?: string // résultat figé envoyé au narrateur (pour régénérer / corriger)
}

export interface TurnDebug {
  arbiter?: unknown
  applied?: string[]
  rejected?: string[]
  check?: unknown
  contextChars?: number
  cost?: number
  tokens?: { input: number; output: number; cacheRead: number; cacheWrite: number }
}

export interface DirectorPlan {
  acts: { title: string; goal: string }[]
  currentAct: number
  threats: { id: string; name: string; goal: string; clockId: string }[]
  secretsToReveal: string[]
  hooks: string[]
  /** Étape en cours : seule information transmise au narrateur. */
  currentStep: string
}

export interface OpeningSeed {
  place: string // id ville:/lieu: de la bible
  hook?: string // id quete: de la bible
  giver?: string // id pnj: commanditaire de l'accroche
  situation: string
  hour: number
  weather: string
}

export interface WorldTime {
  day: number
  hour: number // 0-23
  /** Minutes dans l'heure (absentes des anciennes sauvegardes = 0). */
  minute?: number
  weather: string
}

export interface CampaignState {
  character: Character
  location: string // id de lieu (ou texte si figurant)
  locationName: string
  zone: string
  plane: string // plan actuel (dimensions)
  time: WorldTime
  npcs: Record<string, NpcState>
  quests: Quest[]
  clocks: Clock[]
  discovered: string[] // lieux découverts (carte textuelle)
  links: [string, string][] // liens découverts entre lieux
  memories: Memory[]
  summary: string // résumé cumulatif
  timeline: { turn: number; day: number; hour: number; text: string }[]
  recentPhrases: string[] // registre des tournures récentes (L4)
  rollHistory: boolean[] // réussite des derniers jets (L3)
  dialogueStreak: number // tours de dialogue d'affilée (rythme L2)
  tension: number // 0 à 10
  additions: WorldEntry[] // ajouts de campagne (souple)
  revealed?: string[] // secrets de la bible révélés
  summarizedAt?: number // dernier tour résumé
  combat?: import('./combat/types').CombatState
}

export interface Campaign {
  id: string
  title: string
  worldId: string
  worldVersion: number
  turnCount: number
  turns: Turn[]
  state: CampaignState
  director?: DirectorPlan
  journal: JournalNote[]
  previously?: { text: string; at: number }
  alerts: { turn: number; text: string; at: number }[] // journal des alertes de la passe de contrôle
  reports: { turn: number; text: string; context: string; at: number }[] // incohérences signalées
  cost: { usd: number; input: number; output: number; cacheRead: number; cacheWrite: number }
  gmChat: { role: 'user' | 'assistant'; text: string }[]
  createdAt: number
  updatedAt: number
  lastPlayedAt: number
  initialState?: string // pour « Réinitialiser la campagne »
  quick?: boolean // aventure rapide (directeur sur le modèle économique)
  /** Ouverture tirée au sort par l'app (lieu, accroche, situation) : chaque partie commence autrement. */
  opening?: OpeningSeed
}
