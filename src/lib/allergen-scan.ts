/**
 * Finds allergens in label text: ingredient names, Open Food Facts ids and the
 * full ingredients statement.
 *
 * Pure, deterministic word matching (CLAUDE.md hard rule #1).
 *
 * WHY THIS EXISTS
 * Open Food Facts often has no allergen tags for a product, so the ingredients
 * are the only evidence. "Haddock, water, salt" read "Safe for you" to someone
 * with a severe fish allergy because only a few fish were on the word list.
 *
 * Two lists with opposite risks:
 *   VOCABULARY  a missing word can cause a false Safe. Add freely.
 *   LOOKALIKES  a loose pattern HIDES a real allergen. Keep them exact, and add
 *               both the lookalike and the nearest real product to
 *               allergen-matrix.test.ts ("almond milk" and "almond milk chocolate").
 */
import { allergensInText, type CanonicalAllergen } from './allergens'
import { alternatives, END, START, toWords, TRACES_RE, withoutTraces } from './label-text'

/* ---------------------------------------------------------------------------
 * Vocabulary
 * ------------------------------------------------------------------------- */

/**
 * Keyword patterns for plain English and a few common label words. These run
 * on text with the lookalikes already removed.
 */
const KEYWORDS: ReadonlyArray<readonly [RegExp, CanonicalAllergen]> = [
  [/peanut|arachide|groundnut/, 'en:peanuts'],
  [/hazelnut|almond|walnut|cashew|pistachio|pecan|macadamia|brazil.nut|tree.nut|\bnuss|noisette|\bnuts?\b/, 'en:nuts'],
  [/butter|milk|lactose|whey|casein|cream\b|yogurt|yoghurt|cheese|milch|\blait\b/, 'en:milk'],
  [/wheat|gluten|barley|rye\b|spelt|semolina|kamut|malt\b|weizen|\bble\b|durum|couscous|bulgur|seitan|farro|triticale|\boats?\b|\boatmeal\b/, 'en:gluten'],
  [/\bsoy\b|soya|soja|soybean|edamame|tofu/, 'en:soybeans'],
  [/\begg|albumin|oeuf|\bei\b/, 'en:eggs'],
  [/crustacean|shrimp|prawn|crab\b|lobster|crayfish/, 'en:crustaceans'],
  [/mollus|mussel|oyster|squid|clam\b|scallop|snail/, 'en:molluscs'],
  [/\bfish|anchovy|tuna|salmon|cod\b|sardine/, 'en:fish'],
  [/celery|celeriac|celeri/, 'en:celery'],
  [/mustard|moutarde|senf/, 'en:mustard'],
  [/sesame|tahini/, 'en:sesame-seeds'],
  [/sulphite|sulfite|sulphur dioxide|sulfur dioxide|\be22[0-8]\b/, 'en:sulphur-dioxide-and-sulphites'],
  [/lupin/, 'en:lupin'],
]

/**
 * Species, derivatives and foreign words, one list per allergen. Lowercase, no
 * accents, "-" between words. "*" means any letters may follow (or come first).
 * Words of four letters or more also match with a plural "s" or "es".
 *
 * Roughly in order: English, German, French, Spanish, Italian, Portuguese,
 * Dutch, Nordic, Polish.
 */
const VOCABULARY: ReadonlyArray<readonly [CanonicalAllergen, string]> = [
  [
    'en:fish',
    `haddock mackerel hake halibut plaice pollock pollack coley saithe whiting sardine pilchard herring kipper
     bloater sprat trout sea-bass seabass bass sea-bream seabream bream lemon-sole dover-sole tilapia basa
     pangasius monkfish swordfish eel turbot catfish carp perch pike zander snapper grouper skate sturgeon roe
     taramasalata tarama isinglass kedgeree bouillabaisse nam-pla nuoc-mam garum dashi katsuobushi mahi-mahi
     barramundi john-dory mullet gurnard whitebait anchov* cod codfish dogfish huss redfish rockfish barracuda
     sablefish crabstick crab-surimi seafood caesar-dressing caesar-sauce gentleman-s-relish cod-liver
     *fisch fisch* *lachs lachs* kabeljau dorsch hering* matjes makrele* sardelle* sardine* forelle* heilbutt
     scholle seezunge zander aal
     poisson* saumon* thon cabillaud morue merlu colin eglefin maquereau* hareng* anchois anchoiade truite*
     fletan sardine brandade surimi dorade lotte lieu-noir
     pescado* atun bacalao merluza anchoa* boqueron* caballa sardina* trucha arenque* lubina
     pesce tonno merluzzo salmone acciug* alici sgombro aringa trota branzino pesce-spada bottarga baccala
     peixe* atum bacalhau salmao pescada cavala sardinha* truta
     vis visolie visextract viseiwit vissaus visgelatine zalm* tonijn* kabeljauw haring* makreel* ansjovis*
     schelvis heek forel koolvis
     fisk* laks* lax torsk* sild* sill tonfisk* tunfisk* makrell* makrill* ansjos* kolja hyse
     ryba ryby rybny rybna losos* dorsz* sledz* makrela tunczyk* lupacz`,
  ],
  [
    'en:crustaceans',
    `crayfish crawfish crawdad king-prawn crabmeat crabstick crab-surimi barnacle belacan bisque seafood
     prawn-cracker shrimp* prawn*
     garnele* krabbe* krebs* hummer* languste* krustentier* meeresfruchte*
     crevette* crabe* homard* langouste* langoustine* ecrevisse* gambas fruits-de-mer
     gamba camaron* langostino* cangrejo* bogavante* langosta* marisco* crustaceo*
     gamber* granchi* aragost* astice mazzancoll* frutti-di-mare
     camarao camaroes caranguejo* lagosta* lagostim
     garnaal garnalen krab kreeft* schaaldier* zeevruchten
     reker raker rejer rakor krabba krafta kraftor skaldjur skalldyr krebsdyr
     krewetk* krab homar* skorupiak*`,
  ],
  [
    'en:molluscs',
    `calamari calamar whelk cockle winkle periwinkle limpet conch escargot oyster-sauce nautilus cephalopod
     bivalve seafood
     *muschel* tintenfisch* kalmar* oktopus* auster austern weinbergschnecke* meeresfruchte*
     moule* huitre* encornet* seiche* poulpe* palourde* coquille-saint-jacques coquilles-saint-jacques coquille-st-jacques coquilles-st-jacques bulot
     bigorneau* fruits-de-mer
     mejillon* pulpo* sepia almeja* ostra* vieira* marisco* caracol*
     cozz* vongol* seppi* polpo polpi ostric* capesant* totan* frutti-di-mare
     mexilha* lulas lula polvo ameijoa* berbigao
     mossel* inktvis* oester* weekdier* zeevruchten
     blaskjell blamussl* musslor blackfisk* blekksprut* blotdjur blotdyr
     malz mieczak* kalmary osmiornic*`,
  ],
  [
    'en:nuts',
    `amaretto amaretti macaron nutella dukkah frangipane marzipan* nougat* praline* gianduja filbert cobnut
     *haselnuss* walnuss* cashewkern* paranuss* pekannuss* pecannuss* macadamianuss* nusse nussen nussmischung*
     nussmus nusskern* mandel* pistazie* schalenfruchte* schalenfruchten krokant
     noix cerneaux pistache* cajou amande* noisette* pralin* fruits-a-coque
     nuez nueces almendra* avellana* anacardo* pistacho* frutos-de-cascara frutos-secos turron
     noce noci nocciol* mandorl* pistacchi* anacardi* frutta-a-guscio gianduia torrone
     amendoa* avela avelas noz nozes castanha-de-caju castanha-do-para pistacio* pistachio* frutos-de-casca-rija caju
     noten noot amandel* hazelno* walno* cashewno* pistacheno* pecanno* paranoten schaalvruchten
     hasselnott* hasselnod* valnott* valnod* notter nodder mandler cashewnott* cashewnod*
     orzech* migdal* pistacj*`,
  ],
  [
    'en:peanuts',
    `satay monkey-nut beer-nut peanutbutter
     *erdnuss* arachid*
     cacahouete* cacahuete* cacahuate* mani
     amendoim amendoins pinda* aardnoot aardnoten
     jordnott* jordnod* peanott*
     orzeszki-ziemne orzechy-ziemne orzeszki-arachidowe fistaszk*`,
  ],
  [
    'en:milk',
    `buttermilk ghee paneer mozzarella cheddar parmesan parmigiano* feta brie ricotta mascarpone halloumi gouda
     emmental* edam camembert gorgonzola stilton pecorino* grana-padano gruyere* roquefort kefir quark skyr
     fromage creme ice-cream milkshake curd custard bechamel tzatziki raita lassi kulfi khoya lactalbumin
     lactoglobulin lactoferrin white-chocolate milk-chocolate shortbread butterscotch caseinate* casein*
     *milch* *milk* butterreinfett butterfett butter* sahne* schlagsahne rahm* *kase *molke* joghurt* schmand
     topfen laktose kasein* milcheiweiss
     beurre* lactoserum caseine yaourt* laitier* laitiere* lacte* chocolat-au-lait
     mantequilla nata queso* suero caseina* caseinato* yogur* lactosa lacteo* lactea*
     burro panna formaggi* siero lattosio latticin* latticell*
     manteiga natas queijo* soro-de-leite soro iogurte*
     boter* roomboter* room slagroom* kaas* *melk* wei weipoeder karnemelk caseinaat*
     mjolk* smor smorfett flode flodepulver gradde gradd* ost osten ostepulver myse* vassle* laktos maelk*
     skummetmelk*
     mlek* mleczn* maslo maslan* smietan* serwatk* kazein* laktoz*`,
  ],
  [
    'en:eggs',
    `mayonnaise mayo aioli meringue hollandaise bearnaise ovomucoid ovomucin vitellin livetin eggnog advocaat
     quiche omelette omelet frittata tartare-sauce tartar-sauce e1105 egg* lemon-curd caesar-dressing caesar-sauce
     vollei* eier* eigelb* eiweiss* eiklar* eipulver huhnerei* huhnervollei* huhnereiweiss*
     oeuf* blanc-d-oeuf jaune-d-oeuf mayonesa maionese majonez* majonnas* mayonaise
     huevo* yema albumina uovo uova tuorl* albume ovo ovos gema-de-ovo
     eieren eigeel* eiwit* eipoeder scharrelei* kippenei*
     aeg aegge* eggeplomme* eggehvite* agg aggul* aggvit*
     jaja jajka jajko jaj jajeczn* jajecz*`,
  ],
  [
    'en:soybeans',
    `soya* soybean* soy natto okara yuba teriyaki shoyu hoisin tofu* tvp
     *soja* soia sojasosse sojowy sojowa`,
  ],
  [
    'en:gluten',
    `freekeh emmer khorasan wheatgerm bread breadcrumb bread-crumb rusk panko pitta pita naan ciabatta focaccia
     baguette brioche croissant crouton biscuit cracker wafer pastry pasta spaghetti macaroni lasagne lasagna
     fusilli penne tagliatelle linguine gnocchi crumpet muffin bagel doughnut donut shortbread gingerbread oatcake
     flatbread crispbread soy-sauce teriyaki beer lager stout muesli granola batter tempura filo bran
     *weizen* weizenmehl mehl *roggen* *gerste* hafer* haferflocken dinkel* malz *malzextrakt griess hartweizen*
     hartweizengriess grunkern paniermehl semmelbrosel brot
     orge seigle avoine epeautre froment* chapelure semoule*-de-ble pain
     avena centeno espelta trigo* cebada semola* pan-rallado harina-de-trigo
     frumento segale malto farina-di-frumento farina-di-grano pangrattato semolino
     cevada centeio aveia malte farinha-de-trigo
     tarwe* gerst* rogge* haver haver* mout moutextract moutmeel paneermeel brood
     vete vetemjol vetestarkelse vetegluten hvede* hvete* rug* ragmjol bygg* havre* strobrod* malt maltextrakt
     pszen* zyto zytni* jeczmie* owies owsian* slod* orkisz*`,
  ],
  [
    'en:celery',
    `celery-salt *sellerie* celeri-rave aipo apionabo selderie *selderij* selleri* seler*`,
  ],
  [
    'en:mustard',
    `dijon piccalilli remoulade mustard* senf* mostarda mosterd* senap* sennep* gorczyc*`,
  ],
  [
    'en:sesame-seeds',
    `tahin* tehina hummus houmous humus sesam* ajonjoli gergelim sezam* zaatar za-atar dukkah gomasio halwa`,
  ],
  [
    'en:sulphur-dioxide-and-sulphites',
    `*sulphit* *sulfit* so2 metabisulph* metabisulf* schwefeldioxid* dioxyde-de-soufre anhydride-sulfureux
     dioxido-de-azufre anidride-solforosa dioxido-de-enxofre *sulfiet* zwaveldioxide svaveldioxid* svovldioxid*
     svoveldioksid* dwutlenek-siarki siarczyn* solfit*`,
  ],
  ['en:lupin', `*lupin* altramuz* tremoco* lubin*`],
]

const MATCHERS = VOCABULARY.map(([group, words]) => ({
  group,
  re: new RegExp(`${START}(?:${alternatives(words)})${END}`),
}))

/* ---------------------------------------------------------------------------
 * Lookalikes
 * ------------------------------------------------------------------------- */

const ANY_ALLERGEN =
  '(?:added-)?(?:gluten|wheat|milk|dairy|lactose|eggs?|nuts?|peanuts?|tree-nuts?|soya?|soja|fish|shellfish|sesame|celery|mustard|sul(?:ph|f)ites?|lupin|casein|whey|crustaceans?|mollus[ck]s?|lait|oeufs?|ble|noix|arachides?|milch|ei|eier|nusse|weizen|leche|huevos?|trigo|latte|uova|glutine|frumento|melk|noten|tarwe|ei(?:eren)?)'

/** Plants that lend their name to milks, creams, butters and cheeses. */
const PLANT =
  'coconut|coco|cocos|cocco|almond|almendras?|amandes?|mandorl[ae]|amendoas?|oat|avoine|avena|aveia|soya?|soja|soia|rice|riz|riso|arroz|cashew|cajou|hazelnut|noisettes?|nocciol[ae]|avellanas?|hemp|pea|tiger-nut|chufa|quinoa|spelt|epeautre'
/** Short on purpose: "hazelnut cream" is often made with real cream. */
const CREAM_PLANT = 'coconut|coco|cocos|cocco|oat|avoine|avena|aveia|soya?|soja|soia|rice|riz|riso|arroz|almond|cashew'
const BUTTER_PLANT = `${PLANT}|cocoa|cacao|shea|karite|peanut|cacahou?etes?|cacahuates?|mani|arachides?|arachidi|amendoim|pistachio|walnut|macadamia|brazil-nut|nut|seed|sunflower|sesame|mango|kokum|illipe|apple`
/** "Almond butter biscuits" are butter biscuits, so the butter is real. */
const NOT_BAKED = '(?!-(?:biscuit|cookie|cake|shortbread|croissant|pastr|toffee|fudge|icing|sauce|filling|cream))'

const NON_WHEAT =
  '(?:rice|corn|maize|lentil|chickpea|pea|bean|potato|buckwheat|quinoa|tapioca|gluten-free|prawn|konjac|glass|mung-bean|sweet-potato|fish|crab|veg|vegetable)'

/** Phrases where an allergen word does not mean the allergen, and what is left. */
const LOOKALIKES: ReadonlyArray<{ re: RegExp; left: string }> = (
  [
    // Said to be absent. "Free-range" is not "free".
    [`(${NON_WHEAT})-(?:pasta|spaghetti|macaroni|penne|fusilli|noodle|cracker|crispbread|wafer|batter|bran)s?`, '$1'],
    [`egg-free-(?:mayonnaise|mayo|meringues?)`, '|'],
    [`gluten-free-(?:bread|breadcrumbs?|pastry|biscuits?|muffins?|beer)`, '|'],
    [`(pasta)-(?=(?:de|di)-)`, '|'], // "pasta di cacao" is cocoa paste
    [`${ANY_ALLERGEN}-free(?!-range)`, '|'],
    [`(?:free-(?:from|of)|does-not-contain|contains-no|with-no|no|non|without|sans|ohne|senza|sin|sem|zonder|uten|utan)-${ANY_ALLERGEN}`, '|'],
    [`(?:gluten|laktose|lactose|milch|ei|nuss|soja|weizen|melk)(?:frei|vrij)(?:e[snrm]?)?|(?:gluten|laktos|laktose|melke?)fri(?:tt|a|e)?`, '|'],
    // UK boilerplate: "for allergens, including cereals containing gluten, see ..."
    [`including-(?:cereals|grains)-containing-gluten`, '|'],

    // Plant-based versions of animal foods.
    [`(?:vegan|plant-?based)-(?:style-)?(?:milk|butter|cream|cheese|cheddar|mozzarella|parmesan|feta|yogh?urt|mayonnaise|mayo|eggs?|fish|tuna|salmon|prawns?)`, 'vegan'],
    [`(${PLANT})(?:-(${PLANT}))?-(?:milks?|melk|drinks?)(?!-chocolate)`, '$1|$2'],
    [`(${CREAM_PLANT})-creams?${NOT_BAKED}|creamed-coconut|cream-of-coconut`, '$1|'],
    [`(${BUTTER_PLANT})-butters?${NOT_BAKED}`, '$1|'],
    [`(soya?|soja|oat|almond|cashew|coconut)-(?:yogh?urts?|cheeses?)`, '$1'],
    [`(kokos(?:nuss)?|cocos|soja|hafer|haver|reis|rijst|mandel|amandel|nuss|haselnuss|cashew|dinkel)(?:milch|melk|drink|sahne|creme|room|joghurt|yoghurt|kase|kaas)(?:pulver|extrakt|poeder)?`, '$1'],
    [`(kakao|cacao|shea|erdnuss|mandel|nuss|haselnuss|amandel)(?:butter|boter)`, '$1'],
    [`pindakaas`, 'pinda'],
    [`(?:laits?|leche|latte|leite|beurres?|burro|manteca|mantequilla|manteiga)-(?:de-|d-|di-)(${BUTTER_PLANT})`, '$1'],
    [`(?:cremes?|crema|nata|panna|yaourts?|fromages?|queso|yogur)-(?:de-|d-|di-|au-)(${CREAM_PLANT})`, '$1'],
    // Lactic acid is "milk acid" in German and Dutch, but comes from fermented sugar.
    [`milchsaure[a-z]*|melkzuur[a-z]*`, '|'],
    // "Eiweiss" and "eiwit" mean protein as well as egg white.
    [`(?:pflanzlich[a-z]*|plantaardig[a-z]*)-ei(?:weiss|wit)[a-z]*`, '|'],

    // Names that only borrow the word.
    [`cream-of-tartar|creme-de-(?:tartre|cassis|menthe|marrons?|riz)|creme?-balsami[a-z]*|cream-(?:soda|sherry)|room-temperature|milk-thistle|haricots?-beurre`, '|'],
    [`cream-(crackers?)`, '$1'],
    [`butter-?beans?|butterhead|butter-lettuce|butternuts?(?:-squash)?|buttercup-squash|butterfly-pea|vegetable-ghee`, '|'],
    [`egg-?plants?`, '|'],
    [`buckwheat|buchweizen[a-z]*|boekweit[a-z]*|(?:grano|trigo)-(?:saraceno|sarraceno|mourisco)|ble-noir|sarrasin|bovete|bokhvete|boghvede[a-z]*`, '|'],
    [`nutmegs?|coco-?nuts?|(?:water-?)?chest-?nuts?|tiger-?nuts?|(?:palm|cola|kola)-nuts?|muskat[a-z]*|nootmuska[a-z]*|kokosnuss[a-z]*|kokosno[a-z]*`, '|'],
    [`noix-de-(?:coco|muscade|palme)|noc[ei]-(?:moscat[ae]|di-cocco)|nuez-moscada|noz-moscada`, '|'],
    [`noix-de-(?:saint|st)-jacques`, 'scallop'],
    [`(?:king-)?oyster-mushrooms?|austern(?:pilz|seitling)[a-z]*|oesterzwam[a-z]*`, '|'],
    [`crab-apples?|lachsschinken|roe-deer`, '|'],
    [`crab-sticks?`, 'crab-surimi'],
    [`bean-curd`, 'tofu'],
    [`tintenfisch[a-z]*`, 'squid'],
    [`(?:ginger|root)-beers?`, '|'],
    [`(?:monkey|beer|ground)-nuts?|orzech[a-z]*-ziemn[a-z]*|orzeszk[a-z]*-(?:ziemn|arachid)[a-z]*`, 'peanut'],
  ] as ReadonlyArray<readonly [pattern: string, left: string]>
).map(([pattern, left]) => ({ re: new RegExp(`${START}(?:${pattern})${END}`, 'g'), left }))

/* ---------------------------------------------------------------------------
 * "May contain" wording that the diet checks do not need
 * ------------------------------------------------------------------------- */

const WARNING_RE = new RegExp(
  [
    '\\b(?:not|un)[ -]?suitable for[^.;\\n]*(?:allerg|intoleran|coeliac|celiac|sufferer)[^.;\\n]*',
    '\\b(?:made|produced|packed|manufactured|prepared) (?:on|using|with) (?:a |the )?(?:shared |same )?(?:equipment|lines?|machinery)[^.;)\\n]*',
  ].join('|'),
  'gi',
)

/* ---------------------------------------------------------------------------
 * Reading text
 * ------------------------------------------------------------------------- */

function scan(text: string): CanonicalAllergen[] {
  let words = toWords(text)
  for (const { re, left } of LOOKALIKES) words = words.replace(re, left)
  const phrases = words.split('|').map((phrase) => phrase.replace(/-/g, ' '))
  const plain = phrases.join(' , ')

  const found = new Set<CanonicalAllergen>(phrases.flatMap((phrase) => allergensInText(phrase)))
  for (const [re, group] of KEYWORDS) if (re.test(plain)) found.add(group)
  for (const { re, group } of MATCHERS) if (re.test(words)) found.add(group)
  return [...found]
}

/** Allergens named as contents. "May contain ..." wording is left out. */
export function allergensNamedIn(text: string | null | undefined): CanonicalAllergen[] {
  return text ? scan(withoutTraces(text.replace(WARNING_RE, ' '))) : []
}

/** Allergens named only in "may contain", "made in a factory ..." wording. */
export function tracesNamedIn(text: string | null | undefined): CanonicalAllergen[] {
  if (!text) return []
  const clauses = [...(text.match(WARNING_RE) ?? []), ...(text.match(TRACES_RE) ?? [])]
  return [...new Set(clauses.flatMap(scan))]
}

/**
 * Plain foods that ARE the allergen, so nothing else is hiding in the name.
 * Recipe foods (Worcestershire sauce, mayonnaise, bread) are left off on
 * purpose: knowing one allergen in them says nothing about the others.
 */
const PLAIN_ALLERGENS = new RegExp(
  `${START}(?:${alternatives(
    `milk milkfat buttermilk butter butterfat butteroil cheese cream whey casein caseinate lactose yogurt yoghurt skyr kefir ghee curd
     mozzarella cheddar parmesan ricotta mascarpone emmental gouda feta
     wheat wheatgerm barley rye oat oatmeal spelt semolina malt durum gluten bulgur couscous
     egg albumen soya soybean soy nut peanut macadamia brazil-nut tree-nut pine-nut
     fish haddock mackerel cod salmon tuna hake halibut plaice pollock pollack sardine pilchard herring sprat trout
     anchovy anchovies prawn shrimp crab lobster langoustine crayfish mussel oyster squid octopus cuttlefish clam scallop cockle whelk
     celeriac sesame sulphite sulfite sulphur-dioxide metabisulphite metabisulfite lupin
     lait beurre creme lactoserum farine-de-ble ble oeuf orge seigle avoine noisette amande
     milch magermilch vollmilch magermilchpulver vollmilchpulver butterreinfett sahne molke molkenpulver molkenerzeugnis
     susssmolkenpulver weizenmehl weizen gerste gerstenmalz roggen hafer haferflocken haselnusse mandeln eier
     latte leche burro siero frumento farina-di-frumento uova nocciole mandorle trigo huevo
     melk tarwe tarwebloem boter`,
  )})${END}`,
  'g',
)

/** The text without its plain allergen words, to check what else is in there. */
export function withoutAllergenWords(text: string): string {
  const words = toWords(withoutTraces(text))
  const rest = words.replace(PLAIN_ALLERGENS, '')
  return rest === words ? text : rest.replace(/-/g, ' ').replace(/\|/g, ', ')
}

/* ---------------------------------------------------------------------------
 * Foods that usually hide an allergen
 * ------------------------------------------------------------------------- */

const OFTEN_CONTAINS: ReadonlyArray<readonly [readonly CanonicalAllergen[], RegExp]> = (
  [
    [['en:milk', 'en:eggs'], 'brioche|croissant|pastry|cake|biscuit|cookie|sponge|muffin|waffle|pancake|custard|batter'],
    [['en:milk', 'en:soybeans'], 'chocolate|chocolat|schokolade|cioccolato|chocolade|toffee|fudge'],
    [['en:gluten', 'en:eggs'], '(?<!rice-|glass-|konjac-)noodle|(?<!rice-|fish-|crab-|potato-)cake|cookie|sponge|waffle|pancake|stuffing|sausage|burger|meatball|nugget|haggis|black-pudding|dumpling|worcester(?:shire)?-sauce'],
    [['en:milk', 'en:nuts'], 'pesto'],
    [['en:gluten'], 'yeast-extract'],
    [['en:sulphur-dioxide-and-sulphites'], 'dried-apricot'],
    [['en:mustard', 'en:celery'], 'curry|curry-powder|curry-paste|spice-mix|spice-blend|mixed-spice|seasoning'],
    [['en:celery', 'en:gluten'], 'stock|stock-cube|bouillon|gravy|gravy-powder'],
    [['en:soybeans', 'en:eggs'], '(?<!sunflower-|rapeseed-|soya-|soy-)lecithin|(?<!sunflower-|rapeseed-|soya-|soy-)e322'],
    [['en:soybeans', 'en:gluten'], '(?:hydrolysed-|hydrolyzed-|textured-)?vegetable-protein'],
  ] as ReadonlyArray<readonly [readonly CanonicalAllergen[], string]>
).map(([groups, words]) => [groups, new RegExp(`${START}(?:${words})s?${END}`)] as const)

/**
 * Allergens a recipe food usually has, when the label does not say what is in
 * it. Only for ingredients whose contents are not listed.
 */
export function allergensOftenIn(name: string): CanonicalAllergen[] {
  const words = toWords(withoutTraces(name))
  // "Lecithins (sunflower)", "pastry (flour, ...)": the label does say.
  if (/\([^)]*[a-z]{3}/i.test(name) || /sunflower|rapeseed|tournesol|sonnenblumen/.test(words)) return []
  return [...new Set(OFTEN_CONTAINS.flatMap(([groups, re]) => (re.test(words) ? groups : [])))]
}
