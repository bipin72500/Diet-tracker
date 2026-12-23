import type { DietFood, DietRecipe, MealSlot } from '../types/database'

const HINGLISH_SYNONYMS: Record<string, readonly string[]> = {
  anda: ['egg', 'boiled egg', 'omelette', 'bhurji'],
  andey: ['egg', 'boiled egg'],
  ande: ['egg', 'boiled egg'],
  egg: ['anda', 'andey'],
  dahi: ['curd', 'yogurt'],
  curd: ['dahi', 'yogurt'],
  yogurt: ['dahi', 'curd'],
  doodh: ['milk'],
  dudh: ['milk'],
  milk: ['doodh'],
  roti: ['chapati', 'phulka', 'fulka'],
  fulka: ['roti', 'chapati', 'phulka'],
  phulka: ['roti', 'chapati'],
  chapati: ['roti', 'phulka'],
  chawal: ['rice', 'bhat'],
  bhat: ['rice', 'chawal'],
  rice: ['chawal', 'bhat'],
  aloo: ['potato', 'alu'],
  alu: ['potato', 'aloo'],
  potato: ['aloo'],
  pyaaz: ['onion'],
  onion: ['pyaaz'],
  gobhi: ['cauliflower', 'gobi'],
  gobi: ['cauliflower', 'gobhi'],
  bhindi: ['okra', 'ladyfinger'],
  okra: ['bhindi'],
  chana: ['chickpea', 'chole', 'kala chana'],
  chickpea: ['chana', 'chole'],
  moongfali: ['peanut', 'singdana', 'groundnut'],
  singdana: ['peanut', 'moongfali'],
  peanut: ['moongfali', 'singdana'],
  badam: ['almond'],
  almond: ['badam'],
  akhrot: ['walnut'],
  walnut: ['akhrot'],
  gud: ['jaggery', 'gur'],
  jaggery: ['gud', 'gur'],
  shakkar: ['sugar', 'cheeni'],
  cheeni: ['sugar'],
  nimbu: ['lemon', 'lime'],
  lemon: ['nimbu'],
  kela: ['banana'],
  banana: ['kela'],
  seb: ['apple'],
  apple: ['seb'],
  chai: ['tea'],
  tea: ['chai'],
  chaas: ['buttermilk', 'mattha'],
  mattha: ['buttermilk', 'chaas'],
  dal: ['daal', 'dhal', 'lentil'],
  daal: ['dal', 'dhal', 'lentil'],
  dhal: ['dal', 'daal', 'lentil'],
  arhar: ['toor', 'tur', 'dal'],
  tur: ['toor', 'arhar', 'dal'],
  lentil: ['dal', 'daal', 'dhal'],
  soya: ['soya chunks', 'soy', 'soyabean', 'nutrela'],
  soyabean: ['soya chunks', 'soya', 'soy', 'nutrela'],
  nutrela: ['soya chunks', 'soya', 'soy'],
  sabzi: ['sabji', 'curry', 'veg'],
  sabji: ['sabzi', 'curry', 'veg'],
  tel: ['oil', 'cooking oil'],
  oil: ['tel', 'cooking oil'],
  matar: ['green peas', 'peas'],
  atta: ['wheat flour', 'roti'],
  suji: ['rava', 'upma', 'semolina'],
  rava: ['suji', 'upma', 'semolina'],
  torai: ['ridge gourd', 'turai'],
  turai: ['ridge gourd', 'torai'],
  karela: ['bitter gourd'],
  paneer: ['cottage cheese', 'panir'],
  panir: ['paneer'],
  murga: ['chicken'],
  chicken: ['murga'],
  machli: ['fish'],
  fish: ['machli'],
  poha: ['chiwda', 'flattened rice'],
  chiwda: ['poha'],
  khajoor: ['dates'],
  dates: ['khajoor'],
  aam: ['mango'],
  amrood: ['guava'],
  anar: ['pomegranate'],
  tarbooj: ['watermelon'],
  papita: ['papaya'],
  alsi: ['flax'],
  kaju: ['cashew'],
  kishmish: ['raisins'],
  lauki: ['bottle gourd', 'ghiya'],
  ghiya: ['lauki', 'bottle gourd'],
  baingan: ['brinjal', 'eggplant'],
}

const SLOT_BOOST_KEYWORDS: Record<MealSlot, readonly string[]> = {
  breakfast: ['oats', 'egg', 'anda', 'poha', 'upma', 'idli', 'dosa', 'bread', 'chai', 'milk', 'paratha', 'chilla', 'dalia', 'cornflakes', 'banana'],
  lunch: ['roti', 'rice', 'chawal', 'dal', 'rajma', 'chole', 'sabzi', 'paneer', 'chicken', 'curd', 'dahi', 'salad', 'khichdi'],
  snack: ['whey', 'banana', 'chana', 'makhana', 'murmura', 'peanut', 'almond', 'apple', 'sattu', 'protein bar', 'coffee', 'chai', 'biscuit', 'sprouts'],
  dinner: ['roti', 'paneer', 'chicken', 'fish', 'egg', 'dal', 'sabzi', 'soya', 'tofu', 'rice', 'salad', 'khichdi'],
  other: ['whey', 'ghee', 'oil', 'honey', 'milk', 'water'],
}

export function normalizeQuery(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Expands a query with Hinglish/English synonym tokens. */
export function expandSearchTerms(rawQuery: string): {
  phrase: string
  tokens: string[]
  expanded: string[]
} {
  const phrase = normalizeQuery(rawQuery)
  const tokens = phrase ? phrase.split(' ').filter(Boolean) : []
  const expandedSet = new Set<string>(tokens)
  for (const token of tokens) {
    const syns = HINGLISH_SYNONYMS[token]
    if (syns) {
      for (const s of syns) expandedSet.add(s)
    }
  }
  return { phrase, tokens, expanded: Array.from(expandedSet) }
}

export type SearchCandidate =
  | { kind: 'food'; item: DietFood; id: string; title: string; score: number }
  | { kind: 'recipe'; item: DietRecipe; id: string; title: string; score: number }

function computeTextScore(
  title: string,
  aliases: readonly string[],
  phrase: string,
  tokens: readonly string[],
  expanded: readonly string[],
): number {
  if (!phrase) return 10
  const nameNorm = normalizeQuery(title)
  const aliasNorms = aliases.map(normalizeQuery)

  let score = 0
  if (nameNorm === phrase) score += 160
  else if (nameNorm.startsWith(phrase)) score += 120
  else if (nameNorm.includes(` ${phrase}`)) score += 85
  else if (nameNorm.includes(phrase)) score += 70

  for (const alias of aliasNorms) {
    if (alias === phrase) score = Math.max(score, 145)
    else if (alias.startsWith(phrase)) score = Math.max(score, 108)
    else if (alias.includes(phrase)) score = Math.max(score, 78)
  }

  // Token matching including Hinglish synonyms
  if (score === 0) {
    let matchedDirect = 0
    for (const token of tokens) {
      if (nameNorm.includes(token) || aliasNorms.some((a) => a.includes(token))) {
        matchedDirect += 1
      }
    }
    if (matchedDirect === tokens.length && tokens.length > 0) {
      score += 62
    } else if (matchedDirect > 0) {
      score += matchedDirect * 20
    } else {
      for (const syn of expanded) {
        if (nameNorm.includes(syn) || aliasNorms.some((a) => a.includes(syn))) {
          score += 48
          break
        }
      }
    }
  }

  return score
}

/**
 * Ranks Layer 1 items (personal foods + starter DB + recipes) using:
 * exact prefix > alias/Hinglish > personal ownership > recent frequency > meal-slot relevance.
 */
export function rankLayer1Items(params: {
  foods: readonly DietFood[]
  recipes: readonly DietRecipe[]
  query: string
  mealSlot: MealSlot
  recentFreq: Record<string, number>
  filter: 'all' | 'recipes' | 'custom'
}): SearchCandidate[] {
  const { foods, recipes, query, mealSlot, recentFreq, filter } = params
  const { phrase, tokens, expanded } = expandSearchTerms(query)
  const slotKeywords = SLOT_BOOST_KEYWORDS[mealSlot] ?? []
  const results: SearchCandidate[] = []

  if (filter !== 'custom') {
    for (const recipe of recipes) {
      const baseScore = computeTextScore(recipe.title, [], phrase, tokens, expanded)
      if (phrase && baseScore === 0) continue
      const freq = recentFreq[recipe.title.toLowerCase()] ?? 0
      const boost = 24 + Math.min(30, freq * 6)
      results.push({
        kind: 'recipe',
        item: recipe,
        id: recipe.id,
        title: recipe.title,
        score: baseScore + boost,
      })
    }
  }

  if (filter !== 'recipes') {
    for (const food of foods) {
      if (filter === 'custom' && !food.user_id) continue
      const baseScore = computeTextScore(
        food.name,
        food.hinglish_aliases ?? [],
        phrase,
        tokens,
        expanded,
      )
      if (phrase && baseScore === 0) continue

      let boost = 0
      if (food.user_id) boost += 20
      const freq = recentFreq[food.name.toLowerCase()] ?? 0
      boost += Math.min(30, freq * 6)

      const lower = food.name.toLowerCase()
      if (slotKeywords.some((kw) => lower.includes(kw))) {
        boost += 8
      }

      results.push({
        kind: 'food',
        item: food,
        id: food.id,
        title: food.name,
        score: baseScore + boost,
      })
    }
  }

  return results
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
    .slice(0, phrase ? 30 : 20)
}
