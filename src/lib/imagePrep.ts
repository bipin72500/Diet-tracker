/**
 * Layer 1 — Pure Browser-Side Image Pre-Processing & Quality Guard.
 *
 * Privacy guarantee: image bytes and base64 strings live ONLY in ephemeral
 * JS memory and are NEVER written to Supabase Storage, localStorage,
 * sessionStorage, or IndexedDB.
 */

export interface ImageQualityReport {
  luminance: number
  glareRatio: number
  sharpness: number
  warnings: string[]
}

export interface PreparedScanImage {
  previewUrl: string
  base64: string
  mimeType: 'image/jpeg'
  width: number
  height: number
  bytes: number
  quality: ImageQualityReport
}

export interface PrepareImageOptions {
  /** Use higher resolution & quality for fine text (labels, diet charts). */
  sharperText?: boolean
}

const ANALYSIS_MAX_EDGE = 240
const STANDARD_MAX_EDGE = 1280
const STANDARD_QUALITY = 0.8
const TEXT_MAX_EDGE = 1600
const TEXT_QUALITY = 0.85

async function decodeImageOriented(file: Blob): Promise<{
  source: ImageBitmap | HTMLImageElement
  width: number
  height: number
  cleanup: () => void
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, {
        imageOrientation: 'from-image',
      })
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      }
    } catch {
      // Fallback for older Safari/WebViews without imageOrientation option
    }
  }

  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Could not decode image file.'))
      el.src = objectUrl
    })
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => URL.revokeObjectURL(objectUrl),
    }
  } catch (err) {
    URL.revokeObjectURL(objectUrl)
    throw err
  }
}

/** Computes mean luminance, glare ratio, and Laplacian variance sharpness on ~240px canvas. */
function analyzeQuality(
  source: ImageBitmap | HTMLImageElement,
  srcW: number,
  srcH: number,
): ImageQualityReport {
  const scale = Math.min(1, ANALYSIS_MAX_EDGE / Math.max(srcW, srcH, 1))
  const w = Math.max(8, Math.round(srcW * scale))
  const h = Math.max(8, Math.round(srcH * scale))

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) {
    return { luminance: 128, glareRatio: 0, sharpness: 100, warnings: [] }
  }

  ctx.drawImage(source, 0, 0, w, h)
  const { data } = ctx.getImageData(0, 0, w, h)
  const pixelCount = w * h
  const gray = new Float32Array(pixelCount)

  let sumLum = 0
  let blownOut = 0
  for (let i = 0; i < pixelCount; i += 1) {
    const p = i * 4
    const lum = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]
    gray[i] = lum
    sumLum += lum
    if (lum >= 248) blownOut += 1
  }

  const meanLum = sumLum / pixelCount
  const glareRatio = blownOut / pixelCount

  // 4-neighbor Laplacian variance approximation for blur check
  let lapSum = 0
  let lapSqSum = 0
  let count = 0
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const idx = y * w + x
      const lap =
        gray[idx - 1] + gray[idx + 1] + gray[idx - w] + gray[idx + w] - 4 * gray[idx]
      lapSum += lap
      lapSqSum += lap * lap
      count += 1
    }
  }
  const lapMean = count > 0 ? lapSum / count : 0
  const sharpness = count > 0 ? lapSqSum / count - lapMean * lapMean : 100

  const warnings: string[] = []
  if (meanLum < 52) {
    warnings.push('Thoda dark lag raha hai — better light mein click kar sakte ho.')
  } else if (meanLum > 222) {
    warnings.push('Photo kaafi bright/washed-out hai — exposure thoda kam try karo.')
  }
  if (glareRatio > 0.18) {
    warnings.push('Light glare zyada hai — angle thoda tilt karke retry kar sakte ho.')
  }
  if (sharpness < 36) {
    warnings.push('Thoda blurry lag raha hai — camera steady rakh ke dubara click karo.')
  }

  // Zero canvas memory
  canvas.width = 0
  canvas.height = 0

  return {
    luminance: Number(meanLum.toFixed(1)),
    glareRatio: Number(glareRatio.toFixed(3)),
    sharpness: Number(sharpness.toFixed(1)),
    warnings,
  }
}

/**
 * Decodes, evaluates quality (non-blocking warnings), and adaptively compresses
 * an uploaded/captured image into ephemeral JPEG memory.
 */
export async function prepareScanImage(
  file: Blob,
  options: PrepareImageOptions = {},
): Promise<PreparedScanImage> {
  const maxEdge = options.sharperText ? TEXT_MAX_EDGE : STANDARD_MAX_EDGE
  const jpegQuality = options.sharperText ? TEXT_QUALITY : STANDARD_QUALITY

  const decoded = await decodeImageOriented(file)
  try {
    const quality = analyzeQuality(decoded.source, decoded.width, decoded.height)

    const scale = Math.min(1, maxEdge / Math.max(decoded.width, decoded.height, 1))
    const outW = Math.max(1, Math.round(decoded.width * scale))
    const outH = Math.max(1, Math.round(decoded.height * scale))

    const canvas = document.createElement('canvas')
    canvas.width = outW
    canvas.height = outH
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D context unavailable.')

    ctx.fillStyle = '#FFFFFF'
    ctx.fillRect(0, 0, outW, outH)
    ctx.drawImage(decoded.source, 0, 0, outW, outH)

    const dataUrl = canvas.toDataURL('image/jpeg', jpegQuality)
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', jpegQuality),
    )

    // Release canvas backing store immediately
    canvas.width = 0
    canvas.height = 0

    const commaIdx = dataUrl.indexOf(',')
    const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl
    const previewUrl = blob ? URL.createObjectURL(blob) : dataUrl
    const bytes = blob ? blob.size : Math.round((base64.length * 3) / 4)

    return {
      previewUrl,
      base64,
      mimeType: 'image/jpeg',
      width: outW,
      height: outH,
      bytes,
      quality,
    }
  } finally {
    decoded.cleanup()
  }
}

/** Revokes blob preview URLs and clears base64 references cleanly from memory. */
export function releaseScanImages(
  images: Array<PreparedScanImage | null | undefined>,
): void {
  for (const img of images) {
    if (!img) continue
    if (img.previewUrl && img.previewUrl.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(img.previewUrl)
      } catch {
        // Ignore already-revoked URLs.
      }
    }
    img.base64 = ''
    img.previewUrl = ''
  }
}

export function formatBytesCompact(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  return `${Math.round(bytes / 1024)} KB`
}
