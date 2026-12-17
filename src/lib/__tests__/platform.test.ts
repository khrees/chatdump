import { describe, expect, test } from 'bun:test'
import {
  buildMarkdownPath,
  buildShareUrl,
  checkShareLink,
  detectPlatform,
  findShareLinkInText,
  parseToolAlias,
  toReaderParams,
} from '../platform'

describe('platform tool/id shortcuts', () => {
  test('parses canonical tool names and aliases', () => {
    expect(parseToolAlias('chatgpt')).toBe('chatgpt')
    expect(parseToolAlias('gpt')).toBe('chatgpt')
    expect(parseToolAlias('openai')).toBe('chatgpt')
    expect(parseToolAlias('claude')).toBe('claude')
    expect(parseToolAlias('gemini')).toBe('gemini')
    expect(parseToolAlias('grok')).toBe('grok')
    expect(parseToolAlias('meta')).toBe('meta')
    expect(parseToolAlias('metaai')).toBe('meta')
    expect(parseToolAlias('unknown')).toBeNull()
  })

  test('expands (tool, id) pairs to upstream share URLs', () => {
    expect(buildShareUrl('meta', 'ZFb2Mi2dZI')).toBe('https://meta.ai/share/c/ZFb2Mi2dZI')
    expect(buildShareUrl('chatgpt', '68a1b2c3')).toBe('https://chatgpt.com/share/68a1b2c3')
    expect(buildShareUrl('claude', '51c6593c-c94b')).toBe('https://claude.ai/share/51c6593c-c94b')
    expect(buildShareUrl('gemini', 'ee5bab956b9f')).toBe('https://gemini.google.com/share/ee5bab956b9f')
    expect(buildShareUrl('gemini', '17070aff659ef86fc0d98d945553ed2e')).toBe(
      'https://gemini.google.com/share/17070aff659ef86fc0d98d945553ed2e',
    )
    expect(buildShareUrl('gemini', 'P31DmQU0QsFI')).toBe('https://share.gemini.google/P31DmQU0QsFI')
    expect(buildShareUrl('gemini', 'DEOA1LVj7Aqo')).toBe('https://share.gemini.google/DEOA1LVj7Aqo')
    expect(buildShareUrl('gemini', 'deoa1lvj7aqo')).toBe('https://share.gemini.google/deoa1lvj7aqo')
    expect(buildShareUrl('grok', 'c2hhcmQtNQ_123')).toBe('https://grok.com/share/c2hhcmQtNQ_123')
  })

  test('converts full share URLs into canonical { tool, id } reader params', () => {
    expect(toReaderParams('https://www.meta.ai/share/c/ZFb2Mi2dZI')).toMatchObject({
      tool: 'meta',
      id: 'ZFb2Mi2dZI',
      url: 'https://meta.ai/share/c/ZFb2Mi2dZI',
    })
    expect(toReaderParams('https://g.co/gemini/share/ee5bab956b9f?utm=1')).toMatchObject({
      tool: 'gemini',
      id: 'ee5bab956b9f',
      url: 'https://gemini.google.com/share/ee5bab956b9f',
    })
    expect(toReaderParams('https://share.gemini.google/P31DmQU0QsFI')).toMatchObject({
      tool: 'gemini',
      id: 'P31DmQU0QsFI',
      url: 'https://share.gemini.google/P31DmQU0QsFI',
    })
  })

  test('accepts {tool}/{id} shorthands and chatdump permalinks', () => {
    expect(toReaderParams('meta/ZFb2Mi2dZI')).toMatchObject({
      tool: 'meta',
      id: 'ZFb2Mi2dZI',
      url: 'https://meta.ai/share/c/ZFb2Mi2dZI',
    })
    expect(toReaderParams('/gpt/12345678-1234-1234-1234-1234567890ab')).toMatchObject({
      tool: 'chatgpt',
      id: '12345678-1234-1234-1234-1234567890ab',
      url: 'https://chatgpt.com/share/12345678-1234-1234-1234-1234567890ab',
    })
    expect(toReaderParams('https://chatdump.khrees.com/meta/ZFb2Mi2dZI')).toMatchObject({
      tool: 'meta',
      id: 'ZFb2Mi2dZI',
      url: 'https://meta.ai/share/c/ZFb2Mi2dZI',
    })
    expect(toReaderParams('https://chatdump.khrees.com/chatgpt/68a1b2c3.md')).toMatchObject({
      tool: 'chatgpt',
      id: '68a1b2c3',
      url: 'https://chatgpt.com/share/68a1b2c3',
    })
    expect(toReaderParams('claude/51c6593c-c94b.md')).toMatchObject({
      tool: 'claude',
      id: '51c6593c-c94b',
      url: 'https://claude.ai/share/51c6593c-c94b',
    })
    expect(buildMarkdownPath('chatgpt', '68a1b2c3')).toBe('/chatgpt/68a1b2c3.md')
    expect(detectPlatform('https://chatdump.khrees.com/chatgpt/68a1b2c3.md')?.id).toBe('chatgpt')
  })

  test('rejects non-share URLs on supported domains', () => {
    expect(checkShareLink('https://chatgpt.com/pricing')).toEqual({
      ok: false,
      reason: 'unsupported',
    })
    expect(findShareLinkInText('Check out https://claude.ai/share/abc-123-def!')).toMatchObject({
      tool: 'claude',
      id: 'abc-123-def',
    })
  })
})
