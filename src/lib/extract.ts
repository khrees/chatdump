export { fetchSharePage } from './extract/loaders'
export { extractConversationFromHtml } from './extract/payloads'

import { resolveChatGptConversationImages } from './chatgpt-images'
import { loadShareConversation } from './extract/loaders'
import { renderConversationToMarkdown } from './render'
import type { ConvertOptions, ConvertResult, FetchImpl } from './types'
import { normalizeShareUrl } from './url'
import { getOrCreateCachedShareConversation } from './share-cache'

function unwrapGoogleConsentUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.hostname.toLowerCase().endsWith('consent.google.com')) {
      const continueUrl = parsed.searchParams.get('continue')
      if (continueUrl) return continueUrl
    }
  } catch {
    // ignore invalid URL
  }
  return rawUrl
}

/**
 * Resolve `share.gemini.google/<token>` using `redirect: 'manual'` so we read
 * the `Location` header directly without following into `gemini.google.com`'s
 * >16 KB HTML response headers (which trigger Node undici's `UND_ERR_HEADERS_OVERFLOW`).
 */
export async function resolveGeminiShortLink(
  rawUrl: string,
  fetchImpl: FetchImpl = fetch,
): Promise<string> {
  let current = rawUrl
  for (let hop = 0; hop < 4; hop++) {
    let parsed: URL
    try {
      parsed = new URL(current)
    } catch {
      return current
    }

    const host = parsed.hostname.toLowerCase()
    if (host !== 'share.gemini.google') {
      return unwrapGoogleConsentUrl(current)
    }

    let response = await fetchImpl(current, {
      method: 'HEAD',
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    })

    if (response.status === 405) {
      response = await fetchImpl(current, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(10_000),
      })
    }

    const location = response.headers.get('location')
    if (location) {
      current = unwrapGoogleConsentUrl(new URL(location, current).toString())
      continue
    }

    if (response.url && response.url !== current) {
      return unwrapGoogleConsentUrl(response.url)
    }

    return current
  }

  return unwrapGoogleConsentUrl(current)
}

export async function convertShareUrlToMarkdown(
  rawUrl: string,
  options: ConvertOptions = {},
): Promise<ConvertResult> {
  const fetchImpl = options.fetchImpl ?? fetch
  let urlToNormalize = rawUrl
  let isUnresolvedShortLink = false

  try {
    const parsedUrl = new URL(rawUrl)
    if (parsedUrl.hostname.toLowerCase() === 'share.gemini.google') {
      try {
        urlToNormalize = await resolveGeminiShortLink(rawUrl, fetchImpl)
      } catch (err) {
        console.warn('[chatdump] Failed to resolve share.gemini.google redirect', err)
      }
      isUnresolvedShortLink =
        new URL(urlToNormalize).hostname.toLowerCase() === 'share.gemini.google'
    }
  } catch {
    // Ignore URL parse error; normalizeShareUrl will throw the appropriate error
  }

  const { provider, url } = normalizeShareUrl(urlToNormalize)
  const browserFallbackUrl = isUnresolvedShortLink ? rawUrl : url.toString()

  const loader = async () => {
    const { conversation, warnings } = await loadShareConversation(url, {
      browserExtractor: options.browserExtractor,
      browserUrl: browserFallbackUrl,
      enableBrowserFallback: options.enableBrowserFallback,
      fetchImpl,
      provider,
    })

    return {
      conversation,
      warnings,
    }
  }
  const cached = options.disableCache
    ? await loader()
    : await getOrCreateCachedShareConversation(url.toString(), loader)

  const conversation = cached.conversation

  if (provider === 'chatgpt') {
    await resolveChatGptConversationImages(conversation, fetchImpl)
  }

  if (options.title?.trim()) {
    conversation.title = options.title.trim()
  }

  const markdown = renderConversationToMarkdown(conversation, {
    exportedAt: options.exportedAt,
    includeMetadata: options.includeMetadata,
    includeSystemMessages: options.includeSystemMessages,
  })

  return {
    conversation,
    markdown,
    warnings: cached.warnings,
  }
}
