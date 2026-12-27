import { load } from 'cheerio'
import type { BrowserExtractor, FetchImpl, NormalizedConversation } from '../types'
import { ChatdumpError } from '../errors'
import { getDefaultConversationTitle } from '../url'
import { createClaudeSnapshotApiUrl, extractClaudeConversationPayloads } from '../claude'
import { handleClaudeSnapshotProxyRequest } from '../claude-proxy'
import { createGrokShareConversationApiUrl, extractGrokConversationPayloads } from '../grok'
import {
  createGeminiConversationApiBody,
  createGeminiConversationApiUrl,
  extractGeminiConversationPayloads,
} from '../gemini'
import { extractMetaConversationPayloads, normalizeMetaConversation } from '../meta'
import { resolveBrowserFallback } from './browser'
import { extractPageTitle } from './dom'
import { extractConversationFromHtml, selectBestConversationFromPayloads } from './payloads'

let largeHeaderDispatcherPromise: Promise<unknown> | null = null

function isHeadersOverflowError(cause: unknown): boolean {
  if (!cause || typeof cause !== 'object') return false
  const err = cause as { code?: unknown; cause?: { code?: unknown } }
  return (
    err.code === 'UND_ERR_HEADERS_OVERFLOW' ||
    err.cause?.code === 'UND_ERR_HEADERS_OVERFLOW'
  )
}

async function fetchWithLargeHeaderTolerance(
  targetUrl: string,
  init: RequestInit,
): Promise<Response> {
  const { Agent, fetch: undiciFetch } = await import('undici')
  if (!largeHeaderDispatcherPromise) {
    largeHeaderDispatcherPromise = Promise.resolve(
      new Agent({ maxHeaderSize: 128 * 1024 }),
    )
  }
  const dispatcher = await largeHeaderDispatcherPromise
  return (await undiciFetch(targetUrl, {
    ...(init as Record<string, unknown>),
    dispatcher: dispatcher as any,
  })) as unknown as Response
}

export async function fetchSharePage(
  url: URL,
  fetchImpl: FetchImpl,
): Promise<{ finalUrl: string; html: string }> {
  let response: Response
  const init: RequestInit = {
    headers: {
      accept: 'text/html,application/xhtml+xml',
      'user-agent': 'chatdump/0.1',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(15_000),
  }

  try {
    response = await fetchImpl(url.toString(), init)
  } catch (cause) {
    if (fetchImpl === fetch && isHeadersOverflowError(cause)) {
      try {
        response = await fetchWithLargeHeaderTolerance(url.toString(), init)
      } catch (retryCause) {
        throw new ChatdumpError(
          'FETCH_FAILED',
          `failed to fetch share page: ${retryCause instanceof Error ? retryCause.message : 'network error'}`,
        )
      }
    } else {
      throw new ChatdumpError(
        'FETCH_FAILED',
        `failed to fetch share page: ${cause instanceof Error ? cause.message : 'network error'}`,
      )
    }
  }

  if (!response.ok) {
    throw new ChatdumpError(
      'FETCH_FAILED',
      `failed to fetch share page: HTTP ${response.status}`,
    )
  }

  const html = await response.text()

  if (!html.trim()) {
    throw new ChatdumpError('FETCH_FAILED', 'failed to fetch share page: empty body')
  }

  return {
    finalUrl: response.url || url.toString(),
    html,
  }
}

export async function loadShareConversation(
  url: URL,
  options: {
    browserExtractor?: BrowserExtractor
    browserUrl?: string
    enableBrowserFallback?: boolean
    fetchImpl: FetchImpl
    provider: string
  },
): Promise<{ conversation: NormalizedConversation; warnings: string[] }> {
  const browserTargetUrl = options.browserUrl ?? url.toString()
  if (options.provider === 'claude') {
    return loadClaudeShareConversation(url, {
      browserExtractor: options.browserExtractor,
      enableBrowserFallback: options.enableBrowserFallback,
      fetchImpl: options.fetchImpl,
    })
  }

  if (options.provider === 'grok') {
    return loadGrokShareConversation(url, {
      browserExtractor: options.browserExtractor,
      enableBrowserFallback: options.enableBrowserFallback,
      fetchImpl: options.fetchImpl,
    })
  }

  if (options.provider === 'meta') {
    return loadMetaShareConversation(url, {
      browserExtractor: options.browserExtractor,
      enableBrowserFallback: options.enableBrowserFallback,
      fetchImpl: options.fetchImpl,
    })
  }

  if (options.provider === 'chatgpt') {
    const directConversation = await loadChatGptShareConversation(url, options)
    if (directConversation) {
      return directConversation
    }
  }

  if (options.provider === 'gemini' && browserTargetUrl === url.toString()) {
    const directConversation = await loadGeminiShareConversation(url, options)
    if (directConversation) {
      return directConversation
    }
  }

  try {
    const { finalUrl, html } = await fetchSharePage(url, options.fetchImpl)

    return await extractConversation(html, {
      browserExtractor: options.browserExtractor,
      browserUrl: browserTargetUrl,
      enableBrowserFallback: options.enableBrowserFallback,
      sourceUrl: finalUrl,
    })
  } catch (cause) {
    if (
      !(cause instanceof ChatdumpError) ||
      cause.code !== 'FETCH_FAILED' ||
      options.enableBrowserFallback === false
    ) {
      throw cause
    }

    console.warn('[chatdump] Share page fetch failed; trying browser fallback', {
      browserUrl: browserTargetUrl,
      error: cause.message,
    })

    return resolveBrowserFallback(browserTargetUrl, options.browserExtractor, cause)
  }
}

async function loadChatGptShareConversation(
  url: URL,
  options: { fetchImpl: FetchImpl },
): Promise<{ conversation: NormalizedConversation; warnings: string[] } | null> {
  const parts = url.pathname.split('/').filter(Boolean)
  if (parts[0] !== 'share' || !parts[1]) {
    return null
  }

  const shareId = parts[1]
  const apiUrl = `https://chatgpt.com/backend-anon/share/${encodeURIComponent(shareId)}`

  try {
    const response = await options.fetchImpl(apiUrl, {
      headers: {
        accept: 'application/json',
        referer: url.toString(),
        'user-agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(15_000),
    })

    if (!response.ok) {
      console.warn('[chatdump] ChatGPT share API returned non-OK status', {
        status: response.status,
        url: url.toString(),
      })
      return null
    }

    const contentType = response.headers.get('content-type') ?? ''
    if (!contentType.toLowerCase().includes('json')) {
      return null
    }

    const payload = (await response.json()) as unknown
    const conversation = selectBestConversationFromPayloads(
      [payload],
      url.toString(),
      getDefaultConversationTitle(url.toString()),
    )

    if (!conversation) {
      console.warn('[chatdump] ChatGPT share API returned no conversation', {
        url: url.toString(),
      })
      return null
    }

    console.info('[chatdump] ChatGPT conversation loaded from direct API', {
      messageCount: conversation.messages.length,
      url: url.toString(),
    })

    return { conversation, warnings: [] }
  } catch (cause) {
    console.warn('[chatdump] ChatGPT share API request failed', {
      error: cause instanceof Error ? cause.message : String(cause),
      url: url.toString(),
    })
    return null
  }
}

async function loadGeminiShareConversation(
  url: URL,
  options: { fetchImpl: FetchImpl },
): Promise<{ conversation: NormalizedConversation; warnings: string[] } | null> {
  const apiUrl = createGeminiConversationApiUrl(url)

  try {
    const response = await options.fetchImpl(apiUrl, {
      body: createGeminiConversationApiBody(url),
      headers: {
        accept: '*/*',
        'content-type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'user-agent': 'chatdump/0.1',
        'x-same-domain': '1',
      },
      method: 'POST',
      redirect: 'follow',
      signal: AbortSignal.timeout(15_000),
    })

    if (!response.ok) {
      console.warn('[chatdump] Gemini conversation API returned non-OK status', {
        status: response.status,
        url: url.toString(),
      })
      return null
    }

    const conversation = selectBestConversationFromPayloads(
      extractGeminiConversationPayloads(await response.text()),
      url.toString(),
      getDefaultConversationTitle(url.toString()),
    )

    if (!conversation) {
      console.warn('[chatdump] Gemini conversation API returned no conversation', {
        url: url.toString(),
      })
      return null
    }

    console.info('[chatdump] Gemini conversation loaded from direct API', {
      messageCount: conversation.messages.length,
      url: url.toString(),
    })

    return { conversation, warnings: [] }
  } catch (cause) {
    console.warn('[chatdump] Gemini conversation API request failed', {
      error: cause instanceof Error ? cause.message : String(cause),
      url: url.toString(),
    })
    return null
  }
}

async function loadMetaShareConversation(
  url: URL,
  options: {
    browserExtractor?: BrowserExtractor
    enableBrowserFallback?: boolean
    fetchImpl: FetchImpl
  },
): Promise<{ conversation: NormalizedConversation; warnings: string[] }> {
  try {
    const { finalUrl, html } = await fetchSharePage(url, options.fetchImpl)

    const payloads = extractMetaConversationPayloads(html)
    const conversation = normalizeMetaConversation(
      payloads,
      finalUrl,
      extractPageTitle(load(html), finalUrl),
    )

    if (conversation) {
      return { conversation, warnings: [] }
    }

    return await extractConversation(html, {
      browserExtractor: options.browserExtractor,
      browserUrl: url.toString(),
      enableBrowserFallback: options.enableBrowserFallback,
      sourceUrl: finalUrl,
    })
  } catch (cause) {
    if (
      !(cause instanceof ChatdumpError) ||
      cause.code !== 'FETCH_FAILED' ||
      options.enableBrowserFallback === false
    ) {
      throw cause
    }

    return resolveBrowserFallback(url.toString(), options.browserExtractor, cause)
  }
}

async function loadClaudeShareConversation(
  url: URL,
  options: {
    browserExtractor?: BrowserExtractor
    enableBrowserFallback?: boolean
    fetchImpl: FetchImpl
  },
): Promise<{ conversation: NormalizedConversation; warnings: string[] }> {
  const apiUrl = createClaudeSnapshotApiUrl(url)
  const shareId = apiUrl.pathname.split('/').pop()!

  const proxyRequest = new Request(
    `http://localhost/api/claude-snapshot?shareId=${shareId}`,
  )
  const response = await handleClaudeSnapshotProxyRequest(proxyRequest, options.fetchImpl)

  if (response.status === 503) {
    const error = new ChatdumpError(
      'FETCH_FAILED',
      'Claude share links are currently blocked by Cloudflare bot protection.',
    )

    if (options.enableBrowserFallback === false) {
      throw error
    }

    console.warn('[chatdump] Claude snapshot blocked by Cloudflare; trying browser fallback', {
      browserUrl: url.toString(),
    })

    return resolveBrowserFallback(url.toString(), options.browserExtractor, error)
  }

  if (!response.ok) {
    const error = new ChatdumpError(
      'FETCH_FAILED',
      `Claude snapshot proxy returned HTTP ${response.status}`,
    )

    if (options.enableBrowserFallback === false) {
      throw error
    }

    console.warn('[chatdump] Claude snapshot proxy non-OK; trying browser fallback', {
      browserUrl: url.toString(),
      status: response.status,
    })

    // The proxy already failed at the HTTP layer (e.g. 502 / network error).
    // Route the browser directly instead of through the same broken proxy.
    return resolveBrowserFallback(url.toString(), options.browserExtractor, error, null)
  }

  const responseText = await response.text()
  const conversation = selectBestConversationFromPayloads(
    extractClaudeConversationPayloads(responseText),
    url.toString(),
    getDefaultConversationTitle(url.toString()),
  )

  if (!conversation) {
    const error = new ChatdumpError(
      'EXTRACT_FAILED',
      'could not extract conversation data from Claude snapshot payload',
    )

    if (options.enableBrowserFallback === false) {
      throw error
    }

    console.warn('[chatdump] Claude snapshot extraction failed; trying browser fallback', {
      browserUrl: url.toString(),
      error: error.message,
    })

    return resolveBrowserFallback(url.toString(), options.browserExtractor, error)
  }

  return {
    conversation,
    warnings: [],
  }
}

async function loadGrokShareConversation(
  url: URL,
  options: {
    browserExtractor?: BrowserExtractor
    enableBrowserFallback?: boolean
    fetchImpl: FetchImpl
  },
): Promise<{ conversation: NormalizedConversation; warnings: string[] }> {
  const apiUrl = createGrokShareConversationApiUrl(url)
  let response: Response

  try {
    response = await options.fetchImpl(apiUrl.toString(), {
      headers: {
        accept: 'application/json,text/plain;q=0.9,*/*;q=0.8',
        'user-agent': 'chatdump/0.1',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(15_000),
    })
  } catch (cause) {
    const error = new ChatdumpError(
      'FETCH_FAILED',
      `failed to fetch Grok share payload: ${cause instanceof Error ? cause.message : 'network error'}`,
    )

    if (options.enableBrowserFallback === false) {
      throw error
    }

    console.warn('[chatdump] Grok payload fetch failed; trying browser fallback', {
      browserUrl: url.toString(),
      error: error.message,
    })

    return resolveBrowserFallback(url.toString(), options.browserExtractor, error)
  }

  if (!response.ok) {
    const error = new ChatdumpError(
      'FETCH_FAILED',
      `failed to fetch Grok share payload: HTTP ${response.status}`,
    )

    if (options.enableBrowserFallback === false) {
      throw error
    }

    console.warn('[chatdump] Grok payload fetch returned non-OK status; trying browser fallback', {
      browserUrl: url.toString(),
      error: error.message,
    })

    return resolveBrowserFallback(url.toString(), options.browserExtractor, error)
  }

  const responseText = await response.text()
  const conversation = selectBestConversationFromPayloads(
    extractGrokConversationPayloads(responseText),
    url.toString(),
    getDefaultConversationTitle(url.toString()),
  )

  if (!conversation) {
    const error = new ChatdumpError(
      'EXTRACT_FAILED',
      'could not extract conversation data from Grok share payload',
    )

    if (options.enableBrowserFallback === false) {
      throw error
    }

    console.warn('[chatdump] Grok payload extraction failed; trying browser fallback', {
      browserUrl: url.toString(),
      error: error.message,
    })

    return resolveBrowserFallback(url.toString(), options.browserExtractor, error)
  }

  return {
    conversation,
    warnings: [],
  }
}

async function extractConversation(
  html: string,
  options: {
    browserExtractor?: BrowserExtractor
    browserUrl: string
    enableBrowserFallback?: boolean
    sourceUrl: string
  },
): Promise<{ conversation: NormalizedConversation; warnings: string[] }> {
  try {
    return extractConversationFromHtml(html, options.sourceUrl)
  } catch (cause) {
    if (
      !(cause instanceof ChatdumpError) ||
      cause.code !== 'EXTRACT_FAILED' ||
      options.enableBrowserFallback === false
    ) {
      throw cause
    }

    console.warn('[chatdump] Static extraction failed; trying browser fallback', {
      browserUrl: options.browserUrl,
      error: cause.message,
      sourceUrl: options.sourceUrl,
    })

    return resolveBrowserFallback(options.browserUrl, options.browserExtractor, cause)
  }
}
