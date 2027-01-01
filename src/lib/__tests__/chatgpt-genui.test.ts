import { describe, expect, test } from 'bun:test'
import {
  parseChatGptGenUiBlocks,
  renderGenUiNodeToMarkdown,
} from '../chatgpt-genui'

describe('ChatGPT GenUI parser and Markdown renderer', () => {
  test('parses badges row into structured GenUI and clean Markdown', () => {
    const input = `Intro paragraph.

<row align="center" gap={2}>
  <badge color="success">Repository accessible</badge>
  <badge color="warning">Needs correctness work</badge>
</row>

Follow-up paragraph.`

    const blocks = parseChatGptGenUiBlocks(input)
    expect(blocks.map((b) => b.kind)).toEqual(['text', 'genui', 'text'])

    const genui = blocks[1]!
    expect(genui.kind).toBe('genui')
    if (genui.kind === 'genui') {
      expect(renderGenUiNodeToMarkdown(genui.node)).toBe(
        '`Repository accessible` · `Needs correctness work`',
      )
    }
  })

  test('parses architecture diagram with grid and icons without indented code blocks', () => {
    const input = `<box border radius="lg" padding={3} gap={3}>
  <box background="surface-secondary" radius="md" padding={3} align="center">
    **Astro frontend**

    <text color="secondary" size="xs">Product discovery · Comparisons · Calculators</text>
  </box>
  <box align="center">
    <icon name="arrow-down-up" color="secondary" size="lg"/>
  </box>
  <grid columns={2} gap={2}>
    <grid-item>
      <box background="surface" border radius="md" padding={3} align="center" gap={1}>
        **PostgreSQL**

        <text color="secondary" size="xs" textAlign="center">Products · Institutions</text>
      </box>
    </grid-item>
    <grid-item>
      <box background="surface" border radius="md" padding={3} align="center" gap={1}>
        **Data pipeline**

        <text color="secondary" size="xs" textAlign="center">Source monitoring · Alerts</text>
      </box>
    </grid-item>
  </grid>
</box>`

    const blocks = parseChatGptGenUiBlocks(input)
    expect(blocks).toHaveLength(1)
    expect(blocks[0]?.kind).toBe('genui')

    if (blocks[0]?.kind === 'genui') {
      const md = renderGenUiNodeToMarkdown(blocks[0].node)
      expect(md).not.toContain('<box')
      expect(md).not.toContain('<grid')
      expect(md).not.toContain('<text')
      expect(md).not.toContain('<icon')
      expect(md).toContain('**Astro frontend**')
      expect(md).toContain('_Product discovery · Comparisons · Calculators_')
      expect(md).toContain('⇅')
      expect(md).toContain('- **PostgreSQL** — _Products · Institutions_')
      expect(md).toContain('- **Data pipeline** — _Source monitoring · Alerts_')
    }
  })

  test('resolves AsyncImage tags against metadata.genui_components safe_urls', () => {
    const prefix = '<box gap={3}>\n  <row align=start gap={3}>\n    '
    const tag =
      '<AsyncImage query="fintech mobile app" aspectRatio="3:4" maxWidth="104px"/>'
    const suffix =
      '\n    <box flex="1" gap={1}>\n      **1. Tell Braqqet**\n\n      Amount and currency.\n    </box>\n  </row>\n</box>'
    const input = `${prefix}${tag}${suffix}`

    const blocks = parseChatGptGenUiBlocks(input, [
      {
        type: 'async_image',
        start_index: prefix.length,
        end_index: prefix.length + tag.length,
        safe_urls: [
          { url: 'https://www.behance.net/gallery/123/example' },
          { url: 'https://images.openai.com/static-rsc-4/abc?purpose=fullsize' },
          { url: 'https://images.openai.com/static-rsc-4/def?purpose=inline' },
        ],
      },
    ])

    expect(blocks).toHaveLength(1)
    expect(blocks[0]?.kind).toBe('genui')
    if (blocks[0]?.kind === 'genui') {
      const md = renderGenUiNodeToMarkdown(blocks[0].node)
      expect(md).toContain(
        '![fintech mobile app](https://images.openai.com/static-rsc-4/def?purpose=inline)',
      )
      expect(md).toContain('**1. Tell Braqqet**')
      expect(md).toContain('Amount and currency.')
      expect(md).not.toContain('<AsyncImage')
    }
  })

  test('does not parse GenUI-like tags inside fenced code blocks', () => {
    const input = [
      'Example markup:',
      '',
      '```tsx',
      '<box border>',
      '  <text>Inside code fence</text>',
      '</box>',
      '```',
    ].join('\n')

    const blocks = parseChatGptGenUiBlocks(input)
    expect(blocks).toHaveLength(1)
    expect(blocks[0]?.kind).toBe('text')
    if (blocks[0]?.kind === 'text') {
      expect(blocks[0].text).toContain('<box border>')
    }
  })
})
