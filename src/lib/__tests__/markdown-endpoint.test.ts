import { describe, expect, test } from 'bun:test'
import { ChatdumpError } from '../errors'
import {
  handleMarkdownEndpointRequest,
  isMarkdownEndpointRequest,
  parseMarkdownEndpointPath,
} from '../markdown-endpoint'
import type { ConvertResult } from '../types'

const SAMPLE_RESULT: ConvertResult = {
  conversation: {
    messages: [
      {
        blocks: [{ kind: 'text', text: 'Hello!' }],
        role: 'user',
      },
    ],
    sourceUrl: 'https://chatgpt.com/share/68a1b2c3',
    title: 'Sample Chat',
  },
  markdown: '# Sample Chat\n\n## User\n\nHello!\n',
  warnings: [],
}

describe('parseMarkdownEndpointPath & isMarkdownEndpointRequest', () => {
  test('matches canonical and aliased /<tool>/<id>.md routes', () => {
    expect(parseMarkdownEndpointPath('/chatgpt/68a1b2c3.md')).toEqual({
      tool: 'chatgpt',
      rawId: '68a1b2c3',
      validId: true,
    })
    expect(parseMarkdownEndpointPath('/gpt/68a1b2c3.MD')).toEqual({
      tool: 'chatgpt',
      rawId: '68a1b2c3',
      validId: true,
    })
    expect(
      isMarkdownEndpointRequest(new Request('https://chatdump.khrees.com/claude/51c6593c-c94b.md')),
    ).toBe(true)
  })

  test('ignores normal reader routes and non-tool paths', () => {
    expect(parseMarkdownEndpointPath('/chatgpt/68a1b2c3')).toBeNull()
    expect(parseMarkdownEndpointPath('/unknown/68a1b2c3.md')).toBeNull()
    expect(parseMarkdownEndpointPath('/README.md')).toBeNull()
    expect(parseMarkdownEndpointPath('/chatgpt/a/b.md')).toBeNull()
    expect(
      isMarkdownEndpointRequest(new Request('https://chatdump.khrees.com/chatgpt/68a1b2c3')),
    ).toBe(false)
  })

  test('captures invalid share IDs on valid tool .md paths so handler returns plain 404', () => {
    expect(parseMarkdownEndpointPath('/chatgpt/bad!id.md')).toEqual({
      tool: 'chatgpt',
      rawId: 'bad!id',
      validId: false,
    })
    expect(parseMarkdownEndpointPath('/chatgpt/.md')).toEqual({
      tool: 'chatgpt',
      rawId: '',
      validId: false,
    })
  })
})

describe('handleMarkdownEndpointRequest', () => {
  test('returns raw Markdown as text/plain with hardening and edge cache headers', async () => {
    let calledUrl = ''
    const res = await handleMarkdownEndpointRequest(
      new Request('https://chatdump.khrees.com/gpt/68a1b2c3.md'),
      {
        convert: async (url) => {
          calledUrl = url
          return SAMPLE_RESULT
        },
      },
    )

    expect(calledUrl).toBe('https://chatgpt.com/share/68a1b2c3')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('text/plain; charset=utf-8')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox")
    expect(res.headers.get('x-robots-tag')).toBe('noindex')
    expect(res.headers.get('cache-control')).toContain('s-maxage=3600')
    await expect(res.text()).resolves.toBe(SAMPLE_RESULT.markdown)
  })

  test('supports HEAD requests with an empty body', async () => {
    const res = await handleMarkdownEndpointRequest(
      new Request('https://chatdump.khrees.com/chatgpt/68a1b2c3.md', { method: 'HEAD' }),
      { convert: async () => SAMPLE_RESULT },
    )

    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('text/plain; charset=utf-8')
    await expect(res.text()).resolves.toBe('')
  })

  test('rejects non-GET/HEAD methods with 405', async () => {
    const res = await handleMarkdownEndpointRequest(
      new Request('https://chatdump.khrees.com/chatgpt/68a1b2c3.md', { method: 'POST' }),
      { convert: async () => SAMPLE_RESULT },
    )

    expect(res.status).toBe(405)
    expect(res.headers.get('allow')).toBe('GET, HEAD')
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  test('returns 404 with no-store for malformed share IDs', async () => {
    const res = await handleMarkdownEndpointRequest(
      new Request('https://chatdump.khrees.com/chatgpt/not$valid.md'),
      { convert: async () => SAMPLE_RESULT },
    )

    expect(res.status).toBe(404)
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  test('maps upstream extraction/fetch errors to 502 without leaking internals', async () => {
    const res = await handleMarkdownEndpointRequest(
      new Request('https://chatdump.khrees.com/claude/51c6593c-c94b.md'),
      {
        convert: async () => {
          throw new ChatdumpError('FETCH_FAILED', 'Internal stack detail: socket hang up')
        },
      },
    )

    expect(res.status).toBe(502)
    expect(res.headers.get('cache-control')).toBe('no-store')
    const text = await res.text()
    expect(text).not.toContain('socket hang up')
    expect(text).toContain('Could not extract the shared conversation')
  })
})
