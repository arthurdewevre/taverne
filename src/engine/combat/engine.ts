/**
 * Moteur de combat (D&D 5e simplifié). Entièrement déterministe à RNG près :
 * l'IA ne fait que choisir parmi les options légales calculées ici.
 */
import type { Attack, Character, Spell } from '../types'
import type { CombatSetup } from '../schemas'
import type { CombatLogEntry, CombatState, Combatant, Personality, Tile } from './types'
import { averageExpr, d20, rollD20, rollExpr, uid, isValidDiceExpr } from '../dice'
import { abilityMod, equippedWeapons, skillModifier, weaponAbility, weaponSkill } from '../rules'
import { currentAC } from '../state'
import { initials } from '../content'
import { alive, areaCells, coverBonus, coverLabel, dist, hasLOS, hostile, onEdge, pathCost, pathTo, setTile, standing, tileAt } from './grid'
import type { Cell } from './grid'

export const DEFAULT_W = 20
export const DEFAULT_H = 14

export function proficiency(level: number): number {
  return 2 + Math.floor(Math.max(0, level - 1) / 4)
}

// ---------------------------------------------------------------------------
// Mise en place
// ---------------------------------------------------------------------------

const TERRAIN_TILE: Record<string, Tile> = { mur: '#', eau: '~', decombres: ':', obstacle: 'o', escalier: '=', trou: 'O', couvert: 'c', hauteur: 'h', piege: '*', difficile: ',' }

/** Attaques du joueur, toujours issues de l'équipement réel (J1 : arme du récit = arme du calcul). */
export function playerAttacks(c: Character): Attack[] {
  return equippedWeapons(c).map((w) => {
    const ab = weaponAbility(w, c.abilities)
    const skill = weaponSkill(w)
    const { mod } = skillModifier(c, skill, ab)
    const dmgMod = abilityMod(c.abilities[ab])
    const dmg = w.damage && isValidDiceExpr(w.damage) ? w.damage : '1d2'
    return { name: w.name, bonus: mod + proficiency(c.level), damage: dmgMod ? `${dmg}${dmgMod > 0 ? '+' : ''}${dmgMod}` : dmg, range: w.range ?? 1, longRange: w.longRange, damageType: w.damageType }
  })
}

export function playerCombatant(c: Character, x: number, y: number): Combatant {
  return {
    id: 'pj',
    name: c.name,
    side: 'joueur',
    refId: c.id,
    isPlayer: true,
    level: c.level,
    hp: c.hp,
    maxHp: c.maxHp,
    ac: currentAC(c),
    speed: 6,
    dexMod: abilityMod(c.abilities.DEX),
    attacks: playerAttacks(c),
    x,
    y,
    conditions: c.conditions.filter((x) => ['empoisonné', 'ralenti', 'béni'].includes(x)),
    personality: 'soldat',
    morale: 0,
    initiative: 0,
    initials: c.portrait && c.portrait.length <= 3 ? c.portrait : initials(c.name),
    deathSaves: { success: 0, failure: 0 },
  }
}

function clampInt(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, Math.round(Number.isFinite(v) ? v : lo)))
}

/** Construit l'état de combat à partir de la proposition de l'IA, en la rendant légale. */
export function setupCombat(setup: CombatSetup, ch: Character, party: Combatant[], turn: number): CombatState {
  const width = clampInt(setup.width || DEFAULT_W, 10, 30)
  const height = clampInt(setup.height || DEFAULT_H, 8, 24)
  const s: CombatState = {
    id: uid('combat-'),
    description: setup.description,
    width,
    height,
    light: setup.light,
    tiles: '.'.repeat(width * height),
    combatants: [],
    order: [],
    active: 0,
    round: 1,
    budget: { movement: 6, action: true, bonus: true, disengaged: false },
    reactionsUsed: [],
    log: [],
    status: 'en_cours',
    startedAtTurn: turn,
  }
  for (const t of setup.terrain) {
    const tile = TERRAIN_TILE[t.kind] ?? '.'
    for (let y = clampInt(t.y, 0, height - 1); y < Math.min(height, t.y + Math.max(1, t.h)); y++)
      for (let x = clampInt(t.x, 0, width - 1); x < Math.min(width, t.x + Math.max(1, t.w)); x++) setTile(s, x, y, tile)
  }
  const free = (x: number, y: number) => tileAt(s, x, y) !== '#' && tileAt(s, x, y) !== 'o' && tileAt(s, x, y) !== 'O' && !s.combatants.some((c) => c.x === x && c.y === y)
  const place = (c: Combatant, x: number, y: number) => {
    x = clampInt(x, 0, width - 1)
    y = clampInt(y, 0, height - 1)
    // Spirale jusqu'à une case libre
    for (let r = 0; r < Math.max(width, height); r++)
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          const nx = x + dx
          const ny = y + dy
          if (nx >= 0 && ny >= 0 && nx < width && ny < height && free(nx, ny)) {
            c.x = nx
            c.y = ny
            s.combatants.push(c)
            return
          }
        }
  }
  place(playerCombatant(ch, 0, 0), setup.player_x, setup.player_y)
  party.forEach((p, i) => place(p, setup.player_x + (i % 2 ? 1 : -1), setup.player_y + 1 + Math.floor(i / 2)))
  setup.combatants.forEach((cs, i) => {
    const attacks: Attack[] = cs.attacks
      .filter((a) => isValidDiceExpr(a.damage))
      .map((a) => ({ name: a.name, bonus: clampInt(a.bonus, -2, 15), damage: a.damage, range: clampInt(a.range, 1, 60), longRange: a.long_range ? clampInt(a.long_range, 1, 120) : undefined }))
    const lvl = clampInt(cs.level, 1, 20)
    const c: Combatant = {
      id: `${cs.side === 'allie' ? 'a' : 'e'}${i}-${uid()}`,
      name: cs.name,
      side: cs.side === 'allie' ? 'allie' : 'ennemi',
      refId: cs.ref_id ?? undefined,
      level: lvl,
      // PV jamais ridicules : au moins 4 PV par niveau (J : pas de mort en un coup gratuite)
      hp: clampInt(cs.hp, 4 * lvl, 400),
      maxHp: clampInt(cs.hp, 4 * lvl, 400),
      ac: clampInt(cs.ac, 8, 22),
      speed: clampInt(cs.speed || 6, 2, 12),
      dexMod: clampInt(cs.dex, -3, 6),
      attacks: attacks.length ? attacks : [{ name: 'Coup', bonus: 2 + Math.floor(lvl / 2), damage: '1d6', range: 1 }],
      x: 0,
      y: 0,
      conditions: [],
      personality: cs.personality as Personality,
      morale: Math.max(0, Math.min(0.9, cs.morale || 0)),
      initiative: 0,
      initials: initials(cs.name),
    }
    c.hp = c.maxHp
    place(c, cs.x, cs.y)
  })
  balanceEncounter(s)
  // Le chef : l'ennemi de plus haut niveau (sa chute peut briser le moral)
  const enemies = s.combatants.filter((c) => c.side === 'ennemi')
  s.leaderId = enemies.sort((a, b) => b.level - a.level || b.maxHp - a.maxHp)[0]?.id
  rollInitiative(s)
  log(s, `Combat : ${setup.description}`, 'info')
  log(s, `Initiative : ${s.order.map((id) => `${get(s, id)!.name} (${get(s, id)!.initiative})`).join(', ')}`, 'info')
  startTurn(s)
  return s
}

// ---------------------------------------------------------------------------
// Équilibrage des rencontres
// ---------------------------------------------------------------------------

/** Probabilité de toucher (20 naturel toujours, 1 naturel jamais). */
function hitProb(bonus: number, ac: number): number {
  return Math.max(0.05, Math.min(0.95, (21 - (ac - bonus)) / 20))
}

/** Dégâts moyens par round du meilleur coup d'un combattant contre une CA. */
export function damagePerRound(c: Combatant, ac: number): number {
  return Math.max(0, ...c.attacks.map((a) => hitProb(a.bonus, ac) * Math.max(1, averageExpr(a.damage))))
}

/**
 * Dégâts que le camp du joueur devrait encaisser avant d'abattre tous les
 * ennemis (estimation : le joueur et ses alliés éliminent d'abord les ennemis
 * les plus dangereux par PV, tous les ennemis vivants frappent à chaque round).
 */
export function expectedDamageTaken(s: CombatState): { taken: number; pool: number } {
  const party = s.combatants.filter((c) => c.side !== 'ennemi' && alive(c))
  const foes = s.combatants.filter((c) => c.side === 'ennemi' && alive(c))
  if (!foes.length || !party.length) return { taken: 0, pool: 1 }
  const avgAc = foes.reduce((a, c) => a + c.ac, 0) / foes.length
  const partyAc = party.reduce((a, c) => a + c.ac, 0) / party.length
  const out = Math.max(0.5, party.reduce((a, c) => a + damagePerRound(c, avgAc), 0))
  const threats = foes.map((c) => ({ hp: c.hp, dpr: damagePerRound(c, partyAc) })).sort((a, b) => b.dpr / b.hp - a.dpr / a.hp)
  let incoming = threats.reduce((a, t) => a + t.dpr, 0)
  let taken = 0
  for (const t of threats) {
    taken += incoming * (t.hp / out)
    incoming -= t.dpr
  }
  return { taken, pool: party.reduce((a, c) => a + c.hp, 0) }
}

/** Diminue d'un cran une expression de dégâts (bonus, puis taille du dé, puis nombre de dés). */
export function weakenDamage(expr: string): string {
  const m = /^(\d*)d(\d+)(?:\s*\+\s*(\d+))?$/.exec(expr.replace(/\s+/g, ''))
  if (!m) return expr
  const n = m[1] ? parseInt(m[1], 10) : 1
  const sides = parseInt(m[2], 10)
  const bonus = m[3] ? parseInt(m[3], 10) : 0
  const fmt = (n2: number, s2: number, b2: number) => `${n2}d${s2}${b2 > 0 ? `+${b2}` : ''}`
  if (bonus > 0) return fmt(n, sides, bonus - 1)
  const smaller: Record<number, number> = { 12: 10, 10: 8, 8: 6, 6: 4 }
  if (smaller[sides]) return fmt(n, smaller[sides], 0)
  if (n > 1) return fmt(n - 1, sides, 0)
  return expr
}

/**
 * Rend la rencontre jouable : un combat « normal » doit coûter au plus ~30 % des
 * PV du camp du joueur (calibré par simulation : 80 à 95 % de victoires). L'arbitre choisit les adversaires dans la bible ; l'app
 * ajuste leurs chiffres (bonus, CA, PV, dégâts) et, en dernier recours, renvoie
 * les moins utiles quand ils sont trop nombreux.
 */
export function balanceEncounter(s: CombatState, target = 0.3): void {
  const player = s.combatants.find((c) => c.isPlayer)
  if (!player) return
  const L = Math.max(1, player.level)
  const foes = () => s.combatants.filter((c) => c.side === 'ennemi')
  // Plafonds liés au niveau du personnage
  for (const e of foes()) {
    e.ac = Math.min(e.ac, 12 + Math.ceil(L / 2))
    for (const a of e.attacks) a.bonus = Math.min(a.bonus, 3 + Math.ceil(L / 2))
  }
  for (let guard = 0; guard < 60; guard++) {
    const { taken, pool } = expectedDamageTaken(s)
    if (taken <= target * pool) return
    const list = foes()
    const partyAc = player.ac
    const worst = [...list].sort((a, b) => damagePerRound(b, partyAc) * b.hp - damagePerRound(a, partyAc) * a.hp)[0]
    if (!worst) return
    // Écrasant (plus de 1,5 fois les PV du groupe) : le moins menaçant (jamais le dernier) quitte la scène
    if (taken > 1.5 * pool && list.length > 1) {
      const weakest = [...list].sort((a, b) => damagePerRound(a, partyAc) * a.hp - damagePerRound(b, partyAc) * b.hp)[0]
      s.combatants = s.combatants.filter((c) => c !== weakest)
      s.order = s.order.filter((id) => id !== weakest.id)
      s.active = Math.min(s.active, Math.max(0, s.order.length - 1))
      continue
    }
    const best = [...worst.attacks].sort((a, b) => averageExpr(b.damage) - averageExpr(a.damage))[0]
    const minHp = 3 * worst.level
    if (worst.hp > minHp && guard % 2 === 0) {
      worst.hp = worst.maxHp = Math.max(minHp, Math.round(worst.hp * 0.85))
    } else if (best && best.bonus > 1 + Math.floor(L / 3)) {
      best.bonus -= 1
    } else if (best && weakenDamage(best.damage) !== best.damage) {
      best.damage = weakenDamage(best.damage)
    } else if (worst.hp > 3) {
      worst.hp = worst.maxHp = Math.max(3, Math.round(worst.hp * 0.85))
    } else return
  }
}

export function rollInitiative(s: CombatState): void {
  for (const c of s.combatants) c.initiative = d20() + c.dexMod
  s.order = [...s.combatants].sort((a, b) => b.initiative - a.initiative || b.dexMod - a.dexMod).map((c) => c.id)
  s.active = 0
}

export function get(s: CombatState, id: string): Combatant | undefined {
  return s.combatants.find((c) => c.id === id)
}

export function activeCombatant(s: CombatState): Combatant {
  return get(s, s.order[s.active])!
}

export function log(s: CombatState, text: string, kind: CombatLogEntry['kind'], notable = false): void {
  s.log.push({ round: s.round, text, kind, notable })
}

// ---------------------------------------------------------------------------
// Déroulement des tours
// ---------------------------------------------------------------------------

/** Début de tour : remise à zéro du budget, jets de mort, fin des effets courts. */
export function startTurn(s: CombatState): void {
  const c = activeCombatant(s)
  c.conditions = c.conditions.filter((x) => x !== 'esquive' && x !== 'protégé' && x !== 'aidé' && x !== 'aveuglé')
  s.budget = { movement: c.speed, action: true, bonus: true, disengaged: false }
  s.reactionsUsed = s.reactionsUsed.filter((id) => id !== c.id)
  if (c.unconscious && c.isPlayer && !c.stable) deathSave(s, c)
}

function deathSave(s: CombatState, c: Combatant): void {
  const ds = (c.deathSaves = c.deathSaves ?? { success: 0, failure: 0 })
  const r = d20()
  if (r === 20) {
    c.hp = 1
    c.unconscious = false
    c.conditions = c.conditions.filter((x) => x !== 'inconscient')
    c.conditions.push('à terre')
    log(s, `${c.name} : jet contre la mort 20 naturel, reprend conscience avec 1 PV !`, 'info', true)
    return
  }
  if (r >= 10) ds.success++
  else ds.failure += r === 1 ? 2 : 1
  log(s, `${c.name} : jet contre la mort ${r} (${ds.success} réussite(s), ${ds.failure} échec(s))`, 'info')
  if (ds.success >= 3) {
    c.stable = true
    log(s, `${c.name} est stabilisé, inconscient.`, 'info', true)
  } else if (ds.failure >= 3) {
    c.dead = true
    log(s, `${c.name} est mort.`, 'mort', true)
  }
  checkEnd(s)
}

export function endTurn(s: CombatState): void {
  if (s.status !== 'en_cours') return
  const n = s.order.length
  for (let i = 0; i < n; i++) {
    s.active = (s.active + 1) % n
    if (s.active === 0) {
      s.round++
      s.reactionsUsed = []
    }
    const c = activeCombatant(s)
    if (alive(c) && (!c.unconscious || (c.isPlayer && !c.stable))) break
  }
  startTurn(s)
  // Un joueur inconscient n'a rien d'autre à faire que son jet de mort
  const c = activeCombatant(s)
  if (c.isPlayer && c.unconscious && s.status === 'en_cours') endTurn(s)
}

export function checkEnd(s: CombatState): void {
  if (s.status !== 'en_cours') return
  const player = s.combatants.find((c) => c.isPlayer)!
  const enemies = s.combatants.filter((c) => c.side === 'ennemi')
  if (player.dead) {
    s.status = 'defaite'
  } else if (enemies.every((e) => !alive(e) || e.unconscious)) {
    s.status = enemies.some((e) => e.surrendered) && enemies.every((e) => e.surrendered || e.dead || e.fled) && enemies.some((e) => e.surrendered) ? 'reddition' : 'victoire'
  } else if (player.unconscious && !s.combatants.some((c) => c.side === 'allie' && standing(c))) {
    s.status = 'defaite'
  } else if (player.fled) {
    s.status = 'fuite'
  }
  if (s.status !== 'en_cours') log(s, `Fin du combat : ${statusLabel(s.status)}`, 'info', true)
}

export function statusLabel(st: CombatState['status']): string {
  return { en_cours: 'en cours', victoire: 'victoire', fuite: 'fuite', reddition: 'reddition des ennemis', defaite: 'défaite' }[st]
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export interface ActionResult {
  ok: boolean
  error?: string
}

const fail = (error: string): ActionResult => ({ ok: false, error })

/** Ennemis debout adjacents à une case. */
function adjacentHostiles(s: CombatState, c: Combatant, at: Cell): Combatant[] {
  return s.combatants.filter((o) => o.id !== c.id && standing(o) && hostile(o, c) && dist(o, at) <= 1)
}

/** Déplacement case par case, avec attaques d'opportunité et pièges. */
export function moveTo(s: CombatState, c: Combatant, dest: Cell): ActionResult {
  if (c.unconscious) return fail('Inconscient')
  const path = pathTo(s, c, s.budget.movement, dest)
  if (!path || path.length < 2) return fail('Case hors de portée de déplacement')
  const cost = pathCost(s, c, path)
  if (cost > s.budget.movement) return fail('Pas assez de déplacement')
  s.budget.movement -= cost
  for (let i = 1; i < path.length; i++) {
    const from = path[i - 1]
    const to = path[i]
    // Attaque d'opportunité : on quitte la zone de mêlée d'un ennemi sans s'être désengagé
    if (!s.budget.disengaged) {
      for (const e of adjacentHostiles(s, c, from)) {
        if (dist(e, to) > 1 && !s.reactionsUsed.includes(e.id) && e.attacks.some((a) => a.range <= 1) && !e.charmedBy) {
          s.reactionsUsed.push(e.id)
          log(s, `${e.name} profite de l'ouverture (attaque d'opportunité)`, 'attaque')
          resolveAttack(s, e, c, e.attacks.find((a) => a.range <= 1)!, { reaction: true })
          if (!standing(c)) return { ok: true }
        }
      }
    }
    c.x = to.x
    c.y = to.y
    if (tileAt(s, to.x, to.y) === '*') {
      setTile(s, to.x, to.y, '.')
      const save = d20() + c.dexMod
      const dmg = rollExpr('2d6').total
      const taken = save >= 13 ? Math.floor(dmg / 2) : dmg
      log(s, `${c.name} déclenche un piège ! Sauvegarde DEX ${save} contre DD 13 : ${taken} dégâts`, 'degats', true)
      damage(s, c, taken, 'piège')
      if (!standing(c)) return { ok: true }
    }
  }
  log(s, `${c.name} se déplace (${cost} case${cost > 1 ? 's' : ''})`, 'mouvement')
  return { ok: true }
}

export interface AttackMods {
  adv: 'avantage' | 'desavantage' | null
  reasons: string[]
  cover: number
  outOfRange?: boolean
  noLOS?: boolean
}

/** Avantage / désavantage / couvert pour une attaque (calculés par l'app). */
export function attackMods(s: CombatState, a: Combatant, t: Combatant, atk: Attack, from: Cell = a): AttackMods {
  const d = dist(from, t)
  const ranged = atk.range > 1
  const res: AttackMods = { adv: null, reasons: [], cover: 0 }
  if (!ranged && d > 1) res.outOfRange = true
  if (ranged && d > (atk.longRange ?? atk.range)) res.outOfRange = true
  if (!hasLOS(s, from, t)) res.noLOS = true
  let adv = 0
  let dis = 0
  if (ranged && d > atk.range) {
    dis++
    res.reasons.push('longue portée')
  }
  if (ranged && s.combatants.some((o) => standing(o) && hostile(o, a) && dist(o, from) <= 1)) {
    dis++
    res.reasons.push('ennemi au contact')
  }
  if (t.conditions.includes('à terre')) {
    if (!ranged && d <= 1) {
      adv++
      res.reasons.push('cible à terre')
    } else {
      dis++
      res.reasons.push('cible à terre (distance)')
    }
  }
  if (t.unconscious) {
    adv++
    res.reasons.push('cible sans défense')
  }
  if (t.conditions.includes('esquive')) {
    dis++
    res.reasons.push('la cible esquive')
  }
  if (a.conditions.includes('caché')) {
    adv++
    res.reasons.push('attaquant caché')
  }
  if (a.conditions.includes('aidé')) {
    adv++
    res.reasons.push('aidé')
  }
  const hindered = ['empoisonné', 'à terre', 'aveuglé'].find((x) => a.conditions.includes(x))
  if (hindered) {
    dis++
    res.reasons.push(hindered === 'à terre' ? 'attaquant à terre' : hindered)
  }
  if (t.conditions.includes('aveuglé')) {
    adv++
    res.reasons.push('cible aveuglée')
  }
  if (ranged && tileAt(s, from.x, from.y) === 'h' && tileAt(s, t.x, t.y) !== 'h') {
    adv++
    res.reasons.push('hauteur')
  }
  // Flanquement : un allié de l'attaquant au contact de la cible, du côté opposé
  if (!ranged && d <= 1) {
    const flank = s.combatants.some((o) => o.id !== a.id && standing(o) && !hostile(o, a) && dist(o, t) <= 1 && Math.sign(o.x - t.x) === -Math.sign(from.x - t.x) && Math.sign(o.y - t.y) === -Math.sign(from.y - t.y))
    if (flank) {
      adv++
      res.reasons.push('flanquement')
    }
  }
  if (s.light === 'nuit' && d > 6) {
    dis++
    res.reasons.push('obscurité')
  }
  res.adv = adv && !dis ? 'avantage' : dis && !adv ? 'desavantage' : null
  res.cover = ranged || d > 1 ? coverBonus(s, from, t) : 0
  return res
}

/** Probabilité de toucher (affichée au joueur). */
export function hitChance(s: CombatState, a: Combatant, t: Combatant, atk: Attack, from: Cell = a): number {
  const m = attackMods(s, a, t, atk, from)
  if (m.outOfRange || m.noLOS) return 0
  const target = t.ac + m.cover
  let p = 0
  for (let n = 2; n <= 19; n++) if (n + atk.bonus >= target) p++
  p = (p + 1) / 20 // le 20 touche toujours, le 1 rate toujours
  if (m.adv === 'avantage') return 1 - (1 - p) * (1 - p)
  if (m.adv === 'desavantage') return p * p
  return p
}

export function resolveAttack(s: CombatState, a: Combatant, t: Combatant, atk: Attack, opts: { reaction?: boolean } = {}): ActionResult {
  const m = attackMods(s, a, t, atk)
  if (m.outOfRange) return fail('Cible hors de portée')
  if (m.noLOS) return fail('Pas de ligne de vue')
  const { rolls, natural } = rollD20(m.adv)
  const bless = a.conditions.includes('béni') ? rollExpr('1d4').total : 0
  const total = natural + atk.bonus + bless
  const ac = t.ac + m.cover
  const crit = natural === 20
  const hit = crit || (natural !== 1 && total >= ac)
  a.conditions = a.conditions.filter((x) => x !== 'caché' && x !== 'aidé')
  const advTxt = m.adv ? ` (${m.adv === 'avantage' ? 'avantage' : 'désavantage'} : ${m.reasons.join(', ')} ; dés ${rolls.join(' et ')})` : ''
  const covTxt = m.cover ? `, ${coverLabel(m.cover)}` : ''
  if (!hit) {
    log(s, `${a.name} attaque ${t.name} avec ${atk.name} : ${natural === 1 ? '1 naturel' : total} contre CA ${ac}${covTxt}, raté${advTxt}`, 'attaque', natural === 1)
    return { ok: true }
  }
  const dmg = rollExpr(atk.damage, crit).total
  log(s, `${a.name} attaque ${t.name} avec ${atk.name} : ${crit ? '20 naturel, CRITIQUE' : total} contre CA ${ac}${covTxt}, touché pour ${dmg} dégâts${advTxt}${opts.reaction ? ' (réaction)' : ''}`, 'attaque', crit)
  damage(s, t, dmg, atk.name, a)
  return { ok: true }
}

/** Inflige des dégâts ; mort des PNJ/monstres à 0 PV, inconscience du joueur (jets de mort). */
export function damage(s: CombatState, t: Combatant, amount: number, source: string, by?: Combatant): void {
  if (amount <= 0 || !alive(t)) return
  if (t.unconscious) {
    if (t.isPlayer) {
      const ds = (t.deathSaves = t.deathSaves ?? { success: 0, failure: 0 })
      ds.failure += 1
      t.stable = false
      log(s, `${t.name} est frappé alors qu'il est à terre : un échec contre la mort (${ds.failure}/3)`, 'degats', true)
      if (ds.failure >= 3) {
        t.dead = true
        log(s, `${t.name} est mort.`, 'mort', true)
      }
    } else if (t.side === 'allie') {
      t.dead = true
      log(s, `${t.name} succombe.`, 'mort', true)
    }
    checkEnd(s)
    return
  }
  t.hp = Math.max(0, t.hp - amount)
  if (t.hp === 0) {
    if (t.isPlayer || t.side === 'allie') {
      // Le joueur (et ses compagnons) tombent inconscients ; règle de l'histoire pour les compagnons.
      t.unconscious = true
      t.conditions = [...t.conditions.filter((x) => x !== 'caché'), 'inconscient', 'à terre']
      t.deathSaves = { success: 0, failure: 0 }
      log(s, `${t.name} tombe, inconscient${t.isPlayer ? ' : jets contre la mort à chaque tour' : ''}.`, 'mort', true)
    } else {
      t.dead = true
      log(s, `${t.name} est tué${by ? ` par ${by.name}` : ''} (${source}).`, 'mort', true)
      if (t.id === s.leaderId) leaderFalls(s)
    }
  } else if (t.side === 'ennemi') {
    moraleCheck(s, t)
  }
  checkEnd(s)
}

function moraleCheck(s: CombatState, t: Combatant): void {
  if (!alive(t) || t.personality === 'fanatique' || t.morale <= 0) return
  if (t.hp / t.maxHp > t.morale) return
  const save = d20() + Math.floor(t.level / 2)
  if (save >= 12 && t.personality !== 'lache') return
  if (t.personality === 'lache' || t.personality === 'bete_sauvage') {
    t.conditions.push('en fuite')
    log(s, `${t.name} perd courage et cherche à fuir !`, 'moral', true)
  } else {
    t.surrendered = true
    log(s, `${t.name} jette son arme et se rend.`, 'moral', true)
  }
}

function leaderFalls(s: CombatState): void {
  log(s, 'Le chef est tombé : les autres vacillent.', 'moral', true)
  for (const e of s.combatants.filter((c) => c.side === 'ennemi' && alive(c))) {
    if (e.personality === 'fanatique') continue
    const save = d20() + Math.floor(e.level / 2)
    if (save < 12) {
      if (e.personality === 'lache' || e.personality === 'bete_sauvage') {
        e.conditions.push('en fuite')
        log(s, `${e.name} tourne les talons !`, 'moral', true)
      } else {
        e.surrendered = true
        log(s, `${e.name} se rend.`, 'moral', true)
      }
    }
  }
}

// --- Actions standards (panneau d'actions)

/** Attaque. `ch` (fiche du joueur) sert à décompter les munitions des armes à distance. */
export function actAttack(s: CombatState, a: Combatant, targetId: string, attackIndex = 0, ch?: Character): ActionResult {
  if (!s.budget.action) return fail('Action déjà utilisée')
  const t = get(s, targetId)
  if (!t || !alive(t)) return fail('Cible invalide')
  if (!hostile(a, t)) return fail('On n’attaque pas un allié')
  if (a.charmedBy === t.id) return fail(`${a.name} est charmé par ${t.name}`)
  const atk = a.attacks[attackIndex] ?? a.attacks[0]
  if (ch && atk.range > 1 && /arc|arbal/i.test(atk.name) && ch.resources.ammo <= 0) return fail('Plus de munitions')
  const r = resolveAttack(s, a, t, atk)
  if (r.ok) {
    s.budget.action = false
    if (ch && atk.range > 1 && /arc|arbal/i.test(atk.name)) ch.resources.ammo -= 1
  }
  return r
}

/** Attaque de la main secondaire (action bonus) si deux armes de mêlée sont équipées. */
export function actOffhand(s: CombatState, a: Combatant, targetId: string): ActionResult {
  if (!s.budget.bonus) return fail('Action bonus déjà utilisée')
  const melee = a.attacks.filter((x) => x.range <= 1)
  if (melee.length < 2) return fail('Il faut deux armes de mêlée')
  const t = get(s, targetId)
  if (!t || !alive(t)) return fail('Cible invalide')
  const atk = { ...melee[1], damage: melee[1].damage.replace(/[+-]\d+$/, '') } // pas de bonus de carac. aux dégâts
  const r = resolveAttack(s, a, t, atk)
  if (r.ok) s.budget.bonus = false
  return r
}

export function actDash(s: CombatState, a: Combatant): ActionResult {
  if (!s.budget.action) return fail('Action déjà utilisée')
  s.budget.action = false
  s.budget.movement += a.speed
  log(s, `${a.name} fonce`, 'mouvement')
  return { ok: true }
}

export function actDisengage(s: CombatState, a: Combatant): ActionResult {
  if (!s.budget.action) return fail('Action déjà utilisée')
  s.budget.action = false
  s.budget.disengaged = true
  log(s, `${a.name} se désengage`, 'mouvement')
  return { ok: true }
}

export function actDodge(s: CombatState, a: Combatant): ActionResult {
  if (!s.budget.action) return fail('Action déjà utilisée')
  s.budget.action = false
  a.conditions.push('esquive')
  log(s, `${a.name} se met en garde (esquive)`, 'info')
  return { ok: true }
}

export function actHide(s: CombatState, a: Combatant, stealthMod: number): ActionResult {
  if (!s.budget.action) return fail('Action déjà utilisée')
  const watchers = s.combatants.filter((o) => standing(o) && hostile(o, a))
  const covered = s.light !== 'jour' || watchers.every((w) => !hasLOS(s, w, a) || coverBonus(s, w, a) >= 2)
  s.budget.action = false
  if (!covered) {
    log(s, `${a.name} tente de se cacher, mais rien ne le dissimule`, 'info')
    return { ok: true }
  }
  const roll = d20() + stealthMod
  const best = Math.max(10, ...watchers.map((w) => 10 + Math.floor(w.level / 2)))
  if (roll >= best) {
    a.conditions.push('caché')
    log(s, `${a.name} se cache (Discrétion ${roll} contre ${best})`, 'info')
  } else log(s, `${a.name} tente de se cacher (Discrétion ${roll} contre ${best}), repéré`, 'info')
  return { ok: true }
}

export function actHelp(s: CombatState, a: Combatant, allyId: string): ActionResult {
  if (!s.budget.action) return fail('Action déjà utilisée')
  const t = get(s, allyId)
  if (!t || hostile(a, t) || dist(a, t) > 1) return fail('Il faut un allié au contact')
  s.budget.action = false
  t.conditions.push('aidé')
  log(s, `${a.name} aide ${t.name} (avantage à sa prochaine attaque)`, 'info')
  return { ok: true }
}

export function actStand(s: CombatState, a: Combatant): ActionResult {
  if (!a.conditions.includes('à terre') || a.unconscious) return fail('Pas à terre')
  const cost = Math.ceil(a.speed / 2)
  if (s.budget.movement < cost) return fail('Pas assez de déplacement pour se relever')
  s.budget.movement -= cost
  a.conditions = a.conditions.filter((x) => x !== 'à terre')
  log(s, `${a.name} se relève`, 'mouvement')
  return { ok: true }
}

/** Fuite : depuis un bord du plateau, le combattant quitte le combat. */
export function actFlee(s: CombatState, a: Combatant): ActionResult {
  if (!onEdge(s, a)) return fail('Il faut être au bord du plateau pour fuir')
  if (!s.budget.action && s.budget.movement < 1) return fail('Plus de mouvement')
  a.fled = true
  log(s, `${a.name} s'enfuit du combat`, 'mouvement', true)
  checkEnd(s)
  return { ok: true }
}

/** Utiliser un objet (potion…) : action bonus pour une potion (règle maison), action sinon. */
export function actItem(s: CombatState, a: Combatant, ch: Character, itemId: string): ActionResult {
  const it = ch.inventory.find((i) => i.id === itemId)
  if (!it) return fail('Objet absent')
  if (it.category !== 'consommable') return fail('Objet non utilisable en combat')
  const isPotion = /potion|élixir|elixir|baume|onguent/i.test(it.name)
  if (isPotion ? !s.budget.bonus : !s.budget.action) return fail(isPotion ? 'Action bonus déjà utilisée' : 'Action déjà utilisée')
  if (isPotion) s.budget.bonus = false
  else s.budget.action = false
  it.quantity -= 1
  if (it.quantity <= 0) ch.inventory = ch.inventory.filter((i) => i !== it)
  const heal = isPotion ? rollExpr(it.damage && isValidDiceExpr(it.damage) ? it.damage : '2d4+2').total : 0
  if (heal) {
    a.hp = Math.min(a.maxHp, a.hp + heal)
    log(s, `${a.name} boit ${it.name} et récupère ${heal} PV`, 'info')
  } else log(s, `${a.name} utilise ${it.name}`, 'info')
  return { ok: true }
}

// --- Sorts

export function spellSaveDC(ch: Character, spell: Spell): number {
  const ab = spell.school === 'Restauration' || spell.school === 'Divination' ? 'SAG' : spell.school === 'Illusion' ? 'CHA' : 'INT'
  return 8 + proficiency(ch.level) + abilityMod(ch.abilities[ab])
}

export function spellAttackBonus(ch: Character, spell: Spell): number {
  return spellSaveDC(ch, spell) - 8
}

export function spellTargets(s: CombatState, caster: Combatant, spell: Spell, target: Cell): Combatant[] {
  if (spell.area) return areaCells(s, caster, target, spell.area.shape, spell.area.size).flatMap((p) => s.combatants.filter((c) => alive(c) && c.x === p.x && c.y === p.y))
  const t = s.combatants.find((c) => alive(c) && c.x === target.x && c.y === target.y)
  return t ? [t] : []
}

export function castSpell(s: CombatState, a: Combatant, ch: Character, spellId: string, target: Cell): ActionResult {
  const spell = ch.spells.find((x) => x.id === spellId)
  if (!spell) return fail('Sort inconnu')
  if (!s.budget.action) return fail('Action déjà utilisée')
  if (ch.mp < spell.cost) return fail('Pas assez de points de magie')
  const origin = spell.area?.shape === 'cercle' ? target : a
  if (spell.range > 0 && dist(a, target) > spell.range) return fail('Hors de portée')
  if (spell.range > 0 && !hasLOS(s, a, origin)) return fail('Pas de ligne de vue')
  const targets = spell.range === 0 ? [a] : spellTargets(s, a, spell, target)
  if (!targets.length && spell.effect !== 'utilitaire') return fail('Aucune cible dans la zone')
  ch.mp -= spell.cost
  s.budget.action = false
  const dc = spellSaveDC(ch, spell)
  log(s, `${a.name} lance ${spell.name}${spell.area ? ` (${spell.area.shape}, ${targets.length} cible${targets.length > 1 ? 's' : ''})` : ''}`, 'sort', spell.area !== undefined)
  for (const t of targets) {
    if (spell.effect === 'soin') {
      const heal = rollExpr(spell.dice).total + abilityMod(ch.abilities.SAG)
      if (t.unconscious && heal > 0) {
        t.unconscious = false
        t.stable = false
        t.conditions = t.conditions.filter((x) => x !== 'inconscient')
      }
      t.hp = Math.min(t.maxHp, t.hp + Math.max(1, heal))
      log(s, `${t.name} récupère ${Math.max(1, heal)} PV`, 'sort')
      continue
    }
    if (spell.effect === 'etat') {
      if (spell.save && hostile(a, t)) {
        const save = d20() + saveBonus(t, spell.save)
        if (save >= dc) {
          log(s, `${t.name} résiste (${save} contre DD ${dc})`, 'sort')
          continue
        }
      }
      if (spell.condition) t.conditions.push(spell.condition)
      if (spell.condition === 'charmé') t.charmedBy = a.id
      log(s, `${t.name} est ${spell.condition}`, 'sort')
      continue
    }
    if (spell.effect === 'degats') {
      if (!hostile(a, t) && !spell.area) continue
      if (spell.save) {
        const save = d20() + saveBonus(t, spell.save)
        let dmg = rollExpr(spell.dice).total
        if (save >= dc) dmg = spell.area ? Math.floor(dmg / 2) : 0
        log(s, `${t.name} : sauvegarde ${spell.save} ${save} contre DD ${dc}, ${dmg} dégâts`, 'sort')
        if (dmg > 0) {
          if (spell.condition && save < dc) t.conditions.push(spell.condition)
          damage(s, t, dmg, spell.name, a)
        }
      } else {
        const { natural } = rollD20(null)
        const total = natural + spellAttackBonus(ch, spell)
        const cov = coverBonus(s, a, t)
        if (natural === 20 || (natural !== 1 && total >= t.ac + cov)) {
          const dmg = rollExpr(spell.dice, natural === 20).total
          log(s, `${spell.name} touche ${t.name} (${natural === 20 ? 'critique' : total} contre CA ${t.ac + cov}) : ${dmg} dégâts`, 'sort', natural === 20)
          damage(s, t, dmg, spell.name, a)
        } else log(s, `${spell.name} manque ${t.name} (${natural === 1 ? '1 naturel' : total} contre CA ${t.ac + cov})`, 'sort')
      }
    }
  }
  return { ok: true }
}

export function saveBonus(t: Combatant, ab: string): number {
  return Math.floor(t.level / 2) + (ab === 'DEX' ? t.dexMod : 0)
}

/** Second souffle (action bonus, une fois par combat) pour les combattants. */
export function actSecondWind(s: CombatState, a: Combatant, ch: Character): ActionResult {
  if (!s.budget.bonus) return fail('Action bonus déjà utilisée')
  if (a.usedSecondWind) return fail('Déjà utilisé dans ce combat')
  if (!/épé|rôd|guerr/i.test(ch.className)) return fail('Réservé aux combattants')
  const heal = rollExpr('1d10').total + ch.level
  a.hp = Math.min(a.maxHp, a.hp + heal)
  a.usedSecondWind = true
  s.budget.bonus = false
  log(s, `${a.name} reprend son souffle : +${heal} PV`, 'info')
  return { ok: true }
}

/** Ordre au compagnon (« attaque celui-là », « protège-moi », « recule »). */
export function giveOrder(s: CombatState, allyId: string, order: Combatant['order'], targetId?: string): ActionResult {
  const t = get(s, allyId)
  if (!t || t.side !== 'allie') return fail('Pas un compagnon')
  t.order = order
  t.orderTarget = targetId
  log(s, `Ordre à ${t.name} : ${order}${targetId ? ` ${get(s, targetId)?.name}` : ''}`, 'info')
  return { ok: true }
}

/** Synchronise la fiche du personnage après le combat (PV, PM, états). */
export function syncCharacterFromCombat(s: CombatState, ch: Character): void {
  const p = s.combatants.find((c) => c.isPlayer)!
  ch.hp = p.dead ? 0 : p.unconscious ? (s.status === 'defaite' ? 0 : 1) : p.hp
  ch.conditions = ch.conditions.filter((x) => !['à terre', 'inconscient', 'protégé', 'caché', 'esquive', 'béni', 'aidé'].includes(x))
}
