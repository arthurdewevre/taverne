/**
 * Construction du contexte envoyé à l'IA à chaque tour (sections 4, J, K).
 * On n'envoie jamais la bible complète : seulement les fiches pertinentes.
 */
import type { Campaign, CampaignState, Character, Memory, NpcState, Turn, WorldBible } from './types'
import { armorClass, calibrationHint, equippedWeapons, skillModifier, SKILLS, xpForNext } from './rules'
import { entriesMentioned, entryToText, field, neighbors, publicFields, refsIn } from './world'
import { normalize } from './rules'
import { formatDuration, timeLabel } from './state'

const STOP = new Set('le la les un une des de du et ou a au aux en dans sur sous pour par avec sans que qui quoi est son sa ses mon ma mes ton ta tes je tu il elle on nous vous ils elles ce cet cette ces se ne pas plus moins tres tout tous toute toutes the of and to'.split(' '))

export function keywords(text: string): string[] {
  return Array.from(new Set(normalize(text).split(' ').filter((w) => w.length >= 3 && !STOP.has(w))))
}

/** Souvenirs pertinents : par entité et par mots-clés, puis les plus récents. */
export function relevantMemories(memories: Memory[], query: string, entities: string[], limit = 8, recent = 3): Memory[] {
  const q = new Set(keywords(query))
  const ents = new Set(entities)
  const scored = memories.map((m, i) => {
    let s = 0
    for (const k of m.keywords) if (q.has(normalize(k))) s += 2
    for (const w of keywords(m.text)) if (q.has(w)) s += 0.5
    for (const e of m.entities) if (ents.has(e)) s += 3
    return { m, s, i }
  })
  const top = scored
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || b.i - a.i)
    .slice(0, limit)
    .map((x) => x.m)
  // Les souvenirs les plus récents (continuité immédiate)
  if (recent > 0) for (const m of memories.slice(-recent)) if (!top.includes(m)) top.push(m)
  return top.sort((a, b) => a.turn - b.turn)
}

/** Fiche du personnage. `compact` (narrateur) : sans caractéristiques ni détail technique des objets. */
export function characterSheet(c: Character, worldId?: string, world?: WorldBible, compact = false): string {
  const ws = equippedWeapons(c)
    .map((w) => `${w.name} (${w.damage ?? '1d2'}${(w.range ?? 1) > 1 ? `, portée ${w.range}` : ''}) [id ${w.id}]`)
    .join(' ; ')
  const equip = Object.entries(c.equipment)
    .map(([slot, id]) => `${slot}: ${c.inventory.find((i) => i.id === id)?.name ?? '?'}`)
    .join(', ')
  const inv = c.inventory
    .map((i) => compact ? `- ${i.name}${i.quantity > 1 ? ` ×${i.quantity}` : ''}` : `- [${i.id}] ${i.name}${i.quantity > 1 ? ` ×${i.quantity}` : ''} (${i.category}, ${i.rarity}${i.damage ? `, ${i.damage}` : ''}${i.acBonus ? `, CA +${i.acBonus}` : ''}${i.bonuses ? ', ' + Object.entries(i.bonuses).map(([k, v]) => `+${v} ${k}`).join(' ') : ''}${i.drawback ? `, contrepartie : ${i.drawback}` : ''})`)
    .join('\n')
  const skills = SKILLS.map((s) => {
    const m = skillModifier(c, s.name).mod
    return `${s.name} ${m >= 0 ? '+' : ''}${m}`
  }).join(', ')
  const rep = worldId && c.reputation[worldId] ? Object.entries(c.reputation[worldId]).map(([f, v]) => `${world?.entries[f]?.name ?? f} ${v >= 0 ? '+' : ''}${v}`).join(', ') : 'aucune'
  return [
    `PERSONNAGE : ${c.name} — ${c.className}, niveau ${c.level}${compact ? '' : ` (XP ${c.xp}/${xpForNext(c.level)})`}, historique : ${c.background}`,
    `Apparence (fixe) : ${c.appearance}`,
    `PV ${c.hp}/${c.maxHp} · PM ${c.mp}/${c.maxMp} · CA ${armorClass(c)} · Argent ${c.money}`,
    ...(compact ? [] : [`Caractéristiques : ${Object.entries(c.abilities).map(([k, v]) => `${k} ${v}`).join(', ')}`]),
    `Armes en main : ${ws}`,
    `Équipement porté : ${equip || 'rien'}`,
    `Inventaire :\n${inv || '(vide)'}`,
    `Sorts : ${c.spells.map((s) => `${s.name} (${s.school}, ${s.dice}, coût ${s.cost} PM)`).join(' ; ') || 'aucun'}`,
    `Compétences : ${skills}`,
    `États : ${c.conditions.join(', ') || 'aucun'} · Fatigue ${c.resources.fatigue}/5 · Provisions ${c.resources.provisions} · Lumière ${c.resources.light} h · Munitions ${c.resources.ammo}`,
    `Réputation : ${rep}`,
  ].join('\n')
}

function npcLine(n: NpcState, world: WorldBible, revealed: Set<string>, full: boolean): string {
  const e = world.entries[n.id]
  const fields = e ? (full ? e.fields : publicFields(e, revealed)) : {}
  // Le narrateur n'a pas besoin des statistiques de combat (le combat a son propre moteur).
  const keep = ['rôle et titre', 'espèce / peuple, âge, apparence', 'voix et manière de parler', 'posture et gestes', 'personnalité', 'but actuel', 'manière de réagir', 'équipement', ...(full ? ['statistiques'] : [])]
  const parts = [`[${n.id}] ${n.name} — ${n.status.toUpperCase()}, attitude ${n.attitude}${n.inParty ? ', MEMBRE DU GROUPE' : ''}${n.hp !== undefined ? `, PV ${n.hp}/${n.maxHp}` : ''}`]
  for (const k of keep) {
    const v = field({ ...(e ?? { id: n.id, type: 'pnj', name: n.name }), fields } as never, k)
    if (v) parts.push(`  - ${k}: ${v}`)
  }
  if (full && e) {
    const secret = Object.entries(e.fields).filter(([k]) => /secret|cache/i.test(k))
    for (const [k, v] of secret) parts.push(`  - ${k}: ${v}`)
  }
  if (n.voice && !e) parts.push(`  - voix: ${n.voice}`)
  if (n.knows.length) parts.push(`  - sait: ${(full ? n.knows : n.knows.slice(-6)).join(' ; ')}`)
  if (n.mood) parts.push(`  - humeur: ${n.mood}`)
  if (n.opinion) parts.push(`  - pense du joueur: ${n.opinion}`)
  if (n.notes) parts.push(`  - notes: ${n.notes}`)
  return parts.join('\n')
}

export function presentNpcs(state: CampaignState, extraIds: string[] = []): NpcState[] {
  return Object.values(state.npcs).filter((n) => n.status !== 'mort' && n.status !== 'parti' && (n.inParty || n.location === state.location || extraIds.includes(n.id)))
}

export function turnTranscript(t: Turn, full: boolean): string {
  const narr = full ? t.narration : t.narration.length > 400 ? t.narration.slice(0, 400) + '…' : t.narration
  const roll = t.roll ? ` (${t.roll.skill ?? t.roll.ability} : d20=${t.roll.natural} ${t.roll.modifier >= 0 ? '+' : ''}${t.roll.modifier} = ${t.roll.total} contre DD ${t.roll.dc})` : ''
  const ev = t.events.length ? `\nÉvénements : ${t.events.map((e) => e.text).join(' | ')}` : ''
  return `### Tour ${t.n} — ${t.place}\nAction du joueur : ${t.action}\nRésultat : ${t.resultLabel}${roll}${ev}\nNarration : ${narr}`
}

export interface ContextOptions {
  role: 'arbitre' | 'narrateur'
  action: string
  extraIds?: string[]
}

/** Historique d'un seul tenant (résumé + tours récents), pour les usages hors cache. */
export function historyBlock(camp: Campaign): string {
  return historyBlocks(camp).join('\n\n')
}

/**
 * Historique découpé en blocs : le résumé (stable entre deux résumés, tous les
 * ~10 tours), puis un bloc par tour depuis le dernier résumé (et les 4
 * précédents). Chaque nouveau tour ne fait qu'ajouter un bloc : le préfixe
 * déjà envoyé est relu depuis le cache de l'API au lieu d'être réécrit.
 */
/** Numéro du dernier tour qui n'est PAS relu en entier dans l'historique. */
export function historyStart(camp: Campaign): number {
  const from = Math.max(0, (camp.state.summarizedAt ?? 0) - 4)
  const turns = camp.turns.filter((t) => t.n > from).slice(-24)
  return turns.length ? turns[0].n - 1 : from
}

export function historyBlocks(camp: Campaign): string[] {
  const from = Math.max(0, (camp.state.summarizedAt ?? 0) - 4)
  const turns = camp.turns.filter((t) => t.n > from).slice(-24)
  const head = [`RÉSUMÉ DE LA CAMPAGNE JUSQU'ICI :\n${camp.state.summary || '(début de la campagne)'}`]
  if (camp.state.timeline.length) head.push(`CHRONOLOGIE :\n${camp.state.timeline.slice(-15).map((x) => `- ${/^\s*jour\s+\d/i.test(x.text) ? x.text : `Jour ${x.day}, ${x.hour} h : ${x.text}`}`).join('\n')}`)
  head.push(turns.length ? 'DERNIERS TOURS :' : 'DERNIERS TOURS : (aucun)')
  return [head.join('\n\n'), ...turns.map((t) => turnTranscript(t, true))]
}

/** Partie dynamique : état courant, fiches pertinentes, souvenirs, contraintes. */
export function dynamicContext(camp: Campaign, world: WorldBible, revealed: Set<string>, opts: ContextOptions): string {
  const s = camp.state
  const full = opts.role === 'arbitre'
  const present = presentNpcs(s, opts.extraIds)
  const mentioned = entriesMentioned(world, `${opts.action} ${s.locationName}`, 6)
  const out: string[] = []

  out.push(characterSheet(s.character, world.id, world, !full))
  out.push(
    `SITUATION : ${s.locationName} [${s.location}] · ${s.zone} · Jour ${s.time.day}, ${s.time.hour} h (${timeLabel(s.time.hour)}) · météo : ${s.time.weather} · plan : ${world.entries[s.plane]?.name ?? 'monde matériel'}`,
  )

  // Lieu actuel et voisins
  const loc = world.entries[s.location] ?? s.additions.find((a) => a.id === s.location)
  if (loc) out.push(`LIEU ACTUEL :\n${entryToText(loc, full ? loc.fields : publicFields(loc, revealed))}`)
  const nb = loc ? neighbors(world, loc.id) : []
  if (nb.length) out.push(`LIEUX VOISINS (identifiants existants) : ${nb.map((id) => `${world.entries[id]?.name} [${id}]`).join(', ')}`)

  // PNJ présents (voix, ce qu'ils savent) et disparus
  if (present.length) out.push(`PNJ PRÉSENTS OU DU GROUPE :\n${present.map((n) => npcLine(n, world, revealed, full)).join('\n')}`)
  const dead = Object.values(s.npcs).filter((n) => n.status === 'mort')
  if (dead.length) out.push(`MORTS (ne parlent plus, n'agissent plus) : ${dead.map((n) => `${n.name} [${n.id}]`).join(', ')}`)
  const gone = Object.values(s.npcs).filter((n) => n.status === 'parti' || (n.status !== 'mort' && !present.includes(n)))
  if (gone.length) out.push(`PNJ ABSENTS DE LA SCÈNE (n'interviennent pas) : ${gone.slice(0, 20).map((n) => `${n.name} [${n.id}] (${n.attitude}${n.location && world.entries[n.location] ? `, ${world.entries[n.location].name}` : ''})`).join(', ')}`)

  // Fiches citées dans l'action (mots-clés) et factions liées aux PNJ présents
  const factionIds = new Set<string>()
  for (const n of present) for (const r of refsIn(Object.values(world.entries[n.id]?.fields ?? {}).join(' '))) if (r.startsWith('faction:')) factionIds.add(r)
  const extra = [...mentioned.filter((e) => e.id !== loc?.id && !present.some((n) => n.id === e.id)), ...[...factionIds].map((id) => world.entries[id]).filter(Boolean)]
  const seen = new Set<string>()
  const extraText = extra
    .filter((e) => (seen.has(e.id) ? false : (seen.add(e.id), true)))
    .slice(0, full ? 6 : 3)
    .map((e) => entryToText(e, full ? e.fields : publicFields(e, revealed), full ? 900 : 450))
  if (extraText.length) out.push(`FICHES DE LA BIBLE PERTINENTES :\n${extraText.join('\n\n')}`)

  // Secrets : l'arbitre les connaît (pour juger des conditions de révélation), pas le narrateur.
  if (full) {
    const secrets = Object.values(world.entries).filter((e) => e.type === 'secret' && !revealed.has(e.id) && (refsIn(Object.values(e.fields).join(' ')).some((r) => r === s.location || present.some((n) => n.id === r)) || mentioned.includes(e)))
    if (secrets.length) out.push(`SECRETS EN JEU (ne se révèlent que si la condition est remplie) :\n${secrets.slice(0, 4).map((e) => entryToText(e, e.fields, 700)).join('\n\n')}`)
  }
  if (revealed.size) out.push(`SECRETS DÉJÀ RÉVÉLÉS : ${[...revealed].map((id) => world.entries[id]?.name ?? id).join(', ')}`)

  // Quêtes et horloges
  const quests = s.quests.filter((q) => q.status === 'active')
  if (quests.length) out.push(`QUÊTES ACTIVES :\n${quests.map((q) => `- [${q.id}] ${q.name} : ${q.objective}`).join('\n')}`)
  const clocks = s.clocks.filter((k) => !k.done)
  if (clocks.length && full) out.push(`HORLOGES (identifiants pour l'opération horloge) :\n${clocks.map((k) => `- [${k.id}] ${k.name} (${k.kind}) ${k.filled}/${k.segments}${k.steps?.[k.filled] ? ` — prochaine étape : ${k.steps[k.filled]}` : ''}`).join('\n')}`)
  const doneThreats = s.clocks.filter((k) => k.done && k.kind === 'menace')
  if (doneThreats.length) out.push(`MENACES ACCOMPLIES (leurs effets sont réels) : ${doneThreats.map((k) => `${k.name} → ${k.outcome}`).join(' ; ')}`)

  // Souvenirs
  // Le narrateur relit déjà en entier les tours de l'historique : leurs souvenirs seraient en double.
  const inHistory = historyStart(camp)
  const pool = full ? s.memories : s.memories.filter((m) => m.turn <= inHistory)
  const mems = relevantMemories(pool, `${opts.action} ${s.locationName}`, [s.location, ...present.map((n) => n.id)], full ? 8 : 5, full ? 3 : 0)
  if (mems.length) out.push(`SOUVENIRS (faits établis) :\n${mems.map((m) => `- (tour ${m.turn}) ${m.text}`).join('\n')}`)

  // Directeur de campagne : seule l'étape en cours est transmise
  if (camp.director) out.push(`DIRECTION (secrète, ne jamais citer) : ${camp.director.currentStep}`)
  out.push(pacingDirective(s))

  // Arbitre (actions libres) et narrateur (difficulté annoncée des suggestions) partagent le même calibrage.
  out.push(opts.role === 'arbitre' ? calibrationHint(s.rollHistory) : `CALIBRAGE DES SUGGESTIONS : ${calibrationHint(s.rollHistory)}`)
  if (opts.role === 'narrateur' && s.recentPhrases.length) out.push(`TOURNURES DÉJÀ UTILISÉES (ne pas réutiliser) : ${s.recentPhrases.slice(-20).join(' | ')}`)
  return out.join('\n\n')
}

/** Rythme (L2) : après 3 tours de dialogue, une complication ; après une forte tension, un répit. */
export function pacingDirective(s: CampaignState): string {
  if (s.dialogueStreak >= 3) return 'RYTHME : trois tours de dialogue d’affilée. Introduis maintenant un obstacle, une complication ou une opportunité liée à une menace.'
  if (s.tension >= 8) return 'RYTHME : la tension est au plus haut. Après ce moment, prévois un répit.'
  if (s.tension <= 2) return 'RYTHME : moment calme. Laisse respirer, mais fais sentir qu’une menace avance hors champ.'
  return 'RYTHME : tension modérée, continue de faire monter.'
}

export function shortState(s: CampaignState): string {
  return `${s.character.name} à ${s.locationName}, jour ${s.time.day} ${s.time.hour} h, PV ${s.character.hp}/${s.character.maxHp}`
}

export { formatDuration }
