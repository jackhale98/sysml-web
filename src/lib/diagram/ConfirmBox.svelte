<script module lang="ts">
	/** A question before something is taken out of the model. */
	export interface Ask {
		title: string;
		detail: string;
		/** What else changes, once it is known ("Checking…" until then). */
		impact?: string;
		/** The SysML that goes. */
		statement?: string;
		action: string;
		/** Do it, or say why not. */
		run: () => Promise<string | null>;
		/** The node that gets the focus back. */
		focus?: string;
	}
</script>

<script lang="ts">
	let { ask, oncancel, ondone }: { ask: Ask; oncancel: () => void; ondone: () => void } = $props();

	/** Why it couldn't be done; goes with the question it is about. */
	let error = $derived.by<string | null>(() => {
		void ask;
		return null;
	});

	async function run() {
		error = await ask.run();
		if (!error) ondone();
	}
</script>

<div
	class="confirm"
	role="alertdialog"
	aria-label={ask.title}
	aria-describedby="diagram-confirm-detail"
	tabindex="-1"
	onkeydown={(e) => {
		e.stopPropagation();
		if (e.key === 'Escape') oncancel();
	}}
>
	<p class="confirm-title">{ask.title}</p>
	<p id="diagram-confirm-detail" class="hint">
		{ask.detail}
		{#if ask.impact}<span class="impact" role="status">{ask.impact}</span>{/if}
	</p>
	{#if ask.statement}<code class="statement">{ask.statement}</code>{/if}
	{#if error}<p class="error" role="alert">{error}</p>{/if}
	<div class="confirm-actions">
		<button type="button" class="quiet" onclick={oncancel}>Cancel</button>
		<!-- svelte-ignore a11y_autofocus -->
		<button type="button" class="danger" autofocus onclick={run}>{ask.action}</button>
	</div>
</div>

<style>
	.confirm {
		position: absolute;
		top: 56px;
		left: 50%;
		z-index: 25;
		translate: -50% 0;
		display: grid;
		gap: var(--space-2);
		width: min(22rem, calc(100% - 24px));
		padding: var(--space-4);
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-lg);
	}
	.confirm p {
		margin: 0;
	}
	.confirm-title {
		font-weight: 650;
	}
	.impact {
		display: block;
		margin-top: var(--space-1);
		color: var(--text-2);
	}
	.statement {
		overflow-wrap: anywhere;
		padding: var(--space-2) var(--space-3);
		border-radius: var(--radius-sm);
		background: var(--surface-2);
		font-family: var(--font-mono);
		font-size: 12px;
	}
	.confirm-actions {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-2);
		margin-top: var(--space-1);
	}
	.confirm-actions button {
		height: 2.25rem;
		padding: 0 var(--space-4);
		border: 0;
		border-radius: var(--radius-sm);
		font: inherit;
		font-weight: 580;
		cursor: pointer;
	}
	.quiet {
		background: transparent;
		color: var(--text-2);
	}
	.quiet:hover {
		background: var(--surface-hover);
	}
	.hint {
		color: var(--text-3);
		font-size: var(--text-xs);
	}
	.error {
		color: var(--danger);
		font-size: var(--text-sm);
	}
	.danger {
		background: var(--danger);
		color: var(--surface);
	}
</style>
