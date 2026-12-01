/**
 * Synchro automatique entre appareils via le Cloudflare Worker (voir README).
 *
 * Chaque synchro récupère d'abord la copie en ligne, la fusionne localement
 * (le plus récent gagne, les suppressions sont propagées), puis renvoie la
 * fusion si elle apporte quelque chose : aucun appareil n'écrase le travail
 * d'un autre. Déclenchée à l'ouverture, au retour sur l'app, toutes les
 * 2 minutes quand l'app est visible, et peu après chaque modification locale.
 * La clé API n'est jamais envoyée (elle ne fait pas partie de la sauvegarde).
 */
import { differsFrom, exportAll, getCampaign, importAll, onLocalChange, quietly } from './db'
import type { Backup } from './db'
import { useStore } from './store'

export interface SyncStatus {
  /** Date de la dernière synchro réussie. */
  at: number | null
  error: string | null
  running: boolean
}

const PREFIX = 'taverne-sync:'

/** Texte unique à coller sur un autre appareil : « taverne-sync:<url>#<jeton> ». */
export function syncConfigString(url: string, token: string): string {
  return `${PREFIX}${url}#${token}`
}
export function parseSyncConfig(text: string): { url: string; token: string } | null {
  const t = text.trim()
  if (!t.startsWith(PREFIX)) return null
  const rest = t.slice(PREFIX.length)
  const i = rest.lastIndexOf('#')
  const url = rest.slice(0, i).trim()
  const token = rest.slice(i + 1).trim()
  return i > 0 && /^https?:\/\/\S+$/.test(url) && token.length >= 8 ? { url, token } : null
}

function endpoint(url: string): string {
  return url.trim().replace(/\/+$/, '') + '/backup'
}

let current: Promise<void> | null = null
let again = false

function setStatus(patch: Partial<SyncStatus>): void {
  const s = useStore.getState()
  useStore.setState({ sync: { ...s.sync, ...patch } })
}

/** Lance une synchro (ou en programme une autre si une est déjà en cours). */
export function syncNow(): Promise<void> {
  if (current) {
    again = true
    return current
  }
  current = run().finally(() => {
    current = null
    if (again) {
      again = false
      void syncNow()
    }
  })
  return current
}

async function run(): Promise<void> {
  const { settings } = useStore.getState()
  if (!settings.syncUrl || !settings.syncToken) return
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return
  const headers = { authorization: `Bearer ${settings.syncToken}` }
  setStatus({ running: true })
  try {
    const r = await fetch(endpoint(settings.syncUrl), { headers, cache: 'no-store' })
    if (r.status === 401) throw new Error('jeton refusé par le serveur')
    if (!r.ok) throw new Error(`erreur ${r.status}`)
    const remote = (await r.json()) as Backup
    const res = await quietly(() => importAll(remote))
    if (await differsFrom(remote)) {
      const w = await fetch(endpoint(settings.syncUrl), { method: 'PUT', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(await exportAll()) })
      if (!w.ok) throw new Error(w.status === 413 ? 'sauvegarde trop grosse pour le serveur' : `envoi : erreur ${w.status}`)
    }
    if (res.campaigns || res.worlds || res.characters || res.deleted) await refreshOpenCampaign()
    setStatus({ at: Date.now(), error: null, running: false })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    setStatus({ error: /fetch|network|load failed/i.test(msg) ? 'serveur injoignable' : msg, running: false })
  }
}

/** Si la partie ouverte a été jouée plus loin sur un autre appareil, recharge-la. */
async function refreshOpenCampaign(): Promise<void> {
  const s = useStore.getState()
  if (s.camp) {
    const fresh = await getCampaign(s.camp.id)
    if (!fresh) {
      s.closeCampaign()
      s.notify('Cette partie a été supprimée sur un autre appareil.')
      return
    }
    if (fresh.updatedAt > s.camp.updatedAt) {
      useStore.setState({ camp: fresh })
      s.notify('Partie mise à jour depuis un autre appareil.')
    }
  }
  useStore.getState().touch()
}

let started = false

/** Branche les déclencheurs automatiques (appelé une fois au démarrage). */
export function startAutoSync(): void {
  if (started) return
  started = true
  let timer: ReturnType<typeof setTimeout> | null = null
  const soon = (ms: number) => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      void syncNow()
    }, ms)
  }
  onLocalChange(() => soon(8000))
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') soon(300)
    else if (timer) {
      // L'app passe en arrière-plan : envoie tout de suite ce qui attendait
      clearTimeout(timer)
      timer = null
      void syncNow()
    }
  })
  window.addEventListener('online', () => soon(1000))
  setInterval(() => {
    if (document.visibilityState === 'visible') void syncNow()
  }, 120_000)
  let lastCfg = ''
  useStore.subscribe((s) => {
    const cfg = `${s.settings.syncUrl}#${s.settings.syncToken}`
    if (cfg !== lastCfg) {
      lastCfg = cfg
      soon(800)
    }
  })
}
