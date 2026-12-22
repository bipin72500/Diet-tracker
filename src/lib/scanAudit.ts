import { safeNum } from './nutrition'
import type { NutrientValues } from '../types/database'
import type { AuditWarning } from '../types/scan'
import type { ScanDraftItem } from './scanMatcher'

/**
 * Pure sanity-check audit engine for Nutrition Label OCR and AI estimates.
 * Returns gentle non-blocking warnings — never mutates user data silently.
 */
export function auditEnergy449AndOcr(
  macros: NutrientValues,
  contextLabel = 'Macros',
): AuditWarning[] {
  const warnings: AuditWarning[] = []
  const kcal = safeNum(macros.calories)
  const p = safeNum(macros.protein_g)
  const c = safeNum(macros.carbs_g)
  const f = safeNum(macros.fat_g)
  const computed = p * 4 + c * 4 + f * 9

  // Probable 10x OCR decimal typos (e.g., 2500 instead of 250, 450g protein instead of 45g)
  if (computed > 20 && kcal > computed * 5 && kcal >= 800) {
    warnings.push({
      id: `ocr10x-kcal-${contextLabel}`,
      kind: 'ocr_10x',
      severity: 'warn',
      message: `${contextLabel}: calories (${Math.round(kcal)}) look ~10× higher than macros (${Math.round(computed)} kcal). Check decimal.`,
    })
  } else if (p > 120 && kcal > 0 && kcal < 600) {
    warnings.push({
      id: `ocr10x-p-${contextLabel}`,
      kind: 'ocr_10x',
      severity: 'warn',
      message: `${contextLabel}: protein (${Math.round(p)}g) looks unusually high for ${Math.round(kcal)} kcal — possible OCR decimal typo.`,
    })
  } else if (kcal > 40 && computed > 40) {
    const diffRatio = Math.abs(kcal - computed) / Math.max(kcal, computed)
    if (diffRatio > 0.15) {
      warnings.push({
        id: `energy449-${contextLabel}`,
        kind: 'energy_449',
        severity: 'warn',
        message: `${contextLabel}: printed ${Math.round(kcal)} kcal vs ~${Math.round(computed)} kcal from 4/4/9 macros.`,
      })
    }
  }

  return warnings
}

export function auditFiberVsCarbs(
  macros: NutrientValues,
  contextLabel = 'Item',
): AuditWarning[] {
  const c = safeNum(macros.carbs_g)
  const fib = safeNum(macros.fiber_g)
  if (fib > 0 && fib > c + 2) {
    return [
      {
        id: `fiber-${contextLabel}`,
        kind: 'fiber_carbs',
        severity: 'warn',
        message: `${contextLabel}: fiber (${fib.toFixed(1)}g) is higher than total carbs (${c.toFixed(1)}g). Double-check label.`,
      },
    ]
  }
  return []
}

export function auditPortionPlausibility(items: readonly ScanDraftItem[]): AuditWarning[] {
  const warnings: AuditWarning[] = []
  for (const item of items) {
    if (!item.included) continue
    const lower = item.title.toLowerCase()
    const g = safeNum(item.gramsEquiv)
    const qty = safeNum(item.quantity)

    if ((lower.includes('roti') || lower.includes('chapati')) && qty > 0 && g / qty > 150) {
      warnings.push({
        id: `portion-roti-${item.id}`,
        kind: 'portion',
        severity: 'warn',
        relatedItemId: item.id,
        message: `${item.title}: ~${Math.round(g / qty)}g per roti looks unusually large.`,
      })
    } else if (lower.includes('raw') && lower.includes('rice') && g > 300) {
      warnings.push({
        id: `portion-rice-${item.id}`,
        kind: 'portion',
        severity: 'warn',
        relatedItemId: item.id,
        message: `${item.title}: ${Math.round(g)}g raw rice is a very large portion (~${Math.round(g * 3)}g cooked).`,
      })
    } else if ((lower.includes('ghee') || lower.includes('cooking oil')) && g > 60) {
      warnings.push({
        id: `portion-oil-${item.id}`,
        kind: 'portion',
        severity: 'warn',
        relatedItemId: item.id,
        message: `${item.title}: ${Math.round(g)}g pure fat in one dish looks high — verify tsp vs tbsp.`,
      })
    }
  }
  return warnings
}

const OVERLAP_PAIRS: ReadonlyArray<{ mixed: string; base: string }> = [
  { mixed: 'paneer bhurji', base: 'paneer' },
  { mixed: 'palak paneer', base: 'paneer' },
  { mixed: 'matar paneer', base: 'paneer' },
  { mixed: 'chicken biryani', base: 'chicken' },
  { mixed: 'chicken curry', base: 'chicken' },
  { mixed: 'egg bhurji', base: 'egg' },
  { mixed: 'dal makhani', base: 'dal' },
  { mixed: 'dal tadka', base: 'dal' },
]

/** Flags probable double-count when both a mixed dish and its primary ingredient appear. */
export function auditMixedDishOverlap(items: readonly ScanDraftItem[]): AuditWarning[] {
  const active = items.filter((i) => i.included)
  const warnings: AuditWarning[] = []

  for (const pair of OVERLAP_PAIRS) {
    const mixedItem = active.find((i) => i.title.toLowerCase().includes(pair.mixed))
    if (!mixedItem) continue
    const duplicate = active.find(
      (i) =>
        i.id !== mixedItem.id &&
        !i.title.toLowerCase().includes(pair.mixed) &&
        i.title.toLowerCase().includes(pair.base),
    )
    if (duplicate) {
      warnings.push({
        id: `overlap-${mixedItem.id}-${duplicate.id}`,
        kind: 'overlap',
        severity: 'info',
        relatedItemId: duplicate.id,
        message: `Possible double-count: "${duplicate.title}" may already be inside "${mixedItem.title}".`,
      })
    }
  }
  return warnings
}

export function runFullDraftAudit(items: readonly ScanDraftItem[]): AuditWarning[] {
  const warnings: AuditWarning[] = [
    ...auditPortionPlausibility(items),
    ...auditMixedDishOverlap(items),
  ]
  for (const item of items) {
    if (!item.included) continue
    if (item.sourceTag === 'ai_estimate' || item.sourceTag === 'label') {
      warnings.push(...auditEnergy449AndOcr(item.nutrients, item.title))
      warnings.push(...auditFiberVsCarbs(item.nutrients, item.title))
    }
  }
  return warnings
}
