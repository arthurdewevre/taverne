/**
 * Options légales des combattants non joueurs et choix scripté selon la
 * personnalité. L'IA (outil enemy_turn) choisit parmi ces mêmes options :
 * elle ne peut rien proposer d'illégal, l'app ne lui en donne pas l'occasion.
 */
import type { CombatState, Combatant } from './types'
import type { Cell } from './grid'
import { alive, dist, hostile, onEdge, reachable, standing } from './grid'
import { actAttack, actDash, actDodge, actFlee, attackMods, endTurn, get, hitChance, log, moveTo } from './engine'
import { averageExpr } from '../dice'

export interface NpcOption {
  kind: 'attaque' | 'approcher' | 'foncer' | 'fuir' | 'esquiver' | 'attendre'
  targetId?: string
  attackIndex?: number
  dest?: Cell | null
  chance?: number
  expected?: number
  label: string
}

function cellsOf(map: Map<string, unknown>): Cell[] {
  return [...map.keys()].map((k) => {
    const [x, y] = k.split(',').map(Number)
    return { x, y }
  })
}

export function npcOptions(s: CombatState, c: Combatant): NpcOption[] {
  const opts: NpcOption[] = []
  const fleeing = c.conditions.includes('en fuite')
  const reach = cellsOf(reachable(s, c, s.budget.movement))
  const targets = s.combatants.filter((t) => hostile(c, t) && alive(t) && (standing(t) || c.personality === 'bete_sauvage' || c.personality === 'fanatique'))
  if (!fleeing && s.budget.action) {
    for (const t of targets) {
      if (c.charmedBy === t.id) continue
      c.attacks.forEach((atk, i) => {
        // Meilleure case d'où attaquer : sans bouger si possible, sinon la plus proche.
        let best: { cell: Cell; chance: number; moved: number } | null = null
        for (const cell of reach) {
          const m = attackMods(s, c, t, atk, cell)
          if (m.outOfRange || m.noLOS) continue
          const ch = hitChance(s, c, t, atk, cell)
          const moved = dist(c, cell)
          const score = ch - moved * 0.01 + (c.personality === 'tacticien' && m.reasons.includes('flanquement') ? 0.1 : 0)
          if (!best || score > best.chance - best.moved * 0.01) best = { cell, chance: ch, moved }
        }
        if (best) {
          const expected = Math.round(best.chance * averageExpr(atk.damage))
          const moveTxt = best.moved ? ` (après déplacement en ${best.cell.x},${best.cell.y})` : ''
          opts.push({ kind: 'attaque', targetId: t.id, attackIndex: i, dest: best.moved ? best.cell : null, chance: best.chance, expected, label: `Attaquer ${t.name} avec ${atk.name}${moveTxt} — ${Math.round(best.chance * 100)} % de toucher, ~${expected} dégâts` })
        }
      })
    }
  }
  // Se rapprocher de la cible la plus proche
  const nearest = targets.filter((t) => standing(t)).sort((a, b) => dist(c, a) - dist(c, b))[0]
  if (nearest && !fleeing && dist(c, nearest) > 1) {
    const dest = reach.sort((a, b) => dist(a, nearest) - dist(b, nearest))[0]
    if (dest && (dest.x !== c.x || dest.y !== c.y)) opts.push({ kind: 'approcher', targetId: nearest.id, dest, label: `Se rapprocher de ${nearest.name}` })
    if (s.budget.action) opts.push({ kind: 'foncer', targetId: nearest.id, label: `Foncer vers ${nearest.name} (déplacement doublé)` })
  }
  // Fuir vers le bord
  const edge = reach.filter((p) => onEdge(s, p)).sort((a, b) => minEnemyDist(s, c, b) - minEnemyDist(s, c, a))[0]
  if (edge || onEdge(s, c)) opts.push({ kind: 'fuir', dest: edge ?? null, label: 'Fuir le combat' })
  else if (fleeing || c.personality === 'lache') {
    const away = reach.sort((a, b) => minEnemyDist(s, c, b) - minEnemyDist(s, c, a))[0]
    if (away) opts.push({ kind: 'fuir', dest: away, label: 'Reculer loin des ennemis' })
  }
  if (s.budget.action) opts.push({ kind: 'esquiver', label: 'Esquiver (se mettre en garde)' })
  opts.push({ kind: 'attendre', label: 'Ne rien faire' })
  return opts
}

function minEnemyDist(s: CombatState, c: Combatant, p: Cell): number {
  const es = s.combatants.filter((o) => hostile(o, c) && standing(o))
  return es.length ? Math.min(...es.map((e) => dist(e, p))) : 99
}

/** Choix scripté (sans IA) selon la personnalité ou l'ordre reçu. */
export function scriptedChoice(s: CombatState, c: Combatant, opts: NpcOption[]): number {
  const idx = (pred: (o: NpcOption) => boolean) => opts.findIndex(pred)
  const attacks = opts.map((o, i) => ({ o, i })).filter((x) => x.o.kind === 'attaque')
  const by = (f: (o: NpcOption) => number) => attacks.sort((a, b) => f(b.o) - f(a.o))[0]?.i ?? -1
  const lowHp = c.hp / c.maxHp
  const player = s.combatants.find((x) => x.isPlayer)!

  if (c.conditions.includes('en fuite')) return Math.max(0, idx((o) => o.kind === 'fuir'))
  if (c.side === 'allie' && c.order === 'reculer') return Math.max(0, idx((o) => o.kind === 'fuir') >= 0 ? idx((o) => o.kind === 'fuir') : idx((o) => o.kind === 'esquiver'))
  if (c.side === 'allie' && c.order === 'attaquer' && c.orderTarget) {
    const i = by((o) => (o.targetId === c.orderTarget ? 10 : 0) + (o.expected ?? 0))
    if (i >= 0 && opts[i].targetId === c.orderTarget) return i
  }
  if (c.side === 'allie' && c.order === 'defendre') {
    const i = by((o) => (dist(get(s, o.targetId!)!, player) <= 1 ? 10 : 0) - (o.dest ? 1 : 0) + (o.expected ?? 0))
    if (i >= 0) return i
  }
  let pick = -1
  switch (c.personality) {
    case 'bete_sauvage':
      pick = by((o) => -dist(c, get(s, o.targetId!)!) * 2 + (o.chance ?? 0))
      break
    case 'tacticien':
      pick = by((o) => (o.expected ?? 0) + (get(s, o.targetId!)!.hp <= (o.expected ?? 0) * 1.5 ? 5 : 0) + (o.dest ? 0 : 1))
      break
    case 'lache':
      if (lowHp < 0.5) return Math.max(0, idx((o) => o.kind === 'fuir') >= 0 ? idx((o) => o.kind === 'fuir') : idx((o) => o.kind === 'esquiver'))
      pick = by((o) => (o.expected ?? 0) + (o.dest ? -2 : 2))
      break
    case 'fanatique':
      pick = by((o) => (o.targetId === 'pj' ? 5 : 0) + (o.expected ?? 0))
      break
    default:
      pick = by((o) => -dist(c, get(s, o.targetId!)!) + (o.chance ?? 0) * 3)
  }
  if (pick >= 0) return pick
  const ap = idx((o) => o.kind === 'foncer')
  if (ap >= 0) return ap
  const mv = idx((o) => o.kind === 'approcher')
  if (mv >= 0) return mv
  return Math.max(0, idx((o) => o.kind === 'esquiver'))
}

/** Exécute l'option choisie puis termine le tour du combattant. */
export function executeOption(s: CombatState, c: Combatant, o: NpcOption): void {
  switch (o.kind) {
    case 'attaque':
      if (o.dest) moveTo(s, c, o.dest)
      if (standing(c) && s.status === 'en_cours') actAttack(s, c, o.targetId!, o.attackIndex ?? 0)
      break
    case 'approcher':
      if (o.dest) moveTo(s, c, o.dest)
      break
    case 'foncer': {
      actDash(s, c)
      const t = get(s, o.targetId!)
      if (t) {
        const reach = cellsOf(reachable(s, c, s.budget.movement)).sort((a, b) => dist(a, t) - dist(b, t))[0]
        if (reach) moveTo(s, c, reach)
      }
      break
    }
    case 'fuir':
      if (o.dest) moveTo(s, c, o.dest)
      if (standing(c) && onEdge(s, c)) actFlee(s, c)
      break
    case 'esquiver':
      actDodge(s, c)
      break
    default:
      log(s, `${c.name} attend`, 'info')
  }
}

/** Tour complet d'un combattant non joueur, choix scripté. */
export function runScriptedTurn(s: CombatState): void {
  const c = s.combatants.find((x) => x.id === s.order[s.active])!
  if (alive(c) && !c.unconscious && !c.isPlayer) {
    if (c.conditions.includes('à terre')) {
      c.conditions = c.conditions.filter((x) => x !== 'à terre')
      s.budget.movement = Math.floor(s.budget.movement / 2)
      log(s, `${c.name} se relève`, 'mouvement')
    }
    const opts = npcOptions(s, c)
    executeOption(s, c, opts[scriptedChoice(s, c, opts)])
  }
  if (s.status === 'en_cours') endTurn(s)
}

/** Combat rapide : tout est résolu automatiquement, joueur compris (comportement « soldat »). */
export function autoResolve(s: CombatState, maxRounds = 25): void {
  let guard = 0
  while (s.status === 'en_cours' && s.round <= maxRounds && guard++ < 2000) {
    const c = s.combatants.find((x) => x.id === s.order[s.active])!
    if (c.isPlayer) {
      if (alive(c) && !c.unconscious) {
        const opts = npcOptions(s, c)
        executeOption(s, c, opts[scriptedChoice(s, c, opts)])
      }
      if (s.status === 'en_cours') endTurn(s)
    } else runScriptedTurn(s)
  }
  if (s.status === 'en_cours') {
    // Personne n'a pris le dessus : les ennemis restants rompent le combat.
    for (const e of s.combatants.filter((x) => x.side === 'ennemi' && alive(x))) e.fled = true
    s.status = 'victoire'
    log(s, 'Les ennemis restants rompent le combat.', 'moral', true)
  }
}
