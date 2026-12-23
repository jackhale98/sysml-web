<script lang="ts">
	import { startedReading } from '#lib/markdown/DocumentView.svelte';
	import { BookOpenText, Compass, Network } from '@lucide/svelte';
	import type { ModelElement } from '#lib/project/elements.ts';
	import type { Workspace } from '#lib/project/workspace.svelte.ts';
	import type { WorkbenchUi } from '../ui.svelte.ts';

	let {
		workspace,
		ui,
		description,
		tourPath,
		architecture,
		onread
	}: {
		workspace: Workspace;
		ui: WorkbenchUi;
		/** The project's description, or a stand-in for it; undefined while it is read. */
		description?: string | null;
		tourPath: string | null;
		architecture: ModelElement | null;
		/** Open the whole model as a document. */
		onread: () => void;
	} = $props();

	function openArchitecture() {
		if (!architecture) return;
		ui.open({
			kind: 'diagram',
			view: 'general',
			scope: architecture.name,
			title: architecture.label
		});
	}
</script>

<section class="hero" aria-labelledby="project-title">
	<h2 id="project-title" class="title">
		{workspace.info?.name ?? 'Project'}{#if workspace.info?.version}<span class="version">
				v{workspace.info.version}
			</span>{/if}
	</h2>
	{#if description === undefined}
		<p class="description"><span class="skeleton"></span></p>
	{:else if description}
		<p class="description">{description}</p>
	{/if}
	<div class="actions">
		{#if tourPath}
			<button
				type="button"
				class="button primary"
				onclick={() => ui.open({ kind: 'file', path: tourPath })}
			>
				<Compass size={16} aria-hidden="true" />
				{startedReading(tourPath) ? 'Continue the tour' : 'Start the tour'}
			</button>
		{/if}
		<button type="button" class="button" disabled={!architecture} onclick={openArchitecture}>
			<Network size={16} aria-hidden="true" /> Architecture
		</button>
		<button type="button" class="button" onclick={onread}>
			<BookOpenText size={16} aria-hidden="true" /> Read as a document
		</button>
	</div>
</section>

<style>
	.hero {
		display: grid;
		justify-items: start;
		gap: var(--space-3);
		min-width: 0;
	}
	.title {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0 var(--space-3);
		font-size: var(--text-2xl);
		font-weight: 650;
		letter-spacing: -0.02em;
		line-height: 1.2;
		overflow-wrap: anywhere;
	}
	.version {
		color: var(--text-3);
		font-size: var(--text-md);
		font-weight: 450;
		letter-spacing: 0;
	}
	.description {
		width: 100%;
		max-width: 70ch;
		color: var(--text-2);
		line-height: 1.6;
		text-wrap: pretty;
	}
	.skeleton {
		display: block;
		width: min(24rem, 100%);
		height: 1em;
		border-radius: var(--radius-sm);
		background: var(--surface-2);
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}
	.button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-2);
		min-height: 2.5rem;
		padding: 0 var(--space-4);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
		font-weight: 600;
		white-space: nowrap;
		cursor: pointer;
	}
	.button:hover:not(:disabled) {
		background: var(--surface-hover);
	}
	.button:disabled {
		opacity: 0.6;
		cursor: default;
	}
	.primary {
		border-color: transparent;
		background: var(--accent);
		color: var(--accent-text);
	}
	.primary:hover:not(:disabled) {
		background: var(--accent-hover);
	}
	@container (max-width: 34rem) {
		.button {
			min-height: 2.75rem;
		}
	}
</style>
