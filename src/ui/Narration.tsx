/** Rendu de la narration : paragraphes, noms du joueur et des PNJ colorés, onomatopées. */
import type { ReactNode } from 'react'

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function Narration({ text, playerName, npcNames }: { text: string; playerName: string; npcNames: string[] }) {
  const names = [playerName, ...npcNames].filter((n) => n && n.length >= 3)
  // Prénoms seuls aussi (« Bertille » pour « Bertille l'aubergiste »)
  const parts = new Set<string>()
  for (const n of names) {
    parts.add(n)
    const first = n.split(/\s+/)[0]
    if (first.length >= 4 && !/^(le|la|les|maître|mère|frère|sœur|père|dame|capitaine|baron|princesse|commandeur)$/i.test(first)) parts.add(first)
  }
  const sorted = [...parts].sort((a, b) => b.length - a.length).map(escapeRe)
  const firstOfPlayer = playerName.split(/\s+/)[0]
  const re = new RegExp(`(${[...sorted, "\\b[A-ZÀ-Ý]{3,}(?:[- ][A-ZÀ-Ý]{2,})*\\s?!"].join('|')})`, 'g')
  const paragraphs = text
    .split(/\n\s*\n|\n/)
    .map((p) => p.trim())
    .filter(Boolean)
  return (
    <div className="narration">
      {paragraphs.map((p, i) => {
        const out: ReactNode[] = []
        let last = 0
        let m: RegExpExecArray | null
        re.lastIndex = 0
        while ((m = re.exec(p))) {
          if (m.index > last) out.push(p.slice(last, m.index))
          const tok = m[0]
          if (/!$/.test(tok) && tok === tok.toUpperCase()) out.push(<span key={m.index} className="onomato">{tok}</span>)
          else if (tok === playerName || tok === firstOfPlayer) out.push(<span key={m.index} className="pc">{tok}</span>)
          else out.push(<span key={m.index} className="npc">{tok}</span>)
          last = m.index + tok.length
        }
        if (last < p.length) out.push(p.slice(last))
        return <p key={i}>{out}</p>
      })}
    </div>
  )
}
