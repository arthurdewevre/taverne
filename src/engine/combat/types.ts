/** Types du mode combat (section I). */
import type { Attack } from '../types'

/**
 * Tuiles (un caractère par case) :
 *  .  sol            #  mur (bloque déplacement et vue)
 *  ~  eau (difficile) :  décombres (difficile)
 *  o  obstacle (bloque le déplacement, demi-couvert)
 *  c  muret / couvert bas (difficile, demi-couvert)
 *  h  hauteur        =  escalier (difficile)
 *  O  trou (infranchissable, ne bloque pas la vue)
 *  *  piège          ,  terrain difficile
 */
export type Tile = '.' | '#' | '~' | ':' | 'o' | 'c' | 'h' | '=' | 'O' | '*' | ','

export type Side = 'joueur' | 'allie' | 'ennemi'
export type Personality = 'bete_sauvage' | 'tacticien' | 'lache' | 'fanatique' | 'soldat'

export interface Combatant {
  id: string
  name: string
  side: Side
  refId?: string // id de la bible / du registre
  isPlayer?: boolean
  level: number
  hp: number
  maxHp: number
  ac: number
  speed: number // cases
  dexMod: number
  attacks: Attack[]
  x: number
  y: number
  conditions: string[] // à terre, empoisonné, enflammé, ralenti, protégé, béni, charmé, caché, esquive, inconscient
  dead?: boolean
  fled?: boolean
  surrendered?: boolean
  unconscious?: boolean
  stable?: boolean
  personality: Personality
  morale: number // fraction de PV sous laquelle il flanche
  initiative: number
  deathSaves?: { success: number; failure: number }
  initials: string
  order?: 'attaquer' | 'defendre' | 'reculer' // ordre donné à un compagnon
  orderTarget?: string
  charmedBy?: string
  usedSecondWind?: boolean
}

export interface TurnBudget {
  movement: number
  action: boolean
  bonus: boolean
  disengaged: boolean
}

export interface CombatLogEntry {
  round: number
  text: string
  kind: 'attaque' | 'degats' | 'mouvement' | 'sort' | 'mort' | 'info' | 'narration' | 'moral'
  notable?: boolean // moment fort à narrer (critique, mort, fuite…)
}

export type CombatStatus = 'en_cours' | 'victoire' | 'fuite' | 'reddition' | 'defaite'

export interface CombatState {
  id: string
  description: string
  width: number
  height: number
  light: 'jour' | 'penombre' | 'nuit'
  tiles: string // width*height caractères
  combatants: Combatant[]
  order: string[]
  active: number
  round: number
  budget: TurnBudget
  reactionsUsed: string[] // ids ayant utilisé leur réaction ce round
  log: CombatLogEntry[]
  status: CombatStatus
  startedAtTurn: number
  leaderId?: string
}
