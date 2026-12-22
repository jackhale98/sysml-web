<script lang="ts">
	/** Rename the selected element when its node can't be renamed in place. */
	let {
		name,
		rename,
		ondone
	}: { name: string; rename: (to: string) => Promise<string | null>; ondone: () => void } =
		$props();

	// svelte-ignore state_referenced_locally
	let to = $state(name);
	let error = $state<string | null>(null);
</script>

<form
	class="rename"
	onsubmit={async (e) => {
		e.preventDefault();
		error = await rename(to);
		if (!error) ondone();
	}}
>
	<label>
		<span>Rename {name}</span>
		<!-- svelte-ignore a11y_autofocus -->
		<input bind:value={to} autofocus />
	</label>
	<p class="hint">References in every file are updated.</p>
	{#if error}<p class="error" role="alert">{error}</p>{/if}
	<button type="submit" class="primary">Rename</button>
</form>

<style>
	.rename {
		margin-top: var(--space-2);
		display: grid;
		gap: var(--space-2);
		width: min(18rem, 80vw);
		padding: var(--space-4);
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		box-shadow: var(--shadow-lg);
	}
	.rename label {
		display: grid;
		gap: var(--space-1);
		font-size: var(--text-sm);
		color: var(--text-2);
	}
	.rename input {
		height: 2.25rem;
		padding: 0 var(--space-3);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
	}
	.rename button {
		justify-self: end;
		height: 2.125rem;
		padding: 0 var(--space-4);
		border: 0;
		border-radius: var(--radius-sm);
		font-weight: 560;
		cursor: pointer;
	}
	.hint {
		color: var(--text-3);
		font-size: var(--text-xs);
	}
	.error {
		color: var(--danger);
		font-size: var(--text-sm);
	}
	.primary {
		background: var(--accent);
		color: var(--accent-text);
	}
</style>
