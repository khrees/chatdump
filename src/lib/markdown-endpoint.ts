import { ChatdumpError } from './errors'
import { convertShareUrlToMarkdown } from './extract'
import {
  buildShareUrl,
  isValidShareId,
  parseToolAlias,
  type PlatformId,
} from './platform'
import type { ConvertOptions, ConvertResult } from './types'

const BASE_SECURITY_HEADERS: Record<string, string> = {
  // Use `text/plain` rather than `text/markdown` so strict AI URL fetchers
  // (such as Gemini URL Context Grounding) and browser tabs always accept
  // and render the raw Markdown inline without MIME rejections or downloads.
  'content-type': 'text/plain; charset=utf-8',
  'content-security-policy': "default-src 'none'; sandbox",
  'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex',
}

function safeDecodeSegment(segment: string): string | null {
  try {
    return decodeURIComponent(segment)
  } catch {
    return null
  }
}

export interface MarkdownEndpointMatch {
  tool: PlatformId
  rawId: string
  validId: boolean
}

export function parseMarkdownEndpointPath(pathname: string): MarkdownEndpointMatch | null {
  const segments = pathname.split('/').filter(Boolean)
  if (segments.length !== 2) return null

  const toolSegment = safeDecodeSegment(segments[0]!)
  const fileSegment = safeDecodeSegment(segments[1]!)
  if (!toolSegment || !fileSegment || !/\.md$/i.test(fileSegment)) {
    return null
  }

  const tool = parseToolAlias(toolSegment)
  if (!tool) return null

  const rawId = fileSegment.slice(0, -3)
  return {
    tool,
    rawId,
    validId: isValidShareId(rawId),
  }
}

export function isMarkdownEndpointRequest(request: Request): boolean {
  try {
    const url = new URL(request.url)
    return parseMarkdownEndpointPath(url.pathname) !== null
  } catch {
    return false
  }
}

function textResponse(
  body: string | null,
  status: number,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(body, {
    status,
    headers: {
      ...BASE_SECURITY_HEADERS,
      ...extraHeaders,
    },
  })
}

export type ConvertMarkdownFn = (
  rawUrl: string,
  options?: ConvertOptions,
) => Promise<ConvertResult>

export async function handleMarkdownEndpointRequest(
  request: Request,
  options: {
    convert?: ConvertMarkdownFn
  } = {},
): Promise<Response> {
  const method = request.method.toUpperCase()
  if (method !== 'GET' && method !== 'HEAD') {
    return textResponse(method === 'HEAD' ? null : 'Method not allowed.\n', 405, {
      allow: 'GET, HEAD',
      'cache-control': 'no-store',
    })
  }

  let match: MarkdownEndpointMatch | null = null
  try {
    match = parseMarkdownEndpointPath(new URL(request.url).pathname)
  } catch {
    match = null
  }

  if (!match || !match.validId) {
    return textResponse(method === 'HEAD' ? null : 'Conversation not found.\n', 404, {
      'cache-control': 'no-store',
    })
  }

  const shareUrl = buildShareUrl(match.tool, match.rawId)
  const convert = options.convert ?? convertShareUrlToMarkdown

  try {
    const result = await convert(shareUrl, {
      exportedAt: new Date(),
    })

    return textResponse(method === 'HEAD' ? null : result.markdown, 200, {
      'cache-control': 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400',
    })
  } catch (cause) {
    console.error('[chatdump] Markdown endpoint failed', {
      cause: cause instanceof Error ? cause.message : String(cause),
      shareUrl,
    })

    if (cause instanceof ChatdumpError) {
      switch (cause.code) {
        case 'INVALID_URL':
        case 'UNSUPPORTED_URL':
          return textResponse(method === 'HEAD' ? null : 'Conversation not found.\n', 404, {
            'cache-control': 'no-store',
          })
        case 'FETCH_FAILED':
        case 'EXTRACT_FAILED':
          return textResponse(
            method === 'HEAD'
              ? null
              : 'Could not extract the shared conversation. The link may have expired or is no longer public.\n',
            502,
            { 'cache-control': 'no-store' },
          )
      }
    }

    return textResponse(
      method === 'HEAD' ? null : 'Could not load conversation.\n',
      500,
      { 'cache-control': 'no-store' },
    )
  }
}
