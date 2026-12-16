import { createServerFn } from '@tanstack/react-start'
import type { NormalizedConversation } from './types'

export interface ConversionResult {
  markdown: string
  warnings: string[]
  conversation?: NormalizedConversation
}

export const convertShare = createServerFn({ method: 'POST' })
  .validator((data: { url: string; fresh?: boolean }) => ({
    url: String(data.url ?? '').trim(),
    fresh: Boolean(data.fresh),
  }))
  .handler(async ({ data, context, method }): Promise<ConversionResult> => {
    const { convertShareHandler } = await import('./conversion.server')
    return convertShareHandler({ data, context, method })
  })

// ── Client-side result cache (sessionStorage) ─────────────────────────────
// Lets Back/Forward and Library re-opens render instantly without refetching.

const RESULT_CACHE_KEY = 'chatdump.results.v3'
const MAX_CACHED_RESULTS = 6

type ResultCache = Record<string, ConversionResult & { at: number }>

function readCache(): ResultCache {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.sessionStorage.getItem(RESULT_CACHE_KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export function getCachedResult(url: string): ConversionResult | null {
  const hit = readCache()[url]
  return hit && typeof hit.markdown === 'string' ? hit : null
}

export function setCachedResult(url: string, result: ConversionResult) {
  if (typeof window === 'undefined') return
  const cache = readCache()
  cache[url] = { ...result, at: Date.now() }
  const entries = Object.entries(cache).sort((a, b) => b[1].at - a[1].at)
  let next = Object.fromEntries(entries.slice(0, MAX_CACHED_RESULTS))
  // Shrink until it fits the storage quota.
  while (Object.keys(next).length > 0) {
    try {
      window.sessionStorage.setItem(RESULT_CACHE_KEY, JSON.stringify(next))
      return
    } catch {
      const keys = Object.keys(next)
      delete next[keys[keys.length - 1]!]
      next = { ...next }
    }
  }
}

export function dropCachedResult(url: string) {
  const cache = readCache()
  delete cache[url]
  try {
    window.sessionStorage.setItem(RESULT_CACHE_KEY, JSON.stringify(cache))
  } catch {
    // ignore
  }
}
