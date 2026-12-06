// Offensive usernames (developer, 2026-12-05: a player picked a slur as their username and the game let them).
//
// The `obscenity` library (MIT) knows English profanity and slurs and how people disguise them, but it is built for
// chat: a word is matched at a word's edge, and an underscore between letters hides it. Usernames have no spaces
// ("xx_word_xx", "theword", "w_o_r_d"), so a name is checked in four forms:
//   1. as typed, and with _ read as spaces           -> obscenity (careful about innocent words: "assassin", "Sussex")
//   2. squashed: lower case, _ removed, leetspeak undone (1 i, 0 o, 3 e, 4 a, 5 s, 7 t, 8 b, 6/9 g)
//   3. squashed with repeated letters collapsed ("fuuuck" -> "fuck")
//   4. forms 2 and 3 against ANYWHERE below: slurs and strong words that don't hide inside innocent words, so they
//      count anywhere in a name. Words that do ("spic" in spicy, "coon" in raccoon, "dick" in Dickens, "rape" in grape,
//      "paki" in Pakistan, "cock" in cocktail) are left to obscenity's careful check.
// The n-word is a pattern, not a word, so the country Niger and the Niger River stay allowed.
//
// This file names offensive words on purpose: it is the list the filter blocks.
import { RegExpMatcher, englishDataset, englishRecommendedTransformers } from 'obscenity'

const matcher = new RegExpMatcher({ ...englishDataset.build(), ...englishRecommendedTransformers })

const ANYWHERE = [
  // slurs
  'faggot', 'fagot', 'tranny', 'retard', 'kike', 'chink', 'gook', 'wetback', 'beaner', 'raghead', 'towelhead', 'jigaboo',
  'porchmonkey', 'spastic', 'dyke', 'hitler', 'kkk', 'whitepower', 'heilhitler', 'siegheil',
  // strong words
  'fuck', 'fuk', 'shit', 'cunt', 'twat', 'whore', 'slut', 'bitch', 'pussy', 'penis', 'vagina', 'dildo', 'porn', 'jizz',
  'wank', 'pedophile', 'paedophile', 'molest', 'incest', 'rapist', 'motherf', 'buttplug',
]
// Innocent names that hold a blocked word, taken out of the name before any check (lower case)
const ALLOWED_INSIDE = [/scunthorpe/g, /therapist/g, /shi+take/g, /fuku/g, /penistone/g, /[aeiou]shita/g] // the last: Matsushita, Yoshitaka
// Two g's, or one g then a (and an end, h, s or z), or one g then uh. One g then "er" is the country Niger, allowed
const N_WORD = /n+i+g{2,}|n+i+g+a+(?:h|s|z|$)|n+i+g+u+h/
// "nazi", but not the names Nazir, Nazim, Nazia, Nazih
const NAZI = /nazi(?![rmah])/

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '6': 'g', '9': 'g' }
const squash = (name: string) => name.toLowerCase().replace(/_/g, '').replace(/[0-9]/g, (d) => LEET[d] ?? d)
const collapse = (s: string) => s.replace(/(.)\1+/g, '$1')

/** Whether a username holds a slur or strong profanity, however it is spelled. */
export function offensive(raw: string): boolean {
  // the innocent words come out first, so no check below sees them
  let name = raw.toLowerCase()
  for (const ok of ALLOWED_INSIDE) name = name.replace(ok, '_')
  if (matcher.hasMatch(name) || matcher.hasMatch(name.replace(/_/g, ' '))) return true
  const forms = [squash(name), collapse(squash(name))]
  if (forms.some((f) => N_WORD.test(f) || NAZI.test(f))) return true
  // each word also with its doubled letters collapsed, to match a collapsed name (not "kkk", which would become "k")
  const words = ANYWHERE.flatMap((w) => (collapse(w).length >= 4 ? [w, collapse(w)] : [w]))
  return forms.some((f) => words.some((w) => f.includes(w)) || matcher.hasMatch(f))
}
