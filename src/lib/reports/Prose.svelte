<script lang="ts">
	/** Text of the document that is changed where it is read: a pencil opens it, leaving it saves. */
	import { tick, type Snippet } from 'svelte';
	import { Pencil, Plus } from '@lucide/svelte';
	import { cleanDoc, type EditTarget } from './document.ts';

	let {
		target,
		children,
		onsave,
		remade
	}: {
		target: EditTarget;
		/** The text as the document shows it. */
		children?: Snippet;
		onsave: (target: EditTarget, value: string) => Promise<string | null>;
		/** Resolves once the document has been made again with what was saved. */
		remade: () => Promise<void>;
	} = $props();

	const uid = $props.id();
	let draft = $state<string | null>(null);
	let busy = $state(false);
	let error = $state<string | null>(null);
	/** What was saved, until the document has been made again with it. */
	let saved = $state.raw<{ value: string } | null>(null);
	const shown = $derived(saved ? saved.value : null);
	let field = $state<HTMLTextAreaElement>();
	let opener = $state<HTMLButtonElement>();

	const name = $derived(`${target.label} of ${target.of}`);

	async function open() {
		draft = shown ?? target.value;
		error = null;
		await tick();
		field?.focus();
		field?.setSelectionRange(field.value.length, field.value.length);
	}

	async function close() {
		draft = null;
		error = null;
		await tick();
		// Back to where it was, unless something else was opened while it saved.
		if (document.activeElement === document.body) opener?.focus();
	}

	async function save(leaving = false) {
		if (draft === null || busy) return;
		const value = draft.trim();
		if (value === (shown ?? target.value)) {
			if (leaving) draft = null;
			else await close();
			return;
		}
		busy = true;
		const from = target;
		error = await onsave(from, value);
		busy = false;
		if (error) return;
		const mine = (saved = { value });
		void remade().then(() => {
			if (saved === mine) saved = null;
		});
		if (leaving) draft = null;
		else await close();
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			void close();
		} else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
			event.preventDefault();
			void save();
		}
	}

	function onfocusout(event: FocusEvent) {
		// Leaving the browser keeps it open; going elsewhere in the document saves.
		if (!document.hasFocus()) return;
		const next = event.relatedTarget as Node | null;
		if (!next || !(event.currentTarget as HTMLElement).contains(next)) void save(true);
	}
</script>

{#if draft !== null}
	<!-- Keys and focus bubble up from the field inside; the group only listens. -->
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<div class="editor" role="group" aria-label="Edit {name}" {onkeydown} {onfocusout}>
		<textarea
			bind:this={field}
			bind:value={draft}
			aria-label={name}
			aria-describedby={error ? `${uid}-error` : undefined}
			aria-invalid={!!error}
			rows={Math.min(14, Math.max(3, draft.split('\n').length + Math.ceil(draft.length / 90)))}
		></textarea>
		{#if error}<p class="error" id="{uid}-error" role="alert">{error}</p>{/if}
		<div class="buttons">
			<button type="button" class="quiet" onclick={() => void close()}>Cancel</button>
			<button type="button" class="primary" disabled={busy} onclick={() => void save()}>
				Save
			</button>
		</div>
	</div>
{:else if children || shown}
	<div class="prose">
		<div class="text">
			{#if shown !== null}{#each cleanDoc(shown) as p, i (i)}<p>
						{p}
					</p>{/each}{:else}{@render children?.()}{/if}
		</div>
		<button type="button" class="pencil" bind:this={opener} onclick={() => void open()}>
			<Pencil size={15} aria-hidden="true" /><span class="visually-hidden">Edit {name}</span>
		</button>
	</div>
{:else}
	<button type="button" class="write" bind:this={opener} onclick={() => void open()}>
		<Plus size={14} aria-hidden="true" />Write its text<span class="visually-hidden">
			({target.of})
		</span>
	</button>
{/if}

<style>
	.prose {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: start;
		gap: var(--space-2);
		margin: 0 -0.5rem 0.85em;
		padding: 0.35rem 0 0.35rem 0.5rem;
		border-radius: var(--radius-sm);
		background: var(--surface-2);
	}
	.text > :global(:last-child) {
		margin-bottom: 0;
	}
	.pencil {
		display: grid;
		place-items: center;
		width: 2.25rem;
		height: 2rem;
		border: 0;
		border-radius: var(--radius-sm);
		background: none;
		color: var(--accent);
		cursor: pointer;
	}
	.pencil:hover,
	.write:hover {
		background: var(--accent-weak);
	}
	.write {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 2rem;
		margin: 0 0 0.6rem -0.5rem;
		padding: 0 0.5rem;
		border: 0;
		border-radius: var(--radius-sm);
		background: none;
		color: var(--accent);
		font-family: var(--rd-sans);
		font-size: var(--text-sm);
		cursor: pointer;
	}
	@media (pointer: coarse) {
		.pencil,
		.write {
			min-width: 2.75rem;
			min-height: 2.75rem;
		}
	}
	.editor {
		display: grid;
		gap: var(--space-2);
		margin: 0 0 0.85em;
	}
	textarea {
		width: 100%;
		padding: 0.6rem 0.75rem;
		border: 1px solid var(--accent);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
		box-shadow: 0 0 0 3px var(--accent-weak);
		font: inherit;
		resize: vertical;
		outline: none;
	}
	.buttons {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-2);
		font-family: var(--rd-sans);
		font-size: var(--text-sm);
	}
	.buttons button {
		min-height: 2.25rem;
		padding: 0 var(--space-4);
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		font: inherit;
		font-weight: 600;
		cursor: pointer;
	}
	.quiet {
		background: none;
		color: var(--text-2);
	}
	.primary {
		background: var(--accent-solid, var(--accent));
		color: var(--on-accent, #fff);
	}
	.error {
		margin: 0;
		color: var(--danger);
		font-family: var(--rd-sans);
		font-size: var(--text-sm);
	}
</style>
