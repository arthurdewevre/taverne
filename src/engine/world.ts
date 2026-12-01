/**
 * Bible du monde : import (Markdown du modèle ou monde.json), contrôle de
 * cohérence à l'import, recherche des fiches pertinentes pendant la partie.
 *
 * Format Markdown (MODELE_MONDE.md) :
 *   ## [type:identifiant] Nom affiché
 *   - champ: valeur
 * Les titres sans identifiant (« ## 00. IDENTITÉ DU MONDE ») ouvrent une
 * section générale dont les lignes « - champ: valeur » sont conservées.
 */
import type { Attack, EntryType, WorldBible, WorldEntry } from './types'
import { normalize } from './rules'
import { uid } from './dice'

export const ENTRY_TYPES: EntryType[] = ['plan', 'dieu', 'culte', 'legende', 'peuple', 'langue', 'pays', 'ville', 'lieu', 'age', 'evenement', 'faction', 'pnj', 'monstre', 'objet', 'secret', 'quete', 'menace']

export const TYPE_LABEL: Record<string, string> = {
  plan: 'Plans',
  dieu: 'Divinités',
  culte: 'Cultes',
  legende: 'Légendes',
  peuple: 'Peuples',
  langue: 'Langues',
  pays: 'Pays et régions',
  ville: 'Villes',
  lieu: 'Lieux',
  age: 'Âges',
  evenement: 'Événements',
  faction: 'Factions',
  pnj: 'PNJ',
  monstre: 'Bestiaire',
  objet: 'Objets',
  secret: 'Secrets',
  quete: 'Quêtes',
  menace: 'Menaces',
}

const ID_RE = new RegExp(`\\b(${ENTRY_TYPES.join('|')}):[a-z0-9][a-z0-9_-]*`, 'g')
const HEADER_RE = /^##\s+\[([a-z]+):([a-z0-9][a-z0-9_-]*)\]\s*(.*)$/i
const FIELD_RE = /^\s*[-*]\s+([^:]{1,120}?)\s*:\s*(.*)$/

/** Clé de champ normalisée : « accroche (2 phrases) » -> « accroche ». */
export function fieldKey(raw: string): string {
  const k = raw.replace(/\*\*/g, '').trim()
  if (/^secret/i.test(k) || /\(secret\)/i.test(k)) {
    // « ce qu'il cache (SECRET) » -> « SECRET: ce qu'il cache »
    const base = k.replace(/\(secret\)/i, '').trim()
    return /^secret$/i.test(base) || base === '' ? 'SECRET' : `SECRET ${base.replace(/^secret\s*/i, '')}`.trim()
  }
  return k.replace(/\s*\([^)]*\)\s*/g, ' ').trim()
}

export function isSecretField(key: string, value: string): boolean {
  return /^secret/i.test(key) || /^\s*secret\s*:/i.test(value)
}

export function isEmptyValue(v: string | undefined): boolean {
  return !v || /^\s*(à définir|a definir|tbd|-|…|\.\.\.)?\s*$/i.test(v)
}

/** Analyse un ou plusieurs fichiers Markdown du modèle et produit une bible. */
export function parseWorldMarkdown(texts: string[], name?: string): WorldBible {
  const entries: Record<string, WorldEntry> = {}
  const general: Record<string, Record<string, string>> = {}
  const duplicates: string[] = []
  let current: { fields: Record<string, string> } | null = null
  let lastKey: string | null = null
  let inCode = false

  for (const text of texts) {
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.replace(/\s+$/, '')
      if (/^```/.test(line.trim())) {
        inCode = !inCode
        continue
      }
      if (inCode) continue
      const h = HEADER_RE.exec(line)
      if (h) {
        const type = h[1].toLowerCase()
        const id = `${type}:${h[2].toLowerCase()}`
        if (entries[id]) duplicates.push(id)
        const entry: WorldEntry = { id, type, name: h[3].trim() || h[2], fields: {} }
        entries[id] = entry
        current = entry
        lastKey = null
        continue
      }
      const sec = /^#{1,4}\s+(.+)$/.exec(line)
      if (sec) {
        const title = sec[1].replace(/^\d+\.\s*/, '').trim()
        general[title] = general[title] ?? {}
        current = { fields: general[title] }
        lastKey = null
        continue
      }
      const f = FIELD_RE.exec(line)
      if (f && current) {
        const key = fieldKey(f[1])
        const value = f[2].trim()
        current.fields[key] = current.fields[key] ? `${current.fields[key]} ; ${value}` : value
        lastKey = key
        continue
      }
      // Ligne de continuation : on l'ajoute au champ précédent.
      if (current && lastKey && line.trim() && !line.trim().startsWith('#')) {
        current.fields[lastKey] = `${current.fields[lastKey]} ${line.trim()}`.trim()
      }
    }
  }
  // Nettoyage des sections générales vides
  for (const k of Object.keys(general)) if (Object.keys(general[k]).length === 0) delete general[k]

  const identity = findGeneral(general, 'identit')
  const now = Date.now()
  const bible: WorldBible = {
    id: uid('monde-'),
    version: 1,
    name: name || identity?.['nom'] || 'Monde sans nom',
    hook: identity?.['accroche'] || '',
    theme: identity?.['genre'] || 'fantasy',
    general,
    entries,
    createdAt: now,
    updatedAt: now,
  }
  if (duplicates.length) (bible as WorldBible & { _duplicates?: string[] })._duplicates = duplicates
  return bible
}

/** Import d'un monde.json (souple : tableau d'éléments, ou objet avec `elements`/`entries`). */
export function parseWorldJson(json: unknown): WorldBible {
  const now = Date.now()
  // Format natif de l'app (export)
  if (json && typeof json === 'object' && 'entries' in json && 'general' in json && !Array.isArray((json as { entries: unknown }).entries)) {
    const b = json as WorldBible
    return { ...b, id: b.id || uid('monde-'), version: b.version || 1, createdAt: b.createdAt || now, updatedAt: now }
  }
  let list: unknown[] = []
  let meta: Record<string, unknown> = {}
  if (Array.isArray(json)) list = json
  else if (json && typeof json === 'object') {
    meta = json as Record<string, unknown>
    for (const k of ['elements', 'éléments', 'entrees', 'entrées', 'entries', 'items', 'bible']) {
      if (Array.isArray(meta[k])) list = meta[k] as unknown[]
    }
  }
  const entries: Record<string, WorldEntry> = {}
  const general: Record<string, Record<string, string>> = {}
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue
    const o = raw as Record<string, unknown>
    const id = String(o.id ?? '').toLowerCase()
    const name = String(o.nom ?? o.name ?? id)
    const fields: Record<string, string> = {}
    const src = (o.champs && typeof o.champs === 'object' ? o.champs : o) as Record<string, unknown>
    for (const [k, v] of Object.entries(src)) {
      if (['id', 'type', 'nom', 'name', 'champs'].includes(k)) continue
      fields[fieldKey(k)] = Array.isArray(v) ? v.join(' ; ') : typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v ?? '')
    }
    if (/^[a-z]+:[a-z0-9][a-z0-9_-]*$/.test(id)) {
      entries[id] = { id, type: String(o.type ?? id.split(':')[0]), name, fields }
    } else {
      general[name || 'Général'] = { ...(general[name] ?? {}), ...fields }
    }
  }
  for (const k of ['identite', 'identité', 'monde', 'meta']) {
    if (meta[k] && typeof meta[k] === 'object') {
      const f: Record<string, string> = {}
      for (const [kk, vv] of Object.entries(meta[k] as Record<string, unknown>)) f[fieldKey(kk)] = String(vv)
      general['IDENTITÉ DU MONDE'] = f
    }
  }
  const identity = findGeneral(general, 'identit')
  return {
    id: uid('monde-'),
    version: 1,
    name: String(meta.nom ?? meta.name ?? identity?.['nom'] ?? 'Monde importé'),
    hook: String(meta.accroche ?? identity?.['accroche'] ?? ''),
    theme: String(identity?.['genre'] ?? 'fantasy'),
    general,
    entries,
    createdAt: now,
    updatedAt: now,
  }
}

export function findGeneral(general: Record<string, Record<string, string>>, needle: string): Record<string, string> | undefined {
  const n = normalize(needle)
  const k = Object.keys(general).find((key) => normalize(key).includes(n))
  return k ? general[k] : undefined
}

// ---------------------------------------------------------------------------
// Contrôle à l'import (K bis §4)
// ---------------------------------------------------------------------------

export interface Thresholds {
  regions: number
  lieux: number
  dieux: number
  cultes: number
  peuples: number
  factions: number
  pnj: number
  monstres: number
  objets: number
  secrets: number
  quetes: number
  menaces: number
  plans: number
}

export const DEFAULT_THRESHOLDS: Thresholds = { regions: 3, lieux: 12, dieux: 5, cultes: 3, peuples: 4, factions: 6, pnj: 25, monstres: 20, objets: 60, secrets: 10, quetes: 12, menaces: 5, plans: 2 }

export interface ImportIssue {
  level: 'erreur' | 'avertissement'
  id?: string
  text: string
}

export interface ImportReport {
  issues: ImportIssue[]
  counts: Record<string, number>
  ok: boolean // pas d'erreur bloquante
}

const REQUIRED: Record<string, string[]> = {
  pnj: ['rôle et titre', 'voix et manière de parler', 'lieu habituel', 'statistiques'],
  monstre: ['habitat et régions', 'statistiques'],
  ville: ['pays / région'],
  lieu: ['emplacement et accès'],
  faction: ['chef et cadres'],
  objet: ['type', 'effets et bonus'],
  quete: ['objectif'],
  menace: ['horloge'],
  secret: ['la vérité', 'condition de révélation'],
}

/** Cherche un champ par clé approximative (accents et ponctuation ignorés). */
export function field(e: WorldEntry | undefined, key: string): string | undefined {
  if (!e) return undefined
  if (e.fields[key] !== undefined) return e.fields[key]
  const n = normalize(key)
  const k = Object.keys(e.fields).find((x) => normalize(x) === n) ?? Object.keys(e.fields).find((x) => normalize(x).startsWith(n))
  return k ? e.fields[k] : undefined
}

export function countByType(b: WorldBible): Record<string, number> {
  const c: Record<string, number> = {}
  for (const e of Object.values(b.entries)) c[e.type] = (c[e.type] ?? 0) + 1
  return c
}

export function validateWorld(b: WorldBible, thresholds: Thresholds = DEFAULT_THRESHOLDS, thresholdsBlocking = false): ImportReport {
  const issues: ImportIssue[] = []
  const dups = (b as WorldBible & { _duplicates?: string[] })._duplicates ?? []
  for (const d of dups) issues.push({ level: 'erreur', id: d, text: `Identifiant en double : ${d}` })

  for (const e of Object.values(b.entries)) {
    if (!ENTRY_TYPES.includes(e.type as EntryType)) issues.push({ level: 'avertissement', id: e.id, text: `Type inconnu « ${e.type} »` })
    if (!e.name.trim()) issues.push({ level: 'erreur', id: e.id, text: 'Élément sans nom' })
    // Liens cassés : tout identifiant cité doit exister.
    for (const [k, v] of Object.entries(e.fields)) {
      for (const ref of v.match(ID_RE) ?? []) {
        if (!b.entries[ref]) issues.push({ level: 'erreur', id: e.id, text: `Lien cassé dans « ${k} » : ${ref} n'existe pas` })
      }
    }
    for (const req of REQUIRED[e.type] ?? []) {
      if (isEmptyValue(field(e, req))) issues.push({ level: 'avertissement', id: e.id, text: `Champ vide : ${req}` })
    }
    if ((e.type === 'ville' || e.type === 'lieu') && isEmptyValue(field(e, 'distances et durées vers les lieux voisins')) && isEmptyValue(field(e, 'lieux liés'))) {
      issues.push({ level: 'avertissement', id: e.id, text: 'Lieu sans distance ni lieu voisin' })
    }
  }
  for (const g of Object.values(b.general)) {
    for (const [k, v] of Object.entries(g)) {
      for (const ref of v.match(ID_RE) ?? []) if (!b.entries[ref]) issues.push({ level: 'erreur', text: `Lien cassé (section générale, « ${k} ») : ${ref}` })
    }
  }
  if (!findGeneral(b.general, 'identit')) issues.push({ level: 'avertissement', text: 'Section « Identité du monde » absente' })

  const c = countByType(b)
  const n = (t: string) => c[t] ?? 0
  const checks: [string, number, number][] = [
    ['pays ou régions', n('pays'), thresholds.regions],
    ['lieux (villes, lieux)', n('ville') + n('lieu'), thresholds.lieux],
    ['divinités', n('dieu'), thresholds.dieux],
    ['cultes', n('culte'), thresholds.cultes],
    ['peuples', n('peuple'), thresholds.peuples],
    ['factions', n('faction'), thresholds.factions],
    ['PNJ', n('pnj'), thresholds.pnj],
    ['monstres', n('monstre'), thresholds.monstres],
    ['objets', n('objet'), thresholds.objets],
    ['secrets', n('secret'), thresholds.secrets],
    ['quêtes', n('quete'), thresholds.quetes],
    ['menaces', n('menace'), thresholds.menaces],
    ['plans hors du monde matériel', n('plan'), thresholds.plans],
  ]
  for (const [label, have, need] of checks) {
    if (have < need) issues.push({ level: thresholdsBlocking ? 'erreur' : 'avertissement', text: `Seuil non atteint : ${have} ${label} (minimum ${need})` })
  }
  return { issues, counts: c, ok: !issues.some((i) => i.level === 'erreur') }
}

/** Contrôle de cohérence du monde (éditeur) : liens, factions ennemies, etc. */
export function coherenceCheck(b: WorldBible): ImportIssue[] {
  const issues = validateWorld(b, { ...DEFAULT_THRESHOLDS, ...Object.fromEntries(Object.keys(DEFAULT_THRESHOLDS).map((k) => [k, 0])) } as Thresholds).issues
  // PNJ membre de deux factions ennemies
  const factions = Object.values(b.entries).filter((e) => e.type === 'faction')
  for (const p of Object.values(b.entries).filter((e) => e.type === 'pnj')) {
    const rel = Object.values(p.fields).join(' ')
    const fs = factions.filter((f) => rel.includes(f.id))
    for (const f1 of fs)
      for (const f2 of fs) {
        if (f1.id < f2.id && (field(f1, 'alliés / ennemis') ?? '').includes(f2.id) && /ennemi/i.test(field(f1, 'alliés / ennemis') ?? '')) {
          issues.push({ level: 'avertissement', id: p.id, text: `Lié à deux factions possiblement ennemies : ${f1.id} et ${f2.id}` })
        }
      }
  }
  return issues
}

// ---------------------------------------------------------------------------
// Utilitaires de jeu
// ---------------------------------------------------------------------------

export function refsIn(text: string): string[] {
  return Array.from(new Set(text.match(ID_RE) ?? []))
}

/** Lieux voisins d'un lieu (liens par identifiant dans les champs de distances). */
export function neighbors(b: WorldBible, id: string): string[] {
  const e = b.entries[id]
  if (!e) return []
  const txt = [field(e, 'distances et durées vers les lieux voisins'), field(e, 'lieux liés'), field(e, 'villes principales'), field(e, 'régions internes'), field(e, 'pays / région'), field(e, 'emplacement et accès')].join(' ')
  const out = new Set(refsIn(txt).filter((r) => /^(ville|lieu|pays|plan):/.test(r)))
  // Liens inverses (symétrie)
  for (const o of Object.values(b.entries)) {
    if (o.id !== id && (o.type === 'ville' || o.type === 'lieu') && refsIn(Object.values(o.fields).join(' ')).includes(id)) out.add(o.id)
  }
  out.delete(id)
  return [...out]
}

/** Retire les champs secrets (pour le narrateur), sauf secrets révélés. */
export function publicFields(e: WorldEntry, revealed: Set<string>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(e.fields)) {
    if (isSecretField(k, v) && !revealed.has(e.id)) continue
    if (isEmptyValue(v)) continue
    out[k] = v
  }
  return out
}

export function entryToText(e: WorldEntry, fields: Record<string, string> = e.fields, maxLen = 1400): string {
  const lines = [`[${e.id}] ${e.name}`]
  for (const [k, v] of Object.entries(fields)) if (!isEmptyValue(v)) lines.push(`- ${k}: ${v}`)
  const t = lines.join('\n')
  return t.length > maxLen ? t.slice(0, maxLen) + '…' : t
}

export function oneLine(e: WorldEntry): string {
  const first = Object.entries(e.fields).find(([k, v]) => !isSecretField(k, v) && !isEmptyValue(v))
  const s = first ? first[1] : ''
  return `${e.id} | ${e.name}${s ? ' | ' + (s.length > 70 ? s.slice(0, 70) + '…' : s) : ''}`
}

/** Index compact du monde (id, nom, résumé d'une ligne), mis en cache côté API. */
export function worldIndex(b: WorldBible): string {
  const groups: Record<string, string[]> = {}
  for (const e of Object.values(b.entries)) (groups[e.type] = groups[e.type] ?? []).push(oneLine(e))
  return Object.entries(groups)
    .map(([t, l]) => `## ${TYPE_LABEL[t] ?? t}\n${l.join('\n')}`)
    .join('\n\n')
}

/** Résumé court du monde : identité, règles cosmiques, ton du narrateur (sans secrets). */
export function worldSummary(b: WorldBible): string {
  const parts: string[] = [`MONDE : ${b.name}`, b.hook]
  for (const [title, fields] of Object.entries(b.general)) {
    const lines = Object.entries(fields)
      .filter(([k, v]) => !isSecretField(k, v) && !isEmptyValue(v))
      .map(([k, v]) => `- ${k}: ${v}`)
    if (lines.length) parts.push(`### ${title}\n${lines.join('\n')}`)
  }
  return parts.join('\n\n')
}

/** Recherche de fiches par mots-clés (noms d'entrées cités dans un texte). */
export function entriesMentioned(b: WorldBible, text: string, limit = 6): WorldEntry[] {
  const t = normalize(text)
  const out: WorldEntry[] = []
  for (const id of refsIn(text)) if (b.entries[id]) out.push(b.entries[id])
  for (const e of Object.values(b.entries)) {
    if (out.includes(e)) continue
    const n = normalize(e.name)
    if (n.length < 3) continue
    // Nom complet, ou mot distinctif du nom (≥ 5 lettres)
    if (t.includes(n) || n.split(' ').some((w) => w.length >= 5 && new RegExp(`\\b${w}\\b`).test(t))) out.push(e)
    if (out.length >= limit) break
  }
  return out.slice(0, limit)
}

/** Lit les statistiques d'un PNJ ou d'un monstre écrites en texte libre. */
export function parseStats(text: string | undefined): { level?: number; hp?: number; ac?: number; speed?: number; attacks: Attack[] } {
  const res: { level?: number; hp?: number; ac?: number; speed?: number; attacks: Attack[] } = { attacks: [] }
  if (!text) return res
  const num = (re: RegExp) => {
    const m = re.exec(text)
    return m ? parseInt(m[1], 10) : undefined
  }
  res.level = num(/niv(?:eau)?\.?\s*:?\s*(\d+)/i) ?? num(/\bN(\d+)\b/)
  res.hp = num(/\bPV\s*:?\s*(\d+)/i)
  res.ac = num(/\bCA\s*:?\s*(\d+)/i)
  const sp = /vitesse\s*:?\s*(\d+)\s*(m|cases?)?/i.exec(text)
  if (sp) res.speed = sp[2] && sp[2].toLowerCase() === 'm' ? Math.max(2, Math.round(parseInt(sp[1], 10) / 1.5)) : parseInt(sp[1], 10)
  const atkRe = /([A-Za-zÀ-ÿ'’][A-Za-zÀ-ÿ'’ -]{1,30}?)\s*\+\s*(\d+)\s*\(\s*([0-9d+\s-]+)\s*(?:[a-zà-ÿ ]*)?\)/gi
  let m: RegExpExecArray | null
  while ((m = atkRe.exec(text))) {
    const name = m[1].replace(/^(attaques?\s*:?|et|,)\s*/i, '').trim()
    const isRanged = /arc|arbal|fronde|jet|lanc|sort|trait|souffle|crach|javel|pistol|fusil|tir/i.test(name)
    res.attacks.push({ name: name.charAt(0).toUpperCase() + name.slice(1), bonus: parseInt(m[2], 10), damage: m[3].replace(/\s+/g, ''), range: isRanged ? 16 : 1, longRange: isRanged ? 32 : undefined })
  }
  return res
}

/** Attitude de départ indiquée dans la fiche PNJ (« méfiant », « curieux »…). */
export function parseAttitude(text: string | undefined): import('./types').Attitude {
  const t = normalize(text ?? '')
  if (t.includes('hostile')) return 'HOSTILE'
  if (t.includes('vindic')) return 'VINDICATIF'
  if (t.includes('mefian')) return 'MÉFIANT'
  if (t.includes('craint')) return 'CRAINTIF'
  if (t.includes('curieu')) return 'CURIEUX'
  if (t.includes('attach')) return 'ATTACHÉ'
  if (t.includes('amica') || t.includes('chaleur')) return 'AMICAL'
  return 'NEUTRE'
}

/** Copie profonde utilitaire (structuredClone n'existe pas partout en test). */
export function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T
}

/** Export Markdown au format du modèle (réimportable). */
export function worldToMarkdown(b: WorldBible): string {
  const out: string[] = [`# ${b.name}`, '']
  for (const [title, fields] of Object.entries(b.general)) {
    out.push(`## ${title}`)
    for (const [k, v] of Object.entries(fields)) out.push(`- ${k}: ${v}`)
    out.push('')
  }
  for (const t of ENTRY_TYPES) {
    const list = Object.values(b.entries).filter((e) => e.type === t)
    if (!list.length) continue
    out.push(`## ${(TYPE_LABEL[t] ?? t).toUpperCase()}`, '')
    for (const e of list) {
      out.push(`## [${e.id}] ${e.name}`)
      for (const [k, v] of Object.entries(e.fields)) out.push(`- ${k}: ${v}`)
      out.push('')
    }
  }
  return out.join('\n')
}
