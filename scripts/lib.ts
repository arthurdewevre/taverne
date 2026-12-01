/** Outils communs aux scripts en ligne de commande (joueur de test, scénarios). */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { parseWorldJson, parseWorldMarkdown } from '../src/engine/world'
import type { Campaign, WorldBible } from '../src/engine/types'
import { DEFAULT_SETTINGS } from '../src/game/settings'
import type { Settings } from '../src/game/settings'
import { aiConfig } from '../src/game/settings'
import type { GameDeps } from '../src/game/turn'

export function arg(name: string, def: string): string {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def
}

export function loadWorld(path: string): WorldBible {
  const w = statSync(path).isDirectory()
    ? parseWorldMarkdown(readdirSync(path).filter((f) => f.endsWith('.md')).sort().map((f) => readFileSync(join(path, f), 'utf8')))
    : parseWorldJson(JSON.parse(readFileSync(path, 'utf8')))
  return { ...w, id: 'monde-test' }
}

/** Clé lue dans ANTHROPIC_API_KEY, sinon dans app/.env.local (ligne ANTHROPIC_API_KEY=…, fichier ignoré par git). */
export function apiKey(): string {
  let k = process.env.ANTHROPIC_API_KEY
  if (!k && existsSync('.env.local')) k = /^\s*ANTHROPIC_API_KEY\s*=\s*(\S+)/m.exec(readFileSync('.env.local', 'utf8'))?.[1]
  if (k && /^sk-ant-/.test(k)) process.env.ANTHROPIC_API_KEY = k
  else k = undefined
  if (!k) {
    console.error('Clé introuvable : définis ANTHROPIC_API_KEY ou écris « ANTHROPIC_API_KEY=sk-ant-… » dans app/.env.local.')
    process.exit(2)
  }
  return k
}

export function makeDeps(camp: Campaign, world: WorldBible, patch: Partial<Settings> = {}): GameDeps {
  const settings: Settings = { ...DEFAULT_SETTINGS, ...patch }
  return { cfg: aiConfig(settings, apiKey()), settings, world, camp }
}
