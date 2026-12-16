import { fromJSON, toCrossJSONAsync } from 'seroval'

const X_TSS_SERIALIZED = 'x-tss-serialized'

export type ServerFunction = {
  method: string
  handler: (opts: {
    data: unknown
    context: unknown
    method: string
  }) => Promise<unknown>
}

export function extractConvertInputFromPayload(
  payload: unknown,
): { url: string; fresh?: boolean } | null {
  if (!payload || typeof payload !== 'object') return null
  const record = payload as Record<string, unknown>
  if (typeof record.url === 'string') {
    const url = record.url.trim()
    return url ? { url, fresh: record.fresh === true } : null
  }
  if (record.data && typeof record.data === 'object') {
    const inner = record.data as Record<string, unknown>
    if (typeof inner.url === 'string') {
      const url = inner.url.trim()
      return url ? { url, fresh: inner.fresh === true } : null
    }
  }
  return null
}

export function extractUrlFromPayload(payload: unknown): string | null {
  return extractConvertInputFromPayload(payload)?.url ?? null
}

export function decodeServerFnBody(rawJson: unknown): {
  data: unknown
  context: unknown
} {
  let decoded: unknown = rawJson
  // TanStack Start's client serializes `{ data, context }` via seroval `toJSONAsync`,
  // which emits `{ t: <SerovalNode>, f: <number>, m: <number[]> }` (or a raw node `{ t: <number>, ... }`).
  if (
    rawJson &&
    typeof rawJson === 'object' &&
    't' in rawJson &&
    (('f' in rawJson && typeof (rawJson as { f?: unknown }).f === 'number') ||
      typeof (rawJson as { t?: unknown }).t === 'number')
  ) {
    decoded = fromJSON(rawJson as Parameters<typeof fromJSON>[0])
  }

  if (decoded && typeof decoded === 'object' && 'data' in decoded) {
    const envelope = decoded as { data?: unknown; context?: unknown }
    return { data: envelope.data, context: envelope.context ?? {} }
  }

  return { data: decoded, context: {} }
}

export async function handleServerFunctionRequest(
  request: Request,
  serverFnId: string,
  registry: Record<string, ServerFunction>,
  fallbackFetch?: (request: Request) => Response | Promise<Response>,
): Promise<Response> {
  const action = registry[serverFnId]

  if (!action) {
    if (fallbackFetch) return fallbackFetch(request)
    return new Response('Server function not found', { status: 404 })
  }

  if (request.method.toUpperCase() !== action.method) {
    return new Response(
      `expected ${action.method} method. Got ${request.method}`,
      {
        status: 405,
        headers: { Allow: action.method },
      },
    )
  }

  const contentType = request.headers.get('content-type') || ''
  let data: unknown = undefined
  let context: unknown = {}

  try {
    if (contentType.includes('application/json')) {
      const rawJson = await request.json()
      const decoded = decodeServerFnBody(rawJson)
      data = decoded.data
      context = decoded.context
    } else if (contentType.includes('application/x-www-form-urlencoded')) {
      const formData = await request.formData()
      data = Object.fromEntries(formData.entries())
    }

    const result = await action.handler({
      data,
      context,
      method: request.method,
    })

    const serialized = JSON.stringify(
      await toCrossJSONAsync({ result }, { refs: new Map() }),
    )
    return new Response(serialized, {
      status: 200,
      headers: {
        'content-type': 'application/json',
        [X_TSS_SERIALIZED]: 'true',
      },
    })
  } catch (cause) {
    const errObj =
      cause instanceof Error ? cause : new Error(String(cause ?? 'Server error'))
    const serialized = JSON.stringify(
      await toCrossJSONAsync({ error: errObj }, { refs: new Map() }),
    )
    return new Response(serialized, {
      status: 500,
      headers: {
        'content-type': 'application/json',
        [X_TSS_SERIALIZED]: 'true',
      },
    })
  }
}
