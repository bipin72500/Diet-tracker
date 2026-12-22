import type { FoodUnit, NutrientValues } from '../types/database'
import { safeNum } from './nutrition'

export interface ExternalFoodCandidate {
  externalId: string
  name: string
  brand: string | null
  source: 'open_food_facts' | 'usda'
  per_100g: NutrientValues
  units: FoodUnit[]
  category: string
}

const TIMEOUT_MS = 6000

async function fetchJsonWithTimeout(
  url: string,
  signal: AbortSignal,
): Promise<unknown> {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), TIMEOUT_MS)
  const onParentAbort = () => controller.abort()
  signal.addEventListener('abort', onParentAbort, { once: true })

  try {
    const response = await fetch(url, { signal: controller.signal })
    if (!response.ok) return null
    return await response.json()
  } catch {
    return null
  } finally {
    window.clearTimeout(timeout)
    signal.removeEventListener('abort', onParentAbort)
  }
}

function parseServingGrams(servingSize: unknown): number | null {
  if (typeof servingSize !== 'string') return null
  const match = /(\d+(?:\.\d+)?)\s*(g|gm|ml)\b/i.exec(servingSize)
  if (!match) return null
  const val = Number(match[1])
  if (!Number.isFinite(val) || val < 5 || val > 500) return null
  return Math.round(val)
}

async function searchOpenFoodFacts(
  query: string,
  signal: AbortSignal,
): Promise<ExternalFoodCandidate[]> {
  const encoded = encodeURIComponent(query)
  const url = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encoded}&search_simple=1&action=process&json=1&page_size=10&fields=code,product_name,brands,serving_size,nutriments`
  const data = (await fetchJsonWithTimeout(url, signal)) as {
    products?: Array<Record<string, unknown>>
  } | null

  const products = data?.products
  if (!Array.isArray(products)) return []

  const results: ExternalFoodCandidate[] = []
  for (const product of products) {
    const nameRaw =
      typeof product.product_name === 'string' ? product.product_name.trim() : ''
    if (!nameRaw) continue

    const nutriments =
      product.nutriments && typeof product.nutriments === 'object'
        ? (product.nutriments as Record<string, unknown>)
        : null
    if (!nutriments) continue

    // Defensive kcal extraction: prefer energy-kcal_100g, fallback to kJ / 4.184
    let calories = safeNum(nutriments['energy-kcal_100g'])
    if (calories === 0) {
      const kj = safeNum(nutriments['energy_100g'])
      if (kj > 0) calories = kj / 4.184
    }
    const protein_g = safeNum(nutriments['proteins_100g'])
    const carbs_g = safeNum(nutriments['carbohydrates_100g'])
    const fat_g = safeNum(nutriments['fat_100g'])
    const fiber_g = safeNum(nutriments['fiber_100g'])

    if (calories === 0 && protein_g === 0 && carbs_g === 0 && fat_g === 0) continue

    const brand =
      typeof product.brands === 'string' && product.brands.trim()
        ? product.brands.split(',')[0].trim()
        : null
    const servingGrams = parseServingGrams(product.serving_size)
    const units: FoodUnit[] = servingGrams
      ? [
          { label: 'serving', grams: servingGrams, is_default: true },
          { label: 'g', grams: 1 },
        ]
      : [
          { label: 'g', grams: 1, is_default: true },
          { label: 'serving (100g)', grams: 100 },
        ]

    const code = typeof product.code === 'string' ? product.code : nameRaw
    results.push({
      externalId: `off_${code}`,
      name: brand && !nameRaw.toLowerCase().includes(brand.toLowerCase())
        ? `${nameRaw} (${brand})`
        : nameRaw,
      brand,
      source: 'open_food_facts',
      category: 'packaged',
      per_100g: {
        calories: Math.round(calories),
        protein_g: Number(protein_g.toFixed(1)),
        carbs_g: Number(carbs_g.toFixed(1)),
        fat_g: Number(fat_g.toFixed(1)),
        fiber_g: Number(fiber_g.toFixed(1)),
      },
      units,
    })
  }
  return results.slice(0, 6)
}

async function searchUsda(
  query: string,
  signal: AbortSignal,
): Promise<ExternalFoodCandidate[]> {
  const configuredKey = (
    import.meta.env.VITE_USDA_API_KEY as string | undefined
  )?.trim()
  const apiKey = configuredKey || 'DEMO_KEY'

  const url = `https://api.nal.usda.gov/fdc/v1/foods/search?query=${encodeURIComponent(
    query,
  )}&pageSize=6&api_key=${encodeURIComponent(apiKey)}`

  const data = (await fetchJsonWithTimeout(url, signal)) as {
    foods?: Array<Record<string, unknown>>
  } | null

  const foods = data?.foods
  if (!Array.isArray(foods)) return []

  const results: ExternalFoodCandidate[] = []
  for (const item of foods) {
    const description =
      typeof item.description === 'string' ? item.description.trim() : ''
    if (!description) continue

    const list = Array.isArray(item.foodNutrients)
      ? (item.foodNutrients as Array<Record<string, unknown>>)
      : []
    const pick = (needle: string, altNumber?: string): number => {
      const hit = list.find((n) => {
        const num = String(n.nutrientNumber ?? '')
        const name = String(n.nutrientName ?? '').toLowerCase()
        return (altNumber && num === altNumber) || name.includes(needle)
      })
      return safeNum(hit?.value)
    }

    const calories = pick('energy', '208')
    const protein_g = pick('protein', '203')
    const carbs_g = pick('carbohydrate', '205')
    const fat_g = pick('total lipid', '204')
    const fiber_g = pick('fiber', '291')

    if (calories === 0 && protein_g === 0 && carbs_g === 0 && fat_g === 0) continue

    const brandOwner =
      typeof item.brandOwner === 'string' && item.brandOwner.trim()
        ? item.brandOwner.trim()
        : null
    const rawServing = safeNum(item.servingSize)
    const servingGrams = rawServing >= 5 && rawServing <= 500 ? Math.round(rawServing) : null

    const units: FoodUnit[] = servingGrams
      ? [
          { label: 'serving', grams: servingGrams, is_default: true },
          { label: 'g', grams: 1 },
        ]
      : [
          { label: 'g', grams: 1, is_default: true },
          { label: 'serving (100g)', grams: 100 },
        ]

    const fdcId = String(item.fdcId ?? description)
    results.push({
      externalId: `usda_${fdcId}`,
      name: description
        .toLowerCase()
        .replace(/\b\w/g, (c) => c.toUpperCase())
        .slice(0, 72),
      brand: brandOwner,
      source: 'usda',
      category: 'packaged',
      per_100g: {
        calories: Math.round(calories),
        protein_g: Number(protein_g.toFixed(1)),
        carbs_g: Number(carbs_g.toFixed(1)),
        fat_g: Number(fat_g.toFixed(1)),
        fiber_g: Number(fiber_g.toFixed(1)),
      },
      units,
    })
  }
  return results.slice(0, 5)
}

/**
 * Queries free public nutrition databases (Open Food Facts + optional USDA FoodData Central).
 * Fails silently on network/timeout/429 so Layer 1 is never blocked.
 */
export async function searchExternalFoods(
  query: string,
  signal: AbortSignal,
): Promise<ExternalFoodCandidate[]> {
  const trimmed = query.trim()
  if (trimmed.length < 3) return []

  const [offResults, usdaResults] = await Promise.all([
    searchOpenFoodFacts(trimmed, signal),
    searchUsda(trimmed, signal),
  ])

  const seen = new Set<string>()
  const merged: ExternalFoodCandidate[] = []
  for (const item of [...offResults, ...usdaResults]) {
    const key = item.name.toLowerCase().trim()
    if (seen.has(key)) continue
    seen.add(key)
    merged.push(item)
  }
  return merged.slice(0, 10)
}
