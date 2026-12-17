import handler, { createServerEntry } from '@tanstack/react-start/server-entry'
import {
  extractConvertInputFromPayload,
  handleServerFunctionRequest,
  type ServerFunction,
} from './lib/server-fn-protocol'
import {
  handleChatProxyRequest,
  isChatProxyRequest,
} from './lib/chat-proxy'
import {
  handleChatGptImageProxyRequest,
  isChatGptImageProxyRequest,
} from './lib/chatgpt-images'
import {
  handleImageBytesProxyRequest,
  isImageBytesProxyRequest,
} from './lib/image-proxy'
import {
  handleClaudeSnapshotProxyRequest,
  isClaudeSnapshotProxyRequest,
} from './lib/claude-proxy'

// Imported so the TanStack Start compiler discovers and registers the
// `convertShare` server function in the server bundle.
import { convertShare } from './lib/conversion'
import { convertShareHandler } from './lib/conversion.server'
import {
  handlePrivateProviderHealthRequest,
  isPrivateProviderHealthRequest,
} from './lib/provider-health'
import {
  handleSummarizeRequest,
  isSummarizeRequest,
} from './lib/summarize'
import {
  handleMarkdownEndpointRequest,
  isMarkdownEndpointRequest,
} from './lib/markdown-endpoint'
import {
  createRateLimiter,
  forbiddenResponse,
  getClientIp,
  isSameOriginRequest,
  rateLimitedResponse,
} from './lib/security'

void convertShare

// Per-endpoint flood guards (per server instance — see security.ts).
const chatProxyLimiter = createRateLimiter({ max: 30, windowMs: 60_000 })
const snapshotLimiter = createRateLimiter({ max: 30, windowMs: 60_000 })
const serverFnLimiter = createRateLimiter({ max: 120, windowMs: 60_000 })
const healthLimiter = createRateLimiter({ max: 60, windowMs: 60_000 })
const summarizeLimiter = createRateLimiter({ max: 30, windowMs: 60_000 })
const imageProxyLimiter = createRateLimiter({ max: 60, windowMs: 60_000 })
const markdownLimiter = createRateLimiter({ max: 60, windowMs: 60_000 })

function guardEndpoint(
  request: Request,
  limiter: ReturnType<typeof createRateLimiter>,
  options: { checkOrigin: boolean; name: string },
): Response | null {
  const ip = getClientIp(request)

  if (options.checkOrigin && !isSameOriginRequest(request)) {
    console.warn('[chatdump] Rejected cross-origin API request', {
      name: options.name,
    })
    return forbiddenResponse()
  }

  const limit = limiter.check(`${options.name}:${ip}`)
  if (!limit.allowed) {
    console.warn('[chatdump] Rate-limited API request', {
      name: options.name,
      retryAfterMs: limit.retryAfterMs,
    })
    return rateLimitedResponse(limit.retryAfterMs)
  }

  return null
}

const SERVER_FUNCTIONS: Record<string, ServerFunction> = {
  convertShare: {
    method: 'POST',
    handler: async ({ data, context, method }) => {
      const input = extractConvertInputFromPayload(data)
      if (!input?.url) {
        throw new Error('A share URL is required.')
      }
      return convertShareHandler({
        data: input,
        context,
        method,
      })
    },
  },
}

export default createServerEntry({
  async fetch(request) {
    if (isChatProxyRequest(request)) {
      const blocked = guardEndpoint(request, chatProxyLimiter, {
        checkOrigin: true,
        name: 'chat-proxy',
      })
      if (blocked) return blocked
      return handleChatProxyRequest(request)
    }

    if (isChatGptImageProxyRequest(request)) {
      const blocked = guardEndpoint(request, imageProxyLimiter, {
        checkOrigin: true,
        name: 'chatgpt-image',
      })
      if (blocked) return blocked
      return handleChatGptImageProxyRequest(request)
    }

    if (isImageBytesProxyRequest(request)) {
      const blocked = guardEndpoint(request, imageProxyLimiter, {
        checkOrigin: true,
        name: 'image-bytes',
      })
      if (blocked) return blocked
      return handleImageBytesProxyRequest(request)
    }

    if (isClaudeSnapshotProxyRequest(request)) {
      const blocked = guardEndpoint(request, snapshotLimiter, {
        checkOrigin: true,
        name: 'claude-snapshot',
      })
      if (blocked) return blocked
      return handleClaudeSnapshotProxyRequest(request)
    }

    if (isPrivateProviderHealthRequest(request)) {
      const blocked = guardEndpoint(request, healthLimiter, {
        checkOrigin: false,
        name: 'provider-health',
      })
      if (blocked) return blocked
      return handlePrivateProviderHealthRequest(request)
    }

    if (isSummarizeRequest(request)) {
      const blocked = guardEndpoint(request, summarizeLimiter, {
        checkOrigin: true,
        name: 'summarize',
      })
      if (blocked) return blocked
      return handleSummarizeRequest(request)
    }

    if (isMarkdownEndpointRequest(request)) {
      const blocked = guardEndpoint(request, markdownLimiter, {
        checkOrigin: false,
        name: 'markdown-doc',
      })
      if (blocked) return blocked
      return handleMarkdownEndpointRequest(request)
    }

    const url = new URL(request.url)

    if (url.pathname.startsWith('/_serverFn/')) {
      const blocked = guardEndpoint(request, serverFnLimiter, {
        checkOrigin: true,
        name: 'server-fn',
      })
      if (blocked) return blocked

      const serverFnId = url.pathname.replace(/^\/_serverFn\//, '')
      return handleServerFunctionRequest(
        request,
        serverFnId,
        SERVER_FUNCTIONS,
        (req) => handler.fetch(req),
      )
    }

    return handler.fetch(request)
  },
})
