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
  local_date?: string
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

const MAX_BODY_BYTES = 3_600_000 // ~3.6 MB hard cap
const ALLOWED_MIME = new Set(['image/jpeg', 'image/webp', 'image/png'])
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const FETCH_TIMEOUT_MS = 22_000

const JSON_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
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
  rpcName: 'diet_try_consume_scan' | 'diet_refund_scan'
  scanDate: string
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
        body: JSON.stringify({ p_scan_date: params.scanDate }),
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
    const currentItems = Array.isArray(body.current_items) ? body.current_items.slice(0, 20) : []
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
      return respond(200, { patch: parsed })
    } catch {
      return respond(504, { error: 'Smart patch timed out. Try a shorter command or edit manually.' })
    }
  }

  // Action: 'scan'
  const localDate = typeof body.local_date === 'string' ? body.local_date.trim() : ''
  if (!DATE_RE.test(localDate)) {
    return respond(400, { error: 'Invalid local_date. Expected YYYY-MM-DD.' })
  }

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

  // Atomic quota check BEFORE calling Gemini Vision
  const quotaRes = await callQuotaRpc({
    supabaseUrl,
    supabaseAnonKey,
    token,
    rpcName: 'diet_try_consume_scan',
    scanDate: localDate,
  })
  if (!quotaRes) {
    return respond(503, { error: 'Could not verify daily scan quota. Please retry.' })
  }
  if (quotaRes.allowed !== true) {
    return respond(429, {
      error: 'Daily photo scan limit reached. Try again tomorrow or search manually.',
      quota: {
        count: Number(quotaRes.count ?? 0),
        limit: Number(quotaRes.limit ?? 10),
        remaining: Number(quotaRes.remaining ?? 0),
      },
    })
  }

  const prompt = buildScanPrompt({
    modeHint: typeof body.mode_hint === 'string' ? body.mode_hint : 'auto',
    hint: typeof body.hint === 'string' ? body.hint.slice(0, 180) : '',
    oilStyle: typeof body.context?.oil_style === 'string' ? body.context.oil_style : 'normal',
    measures: body.context?.measures ?? {},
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

  let refunded = false
  const refundOnce = async () => {
    if (refunded) return
    refunded = true
    await callQuotaRpc({
      supabaseUrl,
      supabaseAnonKey,
      token,
      rpcName: 'diet_refund_scan',
      scanDate: localDate,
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

    const parsed = extractJsonObject(text) as Record<string, unknown>
    const validModes = new Set(['plate', 'nutrition_label', 'kitchen_scale', 'diet_chart'])
    const detectedMode =
      typeof parsed.detected_mode === 'string' && validModes.has(parsed.detected_mode)
        ? parsed.detected_mode
        : 'plate'

    const sanitized = {
      detected_mode: detectedMode,
      summary: typeof parsed.summary === 'string' ? parsed.summary : '',
      scale_grams:
        typeof parsed.scale_grams === 'number' && Number.isFinite(parsed.scale_grams)
          ? parsed.scale_grams
          : null,
      plate_items: Array.isArray(parsed.plate_items) ? parsed.plate_items.slice(0, 16) : [],
      clarifications: Array.isArray(parsed.clarifications)
        ? parsed.clarifications.slice(0, 2)
        : [],
      label_data:
        parsed.label_data && typeof parsed.label_data === 'object' ? parsed.label_data : null,
      chart_items: Array.isArray(parsed.chart_items) ? parsed.chart_items.slice(0, 25) : [],
    }

    return respond(200, {
      scan_result: sanitized,
      quota: {
        count: Number(quotaRes.count ?? 1),
        limit: Number(quotaRes.limit ?? 10),
        remaining: Number(quotaRes.remaining ?? 0),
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
