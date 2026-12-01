/**
 * Stockage local (IndexedDB) : campagnes, mondes (versionnés), personnages.
 * Sauvegarde / restauration JSON et synchro optionnelle via un Cloudflare Worker.
 * La clé API n'est JAMAIS incluse dans les exports ni dans la synchro.
 */
import { openDB } from 'idb'
import type { DBSchema, IDBPDatabase } from 'idb'
import type { Campaign, Character, WorldBible } from './engine/types'

interface TaverneDB extends DBSchema {
  campaigns: { key: string; value: Campaign }
  worlds: { key: string; value: WorldBible; indexes: { byId: string } } // clé « id@version »
  characters: { key: string; value: Character }
}

let dbp: Promise<IDBPDatabase<TaverneDB>> | null = null

function db(): Promise<IDBPDatabase<TaverneDB>> {
  if (!dbp) {
    dbp = openDB<TaverneDB>('taverne', 1, {
      upgrade(d) {
        d.createObjectStore('campaigns', { keyPath: 'id' })
        const w = d.createObjectStore('worlds')
        w.createIndex('byId', 'id')
        d.createObjectStore('characters', { keyPath: 'id' })
      },
    })
  }
  return dbp
}

// --- Campagnes
export async function listCampaigns(): Promise<Campaign[]> {
  return (await (await db()).getAll('campaigns')).sort((a, b) => b.lastPlayedAt - a.lastPlayedAt)
}
export async function getCampaign(id: string): Promise<Campaign | undefined> {
  return (await db()).get('campaigns', id)
}
export async function saveCampaign(c: Campaign): Promise<void> {
  c.updatedAt = Date.now()
  await (await db()).put('campaigns', JSON.parse(JSON.stringify(c)) as Campaign)
  changed()
}
export async function deleteCampaign(id: string): Promise<void> {
  await (await db()).delete('campaigns', id)
  bury(`campaign:${id}`)
}

// --- Mondes (chaque version est conservée : une campagne indique la version utilisée)
const wkey = (w: { id: string; version: number }) => `${w.id}@${w.version}`

export async function saveWorld(w: WorldBible): Promise<void> {
  await (await db()).put('worlds', JSON.parse(JSON.stringify(w)) as WorldBible, wkey(w))
  if (!w.builtin) changed()
}
export async function getWorld(id: string, version?: number): Promise<WorldBible | undefined> {
  const d = await db()
  if (version !== undefined) {
    const w = await d.get('worlds', `${id}@${version}`)
    if (w) return w
  }
  const all = await d.getAllFromIndex('worlds', 'byId', id)
  return all.sort((a, b) => b.version - a.version)[0]
}
/** Dernière version de chaque monde. */
export async function listWorlds(): Promise<WorldBible[]> {
  const all = await (await db()).getAll('worlds')
  const latest = new Map<string, WorldBible>()
  for (const w of all) if (!latest.has(w.id) || latest.get(w.id)!.version < w.version) latest.set(w.id, w)
  // Les mondes les plus complets d'abord
  return [...latest.values()].sort((a, b) => Object.keys(b.entries).length - Object.keys(a.entries).length || a.name.localeCompare(b.name))
}
export async function worldVersions(id: string): Promise<number[]> {
  return (await (await db()).getAllFromIndex('worlds', 'byId', id)).map((w) => w.version).sort((a, b) => a - b)
}
export async function deleteWorld(id: string): Promise<void> {
  const d = await db()
  for (const w of await d.getAllFromIndex('worlds', 'byId', id)) await d.delete('worlds', wkey(w))
  bury(`world:${id}`)
}

// --- Personnages enregistrés
export async function listCharacters(): Promise<Character[]> {
  return (await (await db()).getAll('characters')).sort((a, b) => b.createdAt - a.createdAt)
}
export async function saveCharacter(c: Character): Promise<void> {
  await (await db()).put('characters', JSON.parse(JSON.stringify(c)) as Character)
  changed()
}
export async function deleteCharacter(id: string): Promise<void> {
  await (await db()).delete('characters', id)
  bury(`character:${id}`)
}

// --- Suppressions mémorisées : sans elles, la synchro ferait réapparaître
// un élément supprimé sur un appareil mais encore présent sur un autre.
/** « campaign:id », « world:id » ou « character:id » → date de suppression. */
export type Tombstones = Record<string, number>
const TOMBS_KEY = 'taverne.supprimes'

export function loadTombstones(): Tombstones {
  try {
    return (JSON.parse(localStorage.getItem(TOMBS_KEY) ?? '{}') as Tombstones) ?? {}
  } catch {
    return {}
  }
}
function saveTombstones(t: Tombstones): void {
  try {
    localStorage.setItem(TOMBS_KEY, JSON.stringify(t))
  } catch {
    /* stockage indisponible : la suppression ne sera simplement pas propagée */
  }
}
function bury(key: string): void {
  saveTombstones({ ...loadTombstones(), [key]: Date.now() })
  changed()
}

// --- Abonnement aux modifications locales (utilisé par la synchro automatique)
const listeners = new Set<() => void>()
let muted = 0
export function onLocalChange(cb: () => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}
function changed(): void {
  if (!muted) for (const cb of listeners) cb()
}

// --- Sauvegarde / restauration
export interface Backup {
  app: 'taverne'
  version: 1
  exportedAt: number
  campaigns: Campaign[]
  worlds: WorldBible[]
  characters: Character[]
  /** Suppressions à propager (absent des anciennes sauvegardes). */
  deleted?: Tombstones
}

export async function exportAll(): Promise<Backup> {
  const d = await db()
  return {
    app: 'taverne',
    version: 1,
    exportedAt: Date.now(),
    campaigns: await d.getAll('campaigns'),
    worlds: (await d.getAll('worlds')).filter((w) => !w.builtin),
    characters: await d.getAll('characters'),
    deleted: loadTombstones(),
  }
}

/**
 * Fusionne une sauvegarde : l'élément le plus récent gagne, et une suppression
 * l'emporte sur toute version antérieure à la suppression.
 */
export async function importAll(b: Backup): Promise<{ campaigns: number; worlds: number; characters: number; deleted: number }> {
  if (b?.app !== 'taverne') throw new Error('Fichier de sauvegarde non reconnu')
  const d = await db()
  const tombs = loadTombstones()
  for (const [k, t] of Object.entries(b.deleted ?? {})) if (!(tombs[k] >= t)) tombs[k] = t
  saveTombstones(tombs)
  const dead = (kind: string, id: string, updatedAt: number) => {
    const t = tombs[`${kind}:${id}`]
    return t !== undefined && t >= updatedAt
  }
  let nc = 0
  let nw = 0
  let nch = 0
  let nd = 0
  for (const c of b.campaigns ?? []) {
    if (dead('campaign', c.id, c.updatedAt)) continue
    const cur = await d.get('campaigns', c.id)
    if (!cur || cur.updatedAt < c.updatedAt) {
      await d.put('campaigns', c)
      nc++
    }
  }
  for (const w of b.worlds ?? []) {
    if (dead('world', w.id, w.updatedAt) || (await d.get('worlds', wkey(w)))) continue
    await d.put('worlds', w, wkey(w))
    nw++
  }
  for (const c of b.characters ?? []) {
    if (dead('character', c.id, 0) || (await d.get('characters', c.id))) continue
    await d.put('characters', c)
    nch++
  }
  // Applique localement les suppressions faites ailleurs
  for (const c of await d.getAll('campaigns')) {
    if (!dead('campaign', c.id, c.updatedAt)) continue
    await d.delete('campaigns', c.id)
    nd++
  }
  for (const w of await d.getAll('worlds')) {
    if (w.builtin || !dead('world', w.id, w.updatedAt)) continue
    await d.delete('worlds', wkey(w))
    nd++
  }
  for (const c of await d.getAll('characters')) {
    if (!dead('character', c.id, 0)) continue
    await d.delete('characters', c.id)
    nd++
  }
  return { campaigns: nc, worlds: nw, characters: nch, deleted: nd }
}

/** Vrai si `remote` ne contient pas déjà tout ce que l'appareil possède. */
export async function differsFrom(remote: Backup): Promise<boolean> {
  const local = await exportAll()
  const rc = new Map((remote.campaigns ?? []).map((c) => [c.id, c.updatedAt]))
  if (local.campaigns.some((c) => !(rc.get(c.id)! >= c.updatedAt))) return true
  const rw = new Set((remote.worlds ?? []).map(wkey))
  if (local.worlds.some((w) => !rw.has(wkey(w)))) return true
  const rch = new Set((remote.characters ?? []).map((c) => c.id))
  if (local.characters.some((c) => !rch.has(c.id))) return true
  const rd = remote.deleted ?? {}
  return Object.entries(local.deleted ?? {}).some(([k, t]) => !(rd[k] >= t))
}

/** Exécute `fn` sans signaler de modification locale (import venant de la synchro). */
export async function quietly<T>(fn: () => Promise<T>): Promise<T> {
  muted++
  try {
    return await fn()
  } finally {
    muted--
  }
}

export function downloadJson(data: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
