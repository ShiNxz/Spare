import { Fragment, type ReactNode } from 'react'

const AMOUNT = /([-−]?\d[\d,]*(?:\.\d+)?\s?₪|₪\s?[-−]?\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?\s?(?:שקלים|ש"ח|ש״ח))/

/** Bold, and money that blurs with the rest of the app's amounts. Everything else stays the text it is. */
const inline = (line: string): ReactNode =>
	line.split(/(\*\*[^*]+\*\*)/).map((part, i) => {
		const bold = part.startsWith('**') && part.endsWith('**') && part.length > 4
		const nodes = (bold ? part.slice(2, -2) : part).split(AMOUNT).map((piece, j) =>
			j % 2 ? (
				<span key={j} className="amount whitespace-nowrap">
					{piece}
				</span>
			) : (
				<Fragment key={j}>{piece}</Fragment>
			),
		)
		return bold ? <strong key={i}>{nodes}</strong> : <Fragment key={i}>{nodes}</Fragment>
	})

type Block = { kind: 'p' | 'ul' | 'ol'; lines: string[] }

/** Text written by the AI, as React nodes: paragraphs, lists, bold. Never as HTML, and links stay plain text. */
export const RichText = ({ text }: { text: string }) => {
	const blocks: Block[] = []
	let open = false
	for (const raw of text.split('\n')) {
		const line = raw.trim()
		if (!line) {
			open = false
			continue
		}
		const bullet = /^[-*•]\s+(.*)$/.exec(line)
		const number = /^\d{1,2}[.)]\s+(.*)$/.exec(line)
		const kind = bullet ? 'ul' : number ? 'ol' : 'p'
		const content = bullet?.[1] ?? number?.[1] ?? line.replace(/^#{1,4}\s+(.*)$/, '**$1**')
		const last = blocks.at(-1)
		// A list goes on over an empty line between its items; a paragraph does not.
		if (last?.kind === kind && (open || kind !== 'p')) last.lines.push(content)
		else blocks.push({ kind, lines: [content] })
		open = true
	}
	return (
		<div className="flex flex-col gap-2.5 break-words">
			{blocks.map((block, i) => {
				if (block.kind === 'p')
					return (
						<p key={i}>
							{block.lines.map((line, j) => (
								<Fragment key={j}>
									{j ? <br /> : null}
									{inline(line)}
								</Fragment>
							))}
						</p>
					)
				const List = block.kind
				return (
					<List
						key={i}
						className={`flex flex-col gap-1 ps-5 marker:text-act-mid ${block.kind === 'ul' ? 'list-disc' : 'list-decimal'}`}
					>
						{block.lines.map((line, j) => (
							<li key={j}>{inline(line)}</li>
						))}
					</List>
				)
			})}
		</div>
	)
}
