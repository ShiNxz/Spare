const Loading = () => (
	<div role="status" aria-label="טוען" className="flex animate-pulse flex-col gap-4">
		<div className="h-9 w-48 rounded-2xl bg-track" />
		<div className="h-14 rounded-[20px] bg-track lg:max-w-xl" />
		<div className="grid gap-4 lg:grid-cols-2">
			<div className="h-[430px] rounded-card bg-white" />
			<div className="flex flex-col gap-4">
				<div className="h-40 rounded-card bg-white" />
				<div className="h-72 rounded-card bg-white" />
			</div>
		</div>
	</div>
)
export default Loading
