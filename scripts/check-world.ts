/**
 * Contrôle d'un monde en ligne de commande (même rapport qu'à l'import dans l'app).
 * Usage : npx tsx scripts/check-world.ts <dossier de .md | monde.json>
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { parseWorldJson, parseWorldMarkdown, validateWorld, countByType } from '../src/engine/world'

const target = process.argv[2]
if (!target) {
  console.error('Usage : npx tsx scripts/check-world.ts <dossier | monde.json>')
  process.exit(2)
}
const world = statSync(target).isDirectory()
  ? parseWorldMarkdown(readdirSync(target).filter((f) => f.endsWith('.md')).sort().map((f) => readFileSync(join(target, f), 'utf8')))
  : parseWorldJson(JSON.parse(readFileSync(target, 'utf8')))
const report = validateWorld(world)
console.log(`Monde : ${world.name}`)
console.log('Éléments :', countByType(world))
for (const i of report.issues) console.log(`${i.level === 'erreur' ? 'ERREUR' : 'avert.'} ${i.id ?? ''} ${i.text}`)
console.log(report.ok ? 'Import possible.' : 'Import refusé : corriger les erreurs.')
process.exit(report.ok ? 0 : 1)
