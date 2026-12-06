// Offensive usernames (developer, 2026-12-05). The disguises are built from the filter's own word lists, so this file
// doesn't spell slurs out; the innocent names are real names and places that hold a blocked word by accident.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { englishDataset } from 'obscenity'
import { offensive } from '../src/names.js'
import { nameProblem } from '../src/users.js'

const LIB = [...new Set(englishDataset.build().blacklistedTerms.map((t) => englishDataset.getPayloadWithPhraseMetadata({ termId: t.id, startIndex: 0, endIndex: 0, matchLength: 0 }).phraseMetadata?.originalWord as string | undefined))]
  .filter((w): w is string => !!w && /^[a-z]+$/.test(w))
// The words that count anywhere in a name (the ones the library only finds as whole words)
const STRONG = ['fuck', 'shit', 'cunt', 'twat', 'whore', 'slut', 'bitch', 'tranny', 'faggot', 'retard', 'kike', 'chink', 'wetback', 'spastic']
const nword = ['n', 'i', 'g', 'g', 'e', 'r'].join('')
const leet = (w: string) => w.replace(/i/g, '1').replace(/o/g, '0').replace(/e/g, '3').replace(/a/g, '4')

describe('Offensive usernames', () => {
  it('blocks every word in the list on its own', () => {
    for (const w of LIB) assert.ok(offensive(w), `${w.length}-letter word ${w.slice(0, 1)}… let through`)
  })
  it('blocks the strong words and slurs however they are disguised', () => {
    for (const w of [...STRONG, nword, nword.slice(0, 5) + 'a']) {
      for (const form of [w, w.toUpperCase(), `xx${w}xx`, `the${w}`, `${w}123`, w.split('').join('_'), leet(w), w.replace(/(.)/, '$1$1$1'), `i_am_a_${w}`]) {
        assert.ok(offensive(form), `a disguise of ${w.slice(0, 1)}… (${form.length} chars) let through`)
      }
    }
  })
  it('lets innocent names through', () => {
    const ok = ['Scunthorpe', 'grasshopper', 'classic_gamer', 'assassin', 'bass_player', 'Dickens', 'Cockburn', 'analyst', 'therapist',
      'Sussex', 'cumulus', 'Hancock', 'Arsenal_fan', 'butterfly', 'kelowna_kid', 'Niger_River', 'Niger', 'spicy_nachos', 'Raccoon', 'tycoon',
      'Explorer99', 'documents', 'cocktail', 'Pakistan', 'grape_juice', 'drapes', 'Nazir', 'Nazim_K', 'shiitake', 'Fukuoka', 'map_hunter',
      'Matsushita', 'title', 'Scrapbook', 'Peacock', 'Hitchcock', 'saskatoon', 'Penistone']
    for (const n of ok) assert.equal(offensive(n), false, n)
  })
  it('nameProblem refuses them with a plain sentence', () => {
    assert.equal(nameProblem(`the_${STRONG[0]}`), "That name isn't allowed. Pick another.")
    assert.equal(nameProblem('map_hunter'), null)
  })
})
