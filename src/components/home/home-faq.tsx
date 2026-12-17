import { useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Kbd } from '@/components/app/menu'

interface FaqItem {
  id: string
  question: string
  answer: ReactNode
}

function InlineCode({ children }: { children: ReactNode }) {
  return (
    <code className="rounded border border-line bg-paper-inset px-1.5 py-0.5 font-mono text-[0.75rem] text-ink">
      {children}
    </code>
  )
}

const FAQ_ITEMS: FaqItem[] = [
  {
    id: 'ai-links',
    question: 'Can I paste a chatdump link into Gemini, Claude, or ChatGPT?',
    answer: (
      <>
        <p>
          Pasting a regular ChatGPT or Claude share link directly into another AI chat usually fails
          because those sites block automated readers. Copying the normal chatdump address from your
          browser bar runs into a similar issue, since the conversation loads inside the page after
          it opens.
        </p>
        <p>
          Instead, open the <strong>Copy</strong> menu at the top right and click{' '}
          <strong>Copy Markdown URL</strong> (or press <Kbd>M</Kbd>). That copies a direct{' '}
          <InlineCode>.md</InlineCode> link made for pasting into Gemini, Claude, ChatGPT, or other
          AI tools so they can read the full conversation right away.
        </p>
      </>
    ),
  },
  {
    id: 'images',
    question: 'How are images handled when moving a chat to another AI?',
    answer: (
      <>
        <p>
          When you paste a <InlineCode>.md</InlineCode> link into Gemini, Claude, or ChatGPT, that
          AI reads all the text in the conversation and sees where an image was shared, without
          viewing the picture itself.
        </p>
        <p>
          If the next AI needs to see what is inside an image, open the <strong>Copy</strong> menu
          and choose <strong>Copy image pixels</strong> (then paste with <Kbd>⌘V</Kbd> or{' '}
          <Kbd>Ctrl+V</Kbd> into your new chat), or choose{' '}
          <strong>Copy Markdown + image description</strong> to include a written description of the
          picture alongside the text.
        </p>
      </>
    ),
  },
  {
    id: 'supported-links',
    question: 'What links work, and why do some fail to load?',
    answer: (
      <>
        <p>
          Only public share links from ChatGPT, Claude, Gemini, Grok, and Meta AI work. Copying the
          regular web address of a private chat will fail because only your logged-in account can
          view it. Click <strong>Share</strong> inside the original AI app first and paste that
          public link here.
        </p>
        <p>
          If a public Claude link fails on the first try, click <strong>Retry</strong>. Claude
          occasionally blocks automated requests on the first attempt.
        </p>
      </>
    ),
  },
  {
    id: 'shortcuts',
    question: 'Are there faster ways to open a share link?',
    answer: (
      <>
        <p>
          Anywhere on chatdump, press <Kbd>⌘V</Kbd> (or <Kbd>Ctrl+V</Kbd>) to open the share link on
          your clipboard right away without clicking the text box first.
        </p>
        <p>
          You can also type <InlineCode>chatdump.khrees.com/</InlineCode> directly in front of any
          public share link in your browser&apos;s address bar to jump straight into the
          conversation.
        </p>
      </>
    ),
  },
  {
    id: 'privacy',
    question: 'Where are my recent chats and API keys saved?',
    answer: (
      <>
        <p>
          Your recent links in the Library and any API keys you add for summaries or follow-up chat
          stay in your browser on this device. Removing an item clears it right away.
        </p>
        <p>
          Shared conversations and <InlineCode>.md</InlineCode> links are also marked to stay out of
          Google and other search engines.
        </p>
      </>
    ),
  },
]

export function HomeFaq() {
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set(['ai-links']))

  function toggle(id: string) {
    setOpenIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <section aria-labelledby="home-faq-heading" className="mx-auto w-full max-w-2xl">
      <div className="mb-3 flex items-center justify-between px-0.5">
        <h2
          id="home-faq-heading"
          className="font-mono text-[0.68rem] font-semibold uppercase tracking-[0.14em] text-ink-soft"
        >
          Tips
        </h2>
      </div>

      <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-paper-elevated shadow-2xs">
        {FAQ_ITEMS.map((item) => {
          const isOpen = openIds.has(item.id)
          const panelId = `faq-panel-${item.id}`
          const buttonId = `faq-trigger-${item.id}`

          return (
            <div key={item.id} className="transition-colors hover:bg-paper-raised/60">
              <h3>
                <button
                  id={buttonId}
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => toggle(item.id)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left text-[0.88rem] font-semibold text-ink outline-none focus-visible:bg-paper-raised focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50"
                >
                  <span>{item.question}</span>
                  <ChevronDown
                    aria-hidden="true"
                    className={cn(
                      'h-4 w-4 shrink-0 text-ink-soft transition-transform duration-150 ease-snappy motion-reduce:transition-none',
                      isOpen && 'rotate-180 text-ink',
                    )}
                  />
                </button>
              </h3>

              <div
                id={panelId}
                role="region"
                aria-labelledby={buttonId}
                hidden={!isOpen}
                className="space-y-2.5 px-4 pb-4 text-[0.83rem] leading-relaxed text-ink-muted"
              >
                {item.answer}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
