<script lang="ts">
	import { CircleCheck, CircleQuestionMark, CircleX } from '@lucide/svelte';
	import type { CheckStatus } from '#lib/engine/types.ts';

	/**
	 * A check's verdict: colour, icon and word together, so it reads without
	 * colour too. Only a violated check is a filled badge, so it stands out.
	 * `compact` drops the word where a column header already says what the chip
	 * is (the word stays for screen readers).
	 */
	let { status, compact = false }: { status: CheckStatus; compact?: boolean } = $props();

	const LABEL: Record<CheckStatus, string> = {
		satisfied: 'Satisfied',
		violated: 'Violated',
		undecided: 'Undecided'
	};
</script>

<span
	class={[['check ', status].join(''), { compact }]}
	title={compact ? LABEL[status] : undefined}
>
	{#if status === 'satisfied'}<CircleCheck
			size={14}
			aria-hidden="true"
		/>{:else if status === 'violated'}<CircleX
			size={14}
			aria-hidden="true"
		/>{:else}<CircleQuestionMark size={14} aria-hidden="true" />{/if}
	<span class={{ 'visually-hidden': compact }}>{LABEL[status]}</span>
</span>

<style>
	.check {
		display: inline-flex;
		align-items: center;
		gap: 0.35em;
		color: var(--text);
		font-size: var(--text-xs);
		font-weight: 550;
		line-height: 1.4;
		white-space: nowrap;
	}
	.check :global(svg) {
		color: var(--tone);
	}
	.satisfied {
		--tone: var(--ok);
	}
	.violated {
		--tone: var(--danger);
		padding: 0.1rem 0.55rem 0.1rem 0.4rem;
		border-radius: var(--radius-pill);
		background: var(--danger-weak);
		color: var(--danger);
		font-weight: 600;
	}
	.violated.compact {
		padding: 0.15rem;
	}
	.undecided {
		--tone: var(--muted);
	}
</style>
