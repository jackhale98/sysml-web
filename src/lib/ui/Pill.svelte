<script lang="ts">
	/**
	 * A status with its tone. Only what needs attention (warn, danger) is a
	 * filled badge; the rest is text with a coloured dot, so exceptions stand out.
	 */
	import type { Snippet } from 'svelte';
	import type { Tone } from '#lib/project/status.ts';

	let { tone = 'muted', children }: { tone?: Tone; children: Snippet } = $props();
</script>

<span class="pill {tone}"><span class="dot" aria-hidden="true"></span>{@render children()}</span>

<style>
	.pill {
		display: inline-flex;
		align-items: center;
		gap: 0.4em;
		font-size: var(--text-xs);
		font-weight: 550;
		white-space: nowrap;
		color: var(--text);
	}
	.warn,
	.danger {
		padding: 0.1rem 0.55rem 0.1rem 0.45rem;
		border-radius: var(--radius-pill);
		background: var(--tone-weak);
		color: var(--tone);
	}
	.dot {
		width: 0.45rem;
		height: 0.45rem;
		border-radius: 50%;
		background: var(--tone);
	}
	.ok {
		--tone: var(--ok);
	}
	.warn {
		--tone: var(--warn);
		--tone-weak: var(--warn-weak);
	}
	.danger {
		--tone: var(--danger);
		--tone-weak: var(--danger-weak);
	}
	.info {
		--tone: var(--info);
	}
	.muted {
		--tone: var(--muted);
	}
	.muted .dot {
		background: transparent;
		border: 1.5px solid var(--tone);
	}
</style>
