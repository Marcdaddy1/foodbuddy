/**
 * Reading a printed ingredients list: splitting it into ingredients, and
 * deciding whether we recognise what an ingredient is.
 *
 * Pure and deterministic. Conservative by design (CLAUDE.md hard rule #2):
 * every word must be accounted for, or the ingredient is unknown.
 */
import { allergensNamedIn, withoutWarnings } from '../allergen-scan'
import { isUnderstood } from '../diet'
import { hasUnreadableLetters, translateLabel } from '../label-scripts'
import { alternatives, END, START, toWords, withoutTraces } from '../label-text'

/* ---------------------------------------------------------------------------
 * Splitting
 * ------------------------------------------------------------------------- */

export interface LabelEntry {
  /** The ingredient alone: "Seasoning". */
  name: string
  /** As printed, contents included: "Seasoning (salt, sugar)". */
  text: string
  contents: LabelEntry[]
  /** False when a bracket never closed, so we cannot tell where contents end. */
  closed: boolean
}

/** Sentences about the label, not ingredients. Kept exact: this hides text. */
const NOTICE_RE = new RegExp(
  [
    '(?:for )?allergens?,? (?:including cereals containing gluten,? )?(?:please )?see (?:the )?ingredients? (?:listed |highlighted |shown |printed )?in (?:bold|capitals?|capital letters|upper ?case)',
    'see (?:the )?ingredients? (?:listed |highlighted |shown |printed )?in (?:bold|capitals?|capital letters|upper ?case)',
    'allerg(?:en|y) (?:advice|information)(?: for allergens)?\\s*:?', // the heading only, never what follows
    'see (?:the )?ingredients? list',
    '(?<!not )(?<!un)\\bsuitable for (?:vegetarians?|vegans?)(?: (?:and|&) (?:vegetarians?|vegans?))?',
  ].join('|'),
  'gi',
)

const MAX_DEPTH = 8

/** Splits a label into ingredients, keeping bracketed contents with their owner. */
export function parseIngredientText(raw: string): LabelEntry[] {
  const text = withoutTraces(withoutWarnings(raw))
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/&(?:nbsp|quot);/gi, ' ')
    .replace(NOTICE_RE, ' . ')
  let at = 0

  const isSeparator = (): boolean => {
    const c = text[at]
    const next = text[at + 1] ?? ' '
    if (c === ';' || c === '•' || c === '·') return true
    if (c === ',') return !(/\d/.test(text[at - 1] ?? '') && /\d/.test(next)) // "6,5%"
    if (c !== '.') return false
    // A sentence end, but not the dot in "L. bulgaricus" or "2.5%".
    return /[\s)\]]/.test(next) && !/(?:^|[^\p{L}])\p{L}$/u.test(text.slice(Math.max(0, at - 2), at))
  }

  const readList = (depth: number): { entries: LabelEntry[]; closed: boolean } => {
    const entries: LabelEntry[] = []
    let name = ''
    let contents: LabelEntry[] = []
    let closed = true
    let start = at

    const finish = () => {
      const printed = text.slice(start, at)
      if (/\p{L}/u.test(name)) {
        // "Salt and pepper" is two ingredients, unless contents belong to one.
        const names = contents.length > 0 ? [name] : name.split(/\s+and\s+/i)
        for (const n of names.map(tidy).filter((n) => /\p{L}/u.test(n))) {
          entries.push({ name: n, text: names.length > 1 ? n : tidy(printed), contents, closed })
        }
      } else {
        entries.push(...contents)
      }
      name = ''
      contents = []
      closed = true
    }

    while (at < text.length) {
      const c = text[at]
      if (/[([{]/.test(c) && depth < MAX_DEPTH) {
        at++
        const inner = readList(depth + 1)
        contents = [...contents, ...inner.entries]
        closed = closed && inner.closed
        name += ' '
        continue
      }
      if (/[)\]}]/.test(c)) {
        if (depth > 0) {
          finish()
          at++
          return { entries, closed: true }
        }
        name += ' ' // a stray closing bracket
      } else if (isSeparator()) {
        finish()
        start = at + 1
      } else {
        name += c
      }
      at++
    }
    finish()
    return { entries, closed: depth === 0 }
  }

  return readList(0).entries
}

const tidy = (s: string) =>
  s.replace(/_/g, '').replace(/\s+/g, ' ').replace(/^[\s:*•-]+|[\s:*•.-]+$/g, '').trim()

/* ---------------------------------------------------------------------------
 * Words
 * ------------------------------------------------------------------------- */

/**
 * Foods and additives the diet word list does not cover, in the languages our
 * labels arrive in. Same notation as allergen-scan.ts.
 *
 * Only add a word when the plain food holds none of the 14 allergens, or when
 * allergen-scan.ts already names the one it holds. Leave out anything a maker
 * could put several things in: base, mousse, blend, starch, "cereals".
 */
const KNOWN_FOODS = `
  cocoa-mass cocoa-solid cocoa-liquor cacao-mass cacao coffee maple corn gooseberry gooseberries sweetcorn
  golden-syrup potato-starch corn-starch maize-starch rice-starch tapioca-starch pea-starch
  savoy-cabbage chinese-leaf broad-bean navy-bean mung-bean butter-bean flax nigella cassia salvia-hispanica
  chicory-root sweet-potato passion-fruit chillipepper chilipepper citronella elderflower beansprout
  oligofructose yolk egg-yolk egg-white wheatberry wheatberries wholewheat rennet lactase
  lactic-ferment ferments-lactiques culture lactobacillus bifidobacterium bifidobacteria streptococcus bulgaricus
  thermophilus acidophilus bifidus lactis casei rhamnosus
  e\\d{3,4}[a-z]? mono-and-diglyceride diglyceride monoglyceride aspartame acesulfame sucralose saccharin neotame
  vanillin polyphosphate triphosphate pyrophosphate tricalcium-phosphate tricalcium trisodium dipotassium disodium
  monosodium silicon-dioxide titanium-dioxide carbon-dioxide carbonic propionate erythorbate lactate gluconate
  glucono-delta-lactone inosinate guanylate glutamate ribonucleotide ammonium phospholipid caffeine taurine
  methylcellulose carboxymethyl hydroxypropyl methyl-cellulose polydextrose gellan konjac carob iodide iodate
  pantothenic pyridoxine cyanocobalamin selenium cysteine norbixin bixin nigari glycerol glycerine glycerin
  steviol-glycoside steviol plant-stanol stanol plant-sterol sterol ester
  (?:vitamine?|niacine?|riboflavine?|thiamine?|folic-acid|acide-folique)(?:-[abcdek]\\d{0,2})? b\\d{1,2} d2 d3

  eau sucre sel pomme-de-terre pommes-de-terre fecule-de-pomme-de-terre huile colza tournesol palme palmiste karite
  noix-de-coco pate-de-cacao beurre-de-cacao sirop-de-glucose sirop-de-riz amidon-de-mais amidon-de-riz farine-de-riz
  farine-de-mais farine-de-pois riz mais pois vinaigre ail oignon persil poivre poivron tomate carotte epinard citron
  citronnelle pomme framboise fraise miel datte dattes pate-de-dattes legume legumes-racines panais
  emulsifiant epaississant gelifiant stabilisant conservateur colorant antioxydant acidifiant correcteur-d-acidite
  poudre-a-lever acide-citrique acide-ascorbique pectine pectines carbonate-de-sodium

  wasser trinkwasser zucker salz speisesalz meersalz jodsalz kartoffel* reis mais maisstarke maismehl reismehl
  reisstarke palmol palmfett rapsol sonnenblumenol sonnenblumenkern* sheaol sheafett pflanzenol kokosfett kokosol
  kakaobutter kakaomasse kakaopulver kakao traubenzucker glukosesirup glucosesirup invertzucker*
  backtriebmittel sauerungsmittel citronensaure zitronensaure ascorbinsaure emulgator* verdickungsmittel geliermittel
  stabilisator* farbstoff* antioxidationsmittel konservierungsstoff* feuchthaltemittel sussungsmittel saureregulator*
  pfeffer paprika zwiebel* knoblauch* tomatenmark karotten mohren zitronensaft zitrone* branntweinessig essig
  hefe natron guarkernmehl johannisbrotkernmehl carrageen pektin* vanille vanilleextrakt honig dattel* oliven minze
  petersilie apfel* erdbeer* himbeer* kirsch* weinblatter tricalciumphosphat

  acqua sale zucchero olio girasole colza oliva palma riso patate pomodoro pomodori limone aceto lievito
  amido-di-mais farina-di-riso farina-di-mais pasta-di-cacao burro-di-cacao miele cipolla aglio basilico prezzemolo
  emulsionante addensante stabilizzante conservante correttore-di-acidita edulcorante edulcoranti
  agua sal azucar aceite girasol arroz maiz patata ajo cebolla pimenton vinagre limon levadura miel
  acucar oleo azeite milho batata acidulante estabilizante emulgente espesante
  buckwheat sucre-candi sucre-de-canne sel-de-cuisine vinaigre-d-alcool vinaigre-de-vin diphosphate candy-sugar
  flour sorghum chestnut puy-lentil golden-linseed brown-linseed flaxseed cardamom-pod bicarbonate-of-soda
  calcium-disodium-edta edta tocopherol ascorbyl-palmitate invertase zinc-sulfate zinc-sulphate calcium-sulfate
  ergocalciferol lactobacillus-plantarum citrus beechwood-smoke carotene beta-carotene sodium-hydrogen-carbonate
  hydrogen-carbonate tri-calciumcitrate vegetarian-rennet sweet-potato annato nitrogen lime-juice
  vanilline maltodextrine curcuma cannelle gingembre muscade laurier piment cornichon betterave levure
  sel-marin sel-de-mer sirop-de-sucre sirop-de-sorbitol gomme-guar gomme-xanthane chicoree cafe cafeine menthe romarin
  acide-malique acide-lactique acide-sorbique acide-phosphorique chlorure-de-potassium sulfate-de-calcium tocopherols tocopheroles
  iodure-de-potassium palmitate-d-ascorbyle carbonate-acide-de-sodium vitamines fer tapioca vanille cacao-degraisse
  koffein pantothensaure calciumsulfat mononatriumglutamat dinatriumguanylat dinatriuminosinat glucosesirup-pulver
  vollrohrzucker rohrzucker rubenzucker kichererbse* erbse* linse* bohne* mohre* spinat kokosnuss* kokosraspel
  goma-guar goma-xantana canela clavo carragenina sucralosio cafeina acido-fosforico acido-citrico acido-ascorbico
  almidon-de-maiz jarabe-de-azucar havsalt vesi sokeri suola etikka etikkaa
  water suiker zout aardappel* rijst zonnebloemolie raapolie palmolie cacaomassa cacaoboter cacaopoeder
  glucosestroop azijn uien knoflook gist peper voedingszuur verdikkingsmiddel zuurteregelaar conserveermiddel
  rijsmiddel vann vatten socker sukker rypsioljy solrosolja apa
`

/** Words that describe an ingredient without adding one, or just join words. */
const DESCRIPTIONS = `
  mono di fatty treatment improver anti caking firming glazing bulking pasteurised pasteurized skimmed skim semi
  homogenised cow-?s? cows-? goat-?s? ewe-?s? sheep-?s? fermented cultured live active inactive full fullfat medium soft
  hard mature skin skins on boneless fillet flake flaked pearl british english irish scottish cornish italian french
  spanish greek argentinian california canada jersey turkish eu uk usa ue free range high hi oleic cooking unsalted
  salted unsweetened sweetened clarified anhydrous organic certified ingredient sustainable select shelled blanched
  halves pieces chopped kibbled cut sprouted pregelatinised partially fully inverted distilled instant edible
  lean reduced enzymatically produced made using prepared added desiccated whipping single double
  condensed quick individually isolated pdo carbonated drinking refined unrefined colouring toasted roasted
  whole of from with and the in for a per by to contain contains containing contient contiennent enthalt contiene bevat
  sliced slow sundried liquid rich hulled reground fresh yorkshire naturally occurring
  en de du des la le les d l au aux et dont sans entier entiere ecreme ecremee demi pasteurise frais fraiches fraiche
  moulu seche biologique bio origine france issu issue pur vierge extra premiere pression froid issus agriculture certifiees certifie noir noire blanc concasse moulue degraisse alimentaire froid grillees grille
  complet complete deshydratees deshydrate tendre dur maigre minerale naturelle gazeifiee vegetale
  vegetales source equitable durable plantation hydrogenee totalement partiellement variable varying proportion
  aus und mit von gekocht gerostet gemahlen getrocknet fein nativ natives naturlich* grun grune schwarz schwarzer
  rot fettarm fettarmer stark entolt* gehartet
  di da del della e con intero scremato parzialmente pastorizzato extra vergine naturale integrale biologico tenero
  duro origine italia y doble desnatado pasteurizado virgen natural ecologico
  carbonatada fresco fresca van met uit volle magere mager biologisch gehard volkoren
`

/**
 * What a food was turned into. These only count next to a named food, and on
 * their own they are never ignored: "protein" and "whole grain" could be wheat.
 */
const FORMS = `
  grain mass isolate hydrolysate permeate preparation proteine proteines fibre extrait extract concentre concentrato
  concentrado poudre polvere polvo poeder pulver succo jus flocon flake copos farine matiere-grasse huile-essentielle
  graine noix-de baie`

const expr = (words: string) =>
  new RegExp(`${START}(?:${alternatives(words)})${END}`, 'g')

const KNOWN_FOOD_RE = expr(KNOWN_FOODS)
const DESCRIPTION_RE = expr(DESCRIPTIONS)
const FORMS_RE = expr(FORMS)

/**
 * Plain foods that ARE the allergen, so nothing else is hiding in the name.
 * Recipe foods (Worcestershire sauce, mayonnaise, bread) are left off on
 * purpose: knowing one allergen in them says nothing about the others.
 */
const PLAIN_ALLERGEN_RE = expr(`
  milk milkfat buttermilk butter butterfat butteroil cheese cream whey casein caseinate lactose yogurt yoghurt skyr
  kefir ghee curd quark mozzarella cheddar parmesan parmigiano-reggiano parmigiano ricotta mascarpone emmental gouda feta
  wheat wheatgerm barley rye oat oatmeal spelt semolina malt durum gluten bulgur couscous
  egg albumen soya soybean soy tofu nuts cashew-nut pecan-nut peanut almond hazelnut cashew walnut pecan pistachio macadamia brazil-nut tree-nut pine-nut
  fish haddock mackerel cod salmon tuna hake halibut plaice pollock pollack alaska-pollock sardine pilchard herring sprat trout
  anchovy anchovies prawn shrimp crab lobster langoustine crayfish mussel oyster squid octopus cuttlefish clam scallop
  cockle whelk crustacean mollusc celery celeriac mustard sesame tahini sulphite sulfite sulphites sulphur-dioxide
  metabisulphite metabisulfite lupin
  lait beurre creme lactoserum farine-de-ble semoule-de-ble semoule amidon-de-ble son-de-ble ble freekeh oeuf orge seigle avoine noisette amande noix-de-cajou
  cacahuete arachide pistache soja graines-de-soja
  milch magermilch vollmilch magermilchpulver vollmilchpulver butterreinfett sahne molke molkenpulver molkenerzeugnis
  susssmolkenpulver weizenmehl weizen weizenvollkornmehl vollkornweizen roggenvollkornmehl roggenmehl hartweizengriess weizenstarke gerstenmalzextrakt
  gerste gerstenmalz roggen hafer haferflocken vollkornhaferflocken haselnusse mandeln eier sojabohne* pistazien walnusskerne
  latte leche burro siero frumento segale farina-di-frumento semola-di-grano-duro uova nocciole mandorle trigo avena harina-de-trigo huevo
  queso melk tarwe tarwebloem boter botervet hazelnoten twarog`)

const RECIPE_FOOD_RE =
  /\b(?:worcester(?:shire)?|sausages?|sausagemeat|chipolatas?|frankfurters?|saveloys?|hot dogs?|(?:black|white) pudding|haggis|(?:beef|ham)?burgers?|meatballs?|meatloaf|nuggets?|kebabs?|pate(?! de (?:cacao|dattes?|fruits?|tomates?))|taramasalata|mayonnaise|pesto|surimi|salam[ei]|chorizo|chourico|pepperoni|mortadella|nduja|kabanos|cervelat|merguez|boudin|morcilla|linguica|[a-z]*wurst(?:e|chen)?|[a-z]*worst(?:en)?|sauciss(?:e|on)s?|salchich[a-z]*|salsicci[a-z]*|andouill[a-z]*|frikadell[a-z]*|polpett[a-z]*|albondigas?|(?:meat|dairy|egg|fish|milk)[- ]free|(?:vegan|vegetarian|plant[- ]based) (?:mince|pieces|cheese|cheddar|mozzarella|parmesan)|(?:plant|vegetable) proteins?|grav(?:y|ies)|sauces?|soups?|dressings?|dips?|spreads?|ready meals?|pizzas?|pies?|past(?:y|ies)|cakes?|biscuits?|cookies|desserts?|puddings?|fillings?|toppings?|coatings?|marinades?|(?:spice|cake|bread|baking|batter|stuffing) mix(?:es)?|premix)\b/i

/** Ingredients that never say what they are made of. */
const UNDISCLOSED_RE = /flavou?r|\barom(?:a|e|i|as|at|en|es)?\b|spice extract|natural extract/i

const plainText = (text: string) =>
  translateLabel(text).normalize('NFD').replace(/\p{M}/gu, '')

export const isUndisclosed = (name: string) => UNDISCLOSED_RE.test(plainText(name))

/** Recipe foods (sauce, sausage, pie): the name alone never says what is in them. */
export const isRecipeFood = (name: string) => RECIPE_FOOD_RE.test(plainText(name))

const asText = (words: string) => words.replace(/-/g, ' ').replace(/\|/g, ', ')

/**
 * True when every word is accounted for: a food, an additive, an allergen
 * (which the scan reports separately) or plain description. One familiar word
 * does not vouch for the rest: "Garlic zorbalex" starts like garlic.
 */
export function isRecognisedText(label: string): boolean {
  if (hasUnreadableLetters(label)) return false
  if (isUnderstood(label)) return true
  const words = toWords(withoutTraces(label))
  const rest = words.replace(KNOWN_FOOD_RE, '|').replace(PLAIN_ALLERGEN_RE, '|')
  const plain = asText(rest.replace(FORMS_RE, '|').replace(DESCRIPTION_RE, '|'))
  if (rest !== words) return isUnderstood(`salt ${plain}`)
  // Description alone ("whole grain") names nothing.
  return /[a-z]{2}/i.test(plain) && isUnderstood(plain)
}

/** "organic", "origine France", "15 g": a note in brackets, not an ingredient. */
export function isOnlyDescription(text: string): boolean {
  return !/[a-z]{2}/.test(toWords(text).replace(DESCRIPTION_RE, '|').replace(/\d+[a-z]{0,2}/g, ''))
}

/** "(milk)", "(contains wheat)": an allergen note, not a list of contents. */
function isAllergenNote(text: string): boolean {
  if (allergensNamedIn(text).length === 0) return false
  const rest = toWords(text).replace(PLAIN_ALLERGEN_RE, '|').replace(DESCRIPTION_RE, '|')
  return !/[a-z]{2}/.test(rest)
}

/** These have one source, so naming it ("lecithins (soya)") settles the question. */
const SINGLE_SOURCE_RE = /lecit|lezit|\be322\b|protein|\bnuts\b/i

/**
 * True when the bracketed contents really tell us what is in a mixture. An
 * allergen note does not: "curry sauce (milk)" may still hold wheat.
 */
export function contentsAreListed(name: string, contents: readonly string[]): boolean {
  if (contents.length === 0 || isUndisclosed(name)) return false
  return SINGLE_SOURCE_RE.test(plainText(name)) || contents.some((c) => !isAllergenNote(c) && !isOnlyDescription(c))
}
