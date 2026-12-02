import { describe, expect, it } from 'vitest'
import { eraOf, lookFor } from './figures'

describe('figurines selon l’époque du monde', () => {
  it('déduit l’époque du genre du monde', () => {
    expect(eraOf('science-fiction')).toBe('sf')
    expect(eraOf('western horrifique')).toBe('western')
    expect(eraOf('dark fantasy')).toBe('fantasy')
    expect(eraOf(undefined)).toBe('fantasy')
  })

  it('habille un personnage de science-fiction en combinaison, arme à feu à distance', () => {
    const f = lookFor({ name: 'Viktor', side: 'joueur', isPlayer: true, ac: 15, attacks: [{ name: 'Pistolet à aiguilles', range: 12 }], era: 'sf' })
    expect(f.outfit).toBe('combinaison')
    expect(f.weapon).toBe('pistolet')
    expect(f.extras).toContain('casque_spatial')
    expect(f.helmet).toBe(false)
  })

  it('donne chapeau unique et fusil à un western, et garde le couvre-chef de la fiche', () => {
    const f = lookFor({ name: 'Abigail', side: 'joueur', isPlayer: true, ac: 14, attacks: [{ name: 'Fusil à levier', range: 12 }], text: 'chapeau melon', era: 'western' })
    expect(f.weapon).toBe('fusil')
    expect(f.outfit).toBe('cache_poussiere')
    expect(f.extras.filter((e) => ['chapeau', 'melon', 'haut_de_forme'].includes(e))).toEqual(['melon'])
  })

  it('reconnaît le bestiaire et les PNJ des mondes livrés', () => {
    expect(lookFor({ name: 'Drone', side: 'ennemi', ac: 15, attacks: [], refId: 'monstre:drone-de-securite', era: 'sf' }).body).toBe('drone')
    expect(lookFor({ name: 'ORACLE', side: 'allie', ac: 15, attacks: [], refId: 'pnj:oracle', era: 'sf' }).body).toBe('ia')
    const jeb = lookFor({ name: 'Jeb le Borgne', side: 'ennemi', ac: 13, attacks: [{ name: 'Fusil à levier', range: 12 }], refId: 'pnj:jeb-le-borgne', era: 'western' })
    expect(jeb.extras).toContain('bandeau')
    expect(jeb.weapon).toBe('fusil')
  })

  it('ne change rien aux mondes de fantasy', () => {
    const f = lookFor({ name: 'Odéric', side: 'joueur', isPlayer: true, ac: 16, attacks: [{ name: 'Épée longue', range: 1 }] })
    expect(f.weapon).toBe('epee')
    expect(f.outfit).toBe('armure')
    expect(f.extras).not.toContain('chapeau')
  })
})
