import type { ConversionResult } from './conversion'

export async function convertShareHandler(opts: {
  data: { url: string; fresh?: boolean }
  context: unknown
  method: string
}): Promise<ConversionResult> {
  const { convertShareUrlToMarkdown } = await import('./extract')
  const { ChatdumpError } = await import('./errors')
  const { url, fresh } = opts.data

  try {
    const result = await convertShareUrlToMarkdown(url, {
      disableCache: Boolean(fresh),
      exportedAt: new Date(),
    })
    return {
      markdown: result.markdown,
      warnings: result.warnings,
      conversation: result.conversation,
    }
  } catch (cause) {
    console.error('[chatdump] Conversion failed', {
      cause: cause instanceof Error ? cause.message : String(cause),
      url,
    })
    if (cause instanceof ChatdumpError) {
      switch (cause.code) {
        case 'INVALID_URL':
          throw new Error("That doesn't look like a valid URL.")
        case 'UNSUPPORTED_URL':
          throw new Error(
            "That link isn't supported. Try a ChatGPT, Claude, Gemini, Grok, or Meta AI share link.",
          )
        case 'FETCH_FAILED':
          throw new Error("Couldn't reach that page. It may no longer be public.")
        case 'EXTRACT_FAILED':
          throw new Error(
            "Couldn't extract the conversation. The link may have expired or changed.",
          )
      }
    }
    throw new Error('Something went wrong. Please try again.')
  }
}
