/**
 * Physique d'un d20 sur une piste de dés (sans bibliothèque).
 *
 * Corps rigide : position, vitesse, orientation (quaternion), vitesse angulaire.
 * Contacts par impulsions sur chaque sommet qui touche le fond ou un bord de la
 * piste (rebond + frottement) : le dé rebondit, glisse, roule et finit
 * naturellement à plat sur une face. La trajectoire entière est simulée d'avance
 * (pas fixe, déterministe) : on connaît ainsi la face du dessus AVANT de jouer
 * l'animation, et on y place le résultat tiré par l'app.
 */

export type V3 = [number, number, number]
export type Quat = [number, number, number, number] // w, x, y, z

const PHI = (1 + Math.sqrt(5)) / 2
const RAW: V3[] = [
  [-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0],
  [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI],
  [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1],
]
const NORM = Math.hypot(1, PHI)
/** Sommets d'un icosaèdre de rayon 1. */
export const VERTS: V3[] = RAW.map((v) => [v[0] / NORM, v[1] / NORM, v[2] / NORM])

/** Les 20 faces : triplets de sommets voisins. */
export const FACES: [number, number, number][] = (() => {
  const edge = 2 / NORM
  const d = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  const out: [number, number, number][] = []
  for (let i = 0; i < 12; i++)
    for (let j = i + 1; j < 12; j++)
      for (let k = j + 1; k < 12; k++)
        if (Math.abs(d(VERTS[i], VERTS[j]) - edge) < 0.01 && Math.abs(d(VERTS[j], VERTS[k]) - edge) < 0.01 && Math.abs(d(VERTS[i], VERTS[k]) - edge) < 0.01) out.push([i, j, k])
  return out
})()

/** Centres des faces (repère du dé). */
export const FACE_CENTERS: V3[] = FACES.map((f) => [0, 1, 2].map((a) => (VERTS[f[0]][a] + VERTS[f[1]][a] + VERTS[f[2]][a]) / 3) as V3)

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const len = (a: V3) => Math.hypot(a[0], a[1], a[2])

export function qRotate(q: Quat, v: V3): V3 {
  const [w, x, y, z] = q
  // v' = v + 2w(u×v) + 2u×(u×v), u = (x, y, z)
  const u: V3 = [x, y, z]
  const t = mul(cross(u, v), 2)
  return add(add(v, mul(t, w)), cross(u, t))
}

function qIntegrate(q: Quat, w: V3, dt: number): Quat {
  const [qw, qx, qy, qz] = q
  const [ax, ay, az] = w
  const h = dt / 2
  const r: Quat = [qw + h * (-ax * qx - ay * qy - az * qz), qx + h * (ax * qw + ay * qz - az * qy), qy + h * (ay * qw + az * qx - ax * qz), qz + h * (az * qw + ax * qy - ay * qx)]
  const n = Math.hypot(...r)
  return [r[0] / n, r[1] / n, r[2] / n, r[3] / n]
}

/** Quaternion « aléatoire » reproductible à partir d'un générateur. */
export function randomQuat(rnd: () => number): Quat {
  const u1 = rnd(), u2 = rnd(), u3 = rnd()
  const a = Math.sqrt(1 - u1), b = Math.sqrt(u1)
  return [a * Math.sin(2 * Math.PI * u2), a * Math.cos(2 * Math.PI * u2), b * Math.sin(2 * Math.PI * u3), b * Math.cos(2 * Math.PI * u3)]
}

export interface Frame {
  p: V3
  q: Quat
}

export interface Hit {
  frame: number
  strength: number // 0..1
}

export interface Throw {
  frames: Frame[]
  hits: Hit[]
  /** Index de la face tournée vers le haut à l'arrêt. */
  top: number
}

export interface TrayBox {
  /** Demi-largeur et demi-profondeur de la piste, en rayons de dé. */
  hx: number
  hy: number
}

const G = 70 // gravité (rayons de dé / s²)
const MASS = 1
const INERTIA = 0.4 // icosaèdre plein ≈ 0,4·m·r²
const DT = 1 / 240
const SUBSTEPS_PER_FRAME = 4 // 60 images par seconde
const MAX_TIME = 3.5 // au-delà, le dé est posé sur sa face la plus haute (rare)

/** Face du dessus pour une orientation donnée (normale la plus proche de +z). */
export function topFace(q: Quat): number {
  let best = 0
  let bz = -2
  FACE_CENTERS.forEach((c, i) => {
    const z = qRotate(q, c)[2]
    if (z > bz) {
      bz = z
      best = i
    }
  })
  return best
}

/**
 * Simule un lancer complet. `p0`/`v0` : position et vitesse initiales (repère
 * de la piste : x à droite, y vers le bas de l'écran, z vers le haut).
 */
export function simulate(box: TrayBox, p0: V3, v0: V3, q0: Quat, w0: V3): Throw {
  let p = p0
  let v = v0
  let q = q0
  let w = w0
  const frames: Frame[] = [{ p, q }]
  const hits: Hit[] = []
  let still = 0
  let lastHit = -10
  const walls: { n: V3; limit: (x: V3) => number }[] = [
    { n: [0, 0, 1], limit: (x) => -x[2] },
    { n: [-1, 0, 0], limit: (x) => x[0] - box.hx },
    { n: [1, 0, 0], limit: (x) => -box.hx - x[0] },
    { n: [0, -1, 0], limit: (x) => x[1] - box.hy },
    { n: [0, 1, 0], limit: (x) => -box.hy - x[1] },
  ]
  const steps = Math.round(MAX_TIME / DT)
  for (let s = 1; s <= steps; s++) {
    v = [v[0], v[1], v[2] - G * DT]
    p = add(p, mul(v, DT))
    q = qIntegrate(q, w, DT)
    let strongest = 0
    for (let iter = 0; iter < 2; iter++) {
      for (const vert of VERTS) {
        const r = qRotate(q, vert)
        const x = add(p, r)
        for (let wi = 0; wi < walls.length; wi++) {
          const wall = walls[wi]
          const pen = wall.limit(x)
          if (pen <= 0) continue
          const n = wall.n
          const u = add(v, cross(w, r))
          const un = dot(u, n)
          if (un < 0) {
            const e = Math.abs(un) < 1.5 ? 0 : wi === 0 ? 0.32 : 0.5
            const mu = wi === 0 ? 0.45 : 0.2
            const rn = cross(r, n)
            const k = 1 / MASS + dot(rn, rn) / INERTIA
            const j = (-(1 + e) * un) / k
            v = add(v, mul(n, j / MASS))
            w = add(w, mul(cross(r, n), j / INERTIA))
            strongest = Math.max(strongest, -un)
            // Frottement (Coulomb)
            const u2 = add(v, cross(w, r))
            const ut = sub(u2, mul(n, dot(u2, n)))
            const utl = len(ut)
            if (utl > 1e-6) {
              const t = mul(ut, 1 / utl)
              const rt = cross(r, t)
              const kt = 1 / MASS + dot(rt, rt) / INERTIA
              const jt = Math.min(utl / kt, mu * j)
              v = sub(v, mul(t, jt / MASS))
              w = sub(w, mul(cross(r, t), jt / INERTIA))
            }
          }
          // Sortie de la paroi (correction de position)
          p = add(p, mul(n, pen * 0.6))
        }
      }
    }
    // Sommets posés sur le tapis (à un cheveu près)
    let floorContacts = 0
    for (const vert of VERTS) if (p[2] + qRotate(q, vert)[2] < 0.02) floorContacts++
    if (floorContacts) {
      // Résistance au roulement : un d20 s'arrête vite sur un tapis
      w = mul(w, 1 - 1.6 * DT)
      v = [v[0] * (1 - 0.8 * DT), v[1] * (1 - 0.8 * DT), v[2]]
    }
    if (strongest > 3 && s - lastHit > 12) {
      hits.push({ frame: Math.ceil(s / SUBSTEPS_PER_FRAME), strength: Math.min(1, strongest / 25) })
      lastHit = s
    }
    if (s % SUBSTEPS_PER_FRAME === 0) frames.push({ p, q })
    // À l'arrêt quand il repose sur une face et ne bouge presque plus
    if (floorContacts >= 3 && Math.hypot(v[0], v[1]) < 0.3 && len(w) < 0.5) still += DT
    else still = 0
    if (still > 0.2) break
  }
  // Dernier quart de seconde : on pose le dé bien à plat sur sa face (correction invisible).
  const top = topFace(q)
  const settled = settle(q, top)
  const last = frames[frames.length - 1]
  const n = 10
  for (let i = 1; i <= n; i++) frames.push({ p: [last.p[0], last.p[1], restHeight(settled)], q: slerp(q, settled, i / n) })
  return { frames, hits, top }
}

/** Hauteur du centre quand le dé repose sur sa face (distance centre-face). */
function restHeight(q: Quat): number {
  return -Math.min(...VERTS.map((v) => qRotate(q, v)[2]))
}

/** Rotation minimale qui amène la face `face` exactement vers le haut. */
function settle(q: Quat, face: number): Quat {
  const c = qRotate(q, FACE_CENTERS[face])
  const from = mul(c, 1 / len(c))
  const to: V3 = [0, 0, 1]
  const axis = cross(from, to)
  const s = len(axis)
  if (s < 1e-6) return q
  const angle = Math.atan2(s, dot(from, to))
  const a = mul(axis, Math.sin(angle / 2) / s)
  const r: Quat = [Math.cos(angle / 2), a[0], a[1], a[2]]
  return qMul(r, q)
}

function qMul(a: Quat, b: Quat): Quat {
  return [
    a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
    a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
    a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
    a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
  ]
}

function slerp(a: Quat, b: Quat, t: number): Quat {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]
  let bb = b
  if (d < 0) {
    d = -d
    bb = [-b[0], -b[1], -b[2], -b[3]]
  }
  if (d > 0.9995) {
    const r = a.map((x, i) => x + t * (bb[i] - x)) as Quat
    const n = Math.hypot(...r)
    return r.map((x) => x / n) as Quat
  }
  const th = Math.acos(d)
  const s = Math.sin(th)
  const ka = Math.sin((1 - t) * th) / s
  const kb = Math.sin(t * th) / s
  return a.map((x, i) => ka * x + kb * bb[i]) as Quat
}

/** Orientation de repos sur une face (pour l'affichage avant le lancer). */
export function restingPose(rnd: () => number): Frame {
  const q = settle(randomQuat(rnd), 0)
  return { p: [0, 0, restHeight(q)], q }
}
