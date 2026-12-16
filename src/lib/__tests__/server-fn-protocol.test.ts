import { describe, expect, test } from 'bun:test'
import { fromCrossJSON, toJSONAsync } from 'seroval'
import {
  extractUrlFromPayload,
  handleServerFunctionRequest,
  type ServerFunction,
} from '../server-fn-protocol'

const REGISTRY: Record<string, ServerFunction> = {
  convertShare: {
    method: 'POST',
    handler: async ({ data }) => {
      const url = extractUrlFromPayload(data)
      if (!url) {
        throw new Error('A share URL is required.')
      }
      return {
        markdown: `# Converted\n\nSource: ${url}`,
        sourceUrl: url,
      }
    },
  },
}

describe('handleServerFunctionRequest (TanStack Start seroval wire protocol)', () => {
  test('decodes seroval toJSONAsync({ data: { url } }) request and returns fromCrossJSON-compatible response', async () => {
    const serializedBody = JSON.stringify(
      await toJSONAsync({
        data: { url: 'https://share.gemini.google/DEOA1LVj7Aqo' },
      }),
    )

    const response = await handleServerFunctionRequest(
      new Request('http://localhost:3000/_serverFn/convertShare', {
        body: serializedBody,
        headers: {
          'content-type': 'application/json',
          'x-tsr-serverFn': 'true',
        },
        method: 'POST',
      }),
      'convertShare',
      REGISTRY,
    )

    expect(response.status).toBe(200)
    expect(response.headers.get('x-tss-serialized')).toBe('true')

    const parsed = fromCrossJSON(await response.json(), { refs: new Map() }) as {
      error?: unknown
      result?: { markdown: string; sourceUrl: string }
    }
    expect(parsed.error).toBeUndefined()
    expect(parsed.result).toEqual({
      markdown: '# Converted\n\nSource: https://share.gemini.google/DEOA1LVj7Aqo',
      sourceUrl: 'https://share.gemini.google/DEOA1LVj7Aqo',
    })
  })

  test('also accepts plain JSON { data: { url } } and { url } payloads', async () => {
    const response = await handleServerFunctionRequest(
      new Request('http://localhost:3000/_serverFn/convertShare', {
        body: JSON.stringify({ url: 'https://gemini.google.com/share/ee5bab956b9f' }),
        headers: { 'content-type': 'application/json' },
        method: 'POST',
      }),
      'convertShare',
      REGISTRY,
    )

    expect(response.status).toBe(200)
    const parsed = fromCrossJSON(await response.json(), { refs: new Map() }) as {
      result?: { sourceUrl: string }
    }
    expect(parsed.result?.sourceUrl).toBe(
      'https://gemini.google.com/share/ee5bab956b9f',
    )
  })

  test('serializes handler errors via toCrossJSONAsync({ error }) so client RPC receives real Error message', async () => {
    const serializedBody = JSON.stringify(
      await toJSONAsync({
        data: { url: '   ' },
      }),
    )

    const response = await handleServerFunctionRequest(
      new Request('http://localhost:3000/_serverFn/convertShare', {
        body: serializedBody,
        headers: { 'content-type': 'application/json' },
        method: 'POST',
      }),
      'convertShare',
      REGISTRY,
    )

    expect(response.status).toBe(500)
    expect(response.headers.get('x-tss-serialized')).toBe('true')

    const parsed = fromCrossJSON(await response.json(), { refs: new Map() }) as {
      error?: Error
    }
    expect(parsed.error).toBeInstanceOf(Error)
    expect(parsed.error?.message).toBe('A share URL is required.')
  })
})
