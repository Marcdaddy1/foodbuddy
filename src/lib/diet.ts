/**
 * Diet-pattern checks: does this product fit a vegan / vegetarian /
 * pescatarian / low-sugar choice?
 *
 * Pure, deterministic word matching (CLAUDE.md hard rule #1). The answer is one
 * of three things, and only the last may ever read as Safe:
 *   conflict    we found something the diet rules out, and can name it
 *   unverified  the data is missing, or an ingredient could be from an animal
 *   null        every ingredient was checked and nothing conflicts
 *
 * WHY WORD LISTS: allergen tags only cover fish, milk and eggs. Beef, pork and
 * gelatine are not allergens, so a beef and gelatine pie read "Safe for you"
 * to a vegetarian.
 *
 * All matching runs on text from `toWords`: lowercase, accents folded, words
 * joined by "-", and "|" wherever punctuation ends a phrase. Word edges are
 * plain a-z/0-9 checks after folding, because JavaScript's \b does not treat
 * "é" as a letter.
 */
import type { RiskClass } from './off/types'
import { allergensInText, canonicalAllergen, fold, type CanonicalAllergen } from './allergens'
import { isBeverage, normalizeCategoryTag } from './scoring/categories'

/* ---------------------------------------------------------------------------
 * Public shapes
 * ------------------------------------------------------------------------- */

export interface DietIngredient {
  name: string
  riskClass: RiskClass
  allergenTags: ReadonlyArray<string>
  offId?: string | null
}

export interface DietProduct {
  ingredients: ReadonlyArray<DietIngredient>
  /** Every ingredient including nested ones (the filling inside a pie). */
  flatIngredients?: ReadonlyArray<DietIngredient>
  /** Full label text. Catches anything lost when the list was split up. */
  ingredientsRaw?: string | null
  allergenTags: ReadonlyArray<string>
  additiveTags?: ReadonlyArray<string>
  categories?: ReadonlyArray<string>
  /** `sugars` is the real-product naming, `sugars100g` the sample catalogue's. */
  nutriments?: { sugars?: number | null; sugars100g?: number | null }
}

export interface DietFinding {
  kind: 'conflict' | 'unverified'
  /** Plain-English reason shown under the verdict. */
  rule: string
}

/* ---------------------------------------------------------------------------
 * Animal ingredients
 *
 * Spelling: `word` whole word (plural allowed), `word*` any ending (German and
 * Dutch compounds), `*word` any beginning. Accents already folded, spaces "-".
 * ------------------------------------------------------------------------- */

/** meat = flesh, byproduct = needs slaughter or insects, other = honey, wax... */
type AnimalKind = 'meat' | 'byproduct' | 'seafood' | 'milk' | 'egg' | 'other'

interface AnimalEntry {
  kind: AnimalKind
  /** Name shown to the user. */
  label: string
  words: string
}

/** These cheeses are made with calf rennet by law, and labels never mention it. */
const RENNET_CHEESE = 'a cheese made with animal rennet'

const ANIMAL_ENTRIES: readonly AnimalEntry[] = [
  // --- meat ---------------------------------------------------------------
  {
    kind: 'meat',
    label: 'beef',
    words: `beef beefburger beefsteak bovine brisket sirloin oxtail ox pastrami bresaola hamburger
      boeuf bovin rindfleisch* rinder* rindsbruhe rindsfett rindsgulasch vom-rind papada-de-res
      vacuno carne-de-res buey manzo bovino bovina rund runder* rundvlees* carne-de-vaca
      notkott* storfe* oksekod* naudanliha* wolow* hovez*`,
  },
  {
    kind: 'meat',
    label: 'veal',
    words: 'veal calf veau kalb kalbs* kalbfleisch* ternera vitello vitela kalfs* kalvekod*',
  },
  {
    kind: 'meat',
    label: 'pork',
    words: `pork pig porcine hog gammon porc porcin schwein schweine* schweins* cerdo porcino iberico
      maiale suino suina suini varken varkens* porco svin svine* flask flaskkott* flaesk sianliha*
      wieprz* veprov* couenne papada magro crackling scratchings`,
  },
  {
    kind: 'meat',
    label: 'bacon',
    words: 'bacon pancetta panceta guanciale lardon speck speckwurfel* *speck spek spekjes tocino toucinho boczek',
  },
  {
    kind: 'meat',
    label: 'ham',
    words: `ham prosciutto jambon schinken* *schinken jamon presunto fiambre skinka skinke kinkku
      szynka`,
  },
  {
    kind: 'meat',
    label: 'lamb',
    words: `lamb mutton hogget sheepmeat sheep-meat goat-meat agneau mouton chevreau lammfleisch* lamm
      lammkeule hammelfleisch* cordero borrego cabrito agnello capretto lamsvlees* cordeiro`,
  },
  {
    kind: 'meat',
    label: 'chicken',
    words: `chicken poulet bouillon-de-poule hahnchen* huhn huhner* pollo kip kipfilet* kippen* frango
      kyckling* kylling* broileri* kananliha* kurczak* kureci*`,
  },
  {
    kind: 'meat',
    label: 'turkey',
    words: `turkey dinde dindonneau pute puten* truthahn* pavo tacchino kalkoen* carne-de-peru
      peito-de-peru kalkon kalkun kalkkuna* indyk*`,
  },
  {
    kind: 'meat',
    label: 'duck',
    words: 'duck canard ente enten* pato anatra eend eenden*',
  },
  {
    kind: 'meat',
    label: 'poultry',
    words: `poultry fowl goose quail foie-gras volaille oie geflugel* gans ganse* gevogelte
      carne-de-ave drobiow*`,
  },
  {
    kind: 'meat',
    label: 'game meat',
    words: `venison rabbit hare pheasant partridge grouse pigeon boar bison buffalo-meat kangaroo
      ostrich horsemeat horse-meat reindeer deer lapin lievre sanglier chevreuil kaninchen*
      wildschwein* hirsch* rehfleisch* wildfleisch* conejo jabali ciervo coniglio cinghiale
      konijn* coelho`,
  },
  {
    kind: 'meat',
    label: 'sausage',
    words: `sausage sausagemeat chipolata frankfurter saveloy hot-dog black-pudding white-pudding haggis
      salami salame chorizo chourico pepperoni mortadella nduja kabanos cervelat andouille andouillette
      boudin merguez saucisse saucisson *wurst* salchicha salchichon embutido morcilla
      sucuk salsiccia salsicce wurstel worst *worst salsicha linguica alheira korv makkara kielbas* parowk*`,
  },
  {
    kind: 'meat',
    label: 'liver',
    words: `liver foie leber leberwurst* leberkase leberpastete *leber higado fegato figado leverpostej
      leverpastej`,
  },
  {
    kind: 'meat',
    label: 'meat',
    words: `meat mince meatball meatloaf steak offal kidney tripe giblet trotter brawn head-cheese jerky
      biltong doner natural-casing sheep-casing viande charcuterie rillettes blood-plasma sangre fromage-de-tete boyau
      boyaux steack *fleisch* frikadelle* bulette naturdarm *vlees*
      gehakt* carne carnico carnica carni kott *kott kottbullar kjott *kjott liha lihaa
      *liha *lihaa mieso miesa miesn* maso`,
  },

  // --- made from slaughtered animals or insects ----------------------------
  {
    kind: 'byproduct',
    label: 'gelatine',
    words: `gelatine gelatin gelatina *gelatine *gelatin gelatinepoeder gelatinepulver gelatiini
      zelatyna zelatina e441 aspic`,
  },
  {
    kind: 'byproduct',
    label: 'collagen',
    words: 'collagen collagene kollagen* colageno collageen',
  },
  {
    kind: 'byproduct',
    label: 'animal fat',
    words: `animal-fat lard tallow suet dripping saindoux suif schmalz* *schmalz talg *talg strutto
      sugna lardo sebo banha reuzel rundvet`,
  },
  {
    kind: 'byproduct',
    label: 'animal products',
    words: 'animal animale animaux animali animales tierisch* dierlijk* e542 bone-phosphate bone-broth',
  },
  {
    kind: 'byproduct',
    label: RENNET_CHEESE,
    words: 'parmesan parmigiano parmesankase grana-padano pecorino-romano gorgonzola',
  },
  {
    kind: 'byproduct',
    label: 'cochineal (made from insects)',
    words: `cochineal carmine carminic cochenille carmin karmin* cochinilla cocciniglia karmijn* e120
      natural-red-4`,
  },
  {
    kind: 'byproduct',
    label: 'insects',
    words: 'insect cricket cricket-powder mealworm acheta-domesticus tenebrio-molitor',
  },

  // --- fish and seafood (on top of the shared allergen words) ---------------
  {
    kind: 'seafood',
    label: 'fish',
    words: `fish fish-gelatine fish-gelatin fish-collagen marine-collagen isinglass haddock pollock pollack
      mackerel herring kipper sardine pilchard sprat trout hake halibut plaice lemon-sole dover-sole
      sea-bass seabass bream tilapia pangasius basa whiting monkfish swordfish eel carp turbot coley
      catfish barramundi whitebait taramasalata roe worcestershire worcester
      saumon thon eglefin cabillaud morue colin merlu hareng maquereau anchois truite lieu-noir
      *fisch* lachs* seelachs* raucherlachs* wildlachs* kabeljau* hering* makrele* sardelle* forelle* dorsch*
      atun merluza bacalao anchoa boqueron sardina caballa trucha
      tonno salmone merluzzo acciuga acciughe alici sgombro trota pesci bottarga
      zalm* tonijn* kabeljauw* haring* ansjovis makreel* visolie vissaus visgelatine visbouillon koolvis
      schelvis atum salmao bacalhau pescada sardinha cavala
      lax laks torsk sild fisk fiske* tonfisk tonnikala* lohi ryba ryby losos dorsz sledz`,
  },
  {
    kind: 'seafood',
    label: 'shellfish',
    words: `seafood crayfish crawfish cockle whelk winkle calamari calamar calamares
      crevette gamba crabe homard moules seiche poulpe huitre noix-de-saint-jacques escargot
      fruits-de-mer garnele garnelen krabbe krabben* krebs* muschel* *muschel muscheln *muscheln auster
      austern austernsauce meeresfruchte camarones langostino langosta mejillon mejillones almeja pulpo
      crustace schaaldieren weekdieren marisco mariscos gambero gamberi gamberetti granchio aragosta astice cozze vongole polpo seppia
      frutti-di-mare garnaal garnalen mosselen inktvis zeevruchten camarao rejer reker rakor`,
  },

  // --- milk and eggs (on top of the shared allergen words) -------------------
  {
    kind: 'milk',
    label: 'milk',
    words: `milk buttermilk milkfat cream butter butterfat cheese yoghurt yogurt ghee caseinate kefir
      skyr quark mozzarella cheddar emmental emmentaler edamer edammer stilton ricotta mascarpone feta brie camembert gouda edam halloumi
      paneer beurre babeurre creme fromage yaourt lactoserum petit-lait
      *milch* butter* *sahne* rahm *kase* *molke* joghurt* kasein*
      queso mantequilla nata suero-de-leche suero-lacteo requeson yogur lacteo lactea
      burro formaggio formaggi panna siero-di-latte latticello
      boter *kaas* room *melk*
      manteiga queijo soro-de-leite iogurte smor flode gradde flote ost lattosio laktose laktos`,
  },
  {
    kind: 'egg',
    label: 'egg',
    words: `egg albume vollei* eigelb* eiklar* eipulver eieren eigeel eipoeder yema-de-huevo tuorlo
      ovoproduit aggula aggpulver kananmuna*`,
  },

  // --- other animal products, ruled out for vegans only ----------------------
  {
    kind: 'other',
    label: 'honey',
    words: 'honey miel honig* *honig miele honing mel honung honning hunaja miod',
  },
  {
    kind: 'other',
    label: 'bee products',
    words: `beeswax royal-jelly bee-pollen propolis cire-d-abeille gelee-royale bienenwachs cera-d-api
      cera-de-abejas bijenwas e901`,
  },
  {
    kind: 'other',
    label: 'shellac (made by insects)',
    words: 'shellac schellack gomme-laque goma-laca gommalacca e904',
  },
  { kind: 'other', label: 'lanolin (from wool)', words: 'lanolin lanoline e913' },
]

/** Could be plant or animal, and labels rarely say which. */
const MAYBE_ENTRIES: ReadonlyArray<{ kinds: readonly AnimalKind[]; words: string }> = [
  {
    kinds: ['meat', 'byproduct'],
    words: `mono-and-diglycerides mono-diglycerides diglyceride monoglyceride mono-et-diglycerides
      mono-und-diglyceride* mono-y-digliceridos mono-e-digliceridi e471 e471a e472 e472a e472b e472c e472d
      e472e e472f e473 e474 e475 e476 e477 e481 e482 e491 e492
      glycerine glycerin glycerol e422 stearic-acid magnesium-stearate e570 e572
      cysteine e920 e627 e631 e635 disodium-inosinate disodium-guanylate
      rennet presure cuajo caglio stremsel coalho manteca shortening
      stock broth bouillon gravy brodo caldo bruhe casing`,
  },
  { kinds: ['seafood'], words: 'omega-3 dha dashi' },
  { kinds: ['other'], words: 'vitamin-d vitamin-d3 cholecalciferol' },
  { kinds: ['egg'], words: 'mayonnaise meringue' },
]

/** Allergen groups that are animals. The rest (nuts, gluten...) fit any diet. */
const ALLERGEN_KINDS: Partial<Record<CanonicalAllergen, { kind: AnimalKind; label: string }>> = {
  'en:milk': { kind: 'milk', label: 'milk' },
  'en:eggs': { kind: 'egg', label: 'eggs' },
  'en:fish': { kind: 'seafood', label: 'fish' },
  'en:crustaceans': { kind: 'seafood', label: 'crustaceans' },
  'en:molluscs': { kind: 'seafood', label: 'molluscs' },
}

/* ---------------------------------------------------------------------------
 * Text preparation
 * ------------------------------------------------------------------------- */

/** "Émulsifiant : E 471 (bœuf)" -> "emulsifiant|e471|boeuf" */
function toWords(text: string): string {
  return fold(text.normalize('NFKC').replace(/æ/gi, 'ae').replace(/ł/gi, 'l'))
    .replace(/(?<![a-z])[a-z]{2,3}:(?=\S)/g, '|') // OFF locale prefix, "en:"
    .replace(/&/g, '-and-')
    .replace(/\d+(?:[.,]\d+)?\s*%/g, ' ') // "vegetable 20% stock"
    .replace(/[\s_'’`*-]+/g, '-')
    .replace(/[^a-z0-9-]+/g, '|')
    .replace(/-*\|[-|]*/g, '|')
    .replace(/(?<![a-z0-9])e-(\d{3,4}[a-f]?)(?![a-z0-9])/g, 'e$1')
    .replace(/(?<!omega|red)-\d+(?=-)/g, '') // "vegetable 20 stock"
}

const START = '(?<![a-z0-9])'
const END = '(?![a-z0-9])'

function wordPattern(word: string): string {
  const core = word.replace(/\*/g, '')
  const before = word.startsWith('*') ? '[a-z]*' : ''
  // Three letters or fewer get no plural guess ("ox", "mel", "ham").
  const after = word.endsWith('*') ? '[a-z]*' : core.length > 3 ? '(?:s|es)?' : ''
  return before + core + after
}

function alternatives(words: string): string {
  return words
    .split(/\s+/)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map(wordPattern)
    .join('|')
}

const ANIMAL_MATCHERS = ANIMAL_ENTRIES.map(({ kind, label, words }) => ({
  kind,
  label,
  re: new RegExp(`${START}(?:${alternatives(words)})${END}`),
}))

const MAYBE_MATCHERS = MAYBE_ENTRIES.map(({ kinds, words }) => ({
  kinds,
  re: new RegExp(`${START}(?:${alternatives(words)})${END}`),
}))

const wordsOf = (...kinds: AnimalKind[]) =>
  ANIMAL_ENTRIES.filter((e) => kinds.includes(e.kind) && e.label !== RENNET_CHEESE)
    .map((e) => e.words)
    .join(' ')

/** Flesh, fish and slaughter products: what "vegetarian ___" rules out. */
const MEATY = `(?:${alternatives(wordsOf('meat', 'byproduct', 'seafood'))}|prawn|shrimp|crab|lobster|squid|tuna|salmon|anchovy|oyster)`

/** Any animal word, for "vegan ___", "no ___" and "___ flavour". */
const ANIMAL = `(?:${MEATY}|${alternatives(wordsOf('milk', 'egg', 'other'))}|lait|latte|leche|leite|oeufs?|huevos?|uova)`

const RENNET_CHEESES = '(?:parmesan|parmigiano(?:-reggiano)?|grana-padano|pecorino-romano|gorgonzola)'

const ABSENT = '(?:non|free-from|contains-no|with-no|no-added|without|sans|ohne|senza|zonder|sem|sin)'
const REPLACEMENT = '(?:alternative|substitute|replacer|replacement|ersatz)'

const VAGUE = '(?:stock|broth|bouillon|gravy|glycerine?|shortening)'

const STYLE = '(?:style|hard|soft|smoked|minced|roast|fried|cooked|italian|grated)'

const VEGAN_WORD = '(?:vegan[a-z]*|plant-?based|pflanzlich[a-z]*|plantaardig[a-z]*)'
/** Says nothing about milk or eggs: "vegetarian cheddar" is still milk. */
const VEGETARIAN_WORD = '(?:vegetarian|veggie|vegetarisch[a-z]*|meat-free|meatless|quorn|mycoprotein)'
const VEGAN_AFTER = '(?:vegetal(?:e|es|i)?|vegetaux|vegan[a-z]*|vegetalienn?e?s?|plantaardig)'
const VEGETARIAN_AFTER = '(?:vegetarien(?:ne)?s?|vegetarian[oaie])'

const MILK_PLANT =
  '(?:coconut|coco|cocos|cocco|almond|almendras?|amandes?|mandorl[ae]|amendoas?|oat|avoine|avena|aveia|soya?|soja|soia|rice|riz|riso|arroz|cashew|cajou|hazelnut|noisettes?|nocciol[ae]|avellanas?|hemp|pea|tiger-nut|chufa|quinoa|spelt|epeautre)'
const CREAM_PLANT =
  '(?:coconut|coco|cocco|cacao|cocoa|oat|avoine|avena|aveia|soya?|soja|soia|rice|riz|riso|almond|amandes?|cashew)'
const BUTTER_PLANT =
  '(?:cocoa|cacao|shea|karite|peanut|cacahuetes?|cacahuates?|mani|arachides?|arachidi|amendoim|almond|amandes?|almendras?|mandorle|cashew|cajou|hazelnut|pistachio|walnut|macadamia|nut|seed|sunflower|sesame|mango|kokum|illipe|apple|coconut|coco)'

/**
 * Phrases where an animal word does not mean an animal, each with what is left
 * of it. Applied in order, before any matching. Every pattern stays inside one
 * phrase: it can never reach across "|", so "vegan casing (beef)" keeps "beef".
 *
 * A pattern here HIDES words from the check, so a loose one causes a false
 * Safe. Keep them exact, and add both the lookalike and the nearest real
 * animal product to diet-matrix.test.ts ("hot dog bun" and "sausage roll").
 *
 * The optional third item is a quick pre-check: the patterns that contain every
 * animal word are slow to start up, so they only run if this matches first.
 */
const LOOKALIKES: ReadonlyArray<{ re: RegExp; left: string; needs?: RegExp }> = (
  [
    // Meat-free versions.
    [`${VEGETARIAN_WORD}(?:-${STYLE}){0,2}-${RENNET_CHEESES}`, 'cheese', VEGETARIAN_WORD],
    [`${VEGETARIAN_WORD}(?:-${STYLE}){0,2}(?:-(?:${MEATY}|${VAGUE}))+`, '', VEGETARIAN_WORD],
    [`${VEGAN_WORD}(?:-${STYLE}){0,2}(?:-(?:${ANIMAL}|${RENNET_CHEESES}|${VAGUE}|mayonnaise|meringues?))+`, '', VEGAN_WORD],
    [`egg-free-(?:mayonnaise|meringues?)`, ''],
    // Said to be absent. After the lines above, which need to see "meat-free".
    [`(?:meat|dairy|milk|egg|fish|gelatine?|beef|pork|animal|honey)-free(?!-range)`, ''],
    [`(?:fleisch|milch|ei|gelatine|vlees|melk)(?:frei|los|vrij)[a-z]*`, ''],
    [`${ABSENT}-${ANIMAL}`, '', ABSENT],
    [`(?:not-of|non|nicht)-(?:animal|tierisch[a-z]*)(?:-origin|-ursprungs)?|animal-welfare`, ''],

    // More meat-free versions.
    [`${MEATY}-${VEGETARIAN_AFTER}`, '', VEGETARIAN_AFTER],
    [`${ANIMAL}-${VEGAN_AFTER}`, '', VEGAN_AFTER],
    [`${ANIMAL}-${REPLACEMENT}s?`, '', REPLACEMENT],
    [`(?:fleisch|milch|kase|ei|sahne|vlees|wurst)(?:ersatz|alternative|vervanger)[a-z]*`, ''],
    [`(?:soya?|soja|tofu|seitan|tempeh)-(?:sausage|mince|meat|meatball|steak|hot-dog)s?|glamorgan-sausages?`, ''],
    [`(?:soja|tofu|seitan|weizen|pflanzen|frucht|kokos|kokosnuss|nuss|jackfrucht)(?:fleisch|wurst|hack)[a-z]*`, ''],
    [`(?:vrucht|vruchten|kokos)vlees|frukt(?:kott|kjott)|hedelmaliha`, ''],
    [`(?:coconut|jackfruit|nut|walnut)-meats?`, ''],
    [`(?:vegetable|veg|veggie)-(?:suet|stock|broth|bouillon|gravy|lard|ghee|gelatine?|rennet|shortening|fat|glycerine?|glycerol)s?`, ''],
    [`(?:microbial|microbieel|mikrobielles|fungal)-(?:rennet|stremsel|lab)`, ''],
    [`(?:presure|cuajo|caglio|stremsel|coalho)-(?:microb|veget)[a-z]*`, ''],
    [`(?:mushroom|onion|miso)-(?:stock|broth|bouillon|gravy)|(?:bouillon|brodo|caldo)-(?:de|di)-(?:legumes?|verdure|verduras?)|(?:gemuse|groente)(?:bruhe|bouillon)[a-z]*`, ''],
    [`(?:e47[1-7][a-f]?|(?:mono-(?:and-)?)?diglycerides(?:-of-fatty-acids)?|glycerine?|glycerol)-(?:of|from)-(?:vegetable|plant)(?:-origin)?`, ''],
    // Lactic acid is "milk acid" in German and Dutch, but comes from fermented sugar.
    [`milchsaure[a-z]*|melkzuur[a-z]*`, ''],

    // Plants and fungi named after animals.
    [`(?:beef|beefsteak|ox-heart|oxheart)-tomato(?:es)?|(?:fleisch|vlees|biff)tomat[a-z]*`, ''],
    [`(?:tomates?|pomodor[oi])-(?:coeur-de-boeuf|cuore-di-bue|corazon-de-buey)|carne-de-membrillo`, ''],
    [`(?:chicken|hen)-of-the-woods|turkey-tail|lamb-?s-(?:lettuce|quarters)|lambs-lettuce`, ''],
    [`kidney-beans?|pigeon-peas?|bison-grass|crab-apples?|milk-thistle|flachs[a-z]*|hirschhornsalz|mince-pies?`, ''],
    [`(?:king-)?oyster-mushrooms?|austern(?:pilz|seitling)[a-z]*|oesterzwam[a-z]*`, ''],
    [`(?:fungo|funghi|boletus)-porcin[oi]`, ''],
    [`butter-?beans?|butterhead|butter-lettuce|butternuts?|buttercup-squash|egg-?plants?|honigmelone[a-z]*`, ''],
    [`(?:aubergine|eggplant|seaweed|vegetable)-caviar|caviar-(?:d-|de-)(?:aubergines?|legumes|tomates?|algues)`, ''],
    [`(?:hot-dog|hamburger)-(?:buns?|rolls?)|steak-sauce|(?:cauliflower|celeriac|aubergine)-steaks?`, ''],
    [`miel-de-(?:cana|agave)`, ''],

    // Turkey the country.
    [`(?:origin|produce|product|grown|made|packed|produced)-(?:of|in)-turkey|turkey-red`, ''],

    // Plant milks, creams and butters. "Hazelnut milk chocolate" is real milk.
    [`${MILK_PLANT}(?:-${MILK_PLANT})?-(?:milks?|melk)(?!-chocolate)`, ''],
    [`${CREAM_PLANT}-(?:creams?|creme)|creamed-coconut|cream-of-coconut`, ''],
    [`${BUTTER_PLANT}-butters?`, ''],
    [`(?:soya?|soja|oat|almond|cashew)-(?:yogh?urts?|cheeses?)`, ''],
    [`(?:kokos(?:nuss)?|cocos|mandel|amandel|hafer|haver|soja|reis|rijst|nuss|haselnuss|cashew|dinkel)(?:milch|melk|drink)(?:pulver|extrakt|poeder)?`, ''],
    [`(?:kokos(?:nuss)?|cocos|hafer|haver|soja|reis|mandel)(?:sahne|creme|room)`, ''],
    [`(?:kakao|cacao|erdnuss|mandel|nuss|haselnuss|shea|noten|amandel)(?:butter|boter)|pindakaas`, ''],
    [`(?:soja|hafer|haver|mandel)(?:joghurt|yoghurt|kase|kaas)`, ''],
    [`(?:laits?|leche|latte|leite)-(?:de-|d-|di-)${MILK_PLANT}`, ''],
    [`(?:cremes?|crema|nata|panna)-(?:de-|d-|di-)${CREAM_PLANT}`, ''],
    [`(?:beurres?|manteca|mantequilla|burro|manteiga)-(?:de-|d-|di-)${BUTTER_PLANT}`, ''],
    [`(?:yaourts?|fromage|queso|yogur)-(?:de-|d-|au-)?soja`, ''],
    [`creme-de-(?:cassis|marrons?|menthe|tartre)|creme?-balsami[a-z]*|cream-of-tartar|cream-(?:soda|crackers?)|room-temperature`, ''],

    // Keep the animal that matters: a duck egg is an egg, crab meat is crab.
    [`(?:duck|goose|quail|chicken|hen|turkey)(?:-s)?-eggs?`, 'egg'],
    [`(oeufs?|huevos?|uova|ovos?)-(?:de|di)-(?:poules?|cailles?|canes?|gallinas?|codorniz|quaglia|galinha)`, '$1'],
    [`(?:huhner|kippen)(?:voll|frisch|trocken)?(?:ei|eier|eieren)(?:weiss|gelb|klar)?(?:pulver)?`, 'egg'],
    [`bovine-(?:milk|colostrum|lactoferrin|whey|casein)`, 'milk'],
    [`(crab|lobster|fish|mussel|clam|prawn|shrimp|crayfish|snail|tuna|salmon|swordfish|cod)-(?:meat|steak|sausage|mince|liver|meatball)s?`, '$1'],
    [`(?:carne|viande|chair)-(?:de|di)-(cangrejo|pescado|crabe|poisson|granchio|pesce)`, '$1'],
    [`(?:fisch|krebs|krabben|muschel|garnelen)fleisch`, 'fish'],
    [`dorschleber[a-z]*|lebertran|foie-de-morue|higado-de-bacalao|fegato-di-merluzzo`, 'fish'],
    [`(?:gelatine|gelatina|collagene?|colageno)-(?:de|di)-(?:poisson|pescado|pesce|peixe)|fisch(?:gelatine|kollagen)|visgelatine|marine-collagen|fish-(?:gelatine?|collagen)`, 'fish'],
  ] as ReadonlyArray<readonly [pattern: string, left: string, needs?: string]>
).map(([pattern, left, needs]) => ({
  re: new RegExp(`${START}(?:${pattern})${END}`, 'g'),
  left,
  needs: needs ? new RegExp(needs) : undefined,
}))

const ANY_ANIMAL_RE = new RegExp(`${START}(?:${ANIMAL}|${RENNET_CHEESES})${END}`, 'g')

/**
 * "Beef flavour", "chicken style seasoning", "arôme poulet": usually no meat,
 * sometimes real meat extract. The label does not say, so it is unverified.
 */
const FLAVOUR_RE = new RegExp(
  `${START}(?:${ANIMAL}(?:-[a-z]+)?-(?:flavou?r[a-z]*|style|seasoning|aroma)|(?:aromes?|aromas?)(?:-[a-z]+){0,2}-${ANIMAL})${END}`,
  'g',
)

const FLAVOUR_HINT_RE = /flavou?r|style|seasoning|arom[ae]/

/**
 * Cuts "may contain ..." clauses, which warn about factory traces, not
 * contents. Stops at the end of the sentence or bracket so a real ingredient
 * listed afterwards is still seen.
 */
const TRACES_RE = new RegExp(
  '(?<![a-zà-ÿ])(?:' +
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
        ].join('|') +
        ')(?![a-zà-ÿ])[^.;)\\n]*',
    ].join('|') +
    ')',
  'gi',
)

function withoutTraces(text: string): string {
  return text.replace(TRACES_RE, ' ')
}

/* ---------------------------------------------------------------------------
 * Reading one piece of text
 * ------------------------------------------------------------------------- */

interface AnimalHit {
  kind: AnimalKind
  label: string
}

interface TextReading {
  hits: AnimalHit[]
  /** Kinds this text might hide without saying so. */
  maybe: Set<AnimalKind>
  /** True when a lookalike was recognised ("coconut milk", "oyster mushroom"). */
  hadLookalike: boolean
  /** True when every word is accounted for, so nothing unknown is hiding. */
  understood: () => boolean
}

function readText(text: string): TextReading {
  const words = toWords(withoutTraces(text))
  let left = words
  for (const { re, left: remains, needs } of LOOKALIKES) {
    if (!needs || needs.test(left)) left = left.replace(re, remains || '|')
  }

  const maybe = new Set<AnimalKind>()
  if (FLAVOUR_HINT_RE.test(left)) left = left.replace(FLAVOUR_RE, (phrase) => {
    for (const m of ANIMAL_MATCHERS) if (m.re.test(phrase)) maybe.add(m.kind)
    for (const group of allergensInText(phrase)) {
      const animal = ALLERGEN_KINDS[group]
      if (animal) maybe.add(animal.kind)
    }
    return '|'
  })

  const hits: AnimalHit[] = ANIMAL_MATCHERS.filter((m) => m.re.test(left)).map(
    ({ kind, label }) => ({ kind, label }),
  )
  // The shared allergen words add spellings this file does not repeat.
  for (const group of allergensInText(left)) {
    const animal = ALLERGEN_KINDS[group]
    if (animal && !hits.some((h) => h.kind === animal.kind)) hits.push(animal)
  }
  for (const m of MAYBE_MATCHERS) if (m.re.test(left)) for (const k of m.kinds) maybe.add(k)

  const hadLookalike = left !== toWords(text)
  return {
    hits,
    maybe,
    hadLookalike,
    understood: () =>
      isKnownPlant(hits.length > 0 ? left.replace(ANY_ANIMAL_RE, '|') : left, hadLookalike || hits.length > 0),
  }
}

/* ---------------------------------------------------------------------------
 * Words we know are not from animals
 *
 * Ingredients saved without an Open Food Facts id (every cached product) have
 * no other way to be confirmed. Every word must be known, and at least one must
 * name an actual ingredient: "extract" or "fat" alone proves nothing.
 * ------------------------------------------------------------------------- */

const wordSet = (words: string) => new Set(words.split(/\s+/).filter(Boolean))

const PLANT_WORDS = wordSet(`
  water salt sugar sugars vinegar yeast bicarbonate carbonate carbonates vegetable vegetables veg fruit fruits
  herb herbs spice spices plant mineral minerals
  wheat oat oats barley rye maize corn sweetcorn cornflour rice quinoa millet spelt malt semolina gluten bran
  potato potatoes tomato tomatoes onion onions garlic carrot carrots pea peas bean beans lentil lentils
  chickpea chickpeas soya soy soybean soybeans tofu celery leek leeks spinach cabbage broccoli cauliflower
  courgette aubergine cucumber beetroot parsnip swede turnip kale lettuce pumpkin squash mushroom mushrooms
  pepper peppers peppercorns chilli chillies chili jalapeno jalapenos capsicum paprika olive olives capers
  seaweed kelp ginger turmeric cumin coriander cinnamon nutmeg mace clove cloves cardamom fennel fenugreek
  basil oregano thyme rosemary sage parsley mint dill chive chives tarragon marjoram bay aniseed caraway
  allspice saffron mustard horseradish vanilla cocoa coffee tea chicory liquorice
  apple apples banana bananas orange oranges lemon lemons lime limes grape grapes raisins sultanas currants
  strawberry strawberries raspberry raspberries blackcurrant blackcurrants blackberry blackberries blueberry
  blueberries cranberry cranberries cherry cherries elderberry peach peaches pear pears apricot apricots plum
  plums prune prunes pineapple mango mangoes papaya kiwi melon watermelon fig figs date dates pomegranate
  passionfruit grapefruit avocado coconut tamarind rhubarb jackfruit
  almond almonds hazelnut hazelnuts cashew cashews walnut walnuts pecan pecans pistachio pistachios peanut
  peanuts sesame sunflower rapeseed canola linseed flaxseed chia hemp poppy palm shea cottonseed safflower
  dextrose glucose fructose maltodextrin sucrose molasses treacle agave stevia steviol erythritol xylitol
  sorbitol maltitol isomalt inulin pectin agar carrageenan xanthan guar tapioca cellulose psyllium
  citric malic tartaric ascorbic phosphoric acetic sorbic benzoic lactic phosphate phosphates diphosphates
  chloride hydroxide sulphate citrate citrates benzoate sorbate nitrite nitrate ascorbate
  sodium potassium calcium magnesium iron zinc iodine niacin thiamin thiamine riboflavin folic biotin b12 b6
  pasta noodle noodles curry alcohol lemongrass kaffir haricot cannellini lima borlotti edamame pois watercress
  locust galangal lovage chipotle courgettes chocolate
  rocket artichoke artichokes asparagus okra radish shallot shallots celeriac raisin
  curcumin anthocyanins carotenes beta-carotene annatto lutein lycopene chlorophyll spirulina
`)

const NEUTRAL_WORDS = wordSet(`
  and or of from with in the a to for contains containing ingredients including
  organic fortified wholemeal wholegrain whole white brown black red green yellow purple golden dark light
  fresh frozen dried dehydrated freeze roasted toasted smoked fried cooked pickled sliced diced chopped
  crushed ground cracked minced grated pureed reconstituted rehydrated concentrated concentrate refined
  unrefined raw virgin extra pressed hydrogenated hydrolysed modified caramelised sweet spring sea rock table
  baby cherry plum hot mild bell cane beet demerara muscovado icing caster granulated invert self raising
  plain strong rolled puffed flaked reduced low fat fats oil oils powder powders flour flours starch starches
  flakes paste puree juice juices syrup extract extracts fibre fiber protein proteins seed seeds kernel
  kernels leaf leaves peel zest pulp pieces piece granules sauce mix blend total minimum per g kg ml mg
  emulsifier emulsifiers stabiliser stabilisers thickener thickeners preservative preservatives colour colours
  acid acids acidity regulator regulators raising agent agents antioxidant antioxidants sweetener sweeteners
  humectant gum gums lecithin lecithins vitamin vitamins natural caramel carbonated filtered
  spirit wine cider sherry balsamic malted sun hand folded split jasmine basmati petit roast thai gelling acidifier
  himalayan pink coarse fine iodised infusion mixed
  grass tubes varying proportion proportions
`)

/** `named` = something was already recognised and removed ("coconut milk powder"). */
function isKnownPlant(text: string, named = false): boolean {
  const words = toWords(text)
    .split(/[-|]/)
    .filter((w) => w && !/^\d{1,2}[a-z]{0,2}$/.test(w)) // "9%", "25g"; keeps "631"
  if (words.length === 0) return true // a stray percentage, not an ingredient
  return (
    (named || words.some((w) => PLANT_WORDS.has(w))) &&
    words.every((w) => PLANT_WORDS.has(w) || NEUTRAL_WORDS.has(w) || w.length === 1)
  )
}

/* ---------------------------------------------------------------------------
 * Animal-based diets
 * ------------------------------------------------------------------------- */

const MAX_NAME = 40

function tidyName(name: string): string {
  const balanced = name.split('(').length === name.split(')').length
  const clean = (balanced ? name : name.replace(/[()]/g, ' ')).replace(/_/g, '').replace(/\s+/g, ' ').trim()
  return clean.length > MAX_NAME ? `${clean.slice(0, MAX_NAME - 1).trimEnd()}…` : clean
}

/** "beef", or "Rindfleisch (beef)" when the label uses another word for it. */
function describe(label: string, printed?: string): string {
  const base = label.replace(/ \(.*/, '')
  if (!printed || printed.toLowerCase().includes(base)) return label
  return label === base ? `${tidyName(printed)} (${label})` : label
}

function checkAnimalDiet(
  product: DietProduct,
  dietLabel: string,
  forbidden: ReadonlySet<AnimalKind>,
): DietFinding | null {
  const conflict = (what: string): DietFinding => ({
    kind: 'conflict',
    rule: `Contains ${what} — not ${dietLabel}`,
  })

  const ingredients = product.flatIngredients?.length ? product.flatIngredients : product.ingredients
  const readings = ingredients.map((ingredient) => {
    const byName = readText(ingredient.name)
    const byId = ingredient.offId ? readText(ingredient.offId) : null
    // The name is what the maker printed, so when it says "vegetable stock" a
    // vaguer id ("en:stock") does not reopen the question.
    const maybe = new Set([...byName.maybe, ...(byName.hadLookalike ? [] : (byId?.maybe ?? []))])
    return {
      ingredient,
      hits: [...byName.hits, ...(byId?.hits ?? [])],
      maybe,
      hadLookalike: byName.hadLookalike || (byId?.hadLookalike ?? false),
      recognised: ingredient.riskClass !== 'unknown' || byName.understood(),
    }
  })

  // 1. An ingredient the diet rules out.
  for (const r of readings) {
    const hit = r.hits.find((h) => forbidden.has(h.kind))
    if (hit) return conflict(describe(hit.label, r.ingredient.name))
  }

  // 2. Allergens declared for the whole product: milk, eggs, fish, shellfish.
  //    OFF also files things like `en:beef` and `en:gelatin` here.
  const unreadableTags: string[] = []
  for (const tag of product.allergenTags) {
    const group = canonicalAllergen(tag)
    const animal = group ? ALLERGEN_KINDS[group] : readText(tag).hits.find((h) => forbidden.has(h.kind))
    if (animal && forbidden.has(animal.kind)) return conflict(animal.label)
    if (!group && !animal && !isKnownPlant(tag) && !/(?:^|:)none$/i.test(tag)) {
      unreadableTags.push(tag.replace(/^[a-z]{2,3}:/i, ''))
    }
  }

  // 3. Allergen tags on one ingredient. Those come from a broader text match
  //    that also fires on "coconut milk", so a recognised lookalike wins.
  for (const r of readings) {
    if (r.hadLookalike) continue
    for (const tag of r.ingredient.allergenTags) {
      const group = canonicalAllergen(tag)
      const animal = group ? ALLERGEN_KINDS[group] : undefined
      if (animal && forbidden.has(animal.kind)) return conflict(animal.label)
    }
  }

  // 4. The full label text, for anything the ingredient list dropped.
  const raw = product.ingredientsRaw ?? ''
  if (raw) {
    const hit = readText(raw).hits.find((h) => forbidden.has(h.kind))
    if (hit) return conflict(describe(hit.label))
    if (/\b(?:not|un)[ -]?suitable for (?:vegetarians|veggies)/i.test(raw) && dietLabel !== 'pescatarian') {
      return { kind: 'conflict', rule: `The label says not suitable for vegetarians — not ${dietLabel}` }
    }
    if (/\b(?:not|un)[ -]?suitable for (?:vegetarians (?:or|and|\/) )?vegans/i.test(raw) && dietLabel === 'vegan') {
      return { kind: 'conflict', rule: 'The label says not suitable for vegans' }
    }
  }

  // 5. Additive numbers, e.g. `en:e120` when the label only says "colour".
  for (const tag of product.additiveTags ?? []) {
    const hit = readText(tag).hits.find((h) => forbidden.has(h.kind))
    if (hit) return conflict(hit.label)
  }

  // Nothing found. From here on: was there enough to find it?
  if (ingredients.length === 0) {
    return {
      kind: 'unverified',
      rule: `No ingredient list for this product — we can't check if it's ${dietLabel}`,
    }
  }

  const vague = readings.find((r) => [...r.maybe].some((kind) => forbidden.has(kind)))
  if (vague) {
    return {
      kind: 'unverified',
      rule: `${tidyName(vague.ingredient.name)} can come from animals — we can't confirm this is ${dietLabel}`,
    }
  }
  const unknown = readings.find((r) => !r.recognised)
  const unknownName = unknown?.ingredient.name ?? unreadableTags[0]
  if (unknownName) {
    return {
      kind: 'unverified',
      rule: `We can't tell what "${tidyName(unknownName)}" is made from — check it's ${dietLabel}`,
    }
  }
  return null
}

/* ---------------------------------------------------------------------------
 * Low sugar
 * ------------------------------------------------------------------------- */

/**
 * The legal "low sugars" limits: at most 5 g per 100 g for solids, 2.5 g per
 * 100 ml for liquids (Annex to Regulation (EC) No 1924/2006). Deliberately much
 * lower than the health score's "High sugar" flag: not high is not the same as low.
 */
const LOW_SUGAR_LIMIT = { solid: 5, liquid: 2.5 } as const

/** Categories that are only ever given to solid food. */
const SOLID_CATEGORIES: ReadonlySet<string> = new Set(
  `snacks sweet-snacks salty-snacks crisps appetizers biscuits biscuits-and-cakes biscuits-and-crackers cakes
  pastries confectioneries candies chocolates breads cereals-and-potatoes cereals-and-their-products
  breakfast-cereals pastas pastas-and-dumplings pasta-dishes noodles rices meals pizzas sandwiches cheeses
  yogurts skyrs desserts dairy-desserts meats meats-and-their-products meat-alternatives seafood fishes
  fishes-and-their-products eggs nuts nuts-and-their-products seeds legumes vegetables prepared-vegetables
  canned-vegetables frozen-vegetables fruits dried-fruits canned-fruits prepared-salads spreads sweet-spreads`.split(
    /\s+/,
  ),
)

/** Words that suggest something pourable, in tags the score's drink list does not know. */
const LIQUID_WORDS =
  /beverage|drink|juice|smoothie|shake|boisson|getrank|getraenk|bebida|bevand|drank|napoj|soup|broth|bouillon|suppe|potage|veloute|sopa|zuppa|minestr|brodo|caldo|gazpacho|gaspacho/

/**
 * Solid needs positive proof. Soups count as unclear: the law says "liquids",
 * not "drinks", and a chunky soup could be argued either way.
 */
function physicalForm(categories: ReadonlyArray<string>): 'solid' | 'liquid' | 'unclear' {
  if (isBeverage(categories)) return 'liquid'
  const tags = categories.map((tag) => fold(normalizeCategoryTag(tag)))
  // "plant-based-foods-and-beverages" and friends are put on bread and pasta.
  if (tags.some((tag) => LIQUID_WORDS.test(tag.replace(/foods-and-beverages$/, '')))) return 'unclear'
  return tags.some((tag) => SOLID_CATEGORIES.has(tag)) ? 'solid' : 'unclear'
}

/** One decimal, or two, or "just over", so it never reads "5 g, over the 5 g limit". */
function formatGrams(grams: number, limit: number): string {
  const shown = [1, 2].map((digits) => Number(grams.toFixed(digits))).find((n) => n > limit)
  return shown === undefined ? `just over ${limit} g` : `${shown} g`
}

function checkLowSugar(product: DietProduct): DietFinding | null {
  const sugars = product.nutriments?.sugars ?? product.nutriments?.sugars100g ?? null
  // More than 100 g in 100 g (or less than none) is a typing error, not data.
  if (sugars === null || !Number.isFinite(sugars) || sugars < 0 || sugars > 100) {
    return {
      kind: 'unverified',
      rule: "No usable sugar figure for this product — we can't check if it's low sugar",
    }
  }

  const form = physicalForm(product.categories ?? [])
  const { solid, liquid } = LOW_SUGAR_LIMIT
  if (form === 'liquid') {
    if (sugars <= liquid) return null
    return {
      kind: 'conflict',
      rule: `Sugar is ${formatGrams(sugars, liquid)} per 100 ml — over the ${liquid} g low sugar limit for drinks`,
    }
  }
  if (sugars > solid) {
    return {
      kind: 'conflict',
      rule: `Sugar is ${formatGrams(sugars, solid)} per 100 g — over the ${solid} g low sugar limit`,
    }
  }
  if (form === 'unclear' && sugars > liquid) {
    return {
      kind: 'unverified',
      rule: `Sugar is ${formatGrams(sugars, liquid)} per 100 g — over the ${liquid} g low sugar limit if this counts as a drink or other liquid`,
    }
  }
  return null
}

/* ---------------------------------------------------------------------------
 * Entry point
 * ------------------------------------------------------------------------- */

const PESCATARIAN: ReadonlySet<AnimalKind> = new Set(['meat', 'byproduct'])
const VEGETARIAN: ReadonlySet<AnimalKind> = new Set([...PESCATARIAN, 'seafood'])
const VEGAN: ReadonlySet<AnimalKind> = new Set([...VEGETARIAN, 'milk', 'egg', 'other'])

/** Checks one product against one diet pattern. null = checked, no conflict. */
export function checkDiet(product: DietProduct, dietId: string): DietFinding | null {
  switch (dietId) {
    case 'vegan':
      return checkAnimalDiet(product, 'vegan', VEGAN)
    case 'vegetarian':
      return checkAnimalDiet(product, 'vegetarian', VEGETARIAN)
    case 'pescatarian':
      return checkAnimalDiet(product, 'pescatarian', PESCATARIAN)
    case 'low-sugar':
      return checkLowSugar(product)
    default:
      // A diet saved by a newer version of the app. Skipping it would read Safe.
      return {
        kind: 'unverified',
        rule: `This version of the app can't check "${tidyName(dietId)}" — check the label`,
      }
  }
}
