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
}
export async function deleteCampaign(id: string): Promise<void> {
  await (await db()).delete('campaigns', id)
}

// --- Mondes (chaque version est conservée : une campagne indique la version utilisée)
const wkey = (w: { id: string; version: number }) => `${w.id}@${w.version}`

export async function saveWorld(w: WorldBible): Promise<void> {
  await (await db()).put('worlds', JSON.parse(JSON.stringify(w)) as WorldBible, wkey(w))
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
}

// --- Personnages enregistrés
export async function listCharacters(): Promise<Character[]> {
  return (await (await db()).getAll('characters')).sort((a, b) => b.createdAt - a.createdAt)
}
export async function saveCharacter(c: Character): Promise<void> {
  await (await db()).put('characters', JSON.parse(JSON.stringify(c)) as Character)
}
export async function deleteCharacter(id: string): Promise<void> {
  await (await db()).delete('characters', id)
}

// --- Sauvegarde / restauration
export interface Backup {
  app: 'taverne'
  version: 1
  exportedAt: number
  campaigns: Campaign[]
  worlds: WorldBible[]
  characters: Character[]
}

export async function exportAll(): Promise<Backup> {
  const d = await db()
  return { app: 'taverne', version: 1, exportedAt: Date.now(), campaigns: await d.getAll('campaigns'), worlds: (await d.getAll('worlds')).filter((w) => !w.builtin), characters: await d.getAll('characters') }
}

/** Fusionne une sauvegarde : l'élément le plus récent gagne. */
export async function importAll(b: Backup): Promise<{ campaigns: number; worlds: number; characters: number }> {
  if (b?.app !== 'taverne') throw new Error('Fichier de sauvegarde non reconnu')
  const d = await db()
  let nc = 0
  for (const c of b.campaigns ?? []) {
    const cur = await d.get('campaigns', c.id)
    if (!cur || cur.updatedAt <= c.updatedAt) {
      await d.put('campaigns', c)
      nc++
    }
  }
  for (const w of b.worlds ?? []) await d.put('worlds', w, wkey(w))
  for (const c of b.characters ?? []) await d.put('characters', c)
  return { campaigns: nc, worlds: b.worlds?.length ?? 0, characters: b.characters?.length ?? 0 }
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

// --- Synchro optionnelle (Cloudflare Worker + KV, voir README)
export async function syncPush(url: string, token: string): Promise<void> {
  const r = await fetch(url.replace(/\/$/, '') + '/backup', { method: 'PUT', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(await exportAll()) })
  if (!r.ok) throw new Error(`Synchro : erreur ${r.status}`)
}

export async function syncPull(url: string, token: string): Promise<ReturnType<typeof importAll>> {
  const r = await fetch(url.replace(/\/$/, '') + '/backup', { headers: { authorization: `Bearer ${token}` } })
  if (!r.ok) throw new Error(`Synchro : erreur ${r.status}`)
  return importAll((await r.json()) as Backup)
}
