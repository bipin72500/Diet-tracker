/**
 * Deterministic self-check for Phase 5 Smart Photo Scan pure logic:
 * 1. 4/4/9 energy audit & 10x OCR typo detector
 * 2. Fiber > carbs & impossible portion warnings
 * 3. Mixed-dish overlap / double-count guard
 * 4. Double-oil-count suppression (standalone fat or contains_oil_already)
 * 5. Local Hinglish rule patcher
 * 6. diet_scan_memory priority override over starter DB
 * 7. nutrition_label per_serving <-> per_100g scaling
 *
 * Run with: ./node_modules/.bin/jiti scripts/verify-phase5-scan.mjs
 */
import assert from 'node:assert/strict'
import { DEFAULT_CUSTOM_MEASURES } from '../src/lib/foodUnits.ts'
import {
  auditEnergy449AndOcr,
  auditFiberVsCarbs,
  auditMixedDishOverlap,
  auditPortionPlausibility,
} from '../src/lib/scanAudit.ts'
import {
  matchAllPlateComponents,
  scaleNutritionLabel,
} from '../src/lib/scanMatcher.ts'
import { applyLocalPatch } from '../src/lib/scanPatcher.ts'
import {
  getServerQuotaDate,
  validatePatchResult,
  validateScanResult,
} from '../netlify/functions/scan-meal.ts'

const sampleFoods = [
  {
    id: 'f-roti',
    user_id: null,
    name: 'Wheat Roti (Chapati)',
    hinglish_aliases: ['roti', 'chapati', 'phulka'],
    category: 'Grains',
    default_state: 'cooked',
    per_100g: { calories: 297, protein_g: 9.8, carbs_g: 57.5, fat_g: 2.2, fiber_g: 9.0 },
    units: [{ label: 'piece', grams: 35, is_default: true, calibration_key: 'roti_g' }, { label: 'g', grams: 1 }],
    source: 'indian_starter',
    created_at: '',
  },
  {
    id: 'f-dal',
    user_id: null,
    name: 'Moong Dal (Cooked)',
    hinglish_aliases: ['dal', 'daal', 'moong dal'],
    category: 'Dals',
    default_state: 'cooked',
    per_100g: { calories: 105, protein_g: 7.0, carbs_g: 19.0, fat_g: 0.5, fiber_g: 4.5 },
    units: [{ label: 'katori', grams: 150, is_default: true, calibration_key: 'katori_g' }, { label: 'g', grams: 1 }],
    source: 'indian_starter',
    created_at: '',
  },
  {
    id: 'f-rice',
    user_id: null,
    name: 'White Rice (Cooked)',
    hinglish_aliases: ['rice', 'chawal'],
    category: 'Grains',
    default_state: 'cooked',
    per_100g: { calories: 130, protein_g: 2.7, carbs_g: 28.0, fat_g: 0.3, fiber_g: 0.4 },
    units: [{ label: 'katori', grams: 150, is_default: true, calibration_key: 'katori_g' }, { label: 'g', grams: 1 }],
    source: 'indian_starter',
    created_at: '',
  },
  {
    id: 'f-paneer',
    user_id: null,
    name: 'Paneer (Regular)',
    hinglish_aliases: ['paneer', 'cottage cheese'],
    category: 'Dairy',
    default_state: 'ready',
    per_100g: { calories: 265, protein_g: 18.3, carbs_g: 3.4, fat_g: 20.8, fiber_g: 0 },
    units: [{ label: 'g', grams: 1, is_default: true }, { label: 'piece', grams: 25 }],
    source: 'indian_starter',
    created_at: '',
  },
  {
    id: 'f-tofu',
    user_id: null,
    name: 'Tofu (Firm)',
    hinglish_aliases: ['tofu', 'soy paneer'],
    category: 'Soy',
    default_state: 'ready',
    per_100g: { calories: 76, protein_g: 8.1, carbs_g: 1.9, fat_g: 4.8, fiber_g: 0.3 },
    units: [{ label: 'g', grams: 1, is_default: true }, { label: 'piece', grams: 25 }],
    source: 'indian_starter',
    created_at: '',
  },
  {
    id: 'f-ghee',
    user_id: null,
    name: 'Ghee',
    hinglish_aliases: ['ghee', 'desi ghee'],
    category: 'Fats',
    default_state: 'ready',
    per_100g: { calories: 900, protein_g: 0, carbs_g: 0, fat_g: 100, fiber_g: 0 },
    units: [{ label: 'tsp', grams: 5, is_default: true, calibration_key: 'tsp_ml' }, { label: 'g', grams: 1 }],
    source: 'indian_starter',
    created_at: '',
  },
]

const baseCtx = {
  foods: sampleFoods,
  recipes: [],
  memory: [],
  customMeasures: DEFAULT_CUSTOM_MEASURES,
  oilStyle: 'normal',
  defaultMealSlot: 'lunch',
  scanMode: 'plate',
  scaleGrams: null,
}

// 1. 4/4/9 energy audit & 10x OCR typo detector
{
  const ocrKcal = auditEnergy449AndOcr({ calories: 2500, protein_g: 10, carbs_g: 30, fat_g: 10 }, 'Label')
  assert.ok(ocrKcal.some((w) => w.kind === 'ocr_10x'), 'Expected 10x kcal OCR warning')

  const ocrProt = auditEnergy449AndOcr({ calories: 240, protein_g: 200, carbs_g: 20, fat_g: 5 }, 'Label')
  assert.ok(ocrProt.some((w) => w.kind === 'ocr_10x'), 'Expected 10x protein OCR warning')

  const mismatch = auditEnergy449AndOcr({ calories: 400, protein_g: 10, carbs_g: 20, fat_g: 5 }, 'Label')
  assert.ok(mismatch.some((w) => w.kind === 'energy_449'), 'Expected 4/4/9 mismatch warning')

  const clean = auditEnergy449AndOcr({ calories: 250, protein_g: 15, carbs_g: 30, fat_g: 8 }, 'Label')
  assert.equal(clean.length, 0, 'Expected zero warnings for balanced macros')
  console.log('PASS 1: 4/4/9 energy audit & 10x OCR typo detector')
}

// 2. Fiber > carbs & impossible portion warnings
{
  const fiberWarn = auditFiberVsCarbs({ calories: 120, protein_g: 5, carbs_g: 10, fat_g: 3, fiber_g: 18 }, 'Bar')
  assert.ok(fiberWarn.some((w) => w.kind === 'fiber_carbs'), 'Expected fiber > carbs warning')

  const badPortions = [
    {
      id: 'p1', patternKey: 'roti', included: true, title: 'Wheat Roti', rawName: 'roti',
      foodId: 'f-roti', recipeId: null, quantity: 1, unit: 'piece', availableUnits: [],
      gramsEquiv: 180, per100g: sampleFoods[0].per_100g, recipeBaseServings: null, recipeBaseTotals: null,
      mealSlot: 'lunch', isOutside: false, oilTier: 'none', autoOilTsp: 0, oilOverrideTsp: null,
      containsOilAlready: false, isMixedDish: false, suppressAutoOil: false, sourceTag: 'indian_starter',
      confidence: 'high', pinX: 20, pinY: 20, nutrients: { calories: 500, protein_g: 16, carbs_g: 95, fat_g: 4, fiber_g: 15 },
      memoryApplied: false,
    },
    {
      id: 'p2', patternKey: 'raw rice', included: true, title: 'White Rice (Raw)', rawName: 'raw rice',
      foodId: null, recipeId: null, quantity: 1, unit: 'g', availableUnits: [],
      gramsEquiv: 350, per100g: { calories: 365, protein_g: 7, carbs_g: 80, fat_g: 0.6, fiber_g: 1.3 }, recipeBaseServings: null, recipeBaseTotals: null,
      mealSlot: 'lunch', isOutside: false, oilTier: 'none', autoOilTsp: 0, oilOverrideTsp: null,
      containsOilAlready: false, isMixedDish: false, suppressAutoOil: false, sourceTag: 'ai_estimate',
      confidence: 'medium', pinX: 50, pinY: 50, nutrients: { calories: 1277, protein_g: 24, carbs_g: 280, fat_g: 2, fiber_g: 4 },
      memoryApplied: false,
    },
    {
      id: 'p3', patternKey: 'ghee', included: true, title: 'Ghee', rawName: 'ghee',
      foodId: 'f-ghee', recipeId: null, quantity: 1, unit: 'g', availableUnits: [],
      gramsEquiv: 75, per100g: sampleFoods[5].per_100g, recipeBaseServings: null, recipeBaseTotals: null,
      mealSlot: 'lunch', isOutside: false, oilTier: 'none', autoOilTsp: 0, oilOverrideTsp: null,
      containsOilAlready: false, isMixedDish: false, suppressAutoOil: false, sourceTag: 'indian_starter',
      confidence: 'high', pinX: 80, pinY: 50, nutrients: { calories: 675, protein_g: 0, carbs_g: 0, fat_g: 75, fiber_g: 0 },
      memoryApplied: false,
    },
  ]
  const portionWarns = auditPortionPlausibility(badPortions)
  assert.ok(portionWarns.length >= 3, `Expected >= 3 portion warnings, got ${portionWarns.length}`)
  console.log('PASS 2: Fiber > carbs & impossible portion warnings')
}

// 3. Mixed-dish overlap / double-count guard
{
  const overlapItems = [
    {
      id: 'o1', patternKey: 'paneer bhurji', included: true, title: 'Paneer Bhurji', rawName: 'paneer bhurji',
      foodId: null, recipeId: null, quantity: 1, unit: 'katori', availableUnits: [],
      gramsEquiv: 150, per100g: { calories: 210, protein_g: 12, carbs_g: 5, fat_g: 16, fiber_g: 1 }, recipeBaseServings: null, recipeBaseTotals: null,
      mealSlot: 'lunch', isOutside: false, oilTier: 'dry', autoOilTsp: 1, oilOverrideTsp: null,
      containsOilAlready: false, isMixedDish: true, suppressAutoOil: false, sourceTag: 'ai_estimate',
      confidence: 'high', pinX: 30, pinY: 40, nutrients: { calories: 360, protein_g: 18, carbs_g: 8, fat_g: 29, fiber_g: 1.5 },
      memoryApplied: false,
    },
    {
      id: 'o2', patternKey: 'paneer', included: true, title: 'Paneer (Regular)', rawName: 'paneer',
      foodId: 'f-paneer', recipeId: null, quantity: 50, unit: 'g', availableUnits: [],
      gramsEquiv: 50, per100g: sampleFoods[3].per_100g, recipeBaseServings: null, recipeBaseTotals: null,
      mealSlot: 'lunch', isOutside: false, oilTier: 'none', autoOilTsp: 0, oilOverrideTsp: null,
      containsOilAlready: false, isMixedDish: false, suppressAutoOil: false, sourceTag: 'indian_starter',
      confidence: 'medium', pinX: 35, pinY: 45, nutrients: { calories: 132, protein_g: 9, carbs_g: 1.7, fat_g: 10.4, fiber_g: 0 },
      memoryApplied: false,
    },
  ]
  const overlapWarns = auditMixedDishOverlap(overlapItems)
  assert.ok(overlapWarns.some((w) => w.kind === 'overlap' && w.relatedItemId === 'o2'), 'Expected overlap warning pointing at duplicate paneer')
  console.log('PASS 3: Mixed-dish overlap / double-count guard')
}

// 4. Double-oil-count suppression when standalone fat exists or contains_oil_already is true
{
  const withStandaloneGhee = matchAllPlateComponents([
    {
      raw_name: 'Moong Dal', hinglish_name: 'dal', estimated_qty: 1, unit: 'katori', estimated_grams: 150,
      visual_state: 'gravy', oil_cue: 'medium', origin_hint: 'home', confidence: 'high',
      pin_x: 30, pin_y: 40, contains_oil_already: false, is_mixed_dish: false,
    },
    {
      raw_name: 'Ghee', hinglish_name: 'ghee', estimated_qty: 1, unit: 'tsp', estimated_grams: 5,
      visual_state: 'ready', oil_cue: 'none', origin_hint: 'home', confidence: 'high',
      pin_x: 32, pin_y: 42, contains_oil_already: true, is_mixed_dish: false,
    },
  ], baseCtx)
  const dalWithGhee = withStandaloneGhee.find((i) => i.title.includes('Dal'))
  assert.ok(dalWithGhee && dalWithGhee.suppressAutoOil === true && dalWithGhee.autoOilTsp === 0, 'Expected auto oil suppressed when standalone ghee is present')

  const withEmbeddedOil = matchAllPlateComponents([
    {
      raw_name: 'Moong Dal', hinglish_name: 'dal', estimated_qty: 1, unit: 'katori', estimated_grams: 150,
      visual_state: 'gravy', oil_cue: 'medium', origin_hint: 'home', confidence: 'high',
      pin_x: 30, pin_y: 40, contains_oil_already: true, is_mixed_dish: false,
    },
  ], baseCtx)
  assert.equal(withEmbeddedOil[0].autoOilTsp, 0, 'Expected auto oil suppressed when contains_oil_already = true')
  console.log('PASS 4: Double-oil-count suppression (standalone fat & contains_oil_already)')
}

// 5. Local Hinglish rule patcher
{
  const initial = matchAllPlateComponents([
    { raw_name: 'Wheat Roti', hinglish_name: 'roti', estimated_qty: 2, unit: 'piece', estimated_grams: 70, visual_state: 'cooked', oil_cue: 'none', origin_hint: 'home', confidence: 'high', pin_x: 20, pin_y: 20, contains_oil_already: false, is_mixed_dish: false },
    { raw_name: 'Moong Dal', hinglish_name: 'dal', estimated_qty: 1, unit: 'katori', estimated_grams: 150, visual_state: 'gravy', oil_cue: 'medium', origin_hint: 'home', confidence: 'high', pin_x: 40, pin_y: 40, contains_oil_already: false, is_mixed_dish: false },
    { raw_name: 'White Rice', hinglish_name: 'rice', estimated_qty: 1, unit: 'katori', estimated_grams: 150, visual_state: 'cooked', oil_cue: 'none', origin_hint: 'home', confidence: 'high', pin_x: 60, pin_y: 40, contains_oil_already: false, is_mixed_dish: false },
    { raw_name: 'Paneer', hinglish_name: 'paneer', estimated_qty: 100, unit: 'g', estimated_grams: 100, visual_state: 'cooked', oil_cue: 'none', origin_hint: 'home', confidence: 'high', pin_x: 80, pin_y: 60, contains_oil_already: false, is_mixed_dish: false },
  ], baseCtx)

  const pAdd = applyLocalPatch('+1 roti', initial, baseCtx)
  assert.equal(pAdd.handled, true)
  assert.equal(pAdd.items.find((i) => i.title.includes('Roti'))?.quantity, 3)

  const pRemove = applyLocalPatch('dal hatao', initial, baseCtx)
  assert.equal(pRemove.handled, true)
  assert.equal(pRemove.items.find((i) => i.title.includes('Dal'))?.included, false)

  const pOutside = applyLocalPatch('bahar ka tha', initial, baseCtx)
  assert.equal(pOutside.handled, true)
  assert.ok(pOutside.items.every((i) => i.isOutside === true))

  const pKamTel = applyLocalPatch('kam tel', initial, baseCtx)
  assert.equal(pKamTel.handled, true)
  assert.ok(pKamTel.items.some((i) => i.oilOverrideTsp === 0.5))

  const pRiceGrams = applyLocalPatch('200g rice', initial, baseCtx)
  assert.equal(pRiceGrams.handled, true)
  const riceAfter = pRiceGrams.items.find((i) => i.title.includes('Rice'))
  assert.equal(riceAfter?.quantity, 200)
  assert.equal(riceAfter?.unit, 'g')

  const pHalf = applyLocalPatch('half', initial, baseCtx)
  assert.equal(pHalf.handled, true)
  assert.equal(pHalf.items.find((i) => i.title.includes('Roti'))?.quantity, 1)

  const pSwap = applyLocalPatch('tofu hai paneer nahi', initial, baseCtx)
  assert.equal(pSwap.handled, true)
  assert.ok(pSwap.items.some((i) => i.title.toLowerCase().includes('tofu')), 'Expected paneer swapped to tofu')

  console.log('PASS 5: Local Hinglish rule patcher (all 7 phrases)')
}

// 6. diet_scan_memory priority override over starter DB
{
  const memCtx = {
    ...baseCtx,
    memory: [
      {
        id: 'mem-1',
        user_id: 'u',
        pattern_key: 'paneer',
        correction: {
          matched_food_id: 'f-tofu',
          preferred_title: 'Tofu (Firm)',
          preferred_origin: 'outside',
        },
        updated_at: '',
      },
    ],
  }
  const matched = matchAllPlateComponents([
    { raw_name: 'Paneer', hinglish_name: 'paneer', estimated_qty: 100, unit: 'g', estimated_grams: 100, visual_state: 'cooked', oil_cue: 'none', origin_hint: 'home', confidence: 'high', pin_x: 50, pin_y: 50, contains_oil_already: false, is_mixed_dish: false },
  ], memCtx)
  assert.equal(matched[0].foodId, 'f-tofu')
  assert.equal(matched[0].title, 'Tofu (Firm)')
  assert.equal(matched[0].isOutside, true)
  assert.equal(matched[0].memoryApplied, true)
  assert.equal(matched[0].sourceTag, 'memory')
  console.log('PASS 6: diet_scan_memory priority override over starter DB')
}

// 7. nutrition_label per_serving vs per_100g scaling
{
  const labelPerServing = {
    product_name: 'Whey Isolate',
    serving_size_label: '1 scoop (30g)',
    serving_size_g: 30,
    basis: 'per_serving',
    calories: 120,
    protein_g: 24,
    carbs_g: 3,
    fat_g: 1.5,
    fiber_g: 0,
    confidence: 'high',
  }
  const per100 = scaleNutritionLabel(labelPerServing, 'per_100g')
  assert.equal(per100.calories, 400)
  assert.equal(per100.protein_g, 80)
  assert.equal(per100.carbs_g, 10)
  assert.equal(per100.fat_g, 5)

  const backToServing = scaleNutritionLabel({ ...labelPerServing, basis: 'per_100g', ...per100 }, 'per_serving')
  assert.equal(backToServing.calories, 120)
  assert.equal(backToServing.protein_g, 24)
  console.log('PASS 7: nutrition_label per_serving <-> per_100g scaling')
}

// 8. Server-side Asia/Kolkata quota date (UTC->IST midnight rollover)
{
  // 2026-12-22T20:00:00Z == 2026-12-23T01:30:00+05:30 (IST)
  const istRollover = getServerQuotaDate(new Date('2026-12-22T20:00:00.000Z'))
  assert.equal(istRollover, '2026-12-23', 'Expected Asia/Kolkata next-day date after 18:30 UTC')
  assert.match(getServerQuotaDate(), /^\d{4}-\d{2}-\d{2}$/)
  console.log('PASS 8: Server-side Asia/Kolkata quota date rollover')
}

// 9. Strict runtime validation of AI scan responses
{
  assert.equal(validateScanResult(null), null)
  assert.equal(validateScanResult({ detected_mode: 'barcode' }), null)
  assert.equal(validateScanResult({ detected_mode: 'plate', plate_items: [] }), null)
  assert.equal(validateScanResult({ detected_mode: 'nutrition_label', label_data: null }), null)
  assert.equal(validateScanResult({ detected_mode: 'diet_chart', chart_items: [] }), null)

  const validated = validateScanResult({
    detected_mode: 'plate',
    summary: 'Dal roti plate',
    scale_grams: -5,
    plate_items: [
      { raw_name: '', estimated_qty: 1 }, // dropped: empty name
      {
        raw_name: 'Roti',
        estimated_qty: 2,
        estimated_grams: 70,
        pin_x: 150, // clamped to 100
        pin_y: -10, // clamped to 0
        visual_state: 'bogus', // fallback to cooked
        oil_cue: 'extreme', // fallback to none
        fallback_per_100g: { calories: -100, protein_g: NaN, carbs_g: 50, fat_g: 2, fiber_g: 8 },
      },
    ],
    clarifications: [
      { id: 'c1', component_id: 'p1', question: 'Q?', default_option_id: 'missing', options: [{ id: 'o1', label: 'A', swap_query: 'roti' }] }, // dropped: < 2 options
      {
        id: 'c2',
        component_id: 'p2',
        question: 'Whole or white?',
        default_option_id: 'o2',
        options: [
          { id: 'o1', label: 'Whole egg', swap_query: 'boiled egg' },
          { id: 'o2', label: 'Egg white', swap_query: 'egg white' },
        ],
      },
    ],
  })
  assert.ok(validated)
  assert.equal(validated.scale_grams, null)
  assert.equal(validated.plate_items.length, 1)
  assert.equal(validated.plate_items[0].pin_x, 100)
  assert.equal(validated.plate_items[0].pin_y, 0)
  assert.equal(validated.plate_items[0].visual_state, 'cooked')
  assert.equal(validated.plate_items[0].oil_cue, 'none')
  assert.equal(validated.plate_items[0].fallback_per_100g.calories, 0)
  assert.equal(validated.plate_items[0].fallback_per_100g.protein_g, 0)
  assert.equal(validated.clarifications.length, 1)
  assert.equal(validated.clarifications[0].default_option_id, 'o2')
  console.log('PASS 9: Strict runtime validation & clamping on scan AI payloads')
}

// 10. Strict runtime validation of AI patch responses
{
  assert.equal(validatePatchResult(null), null)
  assert.equal(validatePatchResult({ ops: 'not-an-array' }), null)

  const patch = validatePatchResult({
    summary: 'Adjusted roti & oil',
    ops: [
      { type: 'add_qty', id: 'p1', value: 1 },
      { type: 'set_origin', id: 'p2', value: 'outside' },
      { type: 'set_origin', id: 'p2', value: 'mars' }, // dropped
      { type: 'swap', id: 'p3', value: '' }, // dropped
      { type: 'delete_db', id: 'p1', value: 1 }, // dropped
      { type: 'set_oil', id: 'p2', value: NaN }, // dropped
      { type: 'remove', id: 'p4', value: null },
    ],
  })
  assert.ok(patch)
  assert.equal(patch.ops.length, 3)
  assert.deepEqual(patch.ops.map((o) => o.type), ['add_qty', 'set_origin', 'remove'])
  console.log('PASS 10: Strict runtime validation on patch AI payloads')
}

console.log('\nAll 10 Phase 5 & quota-security verification checks PASSED.')
