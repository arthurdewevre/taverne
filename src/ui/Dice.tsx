/**
 * d20 en 3D dessiné sur canvas (sans bibliothèque). Le joueur lance en glissant.
 * Le résultat est tiré par l'app au moment du lancer (callback `onThrow`) ;
 * l'animation est calculée pour s'arrêter sur la face qui porte ce résultat.
 */
import { useEffect, useRef, useState } from 'react'

type V3 = [number, number, number]
const PHI = (1 + Math.sqrt(5)) / 2
const VERTS: V3[] = [
  [-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0],
  [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI],
  [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1],
]
// Les 20 faces : triplets de sommets à distance 2 les uns des autres.
const FACES: [number, number, number][] = (() => {
  const d = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  const out: [number, number, number][] = []
  for (let i = 0; i < 12; i++)
    for (let j = i + 1; j < 12; j++)
      for (let k = j + 1; k < 12; k++)
        if (Math.abs(d(VERTS[i], VERTS[j]) - 2) < 0.01 && Math.abs(d(VERTS[j], VERTS[k]) - 2) < 0.01 && Math.abs(d(VERTS[i], VERTS[k]) - 2) < 0.01) out.push([i, j, k])
  return out
})()

export const DICE_SKINS: Record<string, { face: string; edge: string; ink: string; label: string }> = {
  obsidienne: { face: '#221d29', edge: '#5c4a6e', ink: '#e8c26a', label: 'Obsidienne' },
  malachite: { face: '#1d5a46', edge: '#53a383', ink: '#f2f0e0', label: 'Malachite' },
  hematite: { face: '#3b3c42', edge: '#8a8d96', ink: '#f1f1f1', label: 'Hématite' },
  cuivre: { face: '#8a552a', edge: '#d6995d', ink: '#fff3dc', label: 'Cuivre' },
  os: { face: '#ddd2b9', edge: '#a08f6c', ink: '#2a1f14', label: 'Os' },
  sang: { face: '#5e1414', edge: '#b23b3b', ink: '#f5e2c8', label: 'Sang-de-bœuf' },
}

function rotate(v: V3, ax: number, ay: number): V3 {
  // rotation autour de X puis de Y
  const [x, y, z] = v
  const cy = Math.cos(ax), sy = Math.sin(ax)
  const y1 = y * cy - z * sy
  const z1 = y * sy + z * cy
  const cx = Math.cos(ay), sx = Math.sin(ay)
  return [x * cx + z1 * sx, y1, -x * sx + z1 * cx]
}

function faceNormal(f: [number, number, number], ax: number, ay: number): V3 {
  const c = [0, 1, 2].map((i) => (VERTS[f[0]][i] + VERTS[f[1]][i] + VERTS[f[2]][i]) / 3) as V3
  const r = rotate(c, ax, ay)
  const n = Math.hypot(...r)
  return [r[0] / n, r[1] / n, r[2] / n]
}

const DECAY = 0.955

interface Props {
  skin: string
  /** Appelé au lancer : renvoie la valeur naturelle du d20 tirée par l'app. */
  onThrow: () => number
  onDone: (natural: number) => void
  disabled?: boolean
  auto?: boolean
}

export function D20({ skin, onThrow, onDone, disabled, auto }: Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  const st = useRef({ ax: 0.6, ay: 0.4, vx: 0.01, vy: 0.012, labels: Array.from({ length: 20 }, (_, i) => i + 1), rolling: false, result: 0, idle: true })
  const drag = useRef<{ x: number; y: number; t: number } | null>(null)
  const [thrown, setThrown] = useState(false)
  const colors = DICE_SKINS[skin] ?? DICE_SKINS.obsidienne

  const draw = () => {
    const cv = ref.current
    if (!cv) return
    const dpr = window.devicePixelRatio || 1
    const W = cv.clientWidth * dpr
    const H = cv.clientHeight * dpr
    if (cv.width !== W) cv.width = W
    if (cv.height !== H) cv.height = H
    const g = cv.getContext('2d')!
    g.clearRect(0, 0, W, H)
    const s = st.current
    const R = Math.min(W, H) * 0.24
    const cx = W / 2
    const cy = H / 2
    const proj = (v: V3) => [cx + v[0] * R, cy - v[1] * R] as const
    const faces = FACES.map((f, i) => {
      const n = faceNormal(f, s.ax, s.ay)
      return { f, i, n }
    })
      .filter((x) => x.n[2] > 0)
      .sort((a, b) => a.n[2] - b.n[2])
    for (const { f, i, n } of faces) {
      const pts = f.map((vi) => proj(rotate(VERTS[vi], s.ax, s.ay)))
      const light = 0.45 + 0.55 * Math.max(0, n[2] * 0.8 + n[1] * 0.3 - n[0] * 0.2)
      g.beginPath()
      g.moveTo(pts[0][0], pts[0][1])
      g.lineTo(pts[1][0], pts[1][1])
      g.lineTo(pts[2][0], pts[2][1])
      g.closePath()
      g.fillStyle = colors.face
      g.fill()
      g.fillStyle = `rgba(255,255,255,${(light - 0.45) * 0.35})`
      g.fill()
      g.strokeStyle = colors.edge
      g.lineWidth = 1.5 * dpr
      g.stroke()
      if (n[2] > 0.35) {
        const mx = (pts[0][0] + pts[1][0] + pts[2][0]) / 3
        const my = (pts[0][1] + pts[1][1] + pts[2][1]) / 3
        g.save()
        g.globalAlpha = Math.min(1, (n[2] - 0.35) * 2)
        g.fillStyle = colors.ink
        g.font = `bold ${Math.round(R * 0.34 * n[2])}px Cinzel, Georgia, serif`
        g.textAlign = 'center'
        g.textBaseline = 'middle'
        const lab = s.labels[i]
        g.fillText(lab === 6 || lab === 9 ? `${lab}.` : String(lab), mx, my)
        g.restore()
      }
    }
  }

  useEffect(() => {
    let raf = 0
    const tick = () => {
      const s = st.current
      if (s.rolling) {
        s.ax += s.vx
        s.ay += s.vy
        s.vx *= DECAY
        s.vy *= DECAY
        if (Math.abs(s.vx) + Math.abs(s.vy) < 0.002) {
          s.rolling = false
          onDone(s.result)
        }
      } else if (s.idle) {
        s.ax += 0.004
        s.ay += 0.006
      }
      draw()
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skin])

  const launch = (vx: number, vy: number) => {
    if (thrown || disabled) return
    setThrown(true)
    const s = st.current
    const natural = onThrow()
    s.result = natural
    // Vitesse minimale pour un vrai lancer
    const sp = Math.hypot(vx, vy)
    const k = sp < 0.25 ? 0.25 / Math.max(sp, 0.01) : 1
    s.vx = Math.max(-0.9, Math.min(0.9, vy * k))
    s.vy = Math.max(-0.9, Math.min(0.9, vx * k))
    // Orientation finale (série géométrique) : on place le résultat sur la face visible à la fin.
    const fax = s.ax + s.vx / (1 - DECAY)
    const fay = s.ay + s.vy / (1 - DECAY)
    let best = 0
    let bz = -2
    FACES.forEach((f, i) => {
      const z = faceNormal(f, fax, fay)[2]
      if (z > bz) {
        bz = z
        best = i
      }
    })
    const cur = s.labels.indexOf(natural)
    ;[s.labels[best], s.labels[cur]] = [s.labels[cur], s.labels[best]]
    s.idle = false
    s.rolling = true
  }

  useEffect(() => {
    if (auto && !thrown) {
      const t = setTimeout(() => launch(0.5 + Math.random() * 0.3, 0.4 + Math.random() * 0.3), 250)
      return () => clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto])

  return (
    <canvas
      ref={ref}
      className="dice-canvas"
      aria-label="Dé à vingt faces : glissez pour lancer"
      onPointerDown={(e) => {
        ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
        drag.current = { x: e.clientX, y: e.clientY, t: performance.now() }
      }}
      onPointerUp={(e) => {
        const d = drag.current
        drag.current = null
        if (!d) return
        const dt = Math.max(16, performance.now() - d.t)
        const vx = ((e.clientX - d.x) / dt) * 0.6
        const vy = ((e.clientY - d.y) / dt) * 0.6
        if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 12) launch(vx, vy)
      }}
    />
  )
}
