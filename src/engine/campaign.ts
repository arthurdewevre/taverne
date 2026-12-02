/** Création de campagne, instantanés (annuler / régénérer) et utilitaires. */
import type { Campaign, CampaignState, Character, Clock, WorldBible } from './types'
import { field, clone } from './world'
import { uid } from './dice'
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

export function newCampaignState(character: Character, world: WorldBible, startLocation?: string): CampaignState {
  const firstPlace = startLocation && world.entries[startLocation] ? startLocation : (Object.values(world.entries).find((e) => e.type === 'ville') ?? Object.values(world.entries).find((e) => e.type === 'lieu'))?.id ?? ''
  const hour = 18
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
    time: { day: 1, hour, weather: 'ciel couvert' },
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
  const state = newCampaignState(character, world, startLocation)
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
  }
}

/** Instantané avant un tour : état + compteur (pour annuler / régénérer / corriger). */
export function snapshot(c: Campaign): string {
  return JSON.stringify({ state: c.state, turnCount: c.turnCount, director: c.director })
}

export function restoreSnapshot(c: Campaign, snap: string): void {
  const s = JSON.parse(snap) as { state: CampaignState; turnCount: number; director?: Campaign['director'] }
  c.state = s.state
  c.turnCount = s.turnCount
  c.director = s.director
}

/** Annule le dernier tour : l'état revient exactement à ce qu'il était. */
export function undoLastTurn(c: Campaign): string | null {
  const last = c.turns[c.turns.length - 1]
  if (!last?.before) return null
  restoreSnapshot(c, last.before)
  c.turns.pop()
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
