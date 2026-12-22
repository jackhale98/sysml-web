<script module lang="ts">
	import type { Component, Snippet } from 'svelte';

	/** A button of the toolbar; only its icon shows where there is little room. */
	export interface Tool {
		label: string;
		icon: Component<{ size?: number }>;
		/** What it does, on hover. */
		title: string;
		run: (event: MouseEvent & { currentTarget: HTMLButtonElement }) => void;
		disabled?: boolean;
		/** It opens a form (open now or not), a menu, or stays pressed. */
		expanded?: boolean;
		menu?: boolean;
		pressed?: boolean;
		/** The one that runs the diagram. */
		strong?: boolean;
		/** Known by its icon: the first to lose its label when there are many. */
		familiar?: boolean;
	}
</script>

<script lang="ts">
	let {
		tools,
		width = $bindable(),
		height = $bindable()
	}: {
		/** Its buttons, and what else stands between them. */
		tools: (Tool | Snippet)[];
		width: number;
		height: number;
	} = $props();
</script>

<div
	class="toolbar"
	class:many={tools.length > 8}
	role="toolbar"
	aria-label="Diagram tools"
	bind:clientWidth={width}
	bind:clientHeight={height}
>
	{#each tools as tool, i (typeof tool === 'function' ? i : tool.label)}
		{#if typeof tool === 'function'}
			{@render tool()}
		{:else}
			<button
				type="button"
				class:strong={tool.strong}
				class:familiar={tool.familiar}
				title={tool.title}
				disabled={tool.disabled}
				aria-expanded={tool.expanded}
				aria-haspopup={tool.menu ? 'menu' : undefined}
				aria-pressed={tool.pressed}
				onclick={tool.run}
			>
				<tool.icon size={14} /> <span>{tool.label}</span>
			</button>
		{/if}
	{/each}
</div>

<style>
	.toolbar {
		display: flex;
		/* Never wider than the canvas (it grows leftwards from the corner): wrap instead. */
		flex-wrap: wrap;
		justify-content: flex-end;
		max-width: calc(100cqw - 30px);
		gap: 2px;
		padding: 3px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		box-shadow: var(--shadow-sm);
	}
	.toolbar button {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 2rem;
		padding: 0 var(--space-3);
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--text);
		font-weight: 520;
		cursor: pointer;
	}
	.toolbar .strong {
		/* The behaviour green, deep enough to read as text (WCAG AA). */
		color: color-mix(in oklab, var(--kind-behavior) 78%, var(--text));
		font-weight: 650;
	}
	.toolbar button:hover:not(:disabled) {
		background: var(--surface-hover);
	}
	@container (max-width: 34rem) {
		.toolbar button span {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
			white-space: nowrap;
		}
		.toolbar button {
			padding: 0 var(--space-2);
		}
	}
	@container (max-width: 58rem) {
		.many .familiar span {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
			white-space: nowrap;
		}
		.many .familiar {
			padding: 0 var(--space-2);
		}
	}
	.toolbar button:disabled {
		color: var(--text-3);
		cursor: default;
	}
	.toolbar button[aria-pressed='true'] {
		background: var(--accent-weak);
		color: var(--accent);
	}
</style>
