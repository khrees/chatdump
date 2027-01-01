import { describe, expect, test } from 'bun:test'
import {
  parseTranscript,
  transcriptStats,
  transcriptToChatMessages,
} from '../transcript'

describe('transcript tool activity handling', () => {
  const sampleMarkdown = `# Private Repo Audit

Source: https://chatgpt.com/share/6b316095-ad28-83ea-9a52-aa51bf4467d2

## User

Scan the repo and review its tooling.

## Tool

_95 tool calls (outputs redacted)._

## Assistant (gpt-6-mini)

Here is what I found.

## Tooling & Architecture

The build uses Astro and Rust.
`

  test('parses ## Tool as a tool role without splitting assistant ## Tooling headings', () => {
    const parsed = parseTranscript(sampleMarkdown)

    expect(parsed.messages.map((m) => m.role)).toEqual(['user', 'tool', 'assistant'])
    expect(parsed.messages[1]).toMatchObject({
      heading: 'Tool',
      label: 'Tool',
      role: 'tool',
      content: '_95 tool calls (outputs redacted)._',
    })
    expect(parsed.messages[2]?.content).toContain('## Tooling & Architecture')
    expect(parsed.messages[2]?.content).toContain('The build uses Astro and Rust.')
  })

  test('excludes tool activity markers from transcriptStats and transcriptToChatMessages', () => {
    const parsed = parseTranscript(sampleMarkdown)
    const stats = transcriptStats(parsed)
    const chatMessages = transcriptToChatMessages(sampleMarkdown)

    expect(stats.messages).toBe(2)
    expect(chatMessages.map((m) => m.role)).toEqual(['user', 'assistant'])
    expect(chatMessages.every((m) => !m.content.includes('outputs redacted'))).toBe(true)
  })
})
