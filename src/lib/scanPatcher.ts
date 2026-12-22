import { matchDetectedComponent, recomputeDraftItem, type MatchContext, type ScanDraftItem } from './scanMatcher'
import { generateId } from './meals'

export interface PatchResult {
  handled: boolean
  items: ScanDraftItem[]
  summary: string
}

function findMatchingItemIndex(items: readonly ScanDraftItem[], fragment: string): number {
  const target = fragment.toLowerCase().trim()
  if (!target) return -1
  let idx = items.findIndex(
    (i) =>
      i.title.toLowerCase().includes(target) ||
      i.rawName.toLowerCase().includes(target),
  )
  if (idx >= 0) return idx

  // Common Hinglish shortcuts
  const map: Record<string, string[]> = {
    roti: ['roti', 'chapati', 'phulka'],
    chapati: ['roti', 'chapati'],
    dal: ['dal', 'daal', 'rajma', 'chole'],
    daal: ['dal', 'daal'],
    rice: ['rice', 'chawal', 'pulao', 'biryani'],
    chawal: ['rice', 'chawal'],
    egg: ['egg', 'anda', 'omelette', 'bhurji'],
    eggs: ['egg', 'anda'],
    anda: ['egg', 'anda'],
    curd: ['curd', 'dahi'],
    dahi: ['curd', 'dahi'],
    milk: ['milk', 'doodh'],
    doodh: ['milk', 'doodh'],
    paneer: ['paneer'],
    chicken: ['chicken', 'murga'],
    salad: ['salad', 'cucumber', 'kheera'],
    sabzi: ['sabzi', 'bhindi', 'aloo', 'gobhi'],
  }
  const syns = map[target] ?? []
  idx = items.findIndex((i) => {
    const t = i.title.toLowerCase()
    const r = i.rawName.toLowerCase()
    return syns.some((s) => t.includes(s) || r.includes(s))
  })
  return idx
}

/**
 * Instant zero-cost local Hinglish / English 1-line rule patcher.
 * Handles qty tweaks, removals, origin/oil changes, and common swaps without API calls.
 */
export function applyLocalPatch(
  rawText: string,
  items: readonly ScanDraftItem[],
  ctx: MatchContext,
): PatchResult {
  const text = rawText.trim().toLowerCase()
  if (!text || items.length === 0) {
    return { handled: false, items: [...items], summary: '' }
  }

  let next = items.map((i) => ({ ...i }))
  const actions: string[] = []

  // Split chained commands on commas or " and "
  const parts = text
    .split(/,|\band\b|\baur\b(?=\s+(?:bahar|ghar|kam|no|extra))/i)
    .map((s) => s.trim())
    .filter(Boolean)

  for (const part of parts) {
    // 1. Origin / Oil tweaks
    if (/(bahar ka|restaurant|outside|hotel)/.test(part)) {
      next = next.map((item) =>
        recomputeDraftItem(
          { ...item, isOutside: true, oilOverrideTsp: null },
          ctx.customMeasures,
          ctx.oilStyle,
        ),
      )
      actions.push('Set to Bahar ka')
      continue
    }
    if (/(ghar ka|home\s*made|homemade)/.test(part)) {
      next = next.map((item) =>
        recomputeDraftItem(
          { ...item, isOutside: false, oilOverrideTsp: null },
          ctx.customMeasures,
          ctx.oilStyle,
        ),
      )
      actions.push('Set to Ghar ka')
      continue
    }
    if (/(no oil|zero oil|bina tel|oil free)/.test(part)) {
      next = next.map((item) =>
        recomputeDraftItem({ ...item, oilOverrideTsp: 0 }, ctx.customMeasures, ctx.oilStyle),
      )
      actions.push('Oil set to 0 tsp')
      continue
    }
    if (/(kam tel|less oil|low oil|light oil)/.test(part)) {
      next = next.map((item) =>
        item.oilTier !== 'none'
          ? recomputeDraftItem(
              { ...item, isOutside: false, oilOverrideTsp: 0.5 },
              ctx.customMeasures,
              'light',
            )
          : item,
      )
      actions.push('Reduced oil (~0.5 tsp)')
      continue
    }
    if (/(extra ghee|extra oil|zyada tel|jyada tel)/.test(part)) {
      next = next.map((item) =>
        item.oilTier !== 'none'
          ? recomputeDraftItem(
              { ...item, oilOverrideTsp: Math.min(4, item.autoOilTsp + 1) },
              ctx.customMeasures,
              ctx.oilStyle,
            )
          : item,
      )
      actions.push('Added +1 tsp oil')
      continue
    }

    // 2. Half / double
    if (part === 'half' || part === 'aadha' || part === 'adha') {
      next = next.map((item) =>
        item.included
          ? recomputeDraftItem({ ...item, quantity: item.quantity * 0.5 }, ctx.customMeasures, ctx.oilStyle)
          : item,
      )
      actions.push('Halved quantities')
      continue
    }
    if (part === 'double' || part === 'dugna') {
      next = next.map((item) =>
        item.included
          ? recomputeDraftItem({ ...item, quantity: item.quantity * 2 }, ctx.customMeasures, ctx.oilStyle)
          : item,
      )
      actions.push('Doubled quantities')
      continue
    }

    // 3. Swap: "tofu hai paneer nahi" or "soya hai chicken nahi"
    const swapMatch = /^([a-z\s]+?)\s+hai\s+([a-z\s]+?)\s+nahi$/i.exec(part)
    if (swapMatch) {
      const replacement = swapMatch[1].trim()
      const targetWord = swapMatch[2].trim()
      const idx = findMatchingItemIndex(next, targetWord)
      if (idx >= 0) {
        const old = next[idx]
        const swapped = matchDetectedComponent(
          {
            id: old.id,
            raw_name: replacement,
            hinglish_name: replacement,
            estimated_qty: old.quantity,
            unit: old.unit,
            estimated_grams: old.gramsEquiv ?? 100,
            visual_state: 'cooked',
            oil_cue: old.oilTier === 'none' ? 'none' : 'medium',
            origin_hint: old.isOutside ? 'outside' : 'home',
            scale_anchor: null,
            confidence: 'medium',
            pin_x: old.pinX ?? 50,
            pin_y: old.pinY ?? 50,
            contains_oil_already: false,
            is_mixed_dish: false,
            fallback_per_100g: old.per100g,
          },
          ctx,
          { forcedSwapQuery: replacement },
        )
        next[idx] = swapped
        actions.push(`Swapped ${old.title} → ${swapped.title}`)
        continue
      }
    }

    // 4. Special protein swaps
    if (/egg\s*white\s*only|sirf\s*egg\s*white/.test(part)) {
      const idx = findMatchingItemIndex(next, 'egg')
      if (idx >= 0) {
        const old = next[idx]
        next[idx] = matchDetectedComponent(
          {
            id: old.id, raw_name: 'Egg White (Boiled)', hinglish_name: 'egg white',
            estimated_qty: old.quantity, unit: 'egg white', estimated_grams: old.quantity * 33,
            visual_state: 'cooked', oil_cue: 'none', origin_hint: 'home', scale_anchor: null,
            confidence: 'high', pin_x: old.pinX ?? 50, pin_y: old.pinY ?? 50,
            contains_oil_already: false, is_mixed_dish: false, fallback_per_100g: old.per100g,
          },
          ctx,
          { forcedSwapQuery: 'egg white' },
        )
        actions.push('Swapped to Egg White')
        continue
      }
    }
    if (/toned\s*milk/.test(part)) {
      const idx = findMatchingItemIndex(next, 'milk')
      if (idx >= 0) {
        const old = next[idx]
        next[idx] = matchDetectedComponent(
          {
            id: old.id, raw_name: 'Toned Milk', hinglish_name: 'doodh',
            estimated_qty: old.quantity, unit: old.unit, estimated_grams: old.gramsEquiv ?? 250,
            visual_state: 'cooked', oil_cue: 'none', origin_hint: 'home', scale_anchor: null,
            confidence: 'high', pin_x: old.pinX ?? 50, pin_y: old.pinY ?? 50,
            contains_oil_already: false, is_mixed_dish: false, fallback_per_100g: old.per100g,
          },
          ctx,
          { forcedSwapQuery: 'toned milk' },
        )
        actions.push('Swapped to Toned Milk')
        continue
      }
    }

    // 5. Removals: "dal hatao", "remove salad", "no curd"
    const removeMatch = /^(?:remove|delete|no|drop)\s+([a-z\s]+)$|^([a-z\s]+)\s+(?:hatao|hata\s*do|nikalo)$/i.exec(part)
    if (removeMatch) {
      const word = (removeMatch[1] || removeMatch[2] || '').trim()
      const idx = findMatchingItemIndex(next, word)
      if (idx >= 0) {
        const removedTitle = next[idx].title
        next[idx] = { ...next[idx], included: false }
        actions.push(`Removed ${removedTitle}`)
        continue
      }
    }

    // 6. Add delta: "+1 roti", "1 roti aur", "2 eggs add karo"
    const addMatch =
      /^\+\s*(\d+(?:\.\d+)?)\s*([a-z]+)$|^(\d+(?:\.\d+)?)\s+([a-z]+)\s+(?:aur|add(?:\s+karo)?)$/i.exec(part)
    if (addMatch) {
      const delta = Number(addMatch[1] || addMatch[3])
      const word = (addMatch[2] || addMatch[4] || '').trim()
      const idx = findMatchingItemIndex(next, word)
      if (idx >= 0 && delta > 0) {
        const old = next[idx]
        next[idx] = recomputeDraftItem(
          { ...old, included: true, quantity: old.quantity + delta },
          ctx.customMeasures,
          ctx.oilStyle,
        )
        actions.push(`+${delta} ${old.title}`)
        continue
      }
      if (delta > 0 && word) {
        const added = matchDetectedComponent(
          {
            id: generateId(), raw_name: word, hinglish_name: word,
            estimated_qty: delta, unit: word, estimated_grams: 0,
            visual_state: 'cooked', oil_cue: 'none', origin_hint: 'home', scale_anchor: null,
            confidence: 'medium', pin_x: 50, pin_y: 50,
            contains_oil_already: false, is_mixed_dish: false,
            fallback_per_100g: { calories: 120, protein_g: 4, carbs_g: 20, fat_g: 2, fiber_g: 2 },
          },
          ctx,
        )
        next.push(added)
        actions.push(`Added ${delta} ${added.title}`)
        continue
      }
    }

    // 7. Set grams directly: "200g rice" or "150 g paneer"
    const gramsMatch = /^(\d+(?:\.\d+)?)\s*(g|gm|grams|ml)\s+([a-z\s]+)$|^([a-z\s]+?)\s+(\d+(?:\.\d+)?)\s*(g|gm|grams|ml)$/i.exec(part)
    if (gramsMatch) {
      const g = Number(gramsMatch[1] || gramsMatch[5])
      const unitLbl = (gramsMatch[2] || gramsMatch[6] || 'g').toLowerCase() === 'ml' ? 'ml' : 'g'
      const word = (gramsMatch[3] || gramsMatch[4] || '').trim()
      const idx = findMatchingItemIndex(next, word)
      if (idx >= 0 && g > 0) {
        const old = next[idx]
        next[idx] = recomputeDraftItem(
          { ...old, included: true, unit: unitLbl, quantity: g },
          ctx.customMeasures,
          ctx.oilStyle,
        )
        actions.push(`${old.title} → ${g}${unitLbl}`)
        continue
      }
    }

    // 8. Set quantity: "3 roti karo", "1.5 katori dal"
    const setQtyMatch =
      /^(\d+(?:\.\d+)?)\s+(?:katori|bowl|plate|piece|cup|glass|scoop)?\s*([a-z]+)(?:\s+karo)?$/i.exec(part)
    if (setQtyMatch) {
      const qty = Number(setQtyMatch[1])
      const word = setQtyMatch[2].trim()
      const idx = findMatchingItemIndex(next, word)
      if (idx >= 0 && qty > 0) {
        const old = next[idx]
        next[idx] = recomputeDraftItem(
          { ...old, included: true, quantity: qty },
          ctx.customMeasures,
          ctx.oilStyle,
        )
        actions.push(`${old.title} → ${qty}`)
        continue
      }
    }
  }

  return {
    handled: actions.length > 0,
    items: next,
    summary: actions.join(' · '),
  }
}
