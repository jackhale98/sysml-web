<script lang="ts">
	import TesseraLoader from '#lib/ui/TesseraLoader.svelte';
	import Logo from '#lib/ui/Logo.svelte';

	/**
	 * What a project page shows before the workbench's scripts have run: its
	 * name and description, so a phone has something to read at once. It is
	 * rendered to HTML at build time for the bundled demo. It is set as the
	 * overview sets it, so the text stays as it was when the overview comes.
	 */
	let { name, description }: { name: string; description?: string } = $props();

	const text = $derived(
		description ??
			'A SysML v2 model. The text is the model: every diagram and table here is drawn from it.'
	);
</script>

<div class="splash" aria-busy="true">
	<header>
		<Logo size={22} />
		<span class="name">{name}</span>
	</header>
	<main>
		<section aria-labelledby="splash-title">
			<h1 id="splash-title">{name}</h1>
			<p class="description">{text}</p>
			<div class="loading">
				<TesseraLoader size={72} label="" />
				<p class="status" role="status">Opening the workbench…</p>
			</div>
		</section>
	</main>
</div>

<style>
	.splash {
		display: grid;
		grid-template-rows: auto 1fr;
		height: 100dvh;
		overflow: hidden;
		background: var(--bg);
	}
	header {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		height: 3rem;
		padding: 0 var(--space-4);
		border-bottom: 1px solid var(--border);
		background: var(--surface);
	}
	.name {
		font-weight: 650;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	main {
		padding: var(--space-4);
		overflow: hidden;
	}
	section {
		display: grid;
		gap: var(--space-3);
		max-width: 72rem;
		margin: 0 auto;
	}
	h1 {
		font-size: var(--text-2xl);
		font-weight: 650;
		letter-spacing: -0.02em;
		line-height: 1.2;
		overflow-wrap: anywhere;
	}
	.description {
		width: 100%;
		max-width: 70ch;
		color: var(--text-2);
		line-height: 1.6;
		text-wrap: pretty;
	}
	.loading {
		display: grid;
		justify-items: start;
		gap: var(--space-2);
		margin-top: var(--space-5);
		color: var(--text);
	}
	.status {
		color: var(--text-3);
		font-size: var(--text-sm);
	}
</style>
