/** Taille du contexte fixe (résumé + index du monde) envoyé et mis en cache à chaque tour. */
import { arg, loadWorld } from './lib'
import { worldIndex, worldSummary } from '../src/engine/world'
const w = loadWorld(arg('monde', 'src/worlds/sombrecloche'))
const a = worldSummary(w).length
const b = worldIndex(w).length
console.log(`Résumé : ${a} caractères, index : ${b} caractères, soit environ ${Math.round((a + b) / 3.3)} jetons mis en cache.`)
