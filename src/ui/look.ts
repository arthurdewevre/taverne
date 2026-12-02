/**
 * Relie un combattant ou une fiche du monde à son apparence : fiche du bestiaire,
 * fiche de PNJ (et son peuple), description du personnage, compagnon.
 */
import type { Character, NpcState, WorldBible, WorldEntry } from '../engine/types'
import type { Combatant } from '../engine/combat/types'
import { field, refsIn } from '../engine/world'
import { normalize } from '../engine/rules'
import { eraOf, lookFor } from './figures'
import type { Figure, LookInput } from './figures'

/** Texte d'apparence d'une fiche (champ « apparence » ou « espèce / peuple, âge, apparence »). */
export function appearanceOf(e: WorldEntry | undefined): string {
  if (!e) return ''
  return [field(e, 'apparence'), field(e, 'espèce'), field(e, 'type et taille'), e.type === 'pnj' ? field(e, 'rôle') : undefined].filter(Boolean).join(' ; ')
}

/** Peuple cité par une fiche (lien « peuple:… ») ou reconnu dans un texte libre. */
export function peopleIn(world: WorldBible | null, text: string): WorldEntry | undefined {
  if (!world) return undefined
  for (const id of refsIn(text)) if (id.startsWith('peuple:') && world.entries[id]) return world.entries[id]
  const t = normalize(text)
  return Object.values(world.entries).find((e) => {
    if (e.type !== 'peuple') return false
    const stem = normalize(e.name.replace(/^(les|le|la|l')\s*/i, '')).replace(/s$/, '')
    return stem.length > 2 && t.includes(stem)
  })
}

export function entryLook(world: WorldBible | null, e: WorldEntry, side: LookInput['side'] = 'ennemi', extra?: Partial<LookInput>): Figure {
  const text = appearanceOf(e)
  const people = e.type === 'peuple' ? e : peopleIn(world, text)
  const stats = field(e, 'statistiques') ?? ''
  const atk = /attaques?\s*:\s*([^+(;]+)/i.exec(stats)?.[1]?.trim()
  const ac = Number(/CA\s*(\d+)/i.exec(stats)?.[1] ?? 12)
  return lookFor({
    name: e.name,
    side,
    ac,
    attacks: atk ? [{ name: atk, range: /arbal|arc\b|fronde|javelot/i.test(atk) ? 20 : 1 }] : [],
    refId: e.id,
    text,
    peopleId: people?.id,
    peopleText: people ? appearanceOf(people) : undefined,
    era: eraOf(world?.theme),
    ...extra,
  })
}

export function combatantLook(c: Combatant, world: WorldBible | null, npcs: Record<string, NpcState>, ch: Character): Figure {
  const npc = c.refId ? npcs[c.refId] : undefined
  const ref = c.refId ?? npc?.baseMonster
  const entry = (ref && world?.entries[ref]) || (npc?.baseMonster ? world?.entries[npc.baseMonster] : undefined)
  const role = npc?.companionRole
  let text = appearanceOf(entry)
  if (c.isPlayer) text = `${ch.appearance} ${ch.background}`
  else if (role && ch.companion) text = `${ch.companion.description}`
  const people = peopleIn(world, c.isPlayer ? `${ch.appearance} ${ch.background}` : text)
  return lookFor({
    name: c.name,
    side: c.side,
    isPlayer: c.isPlayer,
    ac: c.ac,
    attacks: c.attacks,
    personality: c.personality,
    refId: entry?.id ?? c.refId,
    text,
    peopleId: people?.id,
    peopleText: people ? appearanceOf(people) : undefined,
    animal: role ? role === 'bete' || role === 'bete_lourde' : undefined,
    heavy: role ? role === 'bete_lourde' : undefined,
    era: eraOf(world?.theme),
  })
}
