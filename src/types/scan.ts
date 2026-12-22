import type { MealSlot, NutrientValues } from './database'

export type ScanMode = 'plate' | 'nutrition_label' | 'kitchen_scale' | 'diet_chart'
export type ScanModeHint = 'auto' | ScanMode

export type VisualState = 'raw' | 'cooked' | 'dry' | 'gravy' | 'fried'
export type OilCue = 'none' | 'low' | 'medium' | 'rich' | 'glossy'
export type OriginHint = 'home' | 'outside' | 'unknown'
export type ConfidenceLevel = 'high' | 'medium' | 'low'

export interface DetectedPlateComponent {
  id: string
  raw_name: string
  hinglish_name: string | null
  estimated_qty: number
  unit: string
  estimated_grams: number
  visual_state: VisualState
  oil_cue: OilCue
  origin_hint: OriginHint
  scale_anchor: string | null
  confidence: ConfidenceLevel
  pin_x: number
  pin_y: number
  contains_oil_already: boolean
  is_mixed_dish: boolean
  fallback_per_100g: NutrientValues
}

export interface ScanClarificationOption {
  id: string
  label: string
  swap_query: string
  estimated_grams?: number
  origin_hint?: OriginHint
}

export interface ScanClarification {
  id: string
  component_id: string
  question: string
  default_option_id: string
  options: ScanClarificationOption[]
}

export interface DetectedNutritionLabel {
  product_name: string
  serving_size_label: string
  serving_size_g: number | null
  basis: 'per_serving' | 'per_100g' | 'per_100ml' | 'unclear'
  calories: number
  protein_g: number
  carbs_g: number
  fat_g: number
  fiber_g: number
  confidence: ConfidenceLevel
}

export interface DetectedChartItem {
  id: string
  title: string
  quantity: number
  unit: string
  meal_slot: MealSlot
  nutrients?: Partial<NutrientValues> | null
}

export interface ScanResultPayload {
  detected_mode: ScanMode
  summary: string
  scale_grams: number | null
  plate_items: DetectedPlateComponent[]
  clarifications: ScanClarification[]
  label_data: DetectedNutritionLabel | null
  chart_items: DetectedChartItem[]
}

export interface ScanQuotaInfo {
  count: number
  limit: number
  remaining: number
}

export interface ScanApiResponse {
  scan_result: ScanResultPayload
  quota: ScanQuotaInfo
}

export interface ScanMemoryCorrection {
  matched_food_id?: string | null
  matched_recipe_id?: string | null
  preferred_title?: string
  preferred_unit?: string
  preferred_grams?: number
  preferred_origin?: 'home' | 'outside'
  oil_override_tsp?: number | null
  updated_reason?: string
}

export interface AuditWarning {
  id: string
  kind: 'energy_449' | 'ocr_10x' | 'fiber_carbs' | 'portion' | 'overlap'
  message: string
  severity: 'info' | 'warn'
  relatedItemId?: string
}
