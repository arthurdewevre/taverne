/** Panneau personnage : onglets Personnage (relations, compétences, quêtes, inventaire, grimoire) et Maître du jeu. */
import { useState } from 'react'
import { useStore } from '../store'
import { abilityMod, armorClass, equippedWeapons, findSkill, skillCap, skillModifier, SKILLS, xpForNext } from '../engine/rules'
import type { EquipSlot, Item, NpcState } from '../engine/types'
import { SPELL_SCHOOLS } from '../engine/types'
import { gmChat } from '../game/gmchat'
import { timeLabel } from '../engine/state'
import { initials } from '../engine/content'

const SLOT_LABEL: Record<EquipSlot, string> = { tete: 'Tête', corps: 'Corps', bras: 'Bras', jambes: 'Jambes', cape: 'Cape', anneau1: 'Anneau', anneau2: 'Anneau', collier: 'Collier', main1: 'Arme 1', main2: 'Arme 2' }
const RARITY_LABEL: Record<string, string> = { basique: 'Basique', ameliore: 'Amélioré', rare: 'Rare', epique: 'Épique', legendaire: 'Légendaire' }

export function CharacterPanel({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<'perso' | 'mj'>('perso')
  return (
    <div className="overlay" onClick={onClose}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()}>
        <div className="row">
          <div className="tabs" style={{ flex: 1, marginBottom: 0 }}>
            <button className={tab === 'perso' ? 'on' : ''} onClick={() => setTab('perso')}>
              Personnage
            </button>
            <button className={tab === 'mj' ? 'on' : ''} onClick={() => setTab('mj')}>
              Maître du jeu
            </button>
          </div>
          <button className="btn icon ghost" onClick={onClose} aria-label="Fermer">
            ✕
          </button>
        </div>
        <div style={{ marginTop: 12 }}>{tab === 'perso' ? <Sheet /> : <GmChat />}</div>
      </aside>
    </div>
  )
}

function Sheet() {
  const camp = useStore((s) => s.camp)!
  useStore((s) => s.rev)
  const [sub, setSub] = useState<'relations' | 'competences' | 'quetes' | 'inventaire' | 'grimoire'>('relations')
  const c = camp.state.character
  const st = camp.state
  return (
    <div className="col">
      <div className="row" style={{ alignItems: 'center' }}>
        <div className="avatar" style={{ width: 64, height: 64, fontSize: '1.4em' }}>
          {c.portrait || initials(c.name)}
        </div>
        <div style={{ flex: 1 }}>
          <h2 style={{ margin: 0 }}>{c.name}</h2>
          <div className="muted small">
            {c.className} · {c.background}
          </div>
        </div>
      </div>
      <div className="small muted">{c.appearance}</div>
      <div>
        <div className="row small">
          <span>PV</span>
          <span className="spacer" />
          <span>
            {c.hp}/{c.maxHp}
          </span>
        </div>
        <div className="bar hp">
          <span style={{ width: `${(100 * c.hp) / Math.max(1, c.maxHp)}%` }} />
        </div>
      </div>
      {c.maxMp > 0 && (
        <div>
          <div className="row small">
            <span>PM</span>
            <span className="spacer" />
            <span>
              {c.mp}/{c.maxMp}
            </span>
          </div>
          <div className="bar mp">
            <span style={{ width: `${(100 * c.mp) / Math.max(1, c.maxMp)}%` }} />
          </div>
        </div>
      )}
      <div>
        <div className="row small">
          <span>NIV {c.level}</span>
          <span className="spacer" />
          <span>
            {c.xp}/{xpForNext(c.level)}
          </span>
        </div>
        <div className="bar">
          <span style={{ width: `${(100 * c.xp) / xpForNext(c.level)}%` }} />
        </div>
      </div>
      <div className="row small muted" style={{ gap: 14 }}>
        <span>CA {armorClass(c)}</span>
        <span>💰 {c.money}</span>
        <span>🍞 {c.resources.provisions}</span>
        <span>🕯 {c.resources.light} h</span>
        <span>➶ {c.resources.ammo}</span>
        <span>Fatigue {c.resources.fatigue}/5</span>
      </div>
      <div className="small muted">
        Jour {st.time.day}, {st.time.hour} h ({timeLabel(st.time.hour).toLowerCase()}) · {st.locationName}
        {c.conditions.length > 0 && ` · États : ${c.conditions.join(', ')}`}
      </div>
      <div className="row small" style={{ gap: 12 }}>
        {Object.entries(c.abilities).map(([k, v]) => (
          <span key={k}>
            <b>{k}</b> {v} ({abilityMod(v) >= 0 ? '+' : ''}
            {abilityMod(v)})
          </span>
        ))}
      </div>

      <div className="tabs">
        {(
          [
            ['relations', 'Relations'],
            ['competences', 'Compétences'],
            ['quetes', 'Quêtes'],
            ['inventaire', 'Inventaire'],
            ['grimoire', 'Grimoire'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} className={sub === k ? 'on' : ''} onClick={() => setSub(k)}>
            {l}
          </button>
        ))}
      </div>
      {sub === 'relations' && <Relations npcs={Object.values(st.npcs).filter((n) => n.kind !== 'monstre')} />}
      {sub === 'competences' && <Skills />}
      {sub === 'quetes' && <Quests />}
      {sub === 'inventaire' && <Inventory />}
      {sub === 'grimoire' && <Grimoire />}
    </div>
  )
}

const ATT_COLOR: Record<string, string> = { HOSTILE: 'var(--bad)', VINDICATIF: 'var(--bad)', MÉFIANT: 'var(--warn)', CRAINTIF: 'var(--warn)', NEUTRE: 'var(--muted)', CURIEUX: 'var(--npc)', AMICAL: 'var(--ok)', ATTACHÉ: 'var(--ok)', ADORÉ: 'var(--accent)', ÉPRIS: 'var(--accent)' }

function Relations({ npcs }: { npcs: NpcState[] }) {
  const alive = npcs.filter((n) => n.status !== 'mort')
  const dead = npcs.filter((n) => n.status === 'mort')
  if (!npcs.length) return <p className="muted">Personne de notable pour l'instant.</p>
  return (
    <div>
      {alive.map((n) => (
        <div key={n.id} className="list-item">
          <div style={{ flex: 1 }}>
            <div>
              {n.name} {n.inParty && <span className="badge">GROUPE</span>} {n.status === 'parti' && <span className="badge">PARTI</span>}
            </div>
            {n.opinion && <div className="small muted">{n.opinion}</div>}
          </div>
          <span className="badge" style={{ color: ATT_COLOR[n.attitude] }}>
            {n.attitude}
          </span>
        </div>
      ))}
      {dead.length > 0 && (
        <>
          <h3 style={{ marginTop: 16 }}>Mort</h3>
          {dead.map((n) => (
            <div key={n.id} className="list-item muted">
              ✝ {n.name}
            </div>
          ))}
        </>
      )}
    </div>
  )
}

function Skills() {
  const c = useStore((s) => s.camp)!.state.character
  const origins = [...new Set(SKILLS.map((s) => s.origin))]
  return (
    <div>
      {origins.map((o) => (
        <div key={o} style={{ marginBottom: 12 }}>
          <h3>{o}</h3>
          {SKILLS.filter((s) => s.origin === o).map((s) => {
            const st = c.skills[s.name] ?? { rank: 0, progress: 0 }
            const mod = skillModifier(c, s.name).mod
            return (
              <div key={s.name} className="row small" style={{ marginBottom: 4 }}>
                <span style={{ width: 150 }}>{s.name}</span>
                <span style={{ width: 34 }} className={mod >= 0 ? '' : 'error'}>
                  {mod >= 0 ? '+' : ''}
                  {mod}
                </span>
                <div className="bar" style={{ flex: 1, minWidth: 60 }}>
                  <span style={{ width: `${(100 * st.progress) / skillCap(st.rank)}%` }} />
                </div>
                <span className="muted" style={{ width: 44, textAlign: 'right' }}>
                  {st.progress}/{skillCap(st.rank)}
                </span>
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}

function Quests() {
  const st = useStore((s) => s.camp)!.state
  const active = st.quests.filter((q) => q.status === 'active')
  const doneQ = st.quests.filter((q) => q.status !== 'active')
  return (
    <div>
      {active.length === 0 && <p className="muted">Aucune quête active. Parle aux gens, fouille, écoute les rumeurs.</p>}
      {active.map((q) => {
        const clk = st.clocks.find((k) => k.id === q.clockId)
        return (
          <div key={q.id} className="list-item">
            <div style={{ flex: 1 }}>
              <b>{q.name}</b>
              <div className="small muted">{q.objective}</div>
              {clk && <Clock filled={clk.filled} segments={clk.segments} label={clk.steps?.[clk.filled]} />}
            </div>
          </div>
        )
      })}
      <h3 style={{ marginTop: 14 }}>Menaces</h3>
      {st.clocks
        .filter((k) => k.kind === 'menace')
        .map((k) => (
          <div key={k.id} className="list-item">
            <div style={{ flex: 1 }}>
              <div className={k.done ? 'error' : ''}>
                {k.name} {k.done && '— accomplie'}
              </div>
              <Clock filled={k.filled} segments={k.segments} />
            </div>
          </div>
        ))}
      <p className="small muted">Quêtes terminées : {doneQ.filter((q) => q.status === 'terminee').length}</p>
      {doneQ.map((q) => (
        <div key={q.id} className="small muted">
          {q.status === 'terminee' ? '✓' : '✗'} {q.name}
        </div>
      ))}
    </div>
  )
}

export function Clock({ filled, segments, label }: { filled: number; segments: number; label?: string }) {
  return (
    <div className="row small" style={{ gap: 4, marginTop: 4 }} title={`${filled}/${segments}`}>
      {Array.from({ length: segments }, (_, i) => (
        <span key={i} style={{ width: 16, height: 10, borderRadius: 3, border: '1px solid var(--line)', background: i < filled ? 'var(--accent-2)' : 'transparent' }} />
      ))}
      {label && <span className="muted"> prochaine étape : {label}</span>}
    </div>
  )
}

function Inventory() {
  const { camp, persist } = useStore()
  const c = camp!.state.character
  const weapons = equippedWeapons(c)
  const groups: [string, (i: Item) => boolean][] = [
    ['Armes', (i) => i.category === 'arme'],
    ['Armure', (i) => i.category === 'armure'],
    ['Bijoux', (i) => i.category === 'bijou'],
    ['Divers', (i) => !['arme', 'armure', 'bijou'].includes(i.category)],
  ]
  const isEquipped = (i: Item) => Object.values(c.equipment).includes(i.id)
  const toggle = (i: Item) => {
    if (camp!.state.combat) return
    const slot = (Object.entries(c.equipment).find(([, id]) => id === i.id)?.[0] as EquipSlot | undefined) ?? null
    if (slot) delete c.equipment[slot]
    else if (i.category === 'arme') c.equipment[c.equipment.main1 ? 'main2' : 'main1'] = i.id
    else if (i.slot && i.slot !== 'mains') {
      const target = i.slot === 'anneau1' && c.equipment.anneau1 ? 'anneau2' : i.slot
      c.equipment[target] = i.id
    } else return
    void persist()
  }
  return (
    <div>
      <div className="row small muted" style={{ gap: 14 }}>
        <span>💰 {c.money} pièces</span>
        <span>CA {armorClass(c)}</span>
        <span>Dégâts : {weapons.map((w) => w.damage ?? '1d2').join(' + ')}</span>
      </div>
      <div className="grid2" style={{ margin: '10px 0' }}>
        {(Object.keys(SLOT_LABEL) as EquipSlot[]).map((slot) => {
          const it = c.inventory.find((i) => i.id === c.equipment[slot])
          return (
            <div key={slot} className="small">
              <span className="muted">{SLOT_LABEL[slot]} :</span> {it ? `${it.name}${it.damage ? ` (${it.damage})` : ''}` : '—'}
            </div>
          )
        })}
      </div>
      {groups.map(([label, pred]) => {
        const items = c.inventory.filter(pred)
        if (!items.length) return null
        return (
          <div key={label}>
            <h3>{label}</h3>
            {items.map((i) => (
              <details key={i.id} className="list-item">
                <summary style={{ flex: 1 }}>
                  {i.name}
                  {i.quantity > 1 && ` ×${i.quantity}`} <span className="small muted">· {RARITY_LABEL[i.rarity]} · {i.kind ?? i.category} · {i.value} p.</span>
                  {isEquipped(i) && <span className="badge" style={{ marginLeft: 6 }}>ÉQUIPÉ</span>}
                </summary>
                <div className="small" style={{ marginTop: 6 }}>
                  {i.damage && <div>Dégâts : {i.damage}</div>}
                  {i.acBonus ? <div>CA +{i.acBonus}</div> : null}
                  {i.bonuses && <div>{Object.entries(i.bonuses).map(([k, v]) => `+${v} ${findSkill(k)?.name ?? k}`).join(', ')}</div>}
                  {i.drawback && <div className="muted">Contrepartie : {i.drawback}</div>}
                  {i.description && <div className="muted">{i.description}</div>}
                  {(i.category === 'arme' || (i.slot && i.slot !== 'mains')) && (
                    <button className="btn small" style={{ marginTop: 6 }} onClick={() => toggle(i)} disabled={!!camp!.state.combat}>
                      {isEquipped(i) ? 'Retirer' : 'Équiper'}
                    </button>
                  )}
                </div>
              </details>
            ))}
          </div>
        )
      })}
    </div>
  )
}

function Grimoire() {
  const c = useStore((s) => s.camp)!.state.character
  const [school, setSchool] = useState(SPELL_SCHOOLS[0])
  const ICON: Record<string, string> = { Destruction: '🔥', Restauration: '✚', Altération: '◈', Illusion: '◐', Invocation: '✶', Divination: '👁' }
  const spells = c.spells.filter((s) => s.school === school)
  return (
    <div className="row" style={{ alignItems: 'flex-start' }}>
      <div className="col" style={{ width: 48 }}>
        {SPELL_SCHOOLS.map((s) => (
          <button key={s} className={`btn icon ${s === school ? 'primary' : ''}`} title={s} aria-label={s} onClick={() => setSchool(s)}>
            {ICON[s]}
          </button>
        ))}
      </div>
      <div style={{ flex: 1 }}>
        <h3>{school}</h3>
        {spells.length === 0 && <p className="muted small">Aucun sort de cette école.</p>}
        {spells.map((s) => (
          <details key={s.id} className="list-item">
            <summary>
              {s.name} <span className="badge">{s.rank.toUpperCase()}</span> <span className="small muted">{s.dice !== '0' ? s.dice.toUpperCase() : ''} · {s.cost} PM</span>
            </summary>
            <div className="small muted">
              {s.description} Portée {s.range} cases{s.area ? `, zone ${s.area.shape} ${s.area.size}` : ''}
              {s.save ? `, sauvegarde ${s.save}` : ''}.
            </div>
          </details>
        ))}
      </div>
    </div>
  )
}

const SHORTCUTS: [string, string][] = [
  ['Faites-moi un résumé', 'Fais-moi un résumé de la campagne jusqu’ici.'],
  ['Corriger un souvenir', 'Je veux corriger un souvenir : '],
  ['Modifier mon personnage', 'Je voudrais modifier mon personnage : '],
  ['Gérer les quêtes', 'À propos des quêtes : '],
  ['Personnages et monstres', 'À propos des PNJ et monstres : '],
  ['Réécrire l’histoire', 'Je voudrais réécrire ce passage de l’histoire : '],
]

function GmChat() {
  const { camp, deps, persist, apiKey } = useStore()
  useStore((s) => s.rev)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const send = async (t: string) => {
    if (!t.trim() || busy) return
    setBusy(true)
    setErr(null)
    setText('')
    try {
      await gmChat(deps(), t)
      await persist()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
      setText(t)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="col">
      <p className="small muted">Discussion hors fiction avec le MJ : elle ne compte pas comme un tour. Le MJ peut corriger l’état à ta demande.</p>
      <div className="row">
        {SHORTCUTS.map(([l, t]) => (
          <button key={l} className="btn small" onClick={() => (t.endsWith(': ') ? setText(t) : void send(t))} disabled={busy || !apiKey}>
            {l}
          </button>
        ))}
      </div>
      <div className="col" style={{ gap: 10 }}>
        {camp!.gmChat.slice(-30).map((m, i) => (
          <div key={i} className={m.role === 'user' ? 'action-block' : 'gm-note'} style={{ whiteSpace: 'pre-wrap' }}>
            {m.text}
          </div>
        ))}
        {busy && (
          <div className="thinking">
            <span className="candle" /> Le MJ réfléchit<span className="dots" />
          </div>
        )}
        {err && <div className="error small">{err}</div>}
      </div>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          void send(text)
        }}
      >
        <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Parler au MJ…" style={{ flex: 1 }} />
        <button className="btn primary" disabled={busy || !text.trim()}>
          ➤
        </button>
      </form>
    </div>
  )
}
