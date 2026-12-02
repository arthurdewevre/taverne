/**
 * Plateau de combat en vue isométrique : sol en losanges, murs et obstacles en
 * volume, figurines détaillées (humains et bêtes) orientées vers l'ennemi.
 * Purement visuel : les règles restent dans le moteur, les clics renvoient une case.
 */
import { useEffect, useRef, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import type { CombatState, Combatant, Tile } from '../engine/combat/types'
import { alive, hostile, tileAt } from '../engine/combat/grid'
import { FigureBody, FigureDefs, topOf } from './figures'
import type { Figure } from './figures'
import type { Ambience } from './scenery'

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

function floorColor(t: Tile, a: Ambience, x: number, y: number): string {
  const alt = (x + y) % 2 ? 0.05 : 0
  const grain = a.pattern === 'terre' || a.pattern === 'herbe' || a.pattern === 'roche' ? (rnd(x, y, 5) - 0.5) * 0.12 : 0
  switch (t) {
    case '~':
      return a.water[(x + y) % 2]
    case 'O':
      return '#050505'
    case ':':
      return shade(a.rubble[0], alt - 0.15)
    case ',':
      return shade(a.rough[0], alt + grain)
    case '=':
      return shade(a.pattern === 'metal' ? '#5a6068' : '#7a7064', alt)
    default:
      return shade(a.floor, alt + grain)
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
/** Point (u, v) d'une case : u le long de x (T→R), v le long de y (T→L). */
const at = (T: P, R: P, L: P, u: number, v: number): P => [T[0] + (R[0] - T[0]) * u + (L[0] - T[0]) * v, T[1] + (R[1] - T[1]) * u + (L[1] - T[1]) * v]

function pts(list: [number, number][]): string {
  return list.map(([a, b]) => `${a},${b}`).join(' ')
}

function tufts(key: string, c: P, color: string): ReactElement {
  return <path key={key} d={`M${c[0] - 2} ${c[1]} l1 -4 M${c[0]} ${c[1]} l0 -5 M${c[0] + 2} ${c[1]} l-0.5 -4`} stroke={color} strokeWidth={0.9} strokeLinecap="round" />
}

function pebbles(key: string, T: P, R: P, L: P, x: number, y: number, colors: [string, string], n: number, size = 1): ReactElement[] {
  const out: ReactElement[] = []
  for (let i = 0; i < n; i++) {
    const c = at(T, R, L, 0.15 + 0.7 * rnd(x, y, 20 + i), 0.15 + 0.7 * rnd(x, y, 40 + i))
    const s = size * (0.7 + rnd(x, y, 60 + i) * 0.6)
    out.push(<polygon key={`${key}${i}`} points={pts([[c[0] - 2.4 * s, c[1]], [c[0] - 1 * s, c[1] - 2.2 * s], [c[0] + 2.2 * s, c[1] - 1.4 * s], [c[0] + 2.4 * s, c[1] + 0.8 * s]])} fill={colors[i % 2]} stroke="rgba(0,0,0,.4)" strokeWidth={0.4} />)
  }
  return out
}

/** Détails dessinés sur une case de sol selon l'ambiance (planches, pavés, herbe, tôle, roche…). */
function floorDetail(t: Tile, a: Ambience, x: number, y: number, T: P, R: P, B: P, L: P): ReactElement[] {
  const out: ReactElement[] = []
  const k = `${x},${y}`
  const r = rnd(x, y)
  if (t === '.' || t === '*') {
    switch (a.pattern) {
      case 'planches': {
        for (const f of [1 / 3, 2 / 3]) {
          const p = lerp(T, L, f)
          const q = lerp(R, B, f)
          out.push(<path key={`p${k}${f}`} d={`M${p[0]} ${p[1]} L${q[0]} ${q[1]}`} stroke="rgba(0,0,0,.28)" strokeWidth={0.7} />)
        }
        const j = lerp(lerp(T, R, 0.3 + 0.4 * r), lerp(L, B, 0.3 + 0.4 * r), 0.33)
        const j2 = lerp(lerp(T, R, 0.3 + 0.4 * r), lerp(L, B, 0.3 + 0.4 * r), 0)
        out.push(<path key={`j${k}`} d={`M${j2[0]} ${j2[1]} L${j[0]} ${j[1]}`} stroke="rgba(0,0,0,.25)" strokeWidth={0.6} />)
        if (r > 0.82) {
          const n = lerp(lerp(T, B, 0.5), R, 0.25)
          out.push(<circle key={`n${k}`} cx={n[0]} cy={n[1]} r={0.9} fill="rgba(0,0,0,.45)" />)
        }
        break
      }
      case 'dalles': {
        const c = lerp(T, B, 0.5)
        const inset = (q: P): P => lerp(q, c, 0.12)
        out.push(<polygon key={`d${k}`} points={pts([inset(T), inset(R), inset(B), inset(L)])} fill="rgba(255,255,255,.05)" stroke="rgba(0,0,0,.18)" strokeWidth={0.5} />)
        if (r > 0.75) {
          const p = lerp(T, B, 0.25 + 0.2 * r)
          out.push(<path key={`c${k}`} d={`M${p[0] - 5} ${p[1]} l3 2 l3 -1 l4 3`} stroke="rgba(0,0,0,.35)" strokeWidth={0.6} fill="none" />)
        }
        break
      }
      case 'paves': {
        // Pavés : trois rangées décalées de petits blocs
        for (let row = 0; row < 3; row++) {
          const off = row % 2 ? 0.17 : 0
          for (let col = -1; col < 3; col++) {
            const u0 = Math.max(0, col / 3 + off + 0.03)
            const u1 = Math.min(1, (col + 1) / 3 + off - 0.03)
            if (u1 - u0 < 0.08) continue
            const v0 = row / 3 + 0.04
            const v1 = (row + 1) / 3 - 0.04
            const tone = rnd(x, y, row * 4 + col + 10) > 0.5 ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.08)'
            out.push(<polygon key={`v${k}${row}${col}`} points={pts([at(T, R, L, u0, v0), at(T, R, L, u1, v0), at(T, R, L, u1, v1), at(T, R, L, u0, v1)])} fill={tone} stroke="rgba(0,0,0,.35)" strokeWidth={0.5} strokeLinejoin="round" />)
          }
        }
        break
      }
      case 'terre': {
        if (r > 0.55) {
          const p = at(T, R, L, 0.2 + 0.3 * r, 0.3)
          out.push(<path key={`k${k}`} d={`M${p[0]} ${p[1]} l4 2 l2 -1.5 l5 3 M${p[0] + 6} ${p[1] + 0.5} l1 3`} stroke="rgba(40,15,5,.4)" strokeWidth={0.6} fill="none" />)
        }
        out.push(...pebbles(`e${k}`, T, R, L, x, y, [shade(a.floor, 0.18), shade(a.floor, -0.3)], r > 0.7 ? 3 : 1, 0.5))
        if (r < 0.08) {
          const c = at(T, R, L, 0.5, 0.5)
          out.push(<path key={`b${k}`} d={`M${c[0] - 3} ${c[1]} l1 -3 M${c[0]} ${c[1]} l0.4 -4 M${c[0] + 2.4} ${c[1]} l-0.6 -3`} stroke="#a88a50" strokeWidth={0.8} strokeLinecap="round" />)
        }
        break
      }
      case 'herbe': {
        for (let i = 0; i < 2; i++) out.push(tufts(`h${k}${i}`, at(T, R, L, 0.2 + 0.6 * rnd(x, y, i + 1), 0.2 + 0.6 * rnd(x, y, i + 7)), shade(a.floor, 0.25)))
        if (r > 0.86) {
          const c = at(T, R, L, 0.6, 0.4)
          const col = ['#e8d870', '#e8e4f0', '#c86a8a'][Math.floor(r * 30) % 3]
          out.push(<circle key={`f${k}`} cx={c[0]} cy={c[1]} r={0.9} fill={col} />, <circle key={`f2${k}`} cx={c[0] + 3} cy={c[1] + 1.4} r={0.8} fill={col} />)
        }
        break
      }
      case 'metal': {
        const c = lerp(T, B, 0.5)
        const inset = (q: P): P => lerp(q, c, 0.08)
        out.push(<polygon key={`m${k}`} points={pts([inset(T), inset(R), inset(B), inset(L)])} fill="rgba(255,255,255,.04)" stroke="rgba(0,0,0,.4)" strokeWidth={0.6} />)
        for (const q of [T, R, B, L]) {
          const p = lerp(q, c, 0.2)
          out.push(<circle key={`r${k}${q[0]}${q[1]}`} cx={p[0]} cy={p[1]} r={0.6} fill="rgba(200,210,220,.35)" />)
        }
        if (r > 0.84) {
          // Grille d'aération
          for (let i = 1; i < 5; i++) {
            const p = at(T, R, L, 0.3, 0.25 + i * 0.1)
            const q = at(T, R, L, 0.7, 0.25 + i * 0.1)
            out.push(<path key={`g${k}${i}`} d={`M${p[0]} ${p[1]} L${q[0]} ${q[1]}`} stroke="rgba(0,0,0,.55)" strokeWidth={0.8} />)
          }
        } else if (r < 0.07) {
          // Bandes de danger
          for (let i = 0; i < 4; i++) {
            const p0 = at(T, R, L, 0.1 + i * 0.2, 0.82)
            const p1 = at(T, R, L, 0.2 + i * 0.2, 0.82)
            const p2 = at(T, R, L, 0.2 + i * 0.2, 0.94)
            const p3 = at(T, R, L, 0.1 + i * 0.2, 0.94)
            out.push(<polygon key={`z${k}${i}`} points={pts([p0, p1, p2, p3])} fill={i % 2 ? '#1a1a1a' : '#c8a030'} opacity={0.75} />)
          }
        }
        break
      }
      case 'roche': {
        if (r > 0.4) {
          const p = at(T, R, L, 0.25, 0.2 + 0.4 * r)
          out.push(<path key={`k${k}`} d={`M${p[0]} ${p[1]} l5 1 l3 3 l4 -1`} stroke="rgba(0,0,0,.4)" strokeWidth={0.6} fill="none" />)
        }
        out.push(...pebbles(`s${k}`, T, R, L, x, y, [shade(a.floor, 0.2), shade(a.floor, -0.25)], 1 + Math.floor(r * 3), 0.6))
        break
      }
      default:
        break
    }
    if (a.pattern === 'planches' || a.pattern === 'dalles' || a.pattern === 'paves') {
      if (r < 0.06) {
        const c = lerp(T, B, 0.55)
        out.push(<ellipse key={`f${k}`} cx={c[0] - 3} cy={c[1]} rx={7} ry={2.6} fill="rgba(120,160,185,.22)" />)
      } else if (r < 0.12) {
        const c = lerp(L, R, 0.4 + r)
        out.push(<ellipse key={`g${k}`} cx={c[0]} cy={c[1]} rx={1.6} ry={1} fill="rgba(0,0,0,.35)" />, <ellipse key={`g2${k}`} cx={c[0] + 4} cy={c[1] + 1.5} rx={1.1} ry={0.7} fill="rgba(0,0,0,.3)" />)
      }
    } else if (a.pattern === 'metal' && r > 0.07 && r < 0.11) {
      const c = lerp(T, B, 0.55)
      out.push(<ellipse key={`o${k}`} cx={c[0] - 2} cy={c[1]} rx={6} ry={2.2} fill="rgba(0,0,0,.35)" />)
    }
  } else if (t === ',') {
    if (a.pattern === 'metal') {
      // Câbles au sol
      const p = at(T, R, L, 0, 0.3 + 0.3 * r)
      const q = at(T, R, L, 1, 0.4 + 0.3 * rnd(x, y, 3))
      out.push(<path key={`w${k}`} d={`M${p[0]} ${p[1]} Q${(p[0] + q[0]) / 2} ${(p[1] + q[1]) / 2 + 6} ${q[0]} ${q[1]}`} stroke="#14181c" strokeWidth={1.6} fill="none" />)
      out.push(<path key={`w2${k}`} d={`M${p[0]} ${p[1] + 3} Q${(p[0] + q[0]) / 2} ${(p[1] + q[1]) / 2 + 9} ${q[0]} ${q[1] + 3}`} stroke="#8a3a2a" strokeWidth={1.1} fill="none" />)
    } else if (a.pattern === 'roche' || a.pattern === 'terre') {
      out.push(...pebbles(`r${k}`, T, R, L, x, y, a.rubble, 5, 0.7))
    } else {
      for (let i = 0; i < 3; i++) out.push(tufts(`h${k}${i}`, lerp(lerp(T, B, 0.25 + 0.25 * i), lerp(L, R, rnd(x, y, i)), 0.5), a.rough[1]))
    }
  } else if (t === ':') {
    out.push(...pebbles(`r${k}`, T, R, L, x, y, a.rubble, 4))
  } else if (t === '~') {
    const p = lerp(L, T, 0.5)
    const q = lerp(B, R, 0.5)
    out.push(<path key={`w${k}`} d={`M${p[0] + 4} ${p[1] + 3} q5 -2.5 10 0 q5 2.5 10 0`} stroke={a.ripple} fill="none" strokeWidth={0.8} />)
    if (r > 0.6) out.push(<ellipse key={`s${k}`} cx={q[0] - 8} cy={q[1] - 2} rx={4} ry={0.9} fill="rgba(220,240,250,.28)" />)
  } else if (t === 'O') {
    const c = lerp(T, B, 0.5)
    const inset = (q: P): P => lerp(q, c, 0.18)
    out.push(<polygon key={`o${k}`} points={pts([inset(T), inset(R), inset(B), inset(L)])} fill="#000" stroke={a.pattern === 'metal' ? 'rgba(200,160,40,.7)' : 'rgba(90,70,50,.6)'} strokeWidth={0.8} />)
    if (a.pattern === 'metal') for (let i = 0; i < 3; i++) out.push(<circle key={`st${k}${i}`} cx={c[0] - 6 + 12 * rnd(x, y, i + 30)} cy={c[1] - 2 + 4 * rnd(x, y, i + 31)} r={0.4} fill="#dfe8f0" />)
  }
  return out
}

/** Pieux de pilotis le long de l'eau (coin d'une case d'eau qui touche le sol). */
function piling(p: P, key: string): ReactElement {
  return (
    <g key={key} pointerEvents="none">
      <rect x={p[0] - 1.8} y={p[1] - 9} width={3.6} height={11} fill="#4a3521" />
      <ellipse cx={p[0]} cy={p[1] - 9} rx={1.8} ry={0.9} fill="#6b5034" />
      <ellipse cx={p[0]} cy={p[1] + 2} rx={3.4} ry={1.2} fill="rgba(200,230,240,.25)" />
    </g>
  )
}

interface BlockProps {
  t: Tile
  h: number
  T: P
  R: P
  B: P
  L: P
  a: Ambience
  x: number
  y: number
  onClick: () => void
}
type Vol = Omit<BlockProps, 't' | 'onClick'>

/** Cube de base : deux faces visibles et un dessus. */
function Box({ T, R, B, L, h, top, left, right, children }: { T: P; R: P; B: P; L: P; h: number; top: string; left: string; right: string; children?: ReactNode }) {
  const up = (q: P): P => [q[0], q[1] - h]
  return (
    <>
      <polygon points={pts([L, B, up(B), up(L)])} fill={left} />
      <polygon points={pts([R, B, up(B), up(R)])} fill={right} />
      <polygon points={pts([up(T), up(R), up(B), up(L)])} fill={top} stroke="rgba(0,0,0,.3)" strokeWidth={0.6} />
      {children}
    </>
  )
}

/** Cylindre debout (tonneau, souche, colonne). */
function Cylinder({ c, rx, ry, hh, side, top, ring }: { c: P; rx: number; ry: number; hh: number; side: string; top: string; ring?: string }) {
  return (
    <>
      <ellipse cx={c[0] + 1.5} cy={c[1] + 1} rx={rx + 1} ry={ry + 0.5} fill="rgba(0,0,0,.35)" />
      <path d={`M${c[0] - rx} ${c[1]} L${c[0] - rx} ${c[1] - hh} A${rx} ${ry} 0 0 0 ${c[0] + rx} ${c[1] - hh} L${c[0] + rx} ${c[1]} A${rx} ${ry} 0 0 1 ${c[0] - rx} ${c[1]} Z`} fill={side} />
      <path d={`M${c[0] + rx * 0.45} ${c[1] + ry * 0.9} L${c[0] + rx * 0.45} ${c[1] - hh + ry * 0.9} L${c[0] + rx} ${c[1] - hh} L${c[0] + rx} ${c[1]} Z`} fill="rgba(0,0,0,.22)" />
      <ellipse cx={c[0]} cy={c[1] - hh} rx={rx} ry={ry} fill={top} stroke={ring ?? 'rgba(0,0,0,.3)'} strokeWidth={0.8} />
    </>
  )
}

function Barrel({ c }: { c: P }) {
  const rx = 11
  const ry = 5.5
  const hh = 17
  return (
    <>
      <Cylinder c={c} rx={rx} ry={ry} hh={hh} side="#7a532c" top="#9a6d3c" ring="#3a3632" />
      {[3, hh - 4].map((d) => (
        <path key={d} d={`M${c[0] - rx} ${c[1] - d} A${rx} ${ry} 0 0 0 ${c[0] + rx} ${c[1] - d}`} fill="none" stroke="#3a3632" strokeWidth={1.6} />
      ))}
      <ellipse cx={c[0]} cy={c[1] - hh} rx={rx - 3} ry={ry - 1.6} fill="none" stroke="rgba(0,0,0,.2)" strokeWidth={0.6} />
    </>
  )
}

function Crate({ T, R, B, L, h }: { T: P; R: P; B: P; L: P; h: number }) {
  const up = (q: P, d = h): P => [q[0], q[1] - d]
  const lines = [0.33, 0.66].map((f) => [lerp(L, up(L), f), lerp(B, up(B), f), lerp(R, up(R), f)] as const)
  return (
    <Box T={T} R={R} B={B} L={L} h={h} top="#a07444" left="#7a532c" right="#5a3c1f">
      {lines.map(([p, q, s], i) => (
        <path key={i} d={`M${p[0]} ${p[1]} L${q[0]} ${q[1]} L${s[0]} ${s[1]}`} stroke="rgba(40,25,10,.45)" strokeWidth={0.6} fill="none" />
      ))}
      <path d={`M${L[0]} ${L[1]} L${up(B)[0]} ${up(B)[1]} M${B[0]} ${B[1]} L${up(R)[0]} ${up(R)[1]}`} stroke="rgba(50,30,12,.6)" strokeWidth={1.1} />
      {[L, B, R].map((q, i) => (
        <rect key={`c${i}`} x={q[0] - 1.2} y={q[1] - h} width={2.4} height={h} fill="rgba(60,60,64,.55)" />
      ))}
    </Box>
  )
}

function Boulder({ c, s, colors }: { c: P; s: number; colors: [string, string] }) {
  const pt = (dx: number, dy: number): P => [c[0] + dx * s, c[1] + dy * s]
  const line = (list: P[]) => `M${list.map((q) => `${q[0]} ${q[1]}`).join(' L')}`
  return (
    <>
      <ellipse cx={c[0] + 1.5} cy={c[1] + 1.5} rx={13 * s} ry={5.5 * s} fill="rgba(0,0,0,.35)" />
      <polygon points={pts([pt(-12, 0), pt(-11, -8), pt(-5, -14), pt(3, -15), pt(10, -9), pt(12, -1), pt(4, 4), pt(-6, 4)])} fill={colors[0]} />
      <polygon points={pts([pt(3, -15), pt(10, -9), pt(12, -1), pt(4, 4), pt(2, -6)])} fill={colors[1]} />
      <path d={line([pt(-5, -14), pt(-2, -7), pt(2, -6)])} stroke="rgba(0,0,0,.3)" strokeWidth={0.7} fill="none" />
      <path d={line([pt(-10, -8), pt(-5, -13)])} stroke="rgba(255,255,255,.2)" strokeWidth={1} />
    </>
  )
}

function Obstacle({ T, R, B, L, a, x, y }: Vol) {
  const c = lerp(T, B, 0.5)
  const r = rnd(x, y, 9)
  const o = (dx: number, dy: number): P => [c[0] + dx, c[1] + dy]
  switch (a.obstacle) {
    case 'tables':
      if (r > 0.6) return <Barrel c={c} />
      return (
        <>
          <ellipse cx={c[0] + 1} cy={c[1] + 1} rx={12} ry={5.5} fill="rgba(0,0,0,.35)" />
          <rect x={c[0] - 1.6} y={c[1] - 10} width={3.2} height={10} fill="#4a3020" />
          <ellipse cx={c[0]} cy={c[1] + 0.6} rx={5} ry={2.2} fill="#3a2414" />
          <ellipse cx={c[0]} cy={c[1] - 9} rx={13} ry={6.5} fill="#6a4426" />
          <ellipse cx={c[0]} cy={c[1] - 11} rx={13} ry={6.5} fill="#9a6a3c" stroke="#4a3020" strokeWidth={0.7} />
          <path d={`M${c[0] - 9} ${c[1] - 13} L${c[0] + 9} ${c[1] - 9}`} stroke="rgba(0,0,0,.18)" strokeWidth={0.6} />
          <rect x={c[0] + 2} y={c[1] - 16} width={3} height={4} rx={0.6} fill="#c9b07a" stroke="#6a5030" strokeWidth={0.4} />
          <ellipse cx={c[0] - 4} cy={c[1] - 11.4} rx={2.4} ry={1.1} fill="#d8d0c0" />
        </>
      )
    case 'souches':
      if (r > 0.5) return <Boulder c={c} s={0.75} colors={['#5a5a4a', '#3e3e32']} />
      return (
        <>
          <Cylinder c={c} rx={8} ry={4} hh={8} side="#5a3e26" top="#b08a5a" ring="#3a2818" />
          <ellipse cx={c[0]} cy={c[1] - 8} rx={4.6} ry={2.2} fill="none" stroke="#7a5a36" strokeWidth={0.6} />
          <ellipse cx={c[0]} cy={c[1] - 8} rx={1.8} ry={0.9} fill="none" stroke="#7a5a36" strokeWidth={0.5} />
          <path d={`M${c[0] - 8} ${c[1] - 2} q-4 2 -6 1 M${c[0] + 7} ${c[1]} q4 1 6 -1`} stroke="#4a3020" strokeWidth={1.4} fill="none" />
          <ellipse cx={c[0] - 5} cy={c[1] - 3} rx={2.6} ry={1.6} fill="#5f7a3a" opacity={0.8} />
        </>
      )
    case 'rochers':
      return <Boulder c={c} s={0.8 + r * 0.3} colors={a.rubble} />
    case 'stalagmites':
      return (
        <>
          <ellipse cx={c[0]} cy={c[1] + 1} rx={12} ry={5} fill="rgba(0,0,0,.35)" />
          {[
            [-6, 2, 20, 4],
            [3, -1, 28, 5],
            [7, 3, 14, 3.4],
          ].map(([dx, dy, hh, w], i) => (
            <g key={i}>
              <polygon points={pts([o(dx - w, dy), o(dx, dy - hh), o(dx + w, dy)])} fill={a.rubble[0]} />
              <polygon points={pts([o(dx, dy - hh), o(dx + w, dy), o(dx + 0.6, dy)])} fill={a.rubble[1]} />
            </g>
          ))}
        </>
      )
    case 'colonnes':
      if (r > 0.7) {
        // Sarcophage
        const [t2, r2, b2, l2] = [lerp(T, B, 0.1), lerp(R, L, 0.15), lerp(B, T, 0.1), lerp(L, R, 0.15)]
        const m1 = lerp(t2, b2, 0.3)
        const m2 = lerp(t2, b2, 0.7)
        return (
          <Box T={t2} R={r2} B={b2} L={l2} h={9} top="#8a867e" left="#6a665e" right="#4e4a45">
            <path d={`M${m1[0]} ${m1[1] - 9} L${m2[0]} ${m2[1] - 9}`} stroke="rgba(0,0,0,.35)" strokeWidth={0.8} />
          </Box>
        )
      }
      return (
        <>
          <Cylinder c={c} rx={9} ry={4.5} hh={3} side="#5e5a54" top="#7a766e" />
          <rect x={c[0] - 6} y={c[1] - 30} width={12} height={27} fill="#8a857c" />
          <rect x={c[0] + 1.5} y={c[1] - 30} width={4.5} height={27} fill="rgba(0,0,0,.25)" />
          {[-3, 0, 3].map((dx) => (
            <path key={dx} d={`M${c[0] + dx} ${c[1] - 4} L${c[0] + dx} ${c[1] - 29}`} stroke="rgba(0,0,0,.18)" strokeWidth={0.6} />
          ))}
          <Cylinder c={[c[0], c[1] - 30]} rx={9} ry={4.5} hh={3} side="#6e6a63" top="#9a958c" />
        </>
      )
    case 'conteneurs': {
      const body = r > 0.5 ? ['#c4682a', '#9a4e1e', '#7a3c16'] : ['#6a7480', '#4e5862', '#3a424a']
      const h = 18
      const up = (q: P): P => [q[0], q[1] - h]
      return (
        <Box T={T} R={R} B={B} L={L} h={h} top={body[0]} left={body[1]} right={body[2]}>
          {[0.25, 0.5, 0.75].map((f) => (
            <path key={f} d={`M${lerp(L, B, f)[0]} ${lerp(L, B, f)[1]} L${lerp(up(L), up(B), f)[0]} ${lerp(up(L), up(B), f)[1]} M${lerp(B, R, f)[0]} ${lerp(B, R, f)[1]} L${lerp(up(B), up(R), f)[0]} ${lerp(up(B), up(R), f)[1]}`} stroke="rgba(0,0,0,.3)" strokeWidth={0.8} />
          ))}
          <polygon points={pts([lerp(L, up(L), 0.15), lerp(B, up(B), 0.15), lerp(B, up(B), 0.3), lerp(L, up(L), 0.3)])} fill="#d8b030" opacity={0.85} />
          <circle cx={up(T)[0]} cy={up(T)[1] + 3} r={1} fill="#7fe0a0" />
        </Box>
      )
    }
    case 'wagonnets': {
      if (r > 0.6) return <Boulder c={c} s={0.85} colors={a.rubble} />
      return (
        <>
          <ellipse cx={c[0] + 1} cy={c[1] + 2} rx={13} ry={5} fill="rgba(0,0,0,.35)" />
          <path d={`M${c[0] - 14} ${c[1] + 2} L${c[0] + 6} ${c[1] + 12} M${c[0] - 6} ${c[1] - 2} L${c[0] + 14} ${c[1] + 8}`} stroke="#5a5048" strokeWidth={1} />
          <polygon points={pts([o(-10, -4), o(2, 2), o(2, -9), o(-11, -15)])} fill="#5a4a3a" />
          <polygon points={pts([o(2, 2), o(11, -3), o(12, -14), o(2, -9)])} fill="#3e3228" />
          <polygon points={pts([o(-11, -15), o(2, -9), o(12, -14), o(0, -19)])} fill="#2a221c" />
          <path d={`M${c[0] - 8} ${c[1] - 16} q3 -4 6 -1 q3 -4 6 0 q2 -3 5 0`} fill="#3a3632" />
          <circle cx={c[0] - 2} cy={c[1] - 17} r={0.7} fill="#dfe6ee" />
          <circle cx={c[0] + 5} cy={c[1] - 16} r={0.6} fill="#dfe6ee" />
          {[o(-7, -1), o(0, 3), o(8, 0)].map(([cx, cy], i) => (
            <circle key={i} cx={cx} cy={cy} r={2.2} fill="#1e1a16" stroke="#6a625a" strokeWidth={0.6} />
          ))}
        </>
      )
    }
    case 'cactus':
      if (r > 0.55) return <Boulder c={c} s={0.9} colors={['#a8603a', '#7a4024']} />
      return (
        <>
          <ellipse cx={c[0] + 1} cy={c[1] + 1} rx={7} ry={3} fill="rgba(0,0,0,.35)" />
          <path d={`M${c[0] - 3} ${c[1]} L${c[0] - 3} ${c[1] - 26} Q${c[0]} ${c[1] - 30} ${c[0] + 3} ${c[1] - 26} L${c[0] + 3} ${c[1]} Z`} fill="#5a7a3a" />
          <path d={`M${c[0] - 3} ${c[1] - 12} Q${c[0] - 9} ${c[1] - 12} ${c[0] - 9} ${c[1] - 18} L${c[0] - 9} ${c[1] - 21} Q${c[0] - 7} ${c[1] - 23} ${c[0] - 5.6} ${c[1] - 21} L${c[0] - 5.6} ${c[1] - 17} Q${c[0] - 5.6} ${c[1] - 15} ${c[0] - 3} ${c[1] - 15} Z`} fill="#4e6e32" />
          <path d={`M${c[0] + 3} ${c[1] - 16} Q${c[0] + 8} ${c[1] - 16} ${c[0] + 8} ${c[1] - 21} L${c[0] + 8} ${c[1] - 24} Q${c[0] + 6.4} ${c[1] - 26} ${c[0] + 5} ${c[1] - 24} L${c[0] + 5} ${c[1] - 20} Q${c[0] + 5} ${c[1] - 19} ${c[0] + 3} ${c[1] - 19} Z`} fill="#4e6e32" />
          <path d={`M${c[0]} ${c[1] - 1} L${c[0]} ${c[1] - 27} M${c[0] + 1.8} ${c[1] - 1} L${c[0] + 1.8} ${c[1] - 25}`} stroke="rgba(0,0,0,.25)" strokeWidth={0.6} />
          <circle cx={c[0]} cy={c[1] - 28.4} r={1.1} fill="#e8a8c0" />
        </>
      )
    default:
      return r > 0.55 ? <Barrel c={c} /> : <Crate T={T} R={R} B={B} L={L} h={13} />
  }
}

function Wall({ T, R, B, L, h, a, x, y }: Vol) {
  const up = (q: P, d = h): P => [q[0], q[1] - d]
  const seg = (list: P[]) => `M${list.map((q) => `${q[0]} ${q[1]}`).join(' L')}`
  const w = a.wallColor === '#000000' ? '#1a1816' : a.wallColor
  const top = shade(w, 0.28)
  const left = shade(w, 0.12)
  switch (a.wall) {
    case 'bois':
      return (
        <Box T={T} R={R} B={B} L={L} h={h} top={shade(w, 0.35)} left={shade(w, 0.18)} right={w}>
          {[0.2, 0.4, 0.6, 0.8].map((f) => (
            <path key={f} d={`${seg([lerp(L, B, f), lerp(up(L), up(B), f)])} ${seg([lerp(B, R, f), lerp(up(B), up(R), f)])}`} stroke="rgba(0,0,0,.35)" strokeWidth={0.6} />
          ))}
          <path d={seg([up(L, 4), up(B, 4), up(R, 4)])} stroke="rgba(0,0,0,.45)" strokeWidth={2} fill="none" />
          <path d={seg([up(lerp(L, B, 0.5), 4), up(lerp(L, B, 0.5))])} stroke="#2a1a0e" strokeWidth={2.4} />
        </Box>
      )
    case 'metal':
      return (
        <Box T={T} R={R} B={B} L={L} h={h} top={shade(w, 0.22)} left={shade(w, 0.32)} right={shade(w, 0.12)}>
          <path d={seg([up(L, h * 0.5), up(B, h * 0.5), up(R, h * 0.5)])} stroke="rgba(0,0,0,.45)" strokeWidth={0.7} fill="none" />
          <path d={seg([up(L, h * 0.82), up(B, h * 0.82), up(R, h * 0.82)])} stroke="#7fd8ff" strokeWidth={1.1} opacity={0.6} fill="none" />
          {[0.12, 0.88].flatMap((f) => [lerp(L, B, f), lerp(B, R, f)]).map((q, i) => (
            <g key={i}>
              <circle cx={q[0]} cy={q[1] - h * 0.2} r={0.6} fill="rgba(220,230,240,.4)" />
              <circle cx={q[0]} cy={q[1] - h * 0.65} r={0.6} fill="rgba(220,230,240,.4)" />
            </g>
          ))}
          <polygon points={pts([lerp(up(T), up(B), 0.2), lerp(up(R), up(L), 0.2), lerp(up(T), up(B), 0.8), lerp(up(R), up(L), 0.8)])} fill="rgba(0,0,0,.3)" />
          {rnd(x, y, 11) > 0.75 ? <rect x={lerp(B, R, 0.5)[0] - 2} y={lerp(B, R, 0.5)[1] - h * 0.45} width={4} height={3} fill="#c8a030" opacity={0.8} /> : <></>}
        </Box>
      )
    case 'roche': {
      const j = (q: P, s: number): P => up(q, h + (rnd(x, y, s) - 0.3) * 8)
      const [tT, tR, tB, tL] = [j(T, 1), j(R, 2), j(B, 3), j(L, 4)]
      const mid = lerp(tT, tB, 0.5)
      const peak: P = [mid[0] + (rnd(x, y, 5) - 0.5) * 6, mid[1] - 3 - rnd(x, y, 6) * 4]
      return (
        <>
          <polygon points={pts([L, B, tB, tL])} fill={left} />
          <polygon points={pts([R, B, tB, tR])} fill={w} />
          <polygon points={pts([tL, tB, peak])} fill={shade(w, 0.2)} />
          <polygon points={pts([tB, tR, peak])} fill={shade(w, 0.1)} />
          <polygon points={pts([tT, tR, peak, tL])} fill={top} />
          <path d={`${seg([lerp(L, tL, 0.5), lerp(B, tB, 0.4), lerp(B, tB, 0.7)])} ${seg([lerp(B, tB, 0.3), lerp(R, tR, 0.6)])}`} stroke="rgba(0,0,0,.3)" strokeWidth={0.7} fill="none" />
        </>
      )
    }
    case 'arbres': {
      const c = lerp(T, B, 0.5)
      const green = [shade(w, 0.18), shade(w, 0.32), shade(w, 0.08)]
      const k = 0.85 + rnd(x, y, 7) * 0.35
      return (
        <>
          <polygon points={pts([T, R, B, L])} fill="rgba(0,0,0,.3)" />
          <ellipse cx={c[0] + 2} cy={c[1] + 1} rx={16} ry={7} fill="rgba(0,0,0,.35)" />
          <path d={`M${c[0] - 2.6} ${c[1]} L${c[0] - 2} ${c[1] - 16 * k} L${c[0] + 2} ${c[1] - 16 * k} L${c[0] + 2.6} ${c[1]} Z`} fill="#4a3220" />
          <path d={`M${c[0] - 2.6} ${c[1]} q-3 1 -5 0 M${c[0] + 2.6} ${c[1]} q3 1 5 -0.5`} stroke="#4a3220" strokeWidth={1.4} fill="none" />
          <circle cx={c[0] - 6 * k} cy={c[1] - 22 * k} r={9 * k} fill={green[2]} />
          <circle cx={c[0] + 6 * k} cy={c[1] - 24 * k} r={9 * k} fill={green[0]} />
          <circle cx={c[0]} cy={c[1] - 32 * k} r={9.5 * k} fill={green[1]} />
          <circle cx={c[0] - 2 * k} cy={c[1] - 35 * k} r={3.6 * k} fill="rgba(255,255,255,.08)" />
          <path d={`M${c[0] + 4} ${c[1] - 20 * k} l2 2 M${c[0] - 8} ${c[1] - 26 * k} l2 1.6 M${c[0] + 3} ${c[1] - 33 * k} l1.6 2`} stroke="rgba(0,0,0,.2)" strokeWidth={0.8} />
        </>
      )
    }
    default: {
      // Mur de pierre : rangs de moellons décalés, chaperon plus clair
      const rows = 4
      const courses: ReactElement[] = []
      for (let i = 1; i < rows; i++) {
        const f = i / rows
        courses.push(<path key={`r${i}`} d={seg([lerp(L, up(L), f), lerp(B, up(B), f), lerp(R, up(R), f)])} stroke="rgba(0,0,0,.35)" strokeWidth={0.7} fill="none" />)
      }
      for (let i = 0; i < rows; i++) {
        const f0 = i / rows
        const f1 = (i + 1) / rows
        for (const [p, q] of [[L, B], [B, R]] as [P, P][]) {
          for (const g of i % 2 ? [0.5] : [0.25, 0.75]) {
            const p0 = lerp(lerp(p, up(p), f0), lerp(q, up(q), f0), g)
            const p1 = lerp(lerp(p, up(p), f1), lerp(q, up(q), f1), g)
            courses.push(<path key={`v${i}${g}${p[0]}`} d={seg([p0, p1])} stroke="rgba(0,0,0,.3)" strokeWidth={0.6} />)
          }
        }
      }
      return (
        <g opacity={0.95}>
          <polygon points={pts([L, B, up(B), up(L)])} fill={left} />
          <polygon points={pts([R, B, up(B), up(R)])} fill={w} />
          {courses}
          <polygon points={pts([up(T, h + 2), up(R, h + 2), up(B, h + 2), up(L, h + 2)])} fill={shade(top, 0.08)} stroke="rgba(0,0,0,.3)" strokeWidth={0.6} />
          <polygon points={pts([up(L, h + 2), up(B, h + 2), up(B), up(L)])} fill={shade(left, 0.15)} />
          <polygon points={pts([up(R, h + 2), up(B, h + 2), up(B), up(R)])} fill={shade(w, 0.15)} />
        </g>
      )
    }
  }
}

function Cover({ T, R, B, L, h, a, x, y }: Vol) {
  const up = (q: P, d = h): P => [q[0], q[1] - d]
  switch (a.cover) {
    case 'buisson': {
      const c = lerp(T, B, 0.5)
      const g = a.rough[1]
      return (
        <>
          <ellipse cx={c[0] + 1} cy={c[1] + 1} rx={14} ry={6} fill="rgba(0,0,0,.3)" />
          {[
            [-7, -3, 6],
            [6, -2, 6.4],
            [0, -7, 7],
            [-2, 0, 5.4],
          ].map(([dx, dy, s], i) => (
            <circle key={i} cx={c[0] + dx} cy={c[1] + dy} r={s} fill={shade(g, i === 2 ? 0.08 : i === 3 ? -0.15 : -0.05)} />
          ))}
          {rnd(x, y, 12) > 0.5 && [-4, 3, 0].map((dx, i) => <circle key={`b${i}`} cx={c[0] + dx} cy={c[1] - 6 + i * 2} r={0.9} fill="#a83a4a" />)}
        </>
      )
    }
    case 'barricade': {
      const front = lerp(B, T, 0.3)
      return (
        <Box T={lerp(T, B, 0.3)} R={R} B={front} L={L} h={h + 2} top="#5a6068" left="#4a5058" right="#383e46">
          {[0, 1, 2, 3, 4].map((i) => {
            const p0 = lerp(L, front, i / 5)
            const p1 = lerp(L, front, (i + 0.5) / 5)
            return <polygon key={i} points={pts([p0, p1, [p1[0], p1[1] - h - 2], [p0[0], p0[1] - h - 2]])} fill="#c8a030" opacity={0.8} />
          })}
        </Box>
      )
    }
    case 'barriere': {
      const posts = [L, lerp(L, B, 0.5), B, lerp(B, R, 0.5), R]
      const rail = (d: number) => `M${L[0]} ${L[1] - d} L${B[0]} ${B[1] - d} L${R[0]} ${R[1] - d}`
      return (
        <>
          <path d={rail(4)} stroke="#6a4a2e" strokeWidth={1.8} fill="none" />
          <path d={rail(9)} stroke="#7a5a38" strokeWidth={1.8} fill="none" />
          {posts.map((q, i) => (
            <rect key={i} x={q[0] - 1.2} y={q[1] - 12} width={2.4} height={12} fill="#5a3e26" />
          ))}
        </>
      )
    }
    case 'banc':
      return <Box T={lerp(T, B, 0.25)} R={lerp(R, L, 0.1)} B={lerp(B, T, 0.25)} L={lerp(L, R, 0.1)} h={h - 1} top="#8a6038" left="#6a4426" right="#4e3018" />
    default: {
      const stones: ReactElement[] = []
      for (const [p, q] of [[L, B], [B, R]] as [P, P][]) {
        for (let i = 0; i < 3; i++) {
          const m = lerp(lerp(p, q, (i + 0.5) / 3), lerp(up(p), up(q), (i + 0.5) / 3), 0.5)
          stones.push(<ellipse key={`s${p[0]}${i}`} cx={m[0]} cy={m[1]} rx={4.8} ry={2.6} fill="none" stroke="rgba(0,0,0,.3)" strokeWidth={0.6} />)
        }
      }
      return (
        <Box T={T} R={R} B={B} L={L} h={h} top="#8f877c" left="#6d665d" right="#524c45">
          {stones}
        </Box>
      )
    }
  }
}

function Height({ T, R, B, L, h, a }: Vol) {
  const up = (q: P, d = h): P => [q[0], q[1] - d]
  const c = lerp(up(T), up(B), 0.5)
  const seg = (p: P, q: P) => `M${p[0]} ${p[1]} L${q[0]} ${q[1]}`
  switch (a.height) {
    case 'roche':
      return (
        <Box T={T} R={R} B={B} L={L} h={h} top={shade(a.rubble[0], 0.05)} left={a.rubble[1]} right={shade(a.rubble[1], -0.2)}>
          <path d={`M${c[0] - 8} ${c[1] - 1} l4 1.4 l3 -1 l5 2`} stroke="rgba(0,0,0,.35)" strokeWidth={0.6} fill="none" />
        </Box>
      )
    case 'estrade_bois':
      return (
        <Box T={T} R={R} B={B} L={L} h={h} top="#8a6038" left="#6a4426" right="#4e3018">
          {[1 / 3, 2 / 3].map((f) => (
            <path key={f} d={seg(lerp(up(T), up(L), f), lerp(up(R), up(B), f))} stroke="rgba(0,0,0,.25)" strokeWidth={0.6} />
          ))}
        </Box>
      )
    case 'estrade_metal':
      return (
        <Box T={T} R={R} B={B} L={L} h={h} top="#4a525c" left="#3a424a" right="#2a3038">
          {[0.25, 0.5, 0.75].map((f) => (
            <path key={f} d={`${seg(lerp(up(T), up(L), f), lerp(up(R), up(B), f))} ${seg(lerp(up(T), up(R), f), lerp(up(L), up(B), f))}`} stroke="rgba(0,0,0,.4)" strokeWidth={0.5} />
          ))}
          <path d={`M${up(L)[0]} ${up(L)[1]} L${up(B)[0]} ${up(B)[1]} L${up(R)[0]} ${up(R)[1]}`} stroke="#c8a030" strokeWidth={1} strokeDasharray="3 2" fill="none" />
        </Box>
      )
    default:
      return (
        <Box T={T} R={R} B={B} L={L} h={h} top="#6f7d58" left="#56603f" right="#434b31">
          <path d={`M${c[0] - 5} ${c[1]} l1 -3.5 M${c[0] - 3} ${c[1]} l0 -4 M${c[0] + 4} ${c[1] + 1} l1 -3`} stroke="#9bb36a" strokeWidth={0.9} strokeLinecap="round" />
        </Box>
      )
  }
}

/** Volume d'une case selon l'ambiance : mur, obstacle, couvert bas ou hauteur. */
function Block(p: BlockProps) {
  const { t, onClick, ...rest } = p
  return <g onClick={onClick}>{t === '#' ? <Wall {...rest} /> : t === 'o' ? <Obstacle {...rest} /> : t === 'c' ? <Cover {...rest} /> : <Height {...rest} />}</g>
}

export interface IsoBoardProps {
  s: CombatState
  /** Ambiance du lieu (sol, murs, obstacles…) */
  ambience: Ambience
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
  const amb = p.ambience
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
        <polygon key={`f${x},${y}`} points={pts([T, R, B, L])} fill={floorColor(t, amb, x, y)} stroke="rgba(0,0,0,.28)" strokeWidth={0.8} onClick={click} onPointerEnter={() => p.onHover(x, y)} />,
      )
      floorTiles.push(<g key={`d${x},${y}`} pointerEvents="none">{floorDetail(t, amb, x, y, T, R, B, L)}</g>)
      if (t === '=') {
        for (let i = 1; i < 4; i++) {
          const a = lerp(T, L, i / 4)
          const b = lerp(R, B, i / 4)
          floorTiles.push(<path key={`s${x},${y},${i}`} d={`M${a[0]} ${a[1]} L${b[0]} ${b[1]}`} stroke="rgba(0,0,0,.4)" strokeWidth={1.1} pointerEvents="none" />)
        }
      }
      // Pilotis : un pieu au coin des cases d'eau voisines d'un sol praticable
      if (amb.pilings && t === '~' && (x + y) % 2 === 0) {
        const land = [tileAt(s, x, y - 1), tileAt(s, x - 1, y)].some((n) => n !== '~' && n !== '#')
        if (land) solids.push({ d: x + y - 0.2, x, el: piling(T, `pl${x},${y}`) })
      }
      const h = HEIGHT[t]
      if (h) {
        solids.push({ d: x + y, x, el: <Block key={`b${x},${y}`} t={t} h={h} T={T} R={R} B={B} L={L} a={amb} x={x} y={y} onClick={click} /> })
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
      style={{ position: 'absolute', inset: 0, touchAction: 'none', background: amb.backdrop }}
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
        <polygon points={pts([e3, e2, [e2[0], e2[1] + 12], [e3[0], e3[1] + 12]])} fill={shade(amb.floor, -0.35)} />
        <polygon points={pts([e1, e2, [e2[0], e2[1] + 12], [e1[0], e1[1] + 12]])} fill={shade(amb.floor, -0.5)} />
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
