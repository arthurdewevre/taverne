/** Géométrie du plateau : cases, déplacements, lignes de vue, couverts, zones. */
import type { CombatState, Combatant, Tile } from './types'

export type Cell = { x: number; y: number }

export function tileAt(s: CombatState, x: number, y: number): Tile {
  if (x < 0 || y < 0 || x >= s.width || y >= s.height) return '#'
  return s.tiles[y * s.width + x] as Tile
}

export function setTile(s: CombatState, x: number, y: number, t: Tile): void {
  if (x < 0 || y < 0 || x >= s.width || y >= s.height) return
  const i = y * s.width + x
  s.tiles = s.tiles.slice(0, i) + t + s.tiles.slice(i + 1)
}

/** Distance en cases (règle de grille : diagonale = 1). */
export function dist(a: Cell, b: Cell): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))
}

export function isPassable(t: Tile): boolean {
  return t !== '#' && t !== 'o' && t !== 'O'
}

export function moveCost(t: Tile): number {
  return t === '~' || t === ':' || t === 'c' || t === '=' || t === ',' ? 2 : 1
}

export function blocksSight(t: Tile): boolean {
  return t === '#'
}

export function givesCover(t: Tile): boolean {
  return t === 'o' || t === 'c'
}

export function alive(c: Combatant): boolean {
  return !c.dead && !c.fled && !c.surrendered
}

export function standing(c: Combatant): boolean {
  return alive(c) && !c.unconscious
}

export function occupant(s: CombatState, x: number, y: number): Combatant | undefined {
  return s.combatants.find((c) => alive(c) && c.x === x && c.y === y)
}

export function hostile(a: Combatant, b: Combatant): boolean {
  const ea = a.side === 'ennemi'
  const eb = b.side === 'ennemi'
  return ea !== eb
}

type Visit = Map<string, { cost: number; prev: string | null }>

/** Dijkstra : on peut traverser un allié mais pas un ennemi debout ; terrain difficile = 2. */
function explore(s: CombatState, c: Combatant, budget: number): Visit {
  const key = (x: number, y: number) => `${x},${y}`
  const all: Visit = new Map()
  all.set(key(c.x, c.y), { cost: 0, prev: null })
  const queue: { x: number; y: number; cost: number }[] = [{ x: c.x, y: c.y, cost: 0 }]
  const slowed = c.conditions.includes('ralenti') ? 2 : 0
  const prone = c.conditions.includes('à terre')
  while (queue.length) {
    queue.sort((a, b) => a.cost - b.cost)
    const cur = queue.shift()!
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        if (!dx && !dy) continue
        const nx = cur.x + dx
        const ny = cur.y + dy
        const t = tileAt(s, nx, ny)
        if (!isPassable(t)) continue
        const occ = occupant(s, nx, ny)
        if (occ && hostile(occ, c) && standing(occ)) continue
        // Pas de coupe de coin entre deux cases bloquées
        if (dx && dy && !isPassable(tileAt(s, cur.x + dx, cur.y)) && !isPassable(tileAt(s, cur.x, cur.y + dy))) continue
        const cost = cur.cost + moveCost(t) * (prone ? 2 : 1)
        if (cost > budget - slowed) continue
        const k = key(nx, ny)
        const old = all.get(k)
        if (!old || old.cost > cost) {
          all.set(k, { cost, prev: key(cur.x, cur.y) })
          queue.push({ x: nx, y: ny, cost })
        }
      }
  }
  return all
}

/** Cases où le combattant peut terminer son déplacement (pas sur une case occupée). */
export function reachable(s: CombatState, c: Combatant, budget: number): Visit {
  const res = explore(s, c, budget)
  for (const k of [...res.keys()]) {
    const [x, y] = k.split(',').map(Number)
    const occ = occupant(s, x, y)
    if (occ && occ.id !== c.id) res.delete(k)
  }
  return res
}

/** Chemin jusqu'à une case (les cases intermédiaires peuvent être occupées par des alliés). */
export function pathTo(s: CombatState, c: Combatant, budget: number, dest: Cell): Cell[] | null {
  const all = explore(s, c, budget)
  const k0 = `${dest.x},${dest.y}`
  if (!all.has(k0)) return null
  const occ = occupant(s, dest.x, dest.y)
  if (occ && occ.id !== c.id) return null
  const path: Cell[] = []
  let k: string | null = k0
  while (k) {
    const [x, y] = k.split(',').map(Number)
    path.unshift({ x, y })
    k = all.get(k)?.prev ?? null
  }
  return path
}

export function pathCost(s: CombatState, c: Combatant, path: Cell[]): number {
  let cost = 0
  const prone = c.conditions.includes('à terre')
  for (let i = 1; i < path.length; i++) cost += moveCost(tileAt(s, path[i].x, path[i].y)) * (prone ? 2 : 1)
  return cost + (c.conditions.includes('ralenti') ? 2 : 0)
}

/** Cases traversées par la ligne entre deux centres (Bresenham). */
export function line(a: Cell, b: Cell): Cell[] {
  const pts: Cell[] = []
  let x0 = a.x
  let y0 = a.y
  const dx = Math.abs(b.x - a.x)
  const dy = -Math.abs(b.y - a.y)
  const sx = a.x < b.x ? 1 : -1
  const sy = a.y < b.y ? 1 : -1
  let err = dx + dy
  for (;;) {
    pts.push({ x: x0, y: y0 })
    if (x0 === b.x && y0 === b.y) break
    const e2 = 2 * err
    if (e2 >= dy) {
      err += dy
      x0 += sx
    }
    if (e2 <= dx) {
      err += dx
      y0 += sy
    }
  }
  return pts
}

/** Ligne de vue : aucun mur entre les deux cases. */
export function hasLOS(s: CombatState, a: Cell, b: Cell): boolean {
  const pts = line(a, b)
  for (let i = 1; i < pts.length - 1; i++) if (blocksSight(tileAt(s, pts[i].x, pts[i].y))) return false
  return true
}

/** Couvert de la cible : 0, +2 (demi) ou +5 (trois quarts). */
export function coverBonus(s: CombatState, from: Cell, to: Combatant): number {
  if (dist(from, to) <= 1) return 0 // pas de couvert au contact
  const pts = line(from, to)
  let n = 0
  for (let i = 1; i < pts.length - 1; i++) {
    const t = tileAt(s, pts[i].x, pts[i].y)
    if (givesCover(t)) n++
    else if (occupant(s, pts[i].x, pts[i].y)) n++
  }
  if (n >= 2) return 5
  if (n === 1) return 2
  return 0
}

export function coverLabel(b: number): string {
  return b >= 5 ? 'couvert aux trois quarts' : b >= 2 ? 'demi-couvert' : ''
}

/** Cases touchées par une zone d'effet. */
export function areaCells(s: CombatState, origin: Cell, target: Cell, shape: 'cercle' | 'cone' | 'ligne', size: number): Cell[] {
  const out: Cell[] = []
  if (shape === 'cercle') {
    for (let y = target.y - size; y <= target.y + size; y++)
      for (let x = target.x - size; x <= target.x + size; x++) {
        if (x < 0 || y < 0 || x >= s.width || y >= s.height) continue
        if (Math.hypot(x - target.x, y - target.y) <= size + 0.5 && hasLOS(s, target, { x, y })) out.push({ x, y })
      }
  } else if (shape === 'cone') {
    const ang = Math.atan2(target.y - origin.y, target.x - origin.x)
    for (let y = origin.y - size; y <= origin.y + size; y++)
      for (let x = origin.x - size; x <= origin.x + size; x++) {
        if ((x === origin.x && y === origin.y) || x < 0 || y < 0 || x >= s.width || y >= s.height) continue
        const d = Math.hypot(x - origin.x, y - origin.y)
        if (d > size + 0.3) continue
        let da = Math.abs(Math.atan2(y - origin.y, x - origin.x) - ang)
        if (da > Math.PI) da = 2 * Math.PI - da
        if (da <= Math.PI / 4 + 0.01 && hasLOS(s, origin, { x, y })) out.push({ x, y })
      }
  } else {
    // Ligne : prolongée jusqu'à `size` cases dans la direction de la cible
    const dx = target.x - origin.x
    const dy = target.y - origin.y
    const len = Math.max(Math.abs(dx), Math.abs(dy)) || 1
    const end = { x: Math.round(origin.x + (dx / len) * size), y: Math.round(origin.y + (dy / len) * size) }
    for (const p of line(origin, end).slice(1)) {
      if (blocksSight(tileAt(s, p.x, p.y))) break
      if (p.x >= 0 && p.y >= 0 && p.x < s.width && p.y < s.height) out.push(p)
    }
  }
  return out
}

/** Le combattant est-il au bord du plateau (pour fuir) ? */
export function onEdge(s: CombatState, c: Cell): boolean {
  return c.x === 0 || c.y === 0 || c.x === s.width - 1 || c.y === s.height - 1
}
