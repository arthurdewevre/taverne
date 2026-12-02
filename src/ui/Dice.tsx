/**
 * d20 lancé sur une piste de dés, dessiné sur canvas (sans bibliothèque).
 * Le joueur lance en glissant le doigt. Le résultat est tiré par l'app au moment
 * du lancer (`onThrow`) ; la trajectoire est simulée physiquement d'avance
 * (rebonds, frottement, roulis — voir dicePhysics.ts) et le résultat est placé
 * sur la face qui finira vers le haut.
 */
import { useEffect, useRef, useState } from 'react'
import { FACES, restingPose, simulate, VERTS, qRotate } from './dicePhysics'
import type { Frame, Throw, V3 } from './dicePhysics'
import { sfxClack, vibrate } from './fx'

export const DICE_SKINS: Record<string, { face: string; edge: string; ink: string; label: string }> = {
  obsidienne: { face: '#221d29', edge: '#5c4a6e', ink: '#e8c26a', label: 'Obsidienne' },
  malachite: { face: '#1d5a46', edge: '#53a383', ink: '#f2f0e0', label: 'Malachite' },
  hematite: { face: '#3b3c42', edge: '#8a8d96', ink: '#f1f1f1', label: 'Hématite' },
  cuivre: { face: '#8a552a', edge: '#d6995d', ink: '#fff3dc', label: 'Cuivre' },
  os: { face: '#ddd2b9', edge: '#a08f6c', ink: '#2a1f14', label: 'Os' },
  sang: { face: '#5e1414', edge: '#b23b3b', ink: '#f5e2c8', label: 'Sang-de-bœuf' },
}

const LIGHT: V3 = (() => {
  const l: V3 = [-0.45, -0.55, 0.7]
  const n = Math.hypot(...l)
  return [l[0] / n, l[1] / n, l[2] / n]
})()

interface Props {
  skin: string
  /** Appelé au lancer : renvoie la valeur naturelle du d20 tirée par l'app. */
  onThrow: () => number
  onDone: (natural: number) => void
  disabled?: boolean
  auto?: boolean
}

interface Geometry {
  W: number
  H: number
  dpr: number
  s: number // rayon du dé en pixels
  cx: number
  cy: number
  hx: number
  hy: number
}

export function D20({ skin, onThrow, onDone, disabled, auto }: Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  const st = useRef<{ labels: number[]; pose: Frame; anim: (Throw & { t0: number; nextHit: number }) | null; done: boolean; result: number }>({
    labels: Array.from({ length: 20 }, (_, i) => i + 1),
    pose: restingPose(Math.random),
    anim: null,
    done: false,
    result: 0,
  })
  const drag = useRef<{ x: number; y: number; t: number } | null>(null)
  const [thrown, setThrown] = useState(false)
  const colors = DICE_SKINS[skin] ?? DICE_SKINS.obsidienne

  const geometry = (): Geometry | null => {
    const cv = ref.current
    if (!cv) return null
    const dpr = window.devicePixelRatio || 1
    const W = Math.round(cv.clientWidth * dpr)
    const H = Math.round(cv.clientHeight * dpr)
    if (cv.width !== W) cv.width = W
    if (cv.height !== H) cv.height = H
    const s = Math.min(W, H) * 0.11
    const border = 14 * dpr
    return { W, H, dpr, s, cx: W / 2, cy: H / 2, hx: (W / 2 - border) / s, hy: (H / 2 - border) / s }
  }

  const draw = () => {
    const g0 = geometry()
    const cv = ref.current
    if (!g0 || !cv) return
    const { W, H, dpr, s, cx, cy } = g0
    const g = cv.getContext('2d')!
    g.clearRect(0, 0, W, H)
    // Piste : cadre en bois et tapis de feutre
    const r = 16 * dpr
    const b = 12 * dpr
    roundRect(g, 0, 0, W, H, r)
    const wood = g.createLinearGradient(0, 0, 0, H)
    wood.addColorStop(0, '#6b4528')
    wood.addColorStop(1, '#3d2615')
    g.fillStyle = wood
    g.fill()
    roundRect(g, b, b, W - 2 * b, H - 2 * b, r * 0.6)
    const felt = g.createRadialGradient(cx, cy, 10, cx, cy, Math.max(W, H) * 0.65)
    felt.addColorStop(0, '#2a4a37')
    felt.addColorStop(1, '#12251a')
    g.fillStyle = felt
    g.fill()
    g.save()
    g.clip()
    g.strokeStyle = 'rgba(0,0,0,0.45)'
    g.lineWidth = 8 * dpr
    roundRect(g, b - 3 * dpr, b - 3 * dpr, W - 2 * b + 6 * dpr, H - 2 * b + 6 * dpr, r * 0.6)
    g.stroke()
    g.restore()

    const S = st.current
    let frame = S.pose
    let done = S.done
    if (S.anim) {
      const i = Math.floor(((performance.now() - S.anim.t0) / 1000) * 60)
      const k = Math.min(i, S.anim.frames.length - 1)
      frame = S.anim.frames[k]
      while (S.anim.nextHit < S.anim.hits.length && S.anim.hits[S.anim.nextHit].frame <= k) {
        const h = S.anim.hits[S.anim.nextHit++]
        sfxClack(h.strength)
        if (h.strength > 0.5) vibrate(Math.round(10 + h.strength * 20))
      }
      if (i >= S.anim.frames.length - 1 && !S.done) {
        S.done = true
        done = true
        S.pose = frame
        const result = S.result
        setTimeout(() => onDone(result), 180)
      }
    }
    const [px, py, pz] = frame.p
    // Ombre portée
    const sx = cx + px * s + pz * s * 0.22
    const sy = cy + py * s + pz * s * 0.12
    g.fillStyle = `rgba(0,0,0,${0.5 / (1 + pz * 0.35)})`
    g.beginPath()
    g.ellipse(sx, sy + s * 0.15, s * (0.95 + pz * 0.05), s * (0.75 + pz * 0.04), 0, 0, Math.PI * 2)
    g.fill()
    // Dé (légère perspective : plus haut = plus gros et décalé vers le haut)
    const X = cx + px * s
    const Y = cy + py * s - pz * s * 0.3
    const k = s * (1 + pz * 0.045)
    const rv = VERTS.map((v) => qRotate(frame.q, v))
    const faces = FACES.map((f, i) => {
      const c: V3 = [0, 1, 2].map((a) => (rv[f[0]][a] + rv[f[1]][a] + rv[f[2]][a]) / 3) as V3
      const n = Math.hypot(...c)
      return { f, i, n: [c[0] / n, c[1] / n, c[2] / n] as V3 }
    })
      .filter((x) => x.n[2] > 0)
      .sort((a, b2) => a.n[2] - b2.n[2])
    const topIdx = faces.length ? faces[faces.length - 1].i : -1
    for (const { f, i, n } of faces) {
      const pts = f.map((vi) => [X + rv[vi][0] * k, Y + rv[vi][1] * k] as const)
      const lit = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2])
      g.beginPath()
      g.moveTo(pts[0][0], pts[0][1])
      g.lineTo(pts[1][0], pts[1][1])
      g.lineTo(pts[2][0], pts[2][1])
      g.closePath()
      g.fillStyle = colors.face
      g.fill()
      g.fillStyle = lit > 0.5 ? `rgba(255,255,255,${(lit - 0.5) * 0.45})` : `rgba(0,0,0,${(0.5 - lit) * 0.6})`
      g.fill()
      if (done && i === topIdx) {
        g.fillStyle = 'rgba(226,165,74,0.18)'
        g.fill()
      }
      g.strokeStyle = colors.edge
      g.lineWidth = 1.4 * dpr
      g.lineJoin = 'round'
      g.stroke()
      if (n[2] > 0.3) {
        const mx = (pts[0][0] + pts[1][0] + pts[2][0]) / 3
        const my = (pts[0][1] + pts[1][1] + pts[2][1]) / 3
        // Le chiffre tourne avec la face (comme un vrai dé)
        const angle = Math.atan2(pts[0][1] - my, pts[0][0] - mx) + Math.PI / 2
        g.save()
        g.translate(mx, my)
        g.rotate(angle)
        g.globalAlpha = Math.min(1, (n[2] - 0.3) * 2.2)
        g.fillStyle = colors.ink
        g.font = `bold ${Math.round(k * 0.42 * (0.6 + 0.4 * n[2]))}px Cinzel, Georgia, serif`
        g.textAlign = 'center'
        g.textBaseline = 'middle'
        const lab = S.labels[i]
        g.fillText(lab === 6 || lab === 9 ? `${lab}.` : String(lab), 0, k * 0.04)
        g.restore()
      }
    }
  }

  useEffect(() => {
    let raf = 0
    const tick = () => {
      draw()
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skin])

  /** Lance le dé : vitesse du geste en pixels par milliseconde (dans le repère de l'écran). */
  const launch = (gx: number, gy: number) => {
    if (thrown || disabled) return
    const geo = geometry()
    if (!geo) return
    setThrown(true)
    const S = st.current
    const natural = onThrow()
    S.result = natural
    // Vitesse dans le repère de la piste (rayons de dé par seconde), bornée
    let vx = (gx * geo.dpr * 1000) / geo.s
    let vy = (gy * geo.dpr * 1000) / geo.s
    const sp = Math.hypot(vx, vy)
    const target = Math.max(16, Math.min(42, sp))
    if (sp < 1e-3) {
      const a = Math.random() * Math.PI * 2
      vx = Math.cos(a)
      vy = Math.sin(a)
    }
    const norm = Math.hypot(vx, vy)
    vx = (vx / norm) * target
    vy = (vy / norm) * target
    // Le dé part du côté opposé à la direction du geste, soulevé au-dessus du tapis
    const box = { hx: geo.hx, hy: geo.hy }
    const p0: V3 = [Math.max(-box.hx + 1.2, Math.min(box.hx - 1.2, -(vx / target) * box.hx * 0.6)), Math.max(-box.hy + 1.2, Math.min(box.hy - 1.2, -(vy / target) * box.hy * 0.6)), 2.5]
    const spin = 18 + Math.random() * 14
    const axis: V3 = [-vy / target + (Math.random() - 0.5) * 0.6, vx / target + (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 1.2]
    const an = Math.hypot(...axis)
    const w0: V3 = [(axis[0] / an) * spin, (axis[1] / an) * spin, (axis[2] / an) * spin]
    const run = simulate(box, p0, [vx, vy, 5 + Math.random() * 4], S.pose.q, w0)
    // Le résultat tiré par l'app est placé sur la face qui finit vers le haut
    const cur = S.labels.indexOf(natural)
    ;[S.labels[run.top], S.labels[cur]] = [S.labels[cur], S.labels[run.top]]
    S.done = false
    S.anim = { ...run, t0: performance.now(), nextHit: 0 }
  }

  const randomLaunch = () => {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.6
    launch(Math.cos(a) * 1.4, Math.sin(a) * 1.4)
  }

  useEffect(() => {
    if (auto && !thrown) {
      const t = setTimeout(randomLaunch, 250)
      return () => clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto])

  return (
    <canvas
      ref={ref}
      className="dice-canvas"
      tabIndex={0}
      role="button"
      aria-label="Piste de dés : glissez le doigt pour lancer le d20 (ou appuyez sur Entrée)"
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          randomLaunch()
        }
      }}
      onPointerDown={(e) => {
        ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
        drag.current = { x: e.clientX, y: e.clientY, t: performance.now() }
      }}
      onPointerUp={(e) => {
        const d = drag.current
        drag.current = null
        if (!d) return
        const dt = Math.max(16, performance.now() - d.t)
        const dx = e.clientX - d.x
        const dy = e.clientY - d.y
        if (Math.hypot(dx, dy) > 12) launch(dx / dt, dy / dt)
        else randomLaunch() // simple toucher : lancer au hasard
      }}
    />
  )
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath()
  g.moveTo(x + r, y)
  g.arcTo(x + w, y, x + w, y + h, r)
  g.arcTo(x + w, y + h, x, y + h, r)
  g.arcTo(x, y + h, x, y, r)
  g.arcTo(x, y, x + w, y, r)
  g.closePath()
}
