/**
 * Plateau de combat en vue isométrique : sol en losanges, murs et obstacles en
 * volume, figurines détaillées (humains et bêtes) orientées vers l'ennemi.
 * Purement visuel : les règles restent dans le moteur, les clics renvoient une case.
 */
import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import type { CombatState, Combatant, Tile } from '../engine/combat/types'
import { alive, hostile, tileAt } from '../engine/combat/grid'
import { FigureBody, FigureDefs, topOf } from './figures'
import type { Figure } from './figures'

const TW = 40 // largeur d'une case (losange)
const TH = 20 // hauteur d'une case
const HW = TW / 2
const HH = TH / 2

export interface Cell {
  x: number
  y: number
}

/** Point écran du coin (x, y) de la grille. */
export function iso(x: number, y: number): [number, number] {
  return [(x - y) * HW, (x + y) * HH]
}

const SIDE_RING: Record<Combatant['side'], string> = { joueur: '#e8b04f', allie: '#6fb3a0', ennemi: '#c75a48' }

function Token({ c, f, facing, active, selected, chance, onClick }: { c: Combatant; f: Figure; facing: 1 | -1; active: boolean; selected: boolean; chance: number | null; onClick: () => void }) {
  const [px, py] = iso(c.x + 0.5, c.y + 0.5)
  const lying = c.dead || c.unconscious || c.conditions.includes('à terre')
  const ring = SIDE_RING[c.side]
  const top = topOf(f)
  const icons = [c.conditions.includes('empoisonné') && '☠', c.conditions.includes('enflammé') && '🔥', c.conditions.includes('caché') && '◌', c.conditions.includes('esquive') && '⛨', c.conditions.includes('en fuite') && '↯', c.surrendered && '⚐'].filter(Boolean)
  return (
    <g transform={`translate(${px},${py})`} onClick={onClick} style={{ cursor: 'pointer' }} opacity={c.dead ? 0.55 : 1}>
      <title>{`${c.name} — PV ${Math.max(0, c.hp)}/${c.maxHp}`}</title>
      {selected && <ellipse cx={0} cy={0} rx={18} ry={9} fill="none" stroke="#e8b04f" strokeWidth={1.6} strokeDasharray="4 3" />}
      <ellipse cx={1.5} cy={1.5} rx={14} ry={6.5} fill="rgba(0,0,0,.42)" />
      <ellipse cx={0} cy={1.2} rx={12.5} ry={6.2} fill="#14100c" />
      <ellipse cx={0} cy={0} rx={12.5} ry={6.2} fill="#2a221b" stroke={ring} strokeWidth={2.4} />
      {active && <ellipse cx={0} cy={0} rx={15.5} ry={7.8} fill="none" stroke="#ffd27a" strokeWidth={1.5} opacity={0.9} />}
      <g transform={lying ? 'translate(0,-2) rotate(-78) scale(0.9)' : `scale(${facing},1)`} filter={c.dead ? 'url(#iso-grey)' : undefined}>
        <FigureBody f={f} />
      </g>
      {c.dead && <path d="M-6 -6 L6 2 M6 -6 L-6 2" stroke="#d25b48" strokeWidth={2.2} strokeLinecap="round" />}
      {!c.dead && !lying && (
        <g>
          <rect x={-11} y={top} width={22} height={3.4} rx={1.7} fill="#0c0a08" />
          <rect x={-11} y={top} width={(22 * Math.max(0, c.hp)) / c.maxHp} height={3.4} rx={1.7} fill={c.side === 'ennemi' ? '#d25b48' : '#7fc07a'} />
        </g>
      )}
      {active && !lying && <path d={`M-3.5 ${top - 9} L3.5 ${top - 9} L0 ${top - 4} Z`} fill="#ffd27a" />}
      {icons.length > 0 && (
        <text x={13} y={top + 6} fontSize={8}>
          {icons.join('')}
        </text>
      )}
      {chance !== null && !lying && (
        <g pointerEvents="none">
          <rect x={-15} y={top - 17} width={30} height={12} rx={4} fill="#e8b04f" />
          <text x={0} y={top - 8} textAnchor="middle" fontSize={9.5} fontWeight={700} fill="#14181c">
            {Math.round(chance * 100)} %
          </text>
        </g>
      )}
    </g>
  )
}

// ---------------------------------------------------------------------------
// Sol et volumes
// ---------------------------------------------------------------------------

const HEIGHT: Partial<Record<Tile, number>> = { '#': 26, o: 13, c: 8, h: 6 }

function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16)
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k)))
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => f(v).toString(16).padStart(2, '0')).join('')}`
}

function floorColor(t: Tile, base: string, x: number, y: number): string {
  const alt = (x + y) % 2 ? 0.05 : 0
  switch (t) {
    case '~':
      return (x + y) % 2 ? '#2d5b6e' : '#2a5567'
    case 'O':
      return '#050505'
    case ':':
      return shade('#6b5a48', alt)
    case ',':
      return shade('#4d5a35', alt)
    case '=':
      return shade('#7a7064', alt)
    default:
      return shade(base, alt)
  }
}

function blockColors(t: Tile, wall: string): { top: string; left: string; right: string } {
  switch (t) {
    case 'o':
      return { top: '#a07444', left: '#7a532c', right: '#5a3c1f' }
    case 'c':
      return { top: '#8f877c', left: '#6d665d', right: '#524c45' }
    case 'h':
      return { top: '#6f7d58', left: '#56603f', right: '#434b31' }
    default:
      return { top: shade(wall === '#000' ? '#3a3632' : wall, 0.28), left: shade(wall === '#000' ? '#2a2724' : wall, 0.12), right: wall === '#000' ? '#1a1816' : wall }
  }
}

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

/** Pseudo-aléatoire stable par case (le décor ne « bouge » pas d'un rendu à l'autre). */
function rnd(x: number, y: number, salt = 0): number {
  return (hash(`${x},${y},${salt}`) % 1000) / 1000
}

type P = [number, number]
const lerp = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]

/** Détails dessinés sur une case de sol (planches, dalles, herbes, cailloux, vaguelettes). */
function floorDetail(t: Tile, skin: 'planches' | 'dalles', x: number, y: number, T: P, R: P, B: P, L: P): ReactElement[] {
  const out: ReactElement[] = []
  const k = `${x},${y}`
  const r = rnd(x, y)
  if (t === '.' || t === '*') {
    if (skin === 'planches') {
      // Planches parallèles à l'axe x, joints décalés d'une rangée à l'autre
      for (const f of [1 / 3, 2 / 3]) {
        const a = lerp(T, L, f)
        const b = lerp(R, B, f)
        out.push(<path key={`p${k}${f}`} d={`M${a[0]} ${a[1]} L${b[0]} ${b[1]}`} stroke="rgba(0,0,0,.28)" strokeWidth={0.7} />)
      }
      const j = lerp(lerp(T, R, 0.3 + 0.4 * r), lerp(L, B, 0.3 + 0.4 * r), 0.33)
      const j2 = lerp(lerp(T, R, 0.3 + 0.4 * r), lerp(L, B, 0.3 + 0.4 * r), 0)
      out.push(<path key={`j${k}`} d={`M${j2[0]} ${j2[1]} L${j[0]} ${j[1]}`} stroke="rgba(0,0,0,.25)" strokeWidth={0.6} />)
      if (r > 0.82) {
        const n = lerp(lerp(T, B, 0.5), R, 0.25)
        out.push(<circle key={`n${k}`} cx={n[0]} cy={n[1]} r={0.9} fill="rgba(0,0,0,.45)" />)
      }
    } else {
      const c = lerp(T, B, 0.5)
      const inset = (q: P): P => lerp(q, c, 0.12)
      out.push(<polygon key={`d${k}`} points={pts([inset(T), inset(R), inset(B), inset(L)])} fill="rgba(255,255,255,.05)" stroke="rgba(0,0,0,.18)" strokeWidth={0.5} />)
      if (r > 0.75) {
        const a = lerp(T, B, 0.25 + 0.2 * r)
        out.push(<path key={`c${k}`} d={`M${a[0] - 5} ${a[1]} l3 2 l3 -1 l4 3`} stroke="rgba(0,0,0,.35)" strokeWidth={0.6} fill="none" />)
      }
    }
    if (r < 0.06) {
      const c = lerp(T, B, 0.55)
      out.push(<ellipse key={`f${k}`} cx={c[0] - 3} cy={c[1]} rx={7} ry={2.6} fill="rgba(120,160,185,.22)" />)
    } else if (r < 0.12) {
      const c = lerp(L, R, 0.4 + r)
      out.push(<ellipse key={`g${k}`} cx={c[0]} cy={c[1]} rx={1.6} ry={1} fill="rgba(0,0,0,.35)" />, <ellipse key={`g2${k}`} cx={c[0] + 4} cy={c[1] + 1.5} rx={1.1} ry={0.7} fill="rgba(0,0,0,.3)" />)
    }
  } else if (t === ',') {
    for (let i = 0; i < 3; i++) {
      const c = lerp(lerp(T, B, 0.25 + 0.25 * i), lerp(L, R, rnd(x, y, i)), 0.5)
      out.push(<path key={`h${k}${i}`} d={`M${c[0] - 2} ${c[1]} l1 -4 M${c[0]} ${c[1]} l0 -5 M${c[0] + 2} ${c[1]} l-0.5 -4`} stroke="#7d9550" strokeWidth={0.9} strokeLinecap="round" />)
    }
  } else if (t === ':') {
    for (let i = 0; i < 4; i++) {
      const c = lerp(lerp(T, B, 0.2 + 0.2 * i), lerp(L, R, rnd(x, y, i + 3)), 0.5)
      out.push(<polygon key={`r${k}${i}`} points={pts([[c[0] - 2.4, c[1]], [c[0] - 1, c[1] - 2.2], [c[0] + 2.2, c[1] - 1.4], [c[0] + 2.4, c[1] + 0.8]])} fill={i % 2 ? '#857462' : '#5f5142'} stroke="rgba(0,0,0,.4)" strokeWidth={0.4} />)
    }
  } else if (t === '~') {
    const a = lerp(L, T, 0.5)
    const b = lerp(B, R, 0.5)
    out.push(<path key={`w${k}`} d={`M${a[0] + 4} ${a[1] + 3} q5 -2.5 10 0 q5 2.5 10 0`} stroke="rgba(170,220,235,.32)" fill="none" strokeWidth={0.8} />)
    if (r > 0.6) out.push(<ellipse key={`s${k}`} cx={b[0] - 8} cy={b[1] - 2} rx={4} ry={0.9} fill="rgba(220,240,250,.28)" />)
  } else if (t === 'O') {
    const c = lerp(T, B, 0.5)
    const inset = (q: P): P => lerp(q, c, 0.18)
    out.push(<polygon key={`o${k}`} points={pts([inset(T), inset(R), inset(B), inset(L)])} fill="#000" stroke="rgba(90,70,50,.6)" strokeWidth={0.8} />)
  }
  return out
}

/** Pieux de pilotis le long de l'eau (coin d'une case d'eau qui touche le sol). */
function piling(at: P, key: string): ReactElement {
  return (
    <g key={key} pointerEvents="none">
      <rect x={at[0] - 1.8} y={at[1] - 9} width={3.6} height={11} fill="#4a3521" />
      <ellipse cx={at[0]} cy={at[1] - 9} rx={1.8} ry={0.9} fill="#6b5034" />
      <ellipse cx={at[0]} cy={at[1] + 2} rx={3.4} ry={1.2} fill="rgba(200,230,240,.25)" />
    </g>
  )
}

function pts(list: [number, number][]): string {
  return list.map(([a, b]) => `${a},${b}`).join(' ')
}

/** Volume d'une case : mur de pierre, caisse ou tonneau, muret, hauteur herbue. */
function Block({ t, h, T, R, B, L, wall, barrel, onClick }: { t: Tile; h: number; T: P; R: P; B: P; L: P; wall: string; barrel: boolean; onClick: () => void }) {
  const col = blockColors(t, wall)
  const up = (q: P, d = h): P => [q[0], q[1] - d]
  const faces = (
    <>
      <polygon points={pts([L, B, up(B), up(L)])} fill={col.left} />
      <polygon points={pts([R, B, up(B), up(R)])} fill={col.right} />
    </>
  )
  if (t === 'o' && barrel) {
    // Tonneau : cylindre cerclé posé au centre de la case
    const c = lerp(T, B, 0.5)
    const rx = 11
    const ry = 5.5
    const hh = 17
    return (
      <g onClick={onClick}>
        <ellipse cx={c[0] + 1.5} cy={c[1] + 1} rx={rx + 1} ry={ry + 0.5} fill="rgba(0,0,0,.35)" />
        <path d={`M${c[0] - rx} ${c[1]} L${c[0] - rx} ${c[1] - hh} A${rx} ${ry} 0 0 0 ${c[0] + rx} ${c[1] - hh} L${c[0] + rx} ${c[1]} A${rx} ${ry} 0 0 1 ${c[0] - rx} ${c[1]} Z`} fill="#7a532c" />
        <path d={`M${c[0]} ${c[1] + ry} L${c[0]} ${c[1] - hh + ry}`} stroke="rgba(0,0,0,.2)" strokeWidth={0.8} />
        <path d={`M${c[0] + rx} ${c[1]} L${c[0] + rx} ${c[1] - hh} M${c[0] + 6} ${c[1] + 4.6} L${c[0] + 6} ${c[1] - hh + 4.6}`} stroke="rgba(0,0,0,.25)" strokeWidth={0.8} />
        {[3, hh - 4].map((d) => (
          <path key={d} d={`M${c[0] - rx} ${c[1] - d} A${rx} ${ry} 0 0 0 ${c[0] + rx} ${c[1] - d}`} fill="none" stroke="#3a3632" strokeWidth={1.6} />
        ))}
        <ellipse cx={c[0]} cy={c[1] - hh} rx={rx} ry={ry} fill="#9a6d3c" stroke="#3a3632" strokeWidth={1.2} />
        <ellipse cx={c[0]} cy={c[1] - hh} rx={rx - 3} ry={ry - 1.6} fill="none" stroke="rgba(0,0,0,.2)" strokeWidth={0.6} />
      </g>
    )
  }
  if (t === 'o') {
    // Caisse : planches, renforts croisés et coins de fer
    const lines = [0.33, 0.66].map((f) => [lerp(L, up(L), f), lerp(B, up(B), f), lerp(R, up(R), f)] as const)
    return (
      <g onClick={onClick}>
        {faces}
        <polygon points={pts([up(T), up(R), up(B), up(L)])} fill={col.top} stroke="rgba(0,0,0,.3)" strokeWidth={0.6} />
        {lines.map(([a, b, c], i) => (
          <path key={i} d={`M${a[0]} ${a[1]} L${b[0]} ${b[1]} L${c[0]} ${c[1]}`} stroke="rgba(40,25,10,.45)" strokeWidth={0.6} fill="none" />
        ))}
        <path d={`M${L[0]} ${L[1]} L${up(B)[0]} ${up(B)[1]} M${B[0]} ${B[1]} L${up(R)[0]} ${up(R)[1]}`} stroke="rgba(50,30,12,.6)" strokeWidth={1.1} />
        <path d={`M${lerp(up(T), up(R), 0.5)[0]} ${lerp(up(T), up(R), 0.5)[1]} L${lerp(up(L), up(B), 0.5)[0]} ${lerp(up(L), up(B), 0.5)[1]}`} stroke="rgba(60,40,20,.5)" strokeWidth={0.7} />
        {[L, B, R].map((q, i) => (
          <rect key={`c${i}`} x={q[0] - 1.2} y={q[1] - h} width={2.4} height={h} fill="rgba(60,60,64,.55)" />
        ))}
      </g>
    )
  }
  if (t === '#') {
    // Mur de pierre : rangs de moellons décalés, chaperon plus clair
    const rows = 4
    const courses: ReactElement[] = []
    for (let i = 1; i < rows; i++) {
      const f = i / rows
      courses.push(<path key={`r${i}`} d={`M${lerp(L, up(L), f)[0]} ${lerp(L, up(L), f)[1]} L${lerp(B, up(B), f)[0]} ${lerp(B, up(B), f)[1]} L${lerp(R, up(R), f)[0]} ${lerp(R, up(R), f)[1]}`} stroke="rgba(0,0,0,.35)" strokeWidth={0.7} fill="none" />)
    }
    for (let i = 0; i < rows; i++) {
      const f0 = i / rows
      const f1 = (i + 1) / rows
      for (const [a, b] of [[L, B], [B, R]] as [P, P][]) {
        for (const g of i % 2 ? [0.5] : [0.25, 0.75]) {
          const p0 = lerp(lerp(a, up(a), f0), lerp(b, up(b), f0), g)
          const p1 = lerp(lerp(a, up(a), f1), lerp(b, up(b), f1), g)
          courses.push(<path key={`v${i}${g}${a[0]}`} d={`M${p0[0]} ${p0[1]} L${p1[0]} ${p1[1]}`} stroke="rgba(0,0,0,.3)" strokeWidth={0.6} />)
        }
      }
    }
    return (
      <g onClick={onClick} opacity={0.95}>
        {faces}
        {courses}
        <polygon points={pts([up(T, h + 2), up(R, h + 2), up(B, h + 2), up(L, h + 2)])} fill={shade(col.top, 0.08)} stroke="rgba(0,0,0,.3)" strokeWidth={0.6} />
        <polygon points={pts([up(L, h + 2), up(B, h + 2), up(B), up(L)])} fill={shade(col.left, 0.15)} />
        <polygon points={pts([up(R, h + 2), up(B, h + 2), up(B), up(R)])} fill={shade(col.right, 0.15)} />
      </g>
    )
  }
  if (t === 'c') {
    // Muret : pierres empilées
    const stones: ReactElement[] = []
    for (const [a, b] of [[L, B], [B, R]] as [P, P][]) {
      for (let i = 0; i < 3; i++) {
        const m = lerp(lerp(a, b, (i + 0.5) / 3), lerp(up(a), up(b), (i + 0.5) / 3), 0.5)
        stones.push(<ellipse key={`s${a[0]}${i}`} cx={m[0]} cy={m[1]} rx={4.8} ry={2.6} fill="none" stroke="rgba(0,0,0,.3)" strokeWidth={0.6} />)
      }
    }
    return (
      <g onClick={onClick}>
        {faces}
        {stones}
        <polygon points={pts([up(T), up(R), up(B), up(L)])} fill={col.top} stroke="rgba(0,0,0,.3)" strokeWidth={0.6} />
      </g>
    )
  }
  // Hauteur : tertre herbu
  const c = lerp(up(T), up(B), 0.5)
  return (
    <g onClick={onClick}>
      {faces}
      <polygon points={pts([up(T), up(R), up(B), up(L)])} fill={col.top} stroke="rgba(0,0,0,.25)" strokeWidth={0.6} />
      <path d={`M${c[0] - 5} ${c[1]} l1 -3.5 M${c[0] - 3} ${c[1]} l0 -4 M${c[0] + 4} ${c[1] + 1} l1 -3`} stroke="#9bb36a" strokeWidth={0.9} strokeLinecap="round" />
    </g>
  )
}

export interface IsoBoardProps {
  s: CombatState
  floor: string
  wall: string
  skin: 'planches' | 'dalles'
  reach: Map<string, unknown>
  aoe: Cell[]
  planned: Cell | null
  activeId: string
  selectedId: string | null
  chanceFor: (c: Combatant) => number | null
  figureOf: (c: Combatant) => Figure
  onCell: (x: number, y: number) => void
  onHover: (x: number, y: number) => void
}

export function IsoBoard(p: IsoBoardProps) {
  const { s } = p
  const wrap = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 360, h: 300 })
  const [cam, setCam] = useState<{ cx: number; cy: number; k: number } | null>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<{ moved: boolean; dist0?: number; k0?: number }>({ moved: false })
  const player = s.combatants.find((c) => c.isPlayer)!

  const centerOn = (c: Cell, w = size.w) => {
    const [x, y] = iso(c.x + 0.5, c.y + 0.5)
    setCam({ cx: x, cy: y - 14, k: Math.max(0.6, Math.min(2.6, w / (6.5 * TW))) })
  }

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect()
      setSize({ w: r.width, h: r.height })
      setCam((c) => c ?? (() => {
        const [x, y] = iso(player.x + 0.5, player.y + 0.5)
        return { cx: x, cy: y - 14, k: Math.max(0.6, Math.min(2.6, r.width / (6.5 * TW))) }
      })())
    })
    ro.observe(el)
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const k = cam?.k ?? 1
  const vw = size.w / k
  const vh = size.h / k
  const vb = cam ? `${cam.cx - vw / 2} ${cam.cy - vh / 2} ${vw} ${vh}` : `${-s.height * HW} -40 ${(s.width + s.height) * HW} ${(s.width + s.height) * HH + 60}`
  const zoom = (f: number) => setCam((c) => (c ? { ...c, k: Math.max(0.4, Math.min(4, c.k * f)) } : c))

  // Sol (couche 1)
  const floorTiles: ReactElement[] = []
  const solids: { d: number; x: number; el: ReactElement }[] = []
  for (let y = 0; y < s.height; y++) {
    for (let x = 0; x < s.width; x++) {
      const t = tileAt(s, x, y)
      const T = iso(x, y)
      const R = iso(x + 1, y)
      const B = iso(x + 1, y + 1)
      const L = iso(x, y + 1)
      const click = () => {
        if (!gesture.current.moved) p.onCell(x, y)
      }
      floorTiles.push(
        <polygon key={`f${x},${y}`} points={pts([T, R, B, L])} fill={floorColor(t, p.floor, x, y)} stroke="rgba(0,0,0,.28)" strokeWidth={0.8} onClick={click} onPointerEnter={() => p.onHover(x, y)} />,
      )
      floorTiles.push(<g key={`d${x},${y}`} pointerEvents="none">{floorDetail(t, p.skin, x, y, T, R, B, L)}</g>)
      if (t === '=') {
        for (let i = 1; i < 4; i++) {
          const a = lerp(T, L, i / 4)
          const b = lerp(R, B, i / 4)
          floorTiles.push(<path key={`s${x},${y},${i}`} d={`M${a[0]} ${a[1]} L${b[0]} ${b[1]}`} stroke="rgba(0,0,0,.4)" strokeWidth={1.1} pointerEvents="none" />)
        }
      }
      // Pilotis : un pieu au coin des cases d'eau voisines d'un sol praticable
      if (t === '~' && (x + y) % 2 === 0) {
        const land = [tileAt(s, x, y - 1), tileAt(s, x - 1, y)].some((n) => n !== '~' && n !== '#')
        if (land) solids.push({ d: x + y - 0.2, x, el: piling(T, `pl${x},${y}`) })
      }
      const h = HEIGHT[t]
      if (h) {
        solids.push({ d: x + y, x, el: <Block key={`b${x},${y}`} t={t} h={h} T={T} R={R} B={B} L={L} wall={p.wall} barrel={t === 'o' && rnd(x, y, 9) > 0.55} onClick={click} /> })
      }
    }
  }

  // Surbrillances (couche 2)
  const marks: ReactElement[] = []
  const diamond = (c: Cell) => pts([iso(c.x, c.y), iso(c.x + 1, c.y), iso(c.x + 1, c.y + 1), iso(c.x, c.y + 1)])
  for (const key of p.reach.keys()) {
    const [x, y] = key.split(',').map(Number)
    marks.push(<polygon key={`m${key}`} points={diamond({ x, y })} fill="rgba(130,200,150,.3)" stroke="rgba(130,200,150,.75)" strokeWidth={0.8} pointerEvents="none" />)
  }
  for (const c of p.aoe) marks.push(<polygon key={`a${c.x},${c.y}`} points={diamond(c)} fill="rgba(210,91,72,.4)" pointerEvents="none" />)
  if (p.planned) marks.push(<polygon key="plan" points={diamond(p.planned)} fill="rgba(130,200,150,.5)" stroke="#82c896" strokeDasharray="4 3" strokeWidth={1} pointerEvents="none" />)

  // Figurines, triées avec les volumes (couche 3)
  for (const c of s.combatants) {
    if (c.fled) continue
    const f = p.figureOf(c)
    const foes = s.combatants.filter((o) => alive(o) && hostile(c, o))
    const near = foes.sort((a, b) => Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y))[0]
    const facing: 1 | -1 = near && near.x - near.y < c.x - c.y ? -1 : 1
    solids.push({
      d: c.x + c.y + 0.5,
      x: c.x,
      el: (
        <Token
          key={c.id}
          c={c}
          f={f}
          facing={facing}
          active={c.id === p.activeId}
          selected={c.id === p.selectedId}
          chance={alive(c) ? p.chanceFor(c) : null}
          onClick={() => {
            if (!gesture.current.moved) p.onCell(c.x, c.y)
          }}
        />
      ),
    })
  }
  solids.sort((a, b) => a.d - b.d || a.x - b.x)

  const [lx, ly] = iso(player.x + 0.5, player.y + 0.5)
  const dark = s.light === 'nuit' ? 0.62 : s.light === 'penombre' ? 0.38 : 0
  const [e0, e1, e2, e3] = [iso(0, 0), iso(s.width, 0), iso(s.width, s.height), iso(0, s.height)]

  return (
    <div
      ref={wrap}
      style={{ position: 'absolute', inset: 0, touchAction: 'none' }}
      onWheel={(e) => zoom(e.deltaY < 0 ? 1.1 : 0.9)}
      onPointerDown={(e) => {
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
        gesture.current = { moved: false }
        if (pointers.current.size === 2) {
          const [a, b] = [...pointers.current.values()]
          gesture.current = { moved: true, dist0: Math.hypot(a.x - b.x, a.y - b.y), k0: k }
        }
      }}
      onPointerMove={(e) => {
        const prev = pointers.current.get(e.pointerId)
        if (!prev) return
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
        if (pointers.current.size === 2 && gesture.current.dist0) {
          const [a, b] = [...pointers.current.values()]
          const d = Math.hypot(a.x - b.x, a.y - b.y)
          const k1 = Math.max(0.4, Math.min(4, (gesture.current.k0 ?? 1) * (d / gesture.current.dist0)))
          setCam((c) => (c ? { ...c, k: k1 } : c))
        } else if (pointers.current.size === 1) {
          const dx = e.clientX - prev.x
          const dy = e.clientY - prev.y
          if (Math.abs(dx) + Math.abs(dy) > 3) gesture.current.moved = true
          if (gesture.current.moved) setCam((c) => (c ? { ...c, cx: c.cx - dx / c.k, cy: c.cy - dy / c.k } : c))
        }
      }}
      onPointerUp={(e) => pointers.current.delete(e.pointerId)}
      onPointerCancel={(e) => pointers.current.delete(e.pointerId)}
    >
      <svg viewBox={vb} width="100%" height="100%" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Plateau de combat en vue isométrique" style={{ display: 'block' }}>
        <defs>
          <radialGradient id="iso-light" gradientUnits="userSpaceOnUse" cx={lx} cy={ly} r={220}>
            <stop offset="0" stopColor="#05080c" stopOpacity={0} />
            <stop offset="0.35" stopColor="#05080c" stopOpacity={0} />
            <stop offset="1" stopColor="#05080c" stopOpacity={dark} />
          </radialGradient>
          <radialGradient id="iso-glow" gradientUnits="userSpaceOnUse" cx={lx} cy={ly} r={90}>
            <stop offset="0" stopColor="#ffcf7a" stopOpacity={0.28} />
            <stop offset="1" stopColor="#ffcf7a" stopOpacity={0} />
          </radialGradient>
          <FigureDefs />
        </defs>
        <polygon points={pts([e3, e2, [e2[0], e2[1] + 12], [e3[0], e3[1] + 12]])} fill={shade(p.floor, -0.35)} />
        <polygon points={pts([e1, e2, [e2[0], e2[1] + 12], [e1[0], e1[1] + 12]])} fill={shade(p.floor, -0.5)} />
        {floorTiles}
        {marks}
        {dark > 0 && <polygon points={pts([e0, e1, e2, e3])} fill="url(#iso-glow)" pointerEvents="none" />}
        {dark > 0 && <polygon points={pts([e0, e1, e2, e3])} fill="url(#iso-light)" pointerEvents="none" />}
        {solids.map((x) => x.el)}
      </svg>
      <div style={{ position: 'absolute', right: 8, bottom: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <button className="btn small iso-btn" aria-label="Zoomer" onClick={() => zoom(1.25)}>
          +
        </button>
        <button className="btn small iso-btn" aria-label="Dézoomer" onClick={() => zoom(0.8)}>
          −
        </button>
        <button className="btn small iso-btn" aria-label="Recentrer sur mon personnage" onClick={() => centerOn(player)}>
          ◎
        </button>
      </div>
    </div>
  )
}
