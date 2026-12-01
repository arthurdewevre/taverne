/**
 * Mondes prédéfinis livrés avec l'app (fichiers Markdown au format du modèle).
 * Incrémenter BUILTIN_VERSION quand leur contenu change : une nouvelle version
 * est enregistrée, les campagnes existantes gardent la leur.
 */
import type { WorldBible } from '../engine/types'
import { parseWorldMarkdown } from '../engine/world'

export const BUILTIN_VERSION = 1

const files = import.meta.glob('./*/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

const THEMES: Record<string, string> = { sombrecloche: 'dark fantasy', helix: 'science-fiction', 'poussiere-rouge': 'western horrifique' }
const ORDER = ['sombrecloche', 'helix', 'poussiere-rouge']

export function builtinWorlds(): WorldBible[] {
  const byFolder: Record<string, { path: string; text: string }[]> = {}
  for (const [path, text] of Object.entries(files)) {
    const folder = path.split('/')[1]
    ;(byFolder[folder] = byFolder[folder] ?? []).push({ path, text })
  }
  return Object.entries(byFolder)
    .sort(([a], [b]) => ORDER.indexOf(a) - ORDER.indexOf(b))
    .map(([folder, list]) => {
      const w = parseWorldMarkdown(list.sort((a, b) => a.path.localeCompare(b.path)).map((x) => x.text))
      return { ...w, id: `monde-${folder}`, version: BUILTIN_VERSION, theme: THEMES[folder] ?? w.theme, builtin: true, createdAt: 0, updatedAt: 0 }
    })
}
