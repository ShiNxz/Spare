const Loading = () => (
	<div role="status" aria-label="טוען" className="flex animate-pulse flex-col gap-4">
		<div className="h-9 w-40 rounded-2xl bg-track" />
		<div className="h-44 rounded-card bg-white" />
		<div className="grid gap-4 lg:grid-cols-2">
			<div className="h-64 rounded-card bg-white" />
			<div className="h-64 rounded-card bg-white" />
		</div>
	</div>
)
export default Loading
