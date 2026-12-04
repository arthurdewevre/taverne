/**
 * Flux du mode combat : tours ennemis (IA ou script), narration courte des
 * moments forts, fin de combat (butin, XP, souvenirs) puis retour au récit.
 */
import type { GameDeps } from './turn'
import { narrate } from './turn'
import { callJSON, callText } from '../ai/client'
import { COMBAT_END_SYSTEM, COMBAT_NARRATION_SYSTEM, ENEMY_SYSTEM } from '../ai/prompts'
import { CombatEndSchema, EnemyTurnSchema } from '../engine/schemas'
import type { Change } from '../engine/schemas'
import type { CombatState, Combatant } from '../engine/combat/types'
import type { SystemEvent, Turn } from '../engine/types'
import { activeCombatant, endTurn, log, statusLabel, syncCharacterFromCombat } from '../engine/combat/engine'
import { executeOption, npcOptions, scriptedChoice } from '../engine/combat/ai'
import { alive } from '../engine/combat/grid'
import { applyChanges, ensureNpc, worldItemSpec } from '../engine/state'
import { gainXp } from '../engine/rules'
import { companionStats, initials } from '../engine/content'
import { field, refsIn } from '../engine/world'
import { revealedSet, snapshot } from '../engine/campaign'
import { uid } from '../engine/dice'

/** Compagnons du groupe convertis en combattants (mêmes règles que tout le monde). */
export function partyCombatants(deps: GameDeps): Combatant[] {
  const members = Object.values(deps.camp.state.npcs).filter((n) => n.inParty && n.status !== 'mort' && n.status !== 'parti')
  // Le compagnon de départ progresse avec le personnage (mêmes proportions de PV).
  const lvl = deps.camp.state.character.level
  for (const n of members) {
    if (!n.companionRole || (n.level ?? 1) >= lvl) continue
    const st = companionStats(n.companionRole, lvl)
    const ratio = n.maxHp ? (n.hp ?? n.maxHp) / n.maxHp : 1
    Object.assign(n, { level: lvl, maxHp: st.maxHp, hp: Math.max(1, Math.round(st.maxHp * ratio)), ac: st.ac, attacks: st.attacks })
  }
  return members
    .map((n) => ({
      id: `g-${n.id}`,
      name: n.name,
      side: 'allie' as const,
      refId: n.id,
      level: n.level ?? 2,
      hp: n.hp ?? 10 + 4 * (n.level ?? 2),
      maxHp: n.maxHp ?? 10 + 4 * (n.level ?? 2),
      ac: n.ac ?? 12,
      speed: 6,
      dexMod: 1,
      // Attaques cohérentes avec la fiche (J1 : pas de compagnon « désarmé » dans les chiffres)
      attacks: n.attacks?.length ? n.attacks : [{ name: 'Arme de fortune', bonus: 2 + Math.floor((n.level ?? 2) / 2), damage: '1d6+1', range: 1 }],
      x: 0,
      y: 0,
      conditions: [],
      personality: 'soldat' as const,
      morale: 0,
      initiative: 0,
      initials: initials(n.name),
      order: 'defendre' as const,
    }))
}

/** État compact du plateau envoyé à l'IA tactique (petit JSON). */
export function compactBoard(s: CombatState): string {
  return JSON.stringify({
    round: s.round,
    lumiere: s.light,
    combattants: s.combatants.filter(alive).map((c) => ({ id: c.id, nom: c.name, camp: c.side, pv: `${c.hp}/${c.maxHp}`, ca: c.ac, pos: [c.x, c.y], etats: c.conditions })),
  })
}

/** Tour d'un combattant non joueur. Avec l'IA, elle choisit parmi les options légales ; sinon script. */
export async function runNpcTurn(deps: GameDeps, s: CombatState): Promise<void> {
  const c = activeCombatant(s)
  // Jamais de fin de tour à la place du joueur : c'est à lui de jouer.
  if (c.isPlayer || s.status !== 'en_cours') return
  if (!alive(c) || c.unconscious) {
    endTurn(s)
    return
  }
  if (c.conditions.includes('à terre')) {
    c.conditions = c.conditions.filter((x) => x !== 'à terre')
    s.budget.movement = Math.floor(s.budget.movement / 2)
    log(s, `${c.name} se relève`, 'mouvement')
  }
  const opts = npcOptions(s, c)
  let idx = scriptedChoice(s, c, opts)
  // Les compagnons suivent les ordres du joueur (script) ; les ennemis peuvent être joués par l'IA.
  if (deps.settings.enemyAI === 'ia' && c.side === 'ennemi' && opts.length > 2 && deps.cfg.apiKey) {
    try {
      const { data, usage } = await callJSON(deps.cfg, EnemyTurnSchema, {
        model: deps.cfg.cheapModel,
        system: [{ type: 'text', text: ENEMY_SYSTEM }],
        messages: [{ role: 'user', content: `PLATEAU : ${compactBoard(s)}\n\nCOMBATTANT ACTIF : ${c.name} (${c.personality}, PV ${c.hp}/${c.maxHp}${c.conditions.length ? ', ' + c.conditions.join(', ') : ''})\n\nOPTIONS LÉGALES :\n${opts.map((o, i) => `${i}: ${o.label}`).join('\n')}` }],
        maxTokens: 800,
        signal: deps.signal,
      })
      deps.camp.cost.usd += usage.usd
      // L'app refuse tout choix illégal : index hors liste -> choix scripté.
      if (Number.isInteger(data.option) && data.option >= 0 && data.option < opts.length) idx = data.option
    } catch {
      /* repli sur le script */
    }
  }
  // Si le tour a changé pendant l'appel à l'IA (reprise, autre appareil), on n'agit pas.
  if (activeCombatant(s) !== c || s.status !== 'en_cours') return
  executeOption(s, c, opts[idx])
  if (s.status === 'en_cours') endTurn(s)
}

/** Narration courte (2-3 phrases) des moments forts récents. */
export async function narrateMoments(deps: GameDeps, s: CombatState, fromIndex: number): Promise<string | null> {
  const recent = s.log.slice(fromIndex)
  if (!recent.some((l) => l.notable)) return null
  try {
    const { text, usage } = await callText(deps.cfg, {
      model: deps.cfg.narratorModel,
      system: [{ type: 'text', text: COMBAT_NARRATION_SYSTEM }],
      messages: [{ role: 'user', content: `Lieu : ${s.description}\nJournal :\n${recent.map((l) => l.text).join('\n')}\n\nMoment fort : ${recent.filter((l) => l.notable).map((l) => l.text).join(' ; ')}` }],
      maxTokens: 600,
      effort: 'low',
      signal: deps.signal,
    })
    deps.camp.cost.usd += usage.usd
    const t = text.trim()
    if (t) log(s, t, 'narration')
    return t
  } catch {
    return null
  }
}

/** Butin possible : objets de la bible cités par les monstres vaincus ou par le lieu. */
export function lootCandidates(deps: GameDeps, s: CombatState): string[] {
  const w = deps.world
  const ids = new Set<string>()
  for (const c of s.combatants.filter((x) => x.side === 'ennemi' && (x.dead || x.surrendered))) {
    const e = c.refId ? w.entries[c.refId] : undefined
    for (const r of refsIn(`${field(e, 'butin') ?? ''} ${field(e, 'équipement') ?? ''}`)) if (r.startsWith('objet:')) ids.add(r)
  }
  const loc = deps.camp.state.location
  for (const e of Object.values(w.entries)) {
    if (e.type !== 'objet') continue
    if ((field(e, 'où le trouver') ?? '').includes(loc) && ids.size < 12) ids.add(e.id)
  }
  // Compléter avec des objets ordinaires (les tables de butin équilibrent l'argent, L8)
  for (const e of Object.values(w.entries)) {
    if (ids.size >= 12) break
    if (e.type === 'objet' && /basique|commun|ordinaire/i.test(field(e, 'rareté et valeur') ?? 'basique')) ids.add(e.id)
  }
  return [...ids]
}

export interface CombatEndResult {
  events: SystemEvent[]
  xp: number
}

/** Applique l'issue du combat à l'état de campagne (déterministe). */
export function finishCombat(deps: GameDeps, s: CombatState, lootIds: string[] | null): CombatEndResult {
  const st = deps.camp.state
  const ch = st.character
  const events: SystemEvent[] = []
  syncCharacterFromCombat(s, ch)
  const ctx = { world: deps.world, turn: deps.camp.turnCount + 1, additionMode: deps.settings.additionMode, revealed: revealedSet(deps.camp) }
  const player = s.combatants.find((c) => c.isPlayer)!
  if (player.dead) {
    ch.hp = 0
    if (!ch.conditions.includes('mort')) ch.conditions.push('mort')
    events.push({ kind: 'mort', text: `${ch.name} est mort.` })
  } else if (s.status === 'defaite') {
    ch.hp = Math.max(1, ch.hp)
    if (!ch.conditions.includes('grièvement blessé')) ch.conditions.push('grièvement blessé')
    events.push({ kind: 'etat', text: `${ch.name} est vaincu mais survit, grièvement blessé` })
  }
  // Statut des PNJ et monstres (registre d'état) + bestiaire de campagne
  for (const c of s.combatants.filter((x) => !x.isPlayer)) {
    let id = c.refId && (deps.world.entries[c.refId] || st.npcs[c.refId]) ? c.refId : undefined
    if (!id) {
      id = `figurant:${c.name.toLowerCase().replace(/[^a-z0-9à-ÿ]+/g, '-')}-${uid().slice(-4)}`
      st.npcs[id] = { id, name: c.name, kind: c.side === 'ennemi' ? 'monstre' : 'figurant', attitude: c.side === 'ennemi' ? 'HOSTILE' : 'AMICAL', status: 'vivant', knows: [], metAtTurn: ctx.turn, level: c.level, maxHp: c.maxHp, ac: c.ac, attacks: c.attacks, baseMonster: c.name, location: st.location }
    }
    const n = ensureNpc(st, ctx, id, c.name)
    if (!n) continue
    n.hp = c.hp
    n.maxHp = n.maxHp ?? c.maxHp
    n.level = n.level ?? c.level
    if (c.dead) {
      n.status = 'mort'
      n.inParty = false
    } else if (c.fled) n.status = 'parti'
    else if (c.hp < c.maxHp) n.status = 'blessé'
    if (c.surrendered) n.notes = `${n.notes ?? ''} [s'est rendu au tour ${ctx.turn}]`.trim()
    if (c.unconscious && c.side === 'allie') n.hp = 1 // stabilisé après le combat
  }
  // XP : selon le niveau des ennemis vaincus ou rendus
  if (s.status === 'victoire' || s.status === 'reddition') {
    const xp = s.combatants.filter((c) => c.side === 'ennemi' && (c.dead || c.surrendered)).reduce((a, c) => a + 4 + c.level * 3, 0)
    const lv = gainXp(ch, xp)
    events.push({ kind: 'xp', text: `+${xp} XP` })
    for (const l of lv) events.push({ kind: 'niveau', text: `Niveau ${l} atteint !` })
    const changes: Change[] = (lootIds ?? [])
      .filter((id) => deps.world.entries[id]?.type === 'objet')
      .map((id) => ({ op: 'objet_gagne' as const, target: null, amount: 1, text: null, raison: 'butin', item: worldItemSpec(deps.world.entries[id]) }))
    const r = applyChanges(st, changes, ctx)
    events.push(...r.events)
    return { events, xp }
  }
  return { events, xp: 0 }
}

/** Fin de combat complète : appel IA (butin, souvenirs), application, puis tour de narration. */
export async function endCombatFlow(deps: GameDeps): Promise<Turn> {
  const { camp } = deps
  const s = camp.state.combat!
  const before = snapshot(camp)
  const candidates = lootCandidates(deps, s)
  let lootIds: string[] = []
  let memories: { texte: string; mots_cles: string[]; entites: string[] }[] = []
  let summary = `Combat terminé : ${statusLabel(s.status)}.`
  try {
    const { data, usage } = await callJSON(deps.cfg, CombatEndSchema, {
      model: deps.cfg.cheapModel,
      system: [{ type: 'text', text: COMBAT_END_SYSTEM }],
      messages: [
        {
          role: 'user',
          content: `ISSUE : ${statusLabel(s.status)}\nLIEU : ${s.description}\nÉTAT FINAL : ${s.combatants.map((c) => `${c.name} (${c.side}) ${c.dead ? 'MORT' : c.fled ? 'ENFUI' : c.surrendered ? 'RENDU' : c.unconscious ? 'INCONSCIENT' : `PV ${c.hp}/${c.maxHp}`}`).join(' ; ')}\nJOURNAL :\n${s.log.slice(-40).map((l) => l.text).join('\n')}\n\nBUTIN POSSIBLE :\n${candidates.map((id) => `${id} | ${deps.world.entries[id]?.name} | ${field(deps.world.entries[id], 'rareté et valeur') ?? ''}`).join('\n') || '(aucun)'}`,
        },
      ],
      maxTokens: 2000,
      signal: deps.signal,
    })
    camp.cost.usd += data ? usage.usd : 0
    lootIds = data.butin_ids.filter((id) => candidates.includes(id)).slice(0, 3)
    memories = data.souvenirs
    summary = data.resume
  } catch {
    /* sans IA : pas de butin choisi, l'issue reste appliquée */
  }
  const end = finishCombat(deps, s, lootIds)
  const turnN = camp.turnCount + 1
  for (const m of memories) camp.state.memories.push({ id: uid('mem-'), turn: turnN, text: m.texte, keywords: m.mots_cles, entities: m.entites, scope: 'campagne' })
  const combatLog = s.log.filter((l) => l.notable).map((l) => l.text)
  camp.state.combat = undefined
  camp.state.tension = 3
  const resolution = `LE COMBAT EST TERMINÉ. Issue : ${statusLabel(s.status)}. ${summary}\nMoments forts (déjà tirés, à respecter) :\n${combatLog.slice(-10).map((l) => `- ${l}`).join('\n')}\nChangements appliqués :\n${end.events.map((e) => `- ${e.text}`).join('\n')}\nRaconte l'après-combat en 2 à 4 paragraphes, en tenant compte de l'état final (blessures, morts, butin), puis appelle fin_de_tour.`
  const nar = await narrate(deps, resolution, { phase: 'Le narrateur raconte la fin du combat…' })
  camp.turnCount = turnN
  const turn: Turn = {
    n: turnN,
    action: 'Fin du combat',
    actionKind: 'combat',
    resultLabel: statusLabel(s.status).replace(/^./, (c) => c.toUpperCase()),
    narration: nar.text,
    suggestions: nar.end.suggestions.slice(0, 3).map((x) => ({ text: x.texte, skill: x.competence, difficulty: x.competence ? (x.difficulte ?? 'moyen') : null, kind: x.type })),
    events: end.events,
    zone: nar.end.zone || camp.state.zone,
    place: nar.end.lieu || camp.state.locationName,
    at: Date.now(),
    before,
    resolution,
  }
  camp.turns.push(turn)
  camp.updatedAt = camp.lastPlayedAt = Date.now()
  return turn
}
