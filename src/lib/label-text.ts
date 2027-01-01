/**
 * Reading label text: the shared preparation step for the diet checks (diet.ts)
 * and the allergen checks (allergen-scan.ts).
 *
 * Word edges are plain a-z/0-9 checks after folding, because JavaScript's \b
 * does not treat "é" as a letter.
 */
import { fold } from './allergens'
import { translateLabel } from './label-scripts'

/** Stands in for a word in letters we cannot read, so it is never overlooked. */
const UNREADABLE = ' unreadable '

/** "Émulsifiant : E 471 (bœuf)" -> "emulsifiant|e471|boeuf" */
export function toWords(text: string): string {
  return fold(
    translateLabel(text.normalize('NFKC'))
      .replace(/æ/gi, 'ae')
      .replace(/ł/gi, 'l')
      .replace(/[µμªº]/g, '')
      .replace(/[^\p{Script=Latin}\P{L}]+/gu, UNREADABLE),
  )
    .replace(/(?<![a-z])[a-z]{2,3}:(?=\S)/g, '|') // OFF locale prefix, "en:"
    .replace(/&/g, '-and-')
    .replace(/\d+(?:[.,]\d+)?\s*%/g, ' ') // "vegetable 20% stock"
    .replace(/[\s_'’`*-]+/g, '-')
    .replace(/[^a-z0-9-]+/g, '|')
    .replace(/-*\|[-|]*/g, '|')
    .replace(/(?<![a-z0-9])e-(\d{3,4}[a-f]?)(?![a-z0-9])/g, 'e$1')
    .replace(/(?<!omega|red)-\d+(?=-)/g, '') // "vegetable 20 stock"
}

export const START = '(?<![a-z0-9])'
export const END = '(?![a-z0-9])'

function wordPattern(word: string): string {
  const core = word.replace(/\*/g, '')
  const before = word.startsWith('*') ? '[a-z]*' : ''
  // Three letters or fewer get no plural guess ("ox", "mel", "ham").
  const after = word.endsWith('*') ? '[a-z]*' : core.length > 3 ? '(?:s|es)?' : ''
  return before + core + after
}

export function alternatives(words: string): string {
  return words
    .split(/\s+/)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map(wordPattern)
    .join('|')
}

/**
 * Cuts "may contain ..." clauses, which warn about factory traces, not
 * contents. Stops at the end of the sentence or bracket so a real ingredient
 * listed afterwards is still seen.
 */
export const TRACES_RE = new RegExp(
  '(?<![a-zà-ÿа-яα-ω])(?:' +
    [
      'kann\\b[^.;)\\n]*\\benthalten(?![a-z])',
      'kan\\b[^.;)\\n]*\\bbevatten(?![a-z])',
      '(?:' +
        [
          '(?:may|might)(?: also)? contain',
          'traces? (?:of|de)',
          'traces éventuelles',
          '(?:made|produced|packed|manufactured|prepared) in an? (?:factory|facility|kitchen|site|bakery|environment|plant)',
          'peu(?:t|vent) contenir',
          'présence (?:éventuelle|possible)',
          '(?:fabriqué|élaboré|produit|conditionné)e?s? dans une? (?:atelier|usine|site|unité|établissement)',
          'spuren von',
          'hergestellt in eine[mr]',
          'pu[oò] contenere',
          'tracce di',
          'prodotto in uno? stabilimento',
          'puede contener',
          'trazas de',
          'pode conter',
          'sporen van',
          'geproduceerd in een',
          'може да (?:съдържа|садржи|содржи)',
          'мо(?:же|жет|гут|жуть) (?:содержать|містити)',
          'возможн[а-я]* (?:содержание|наличие|присутствие)',
          '(?:следи|следы|сліди|трагови) (?:от|од)?',
          'μπορεί να περιέχ[α-ωά-ώ]*',
          'ενδέχεται να περιέχ[α-ωά-ώ]*',
          '(?:ίχνη|ιχνη)',
        ].join('|') +
        ')(?![a-zà-ÿа-яα-ω])[^.;)\\n]*',
    ].join('|') +
    ')',
  'gi',
)

export function withoutTraces(text: string): string {
  return text.replace(TRACES_RE, ' ')
}
