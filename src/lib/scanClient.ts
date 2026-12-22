import { supabase } from './supabase'
import type { CustomMeasures, DietScanMemory } from '../types/database'
import type { ScanApiResponse, ScanModeHint } from '../types/scan'

const ENDPOINT = '/.netlify/functions/scan-meal'

async function getAccessToken(): Promise<string> {
  if (!supabase) throw new Error('Supabase is not configured.')
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Please sign in again to scan photos.')
  return token
}

export class ScanApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'ScanApiError'
    this.status = status
  }
}

export async function callScanMealApi(params: {
  localDate: string
  modeHint: ScanModeHint
  hint: string
  images: Array<{ base64: string; mimeType: string }>
  oilStyle: string
  measures: CustomMeasures
  memory: readonly DietScanMemory[]
}): Promise<ScanApiResponse> {
  const token = await getAccessToken()

  const memoryNotes = params.memory
    .slice(0, 35)
    .map((m) => `${m.pattern_key}: ${JSON.stringify(m.correction)}`)

  let response: Response
  try {
    response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        action: 'scan',
        local_date: params.localDate,
        mode_hint: params.modeHint,
        hint: params.hint.trim(),
        images: params.images,
        context: {
          oil_style: params.oilStyle,
          measures: params.measures,
          memory_notes: memoryNotes,
        },
      }),
    })
  } catch {
    throw new ScanApiError(
      'Unable to reach scan service. Check your connection or search manually.',
      0,
    )
  }

  if (response.status === 404) {
    throw new ScanApiError(
      'Photo scan endpoint is only active on Netlify (or local `netlify dev`). You can search manually right now.',
      404,
    )
  }

  let json: Record<string, unknown> = {}
  try {
    json = (await response.json()) as Record<string, unknown>
  } catch {
    // Fallback below
  }

  if (!response.ok) {
    const msg =
      typeof json.error === 'string' && json.error
        ? json.error
        : `Scan failed (HTTP ${response.status}).`
    throw new ScanApiError(msg, response.status)
  }

  return json as unknown as ScanApiResponse
}

export interface RemotePatchOp {
  type: 'set_qty' | 'add_qty' | 'remove' | 'swap' | 'set_origin' | 'set_oil'
  id: string
  value: number | string
}

export async function callRemotePatchApi(params: {
  patchText: string
  items: Array<{
    id: string
    title: string
    quantity: number
    unit: string
    is_outside?: boolean
  }>
}): Promise<{ ops: RemotePatchOp[]; summary: string }> {
  const token = await getAccessToken()
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      action: 'patch',
      patch_text: params.patchText,
      current_items: params.items,
    }),
  })

  if (response.status === 404) {
    throw new ScanApiError('Smart patch requires Netlify Functions.', 404)
  }
  const json = (await response.json()) as {
    error?: string
    patch?: { ops?: RemotePatchOp[]; summary?: string }
  }
  if (!response.ok) {
    throw new ScanApiError(json.error || 'Smart patch failed.', response.status)
  }
  return {
    ops: Array.isArray(json.patch?.ops) ? json.patch.ops : [],
    summary: json.patch?.summary || 'Updated draft',
  }
}
