/**
 * PlateLog — Smart Photo Scan Serverless Function (RAM-only, NO Barcode, NO Storage).
 *
 * Server-side environment variables required (NEVER prefix with VITE_):
 * - GEMINI_API_KEY: Google AI Studio API key (free-tier compatible)
 * - GEMINI_MODEL: Currently supported Gemini Flash vision model ID (e.g. from AI Studio)
 * - SUPABASE_URL (fallback: VITE_SUPABASE_URL)
 * - SUPABASE_ANON_KEY (fallback: VITE_SUPABASE_ANON_KEY)
 *
 * Privacy: Image base64 data is forwarded strictly in memory to Gemini Vision
 * and immediately discarded. Never log base64 strings or raw images.
 */

interface NetlifyEvent {
  httpMethod: string
  headers: Record<string, string | undefined>
  body: string | null
  isBase64Encoded?: boolean
}

interface NetlifyResponse {
  statusCode: number
  headers: Record<string, string>
  body: string
}

interface IncomingImage {
  base64: string
  mimeType: string
}

interface ScanRequestBody {
  action?: 'scan' | 'patch'
  mode_hint?: 'auto' | 'plate' | 'nutrition_label' | 'kitchen_scale' | 'diet_chart'
  hint?: string
  images?: IncomingImage[]
  context?: {
    oil_style?: string
    measures?: Record<string, number>
    memory_notes?: string[]
  }
  patch_text?: string
  current_items?: Array<{
    id: string
    title: string
    quantity: number
    unit: string
    is_outside?: boolean
  }>
}

type ValidScanMode = 'plate' | 'nutrition_label' | 'kitchen_scale' | 'diet_chart'
type ValidVisualState = 'raw' | 'cooked' | 'dry' | 'gravy' | 'fried'
type ValidOilCue = 'none' | 'low' | 'medium' | 'rich' | 'glossy'
type ValidOriginHint = 'home' | 'outside' | 'unknown'
type ValidConfidence = 'high' | 'medium' | 'low'
type ValidMealSlot = 'breakfast' | 'lunch' | 'snack' | 'dinner' | 'other'
type ValidLabelBasis = 'per_serving' | 'per_100g' | 'per_100ml' | 'unclear'
type ValidPatchOpType = 'set_qty' | 'add_qty' | 'remove' | 'swap' | 'set_origin' | 'set_oil'

export interface ValidatedNutrients {
  calories: number
  protein_g: number
  carbs_g: number
  fat_g: number
  fiber_g: number
}

export interface ValidatedPlateItem {
  id: string
  raw_name: string
  hinglish_name: string | null
  estimated_qty: number
  unit: string
  estimated_grams: number
  visual_state: ValidVisualState
  oil_cue: ValidOilCue
  origin_hint: ValidOriginHint
  scale_anchor: string | null
  confidence: ValidConfidence
  pin_x: number
  pin_y: number
  contains_oil_already: boolean
  is_mixed_dish: boolean
  fallback_per_100g: ValidatedNutrients
}

export interface ValidatedClarification {
  id: string
  component_id: string
  question: string
  default_option_id: string
  options: Array<{
    id: string
    label: string
    swap_query: string
    estimated_grams?: number
    origin_hint?: ValidOriginHint
  }>
}

export interface ValidatedLabelData {
  product_name: string
  serving_size_label: string
  serving_size_g: number | null
  basis: ValidLabelBasis
  calories: number
  protein_g: number
  carbs_g: number
  fat_g: number
  fiber_g: number
  confidence: ValidConfidence
}

export interface ValidatedChartItem {
  id: string
  title: string
  quantity: number
  unit: string
  meal_slot: ValidMealSlot
  nutrients: ValidatedNutrients | null
}

export interface ValidatedScanResult {
  detected_mode: ValidScanMode
  summary: string
  scale_grams: number | null
  plate_items: ValidatedPlateItem[]
  clarifications: ValidatedClarification[]
  label_data: ValidatedLabelData | null
  chart_items: ValidatedChartItem[]
}

export interface ValidatedPatchOp {
  type: ValidPatchOpType
  id: string
  value: number | string
}

export interface ValidatedPatchResult {
  ops: ValidatedPatchOp[]
  summary: string
}

const MAX_BODY_BYTES = 3_600_000 // ~3.6 MB hard cap
const ALLOWED_MIME = new Set(['image/jpeg', 'image/webp', 'image/png'])
const FETCH_TIMEOUT_MS = 22_000

const VALID_MODES = new Set<ValidScanMode>(['plate', 'nutrition_label', 'kitchen_scale', 'diet_chart'])
const VALID_VISUAL_STATES = new Set<ValidVisualState>(['raw', 'cooked', 'dry', 'gravy', 'fried'])
const VALID_OIL_CUES = new Set<ValidOilCue>(['none', 'low', 'medium', 'rich', 'glossy'])
const VALID_ORIGIN_HINTS = new Set<ValidOriginHint>(['home', 'outside', 'unknown'])
const VALID_CONFIDENCE = new Set<ValidConfidence>(['high', 'medium', 'low'])
const VALID_MEAL_SLOTS = new Set<ValidMealSlot>(['breakfast', 'lunch', 'snack', 'dinner', 'other'])
const VALID_LABEL_BASIS = new Set<ValidLabelBasis>(['per_serving', 'per_100g', 'per_100ml', 'unclear'])
const VALID_PATCH_TYPES = new Set<ValidPatchOpType>([
  'set_qty',
  'add_qty',
  'remove',
  'swap',
  'set_origin',
  'set_oil',
])

const JSON_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
}

/**
 * Authoritative server-side quota date (YYYY-MM-DD in Asia/Kolkata).
 * Never trust client-supplied local_date for quota enforcement.
 */
export function getServerQuotaDate(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function nonNegNum(value: unknown, fallback = 0, max = 20_000): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(0, value))
}

function clampNum(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, value))
}

function cleanString(value: unknown, maxLen: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLen) : ''
}

function parseNutrients(raw: unknown): ValidatedNutrients {
  const obj = isPlainObject(raw) ? raw : {}
  return {
    calories: Number(nonNegNum(obj.calories, 0, 15_000).toFixed(1)),
    protein_g: Number(nonNegNum(obj.protein_g, 0, 1_500).toFixed(1)),
    carbs_g: Number(nonNegNum(obj.carbs_g, 0, 2_000).toFixed(1)),
    fat_g: Number(nonNegNum(obj.fat_g, 0, 1_500).toFixed(1)),
    fiber_g: Number(nonNegNum(obj.fiber_g, 0, 500).toFixed(1)),
  }
}

/**
 * Strict lightweight runtime validator for Gemini Vision scan responses.
 * Returns null if the top-level structure is unusable so the quota TX is refunded.
 */
export function validateScanResult(raw: unknown): ValidatedScanResult | null {
  if (!isPlainObject(raw)) return null
  if (typeof raw.detected_mode !== 'string' || !VALID_MODES.has(raw.detected_mode as ValidScanMode)) {
    return null
  }
  const detectedMode = raw.detected_mode as ValidScanMode

  const plateItems: ValidatedPlateItem[] = []
  if (Array.isArray(raw.plate_items)) {
    for (const [idx, item] of raw.plate_items.slice(0, 16).entries()) {
      if (!isPlainObject(item)) continue
      const rawName = cleanString(item.raw_name, 120)
      if (!rawName) continue
      const visualState =
        typeof item.visual_state === 'string' && VALID_VISUAL_STATES.has(item.visual_state as ValidVisualState)
          ? (item.visual_state as ValidVisualState)
          : 'cooked'
      const oilCue =
        typeof item.oil_cue === 'string' && VALID_OIL_CUES.has(item.oil_cue as ValidOilCue)
          ? (item.oil_cue as ValidOilCue)
          : 'none'
      const originHint =
        typeof item.origin_hint === 'string' && VALID_ORIGIN_HINTS.has(item.origin_hint as ValidOriginHint)
          ? (item.origin_hint as ValidOriginHint)
          : 'unknown'
      const rawConf = typeof item.confidence === 'string' ? item.confidence.toLowerCase().trim() : ''
      const confidence = VALID_CONFIDENCE.has(rawConf as ValidConfidence)
        ? (rawConf as ValidConfidence)
        : 'medium'
      const qty = clampNum(item.estimated_qty, 0.05, 5000, 1)
      const grams = clampNum(item.estimated_grams, 1, 5000, 100)

      plateItems.push({
        id: cleanString(item.id, 40) || `p${idx + 1}`,
        raw_name: rawName,
        hinglish_name: cleanString(item.hinglish_name, 100) || null,
        estimated_qty: qty,
        unit: cleanString(item.unit, 32) || 'serving',
        estimated_grams: grams,
        visual_state: visualState,
        oil_cue: oilCue,
        origin_hint: originHint,
        scale_anchor: cleanString(item.scale_anchor, 120) || null,
        confidence,
        pin_x: clampNum(item.pin_x, 0, 100, 50),
        pin_y: clampNum(item.pin_y, 0, 100, 50),
        contains_oil_already: Boolean(item.contains_oil_already),
        is_mixed_dish: Boolean(item.is_mixed_dish),
        fallback_per_100g: parseNutrients(item.fallback_per_100g),
      })
    }
  }

  const clarifications: ValidatedClarification[] = []
  if (Array.isArray(raw.clarifications)) {
    for (const [idx, clar] of raw.clarifications.slice(0, 2).entries()) {
      if (!isPlainObject(clar)) continue
      const componentId = cleanString(clar.component_id, 40)
      const question = cleanString(clar.question, 160)
      if (!componentId || !question || !Array.isArray(clar.options)) continue

      const options: ValidatedClarification['options'] = []
      for (const [oIdx, opt] of clar.options.slice(0, 4).entries()) {
        if (!isPlainObject(opt)) continue
        const label = cleanString(opt.label, 80)
        const swapQuery = cleanString(opt.swap_query, 100)
        if (!label || !swapQuery) continue
        const parsedOpt: ValidatedClarification['options'][number] = {
          id: cleanString(opt.id, 40) || `o${oIdx + 1}`,
          label,
          swap_query: swapQuery,
        }
        if (typeof opt.estimated_grams === 'number' && Number.isFinite(opt.estimated_grams) && opt.estimated_grams > 0) {
          parsedOpt.estimated_grams = Math.min(5000, opt.estimated_grams)
        }
        if (typeof opt.origin_hint === 'string' && VALID_ORIGIN_HINTS.has(opt.origin_hint as ValidOriginHint)) {
          parsedOpt.origin_hint = opt.origin_hint as ValidOriginHint
        }
        options.push(parsedOpt)
      }
      if (options.length < 2) continue

      const requestedDefault = cleanString(clar.default_option_id, 40)
      const defaultOptionId = options.some((o) => o.id === requestedDefault)
        ? requestedDefault
        : options[0].id

      clarifications.push({
        id: cleanString(clar.id, 40) || `c${idx + 1}`,
        component_id: componentId,
        question,
        default_option_id: defaultOptionId,
        options,
      })
    }
  }

  let labelData: ValidatedLabelData | null = null
  if (isPlainObject(raw.label_data)) {
    const ld = raw.label_data
    const basis =
      typeof ld.basis === 'string' && VALID_LABEL_BASIS.has(ld.basis as ValidLabelBasis)
        ? (ld.basis as ValidLabelBasis)
        : 'unclear'
    const confidence =
      typeof ld.confidence === 'string' && VALID_CONFIDENCE.has(ld.confidence as ValidConfidence)
        ? (ld.confidence as ValidConfidence)
        : 'medium'
    const servingG =
      typeof ld.serving_size_g === 'number' && Number.isFinite(ld.serving_size_g) && ld.serving_size_g > 0
        ? Math.min(5000, ld.serving_size_g)
        : null
    const macros = parseNutrients(ld)

    labelData = {
      product_name: cleanString(ld.product_name, 120) || 'Scanned Product',
      serving_size_label: cleanString(ld.serving_size_label, 80) || '1 serving',
      serving_size_g: servingG,
      basis,
      calories: macros.calories,
      protein_g: macros.protein_g,
      carbs_g: macros.carbs_g,
      fat_g: macros.fat_g,
      fiber_g: macros.fiber_g,
      confidence,
    }
  }

  const chartItems: ValidatedChartItem[] = []
  if (Array.isArray(raw.chart_items)) {
    for (const [idx, item] of raw.chart_items.slice(0, 25).entries()) {
      if (!isPlainObject(item)) continue
      const title = cleanString(item.title, 120)
      if (!title) continue
      const mealSlot =
        typeof item.meal_slot === 'string' && VALID_MEAL_SLOTS.has(item.meal_slot as ValidMealSlot)
          ? (item.meal_slot as ValidMealSlot)
          : 'other'
      chartItems.push({
        id: cleanString(item.id, 40) || `d${idx + 1}`,
        title,
        quantity: clampNum(item.quantity, 0.05, 5000, 1),
        unit: cleanString(item.unit, 32) || 'serving',
        meal_slot: mealSlot,
        nutrients: isPlainObject(item.nutrients) ? parseNutrients(item.nutrients) : null,
      })
    }
  }

  // Reject completely empty/unusable payloads so failed model outputs refund quota.
  if (
    (detectedMode === 'plate' || detectedMode === 'kitchen_scale') &&
    plateItems.length === 0
  ) {
    return null
  }
  if (detectedMode === 'nutrition_label' && !labelData) {
    return null
  }
  if (detectedMode === 'diet_chart' && chartItems.length === 0) {
    return null
  }

  return {
    detected_mode: detectedMode,
    summary: cleanString(raw.summary, 200),
    scale_grams:
      typeof raw.scale_grams === 'number' && Number.isFinite(raw.scale_grams) && raw.scale_grams > 0
        ? Math.min(10_000, raw.scale_grams)
        : null,
    plate_items: plateItems,
    clarifications,
    label_data: labelData,
    chart_items: chartItems,
  }
}

/**
 * Strict lightweight runtime validator for remote patch responses.
 */
export function validatePatchResult(raw: unknown): ValidatedPatchResult | null {
  if (!isPlainObject(raw) || !Array.isArray(raw.ops)) return null

  const ops: ValidatedPatchOp[] = []
  for (const op of raw.ops.slice(0, 15)) {
    if (!isPlainObject(op)) continue
    const type = typeof op.type === 'string' ? (op.type as ValidPatchOpType) : null
    const id = cleanString(op.id, 64)
    if (!type || !VALID_PATCH_TYPES.has(type) || !id) continue

    if (type === 'remove') {
      ops.push({ type, id, value: '' })
      continue
    }
    if (type === 'set_qty' || type === 'add_qty' || type === 'set_oil') {
      if (typeof op.value !== 'number' || !Number.isFinite(op.value)) continue
      const clamped =
        type === 'add_qty'
          ? Math.max(-5000, Math.min(5000, op.value))
          : Math.max(0, Math.min(5000, op.value))
      ops.push({ type, id, value: clamped })
      continue
    }
    if (type === 'set_origin') {
      if (op.value !== 'home' && op.value !== 'outside') continue
      ops.push({ type, id, value: op.value })
      continue
    }
    if (type === 'swap') {
      const target = cleanString(op.value, 100)
      if (!target) continue
      ops.push({ type, id, value: target })
    }
  }

  return {
    ops,
    summary: cleanString(raw.summary, 160) || 'Updated draft',
  }
}

function respond(statusCode: number, payload: unknown): NetlifyResponse {
  return {
    statusCode,
    headers: JSON_HEADERS,
    body: JSON.stringify(payload),
  }
}

function getHeader(headers: Record<string, string | undefined>, name: string): string {
  const lower = name.toLowerCase()
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower && typeof v === 'string') return v
  }
  return ''
}

function getEnv(name: string, fallbackName?: string): string {
  const val = process.env[name]?.trim()
  if (val) return val
  if (fallbackName) {
    const fb = process.env[fallbackName]?.trim()
    if (fb) return fb
  }
  return ''
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = FETCH_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

async function verifyAuthAndAllowlist(params: {
  supabaseUrl: string
  supabaseAnonKey: string
  token: string
}): Promise<{ ok: true; userId: string; email: string } | { ok: false; status: number; error: string }> {
  const userRes = await fetchWithTimeout(`${params.supabaseUrl}/auth/v1/user`, {
    method: 'GET',
    headers: {
      apikey: params.supabaseAnonKey,
      Authorization: `Bearer ${params.token}`,
    },
  }, 8000)

  if (!userRes.ok) {
    return { ok: false, status: 401, error: 'Invalid or expired sign-in session.' }
  }

  const userJson = (await userRes.json()) as { id?: string; email?: string }
  const userId = typeof userJson.id === 'string' ? userJson.id : ''
  const email = typeof userJson.email === 'string' ? userJson.email.trim().toLowerCase() : ''
  if (!userId || !email) {
    return { ok: false, status: 401, error: 'Account missing verified email.' }
  }

  const allowRes = await fetchWithTimeout(
    `${params.supabaseUrl}/rest/v1/diet_allowed_users?select=active,daily_scan_limit&email=ilike.${encodeURIComponent(email)}&limit=1`,
    {
      method: 'GET',
      headers: {
        apikey: params.supabaseAnonKey,
        Authorization: `Bearer ${params.token}`,
      },
    },
    8000,
  )

  if (!allowRes.ok) {
    return { ok: false, status: 403, error: 'Unable to verify invite allowlist.' }
  }
  const rows = (await allowRes.json()) as Array<{ active?: boolean }>
  if (!Array.isArray(rows) || rows.length === 0 || rows[0]?.active !== true) {
    return { ok: false, status: 403, error: 'Invite-only access required.' }
  }

  return { ok: true, userId, email }
}

async function callQuotaRpc(params: {
  supabaseUrl: string
  supabaseAnonKey: string
  token: string
  rpcName: 'diet_try_consume_scan' | 'diet_complete_scan' | 'diet_refund_scan'
  payload: Record<string, unknown>
}): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetchWithTimeout(
      `${params.supabaseUrl}/rest/v1/rpc/${params.rpcName}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: params.supabaseAnonKey,
          Authorization: `Bearer ${params.token}`,
        },
        body: JSON.stringify(params.payload),
      },
      8000,
    )
    if (!res.ok) return null
    return (await res.json()) as Record<string, unknown>
  } catch {
    return null
  }
}

function buildScanPrompt(params: {
  modeHint: string
  hint: string
  oilStyle: string
  measures: Record<string, number>
  memoryNotes: string[]
}): string {
  const measureStr = Object.entries(params.measures)
    .slice(0, 9)
    .map(([k, v]) => `${k}=${v}`)
    .join(', ')
  const memoryBlock =
    params.memoryNotes.length > 0
      ? `User saved preferences:\n- ${params.memoryNotes.slice(0, 35).join('\n- ')}`
      : ''

  return `You are PlateLog's Indian nutrition vision router. Strictly NO barcode logic.
Analyze the image(s) and return ONLY valid JSON matching this exact shape:
{
  "detected_mode": "plate" | "nutrition_label" | "kitchen_scale" | "diet_chart",
  "summary": "short 1-line summary",
  "scale_grams": number | null,
  "plate_items": [
    {
      "id": "p1",
      "raw_name": "English descriptive name",
      "hinglish_name": "common Hinglish name or null",
      "estimated_qty": number,
      "unit": "roti|katori|bowl|plate|piece|egg|scoop|glass|cup|tbsp|tsp|g|ml|serving",
      "estimated_grams": number,
      "visual_state": "raw|cooked|dry|gravy|fried",
      "oil_cue": "none|low|medium|rich|glossy",
      "origin_hint": "home|outside|unknown",
      "scale_anchor": "short visual scale note or null",
      "confidence": "high|medium|low",
      "pin_x": number (0-100),
      "pin_y": number (0-100),
      "contains_oil_already": boolean,
      "is_mixed_dish": boolean,
      "fallback_per_100g": { "calories": number, "protein_g": number, "carbs_g": number, "fat_g": number, "fiber_g": number }
    }
  ],
  "clarifications": [
    {
      "id": "c1",
      "component_id": "p1",
      "question": "short question ONLY for huge macro swings",
      "default_option_id": "o1",
      "options": [
        { "id": "o1", "label": "Best guess", "swap_query": "food name" },
        { "id": "o2", "label": "Alternative", "swap_query": "food name" }
      ]
    }
  ],
  "label_data": {
    "product_name": "string",
    "serving_size_label": "string",
    "serving_size_g": number | null,
    "basis": "per_serving|per_100g|per_100ml|unclear",
    "calories": number,
    "protein_g": number,
    "carbs_g": number,
    "fat_g": number,
    "fiber_g": number,
    "confidence": "high|medium|low"
  } | null,
  "chart_items": [
    {
      "id": "d1",
      "title": "string",
      "quantity": number,
      "unit": "string",
      "meal_slot": "breakfast|lunch|snack|dinner|other",
      "nutrients": { "calories": number, "protein_g": number, "carbs_g": number, "fat_g": number, "fiber_g": number } | null
    }
  ]
}

Rules:
- Mode hint from user: "${params.modeHint}". If not "auto", prioritize that mode unless impossible.
- User note: "${params.hint || 'none'}".
- Home oil style: ${params.oilStyle}. Kitchen measures: ${measureStr || 'defaults'}.
${memoryBlock}
- For "plate": separate distinct foods with approximate pin_x/pin_y (0..100). Never double-list ingredients already inside a mixed dish (like Paneer inside Paneer Bhurji). Mark contains_oil_already=true for packaged/fried foods whose oil is already inside fallback macros.
- For "kitchen_scale": read exact LCD gram number into scale_grams and put 1 plate_item locked to estimated_grams = scale_grams.
- For "nutrition_label": transcribe exact printed macros and basis (per_serving vs per_100g). Do not multiply.
- For "diet_chart": parse meal lines into breakfast/lunch/snack/dinner/other.
- clarifications: MAX 2 items ONLY for major ambiguity (e.g. paneer vs aloo/tofu, whole egg vs egg white, toned vs full-cream milk, chicken vs soya). NEVER ask about routine oil, tadka, salt, or spices.`
}

function extractJsonObject(rawText: string): unknown {
  const trimmed = rawText.trim()
  try {
    return JSON.parse(trimmed)
  } catch {
    const start = trimmed.indexOf('{')
    const end = trimmed.lastIndexOf('}')
    if (start >= 0 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1))
    }
    throw new Error('Model returned invalid JSON.')
  }
}

export async function handler(event: NetlifyEvent): Promise<NetlifyResponse> {
  if (event.httpMethod !== 'POST') {
    return respond(405, { error: 'Method not allowed. Use POST.' })
  }

  const contentType = getHeader(event.headers, 'content-type').toLowerCase()
  if (!contentType.includes('application/json')) {
    return respond(415, { error: 'Content-Type must be application/json.' })
  }

  const rawBody = event.body ?? ''
  if (Buffer.byteLength(rawBody, 'utf8') > MAX_BODY_BYTES) {
    return respond(413, { error: 'Request payload too large. Keep photos compact.' })
  }

  let body: ScanRequestBody
  try {
    body = JSON.parse(rawBody) as ScanRequestBody
  } catch {
    return respond(400, { error: 'Malformed JSON body.' })
  }

  const supabaseUrl = getEnv('SUPABASE_URL', 'VITE_SUPABASE_URL')
  const supabaseAnonKey = getEnv('SUPABASE_ANON_KEY', 'VITE_SUPABASE_ANON_KEY')
  const geminiKey = getEnv('GEMINI_API_KEY')
  const geminiModel = getEnv('GEMINI_MODEL')

  if (!supabaseUrl || !supabaseAnonKey) {
    return respond(503, { error: 'Supabase environment variables are not configured on server.' })
  }
  if (!geminiKey) {
    return respond(503, {
      error: 'GEMINI_API_KEY is not configured on Netlify yet. Add it in Site settings → Environment variables.',
    })
  }
  if (!geminiModel) {
    return respond(503, {
      error: 'GEMINI_MODEL is not configured on Netlify yet. Set it to a supported free-tier Gemini Flash vision model ID.',
    })
  }

  const authHeader = getHeader(event.headers, 'authorization')
  const tokenMatch = /^Bearer\s+(.+)$/i.exec(authHeader)
  if (!tokenMatch) {
    return respond(401, { error: 'Missing Authorization Bearer token.' })
  }
  const token = tokenMatch[1].trim()

  const authCheck = await verifyAuthAndAllowlist({
    supabaseUrl,
    supabaseAnonKey,
    token,
  })
  if (!authCheck.ok) {
    return respond(authCheck.status, { error: authCheck.error })
  }

  const action = body.action === 'patch' ? 'patch' : 'scan'

  // Text-only complex follow-up patch (NO image, NO photo scan quota burned)
  if (action === 'patch') {
    const patchText = typeof body.patch_text === 'string' ? body.patch_text.trim().slice(0, 280) : ''
    const currentItems = Array.isArray(body.current_items)
      ? body.current_items
          .slice(0, 20)
          .filter(
            (i): i is NonNullable<ScanRequestBody['current_items']>[number] =>
              isPlainObject(i) &&
              typeof i.id === 'string' &&
              typeof i.title === 'string' &&
              typeof i.quantity === 'number' &&
              Number.isFinite(i.quantity) &&
              typeof i.unit === 'string',
          )
      : []
    if (!patchText || currentItems.length === 0) {
      return respond(400, { error: 'Missing patch text or draft items.' })
    }

    const patchPrompt = `You interpret a user's 1-line meal correction in English/Hinglish.
Current items JSON: ${JSON.stringify(currentItems)}
User correction: "${patchText}"
Return ONLY valid JSON:
{
  "ops": [
    { "type": "set_qty" | "add_qty" | "remove" | "swap" | "set_origin" | "set_oil", "id": "item id", "value": number | string }
  ],
  "summary": "short 1-line confirmation"
}
Rules: set_origin value is "home" or "outside". set_oil value is tsp number (0 for no oil). swap value is food name string. Never invent unrelated items.`

    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent`
      const gRes = await fetchWithTimeout(
        endpoint,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': geminiKey,
          },
          body: JSON.stringify({
            contents: [{ parts: [{ text: patchPrompt }] }],
            generationConfig: {
              temperature: 0.1,
              responseMimeType: 'application/json',
            },
          }),
        },
        12_000,
      )
      if (!gRes.ok) {
        return respond(502, { error: 'Smart patch is temporarily unavailable.' })
      }
      const gJson = (await gRes.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
      }
      const text = gJson.candidates?.[0]?.content?.parts?.[0]?.text ?? ''
      const parsed = extractJsonObject(text)
      const validatedPatch = validatePatchResult(parsed)
      if (!validatedPatch) {
        return respond(502, { error: 'Smart patch returned an invalid response. Edit manually.' })
      }
      return respond(200, { patch: validatedPatch })
    } catch {
      return respond(504, { error: 'Smart patch timed out. Try a shorter command or edit manually.' })
    }
  }

  // Action: 'scan'
  // BUG 03 fix: ALWAYS derive the quota date server-side (Asia/Kolkata), never from body.local_date.
  const quotaDate = getServerQuotaDate()

  const images = Array.isArray(body.images) ? body.images : []
  if (images.length === 0 || images.length > 2) {
    return respond(400, { error: 'Send 1 or 2 compressed images per scan.' })
  }
  for (const img of images) {
    if (
      !img ||
      typeof img.base64 !== 'string' ||
      img.base64.length < 32 ||
      !ALLOWED_MIME.has(img.mimeType)
    ) {
      return respond(400, { error: 'Unsupported image format. Use JPEG, WebP, or PNG.' })
    }
  }

  // Atomic quota reservation BEFORE calling Gemini Vision (returns tx_id ledger entry)
  const quotaRes = await callQuotaRpc({
    supabaseUrl,
    supabaseAnonKey,
    token,
    rpcName: 'diet_try_consume_scan',
    payload: { p_scan_date: quotaDate },
  })
  if (!quotaRes) {
    return respond(503, { error: 'Could not verify daily scan quota. Please retry.' })
  }

  const usedCount = Number(quotaRes.used ?? quotaRes.count ?? 0)
  const limitCount = Number(quotaRes.limit ?? 10)
  const remainingCount = Number(quotaRes.remaining ?? Math.max(0, limitCount - usedCount))

  if (quotaRes.allowed !== true) {
    return respond(429, {
      error: 'Daily photo scan limit reached. Try again tomorrow or search manually.',
      quota: {
        count: usedCount,
        limit: limitCount,
        remaining: remainingCount,
      },
    })
  }

  const txId = typeof quotaRes.tx_id === 'string' && quotaRes.tx_id ? quotaRes.tx_id : ''
  if (!txId) {
    return respond(503, { error: 'Could not reserve scan transaction. Please retry.' })
  }

  const prompt = buildScanPrompt({
    modeHint: typeof body.mode_hint === 'string' ? body.mode_hint : 'auto',
    hint: typeof body.hint === 'string' ? body.hint.slice(0, 180) : '',
    oilStyle: typeof body.context?.oil_style === 'string' ? body.context.oil_style : 'normal',
    measures: isPlainObject(body.context?.measures)
      ? (body.context.measures as Record<string, number>)
      : {},
    memoryNotes: Array.isArray(body.context?.memory_notes)
      ? body.context.memory_notes.filter((s): s is string => typeof s === 'string')
      : [],
  })

  const parts: Array<Record<string, unknown>> = [{ text: prompt }]
  for (const img of images) {
    parts.push({
      inline_data: {
        mime_type: img.mimeType,
        data: img.base64,
      },
    })
  }

  let settled = false
  const refundOnce = async () => {
    if (settled) return
    settled = true
    await callQuotaRpc({
      supabaseUrl,
      supabaseAnonKey,
      token,
      rpcName: 'diet_refund_scan',
      payload: { p_tx_id: txId },
    })
  }

  const completeOnce = async () => {
    if (settled) return
    settled = true
    await callQuotaRpc({
      supabaseUrl,
      supabaseAnonKey,
      token,
      rpcName: 'diet_complete_scan',
      payload: { p_tx_id: txId },
    })
  }

  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent`
    const gRes = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': geminiKey,
      },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: {
          temperature: 0.15,
          responseMimeType: 'application/json',
        },
      }),
    })

    if (!gRes.ok) {
      await refundOnce()
      return respond(gRes.status === 429 ? 429 : 502, {
        error:
          gRes.status === 429
            ? 'AI vision rate limit hit. Wait a moment and retry (scan not charged).'
            : 'Vision analysis failed. Scan quota was refunded.',
      })
    }

    const gJson = (await gRes.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
    }
    const text = gJson.candidates?.[0]?.content?.parts?.[0]?.text ?? ''
    if (!text) {
      await refundOnce()
      return respond(502, { error: 'AI returned an empty response. Scan quota was refunded.' })
    }

    let parsed: unknown
    try {
      parsed = extractJsonObject(text)
    } catch {
      await refundOnce()
      return respond(502, { error: 'AI returned unreadable JSON. Scan quota was refunded.' })
    }

    const validated = validateScanResult(parsed)
    if (!validated) {
      await refundOnce()
      return respond(502, {
        error: 'AI response could not be validated. Scan quota was refunded.',
      })
    }

    await completeOnce()

    return respond(200, {
      scan_result: validated,
      quota: {
        count: usedCount,
        limit: limitCount,
        remaining: remainingCount,
      },
    })
  } catch (err) {
    await refundOnce()
    const isAbort = err instanceof Error && err.name === 'AbortError'
    return respond(isAbort ? 504 : 502, {
      error: isAbort
        ? 'Scan timed out on server limit. Quota refunded — retry or add manually.'
        : 'Could not reach vision model. Quota refunded.',
    })
  }
}
