/** The body as text, or null past `limit` bytes: read in chunks, so a huge body is refused without being held. */
export const readCapped = async (request: Request, limit: number): Promise<string | null> => {
	const declared = Number(request.headers.get('content-length') ?? '0')
	if (declared > limit) return null
	if (!request.body) return ''
	const reader = request.body.getReader()
	const chunks: Uint8Array[] = []
	let size = 0
	for (;;) {
		const { done, value } = await reader.read()
		if (done) break
		size += value.byteLength
		if (size > limit) {
			await reader.cancel().catch(() => undefined)
			return null
		}
		chunks.push(value)
	}
	return new TextDecoder().decode(Buffer.concat(chunks))
}
