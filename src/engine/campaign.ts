/** Création de campagne, instantanés (annuler / régénérer) et utilitaires. */
import type { Campaign, CampaignState, Character, Clock, OpeningSeed, WorldBible } from './types'
import { field, clone, refsIn } from './world'
import { die, uid } from './dice'
import { companionNpc } from './content'
import { timeLabel } from './state'

/** Horloges de menace lues dans la bible (« horloge (de 4 à 8 segments) »). */
export function threatClocks(world: WorldBible): Clock[] {
  return Object.values(world.entries)
    .filter((e) => e.type === 'menace')
    .map((e) => {
      const txt = field(e, 'horloge') ?? ''
      const steps = txt
        .split(/\s*;\s*|\s*\d+[.)/]\s*/)
        .map((x) => x.trim())
        .filter((x) => x.length > 2)
      const segments = Math.max(4, Math.min(8, steps.length || parseInt(/(\d+)\s*segments?/.exec(txt)?.[1] ?? '6', 10)))
      return { id: `horloge:${e.id}`, name: e.name, segments, filled: 0, kind: 'menace' as const, outcome: field(e, 'but') ?? steps[steps.length - 1] ?? 'La menace se réalise.', steps }
    })
}

export function zoneFor(world: WorldBible, locId: string, hour: number): string {
  const e = world.entries[locId]
  const region = (field(e, 'pays / région') ?? field(e, 'emplacement et accès') ?? '').match(/pays:[a-z0-9_-]+/)?.[0]
  const name = region ? world.entries[region]?.name : e?.name
  return `${(name ?? 'TERRES INCONNUES').toUpperCase()} · ${timeLabel(hour)}`
}

/** Situations d'ouverture : la scène commence au milieu de quelque chose, jamais par une simple arrivée. */
export const OPENING_SITUATIONS = [
  'le personnage est déjà au travail pour quelqu’un (une livraison, une garde, une dette à payer) quand l’accroche le rattrape',
  'un incident éclate sous ses yeux (dispute, accident, vol, cri) et l’oblige à réagir',
  'quelqu’un l’aborde avec une demande pressante, ou le prend pour un autre',
  'il se réveille dans un endroit qui n’est pas le sien, après une nuit dont il garde un souvenir flou',
  'il négocie ou marchande quelque chose dont il a besoin, et la transaction tourne mal',
  'il suit une piste personnelle liée à son historique, qui croise l’accroche',
  'il est témoin d’un détail qui ne colle pas, que personne d’autre ne semble remarquer',
  'il fuit ou évite quelqu’un, et se retrouve là par nécessité',
]
const OPENING_HOURS = [6, 8, 10, 13, 16, 19, 22]
const OPENING_WEATHER = ['ciel couvert', 'brume épaisse', 'pluie fine', 'vent froid', 'temps clair et froid', 'averse', 'chaleur lourde']

function pick<T>(xs: T[]): T {
  return xs[die(xs.length) - 1]
}

function dangerOf(id: string, world: WorldBible): number {
  return parseInt(field(world.entries[id], 'niveau de danger') ?? '0', 10) || 0
}

/**
 * Tire l'ouverture d'une partie : une accroche de quête de la bible, son lieu et son
 * commanditaire, une situation, l'heure et la météo. Sans ce tirage, le directeur
 * choisissait presque toujours le même lieu, les mêmes PNJ et la même scène.
 */
export function drawOpening(world: WorldBible): OpeningSeed | undefined {
  const places = Object.values(world.entries).filter((e) => (e.type === 'ville' || e.type === 'lieu') && dangerOf(e.id, world) <= 4)
  if (!places.length) return undefined
  const hooks = Object.values(world.entries)
    .filter((e) => e.type === 'quete')
    .map((q) => {
      const start = field(q, 'commanditaire et lieu de départ') ?? ''
      const refs = refsIn(`${start} ${Object.values(q.fields).join(' ')}`) // le lieu de départ de la quête d'abord
      const place = refs.find((r) => (r.startsWith('ville:') || r.startsWith('lieu:')) && places.some((p) => p.id === r))
      const giver = refsIn(start).find((r) => r.startsWith('pnj:') && world.entries[r])
      return { hook: q.id, place, giver }
    })
    .filter((h) => h.place)
  const h = hooks.length ? pick(hooks) : undefined
  return { place: h?.place ?? pick(places).id, hook: h?.hook, giver: h?.giver, situation: pick(OPENING_SITUATIONS), hour: pick(OPENING_HOURS), weather: pick(OPENING_WEATHER) }
}

export function newCampaignState(character: Character, world: WorldBible, startLocation?: string, opening?: OpeningSeed): CampaignState {
  const firstPlace = startLocation && world.entries[startLocation] ? startLocation : (Object.values(world.entries).find((e) => e.type === 'ville') ?? Object.values(world.entries).find((e) => e.type === 'lieu'))?.id ?? ''
  const hour = opening?.hour ?? 18
  // Le compagnon choisi à la création fait partie du groupe dès la première scène.
  const npcs: CampaignState['npcs'] = {}
  if (character.companion) {
    const n = companionNpc(character.companion, character.level, firstPlace, character.name)
    npcs[n.id] = n
  }
  return {
    character,
    location: firstPlace,
    locationName: world.entries[firstPlace]?.name ?? 'Quelque part',
    zone: zoneFor(world, firstPlace, hour),
    plane: '',
    time: { day: 1, hour, minute: 0, weather: opening?.weather ?? 'ciel couvert' },
    npcs,
    quests: [],
    clocks: threatClocks(world),
    discovered: firstPlace ? [firstPlace] : [],
    links: [],
    memories: [],
    summary: '',
    timeline: [],
    recentPhrases: [],
    rollHistory: [],
    dialogueStreak: 0,
    tension: 3,
    additions: [],
  }
}

export function newCampaign(character: Character, world: WorldBible, startLocation?: string): Campaign {
  const now = Date.now()
  const opening = startLocation ? undefined : drawOpening(world)
  const state = newCampaignState(character, world, startLocation ?? opening?.place, opening)
  return {
    id: uid('camp-'),
    title: `L'aventure de ${character.name}`,
    worldId: world.id,
    worldVersion: world.version,
    turnCount: 0,
    turns: [],
    state,
    journal: [],
    alerts: [],
    reports: [],
    cost: { usd: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    gmChat: [],
    createdAt: now,
    updatedAt: now,
    lastPlayedAt: now,
    initialState: JSON.stringify(state),
    ...(opening ? { opening } : {}),
  }
}

/** Instantané avant un tour : état + compteur (pour annuler / régénérer / corriger). */
export function snapshot(c: Campaign): string {
  return JSON.stringify({ state: c.state, turnCount: c.turnCount, director: c.director, turns: c.turns.length })
}

/**
 * Revient à l'instantané. Le fil des tours est aussi ramené à sa longueur d'alors :
 * un tour enregistré juste avant une erreur ne reste plus en double après « Réessayer ».
 */
export function restoreSnapshot(c: Campaign, snap: string): void {
  const s = JSON.parse(snap) as { state: CampaignState; turnCount: number; director?: Campaign['director']; turns?: number }
  c.state = s.state
  c.turnCount = s.turnCount
  c.director = s.director
  if (typeof s.turns === 'number' && c.turns.length > s.turns) c.turns.length = s.turns
}

/** Annule le dernier tour : l'état revient exactement à ce qu'il était. */
export function undoLastTurn(c: Campaign): string | null {
  const last = c.turns[c.turns.length - 1]
  if (!last?.before) return null
  restoreSnapshot(c, last.before)
  if (c.turns[c.turns.length - 1] === last) c.turns.pop()
  return last.action
}

export function resetCampaign(c: Campaign): void {
  if (!c.initialState) return
  c.state = clone(JSON.parse(c.initialState))
  c.turns = []
  c.turnCount = 0
  c.journal = []
  c.alerts = []
  c.gmChat = []
  c.previously = undefined
}

/** Secrets révélés (stockés dans l'état sous forme de liste). */
export function revealedSet(c: Campaign): Set<string> {
  return new Set(c.state.revealed ?? [])
}

export function saveRevealed(c: Campaign, set: Set<string>): void {
  c.state.revealed = [...set]
}
