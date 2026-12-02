import { describe, expect, it } from 'vitest'
import { ambienceFor, sceneryFor } from './scenery'

describe('décor du plateau selon le lieu', () => {
  it('lit la description du combat écrite par le MJ', () => {
    expect(sceneryFor('Une ruelle sur pilotis, de nuit', '', 'fantasy')).toBe('marais')
    expect(sceneryFor("La salle commune de l'auberge", '', 'fantasy')).toBe('taverne')
    expect(sceneryFor('Une clairière au cœur de la forêt', '', 'fantasy')).toBe('foret')
    expect(sceneryFor('La crypte sous l’abbaye', '', 'fantasy')).toBe('crypte')
    expect(sceneryFor('Coursive du secteur 4', '', 'sf')).toBe('station')
    expect(sceneryFor('La galerie profonde', 'La mine de la Veine', 'western')).toBe('mine')
  })

  it('se rabat sur le lieu courant puis sur l’époque du monde', () => {
    expect(sceneryFor('Embuscade', 'Les Docks de forage ; zone industrielle', 'sf')).toBe('station')
    expect(sceneryFor('Embuscade', '', 'western')).toBe('desert')
    expect(sceneryFor('Embuscade', '', 'fantasy')).toBe('plaine')
  })

  it('ne prend que des mots entiers', () => {
    // « était » ne contient pas « étai » (mine), « s'égare » pas « gare » (désert)
    expect(sceneryFor('Il était perdu et s’égare dans la forêt', '', 'fantasy')).toBe('foret')
  })

  it('respecte un décor forcé dans les réglages, et l’ancien réglage « Pierre »', () => {
    expect(ambienceFor('station', 'Une clairière', '', 'fantasy').id).toBe('station')
    expect(ambienceFor('pierre', 'Une clairière', '', 'fantasy').id).toBe('crypte')
    expect(ambienceFor('auto', 'Une clairière', '', 'fantasy').id).toBe('foret')
  })
})
