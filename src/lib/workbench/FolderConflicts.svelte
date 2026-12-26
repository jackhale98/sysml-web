<script lang="ts">
	/**
	 * "Save to folder" found that what changed here changed in the folder too
	 * (another editor, a git pull, a synced drive): which version to keep, as
	 * "Get latest" asks for GitHub. Nothing is written until the person
	 * finishes; "Not now" leaves both sides as they are.
	 */
	import { FolderUp, LoaderCircle } from '@lucide/svelte';
	import ConflictChoices from '#lib/git/ConflictChoices.svelte';
	import { openQuestions, type Choices } from '#lib/git/sync.ts';
	import { toChoose } from '#lib/git/versions.ts';
	import { savedToFolder, type ProjectSession } from '#lib/project/session.svelte.ts';
	import SheetDialog from '#lib/ui/SheetDialog.svelte';
	import { toasts } from '#lib/ui/toasts.svelte.ts';

	let { session }: { session: ProjectSession } = $props();

	const pending = $derived(session.folderPending);
	// What is asked anew is chosen anew. (Not a writable $derived: the choices are set
	// inside it, so it must be deep state.)
	let choices = $state<Choices>({});
	$effect.pre(() => {
		if (pending) choices = {};
	});

	const count = $derived(pending?.conflicts.length ?? 0);
	const files = (n: number) => `${n} ${n === 1 ? 'file' : 'files'}`;
	const unresolved = $derived(pending ? openQuestions(pending.conflicts, choices) : 0);
	const broughtIn = $derived(pending ? Object.keys(pending.updates).length : 0);

	async function finish() {
		const error = await session.resolveFolder($state.snapshot(choices));
		toasts.show(error ?? savedToFolder(session.broughtIn), {
			tone: error ? 'error' : 'success'
		});
	}
</script>

<SheetDialog
	open={!!pending}
	title="{toChoose(pending?.conflicts ?? [])} changed in the folder too"
	closeLabel="Not now"
	size="lg"
	testid="folder-conflicts"
	oncancel={() => session.cancelFolderSave()}
>
	{#snippet icon()}<FolderUp size={20} aria-hidden="true" />{/snippet}
	{#if pending}
		<div class="message">
			<p class="muted">
				{count === 1 ? 'The file was' : `${files(count)} were`} changed outside Tessera since you opened
				or last saved {count === 1 ? 'it' : 'them'}. Choose which version to keep. Nothing is saved
				until you finish.
				{#if broughtIn}{files(broughtIn)} changed only in the folder will be brought in.{/if}
			</p>
			<ConflictChoices
				conflicts={pending.conflicts}
				bind:choices
				where={{
					take: 'Take the folder’s',
					takeAll: 'Take all of the folder’s',
					deleted: 'deleted in the folder',
					theirs: 'The folder’s',
					only: 'only in the folder'
				}}
			/>
			{#if unresolved}<p class="muted small">{unresolved} still to choose.</p>{/if}
		</div>
	{/if}
	{#snippet footer()}
		<button type="button" class="button" onclick={() => session.cancelFolderSave()}>Not now</button>
		<button
			type="button"
			class="primary"
			onclick={finish}
			disabled={!!unresolved || session.savingToFolder}
		>
			{#if session.savingToFolder}<LoaderCircle size={16} class="spin" aria-hidden="true" />{/if}
			Finish saving
		</button>
	{/snippet}
</SheetDialog>

<style>
	.message {
		display: grid;
		gap: var(--space-3);
	}
	.muted {
		color: var(--text-2);
		font-size: var(--text-sm);
	}
	.small {
		font-size: var(--text-xs);
	}
	.button,
	.primary {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-2);
		min-height: 2.75rem;
		padding: 0 var(--space-4);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
		font-weight: 600;
		cursor: pointer;
	}
	.button:hover {
		border-color: var(--text-3);
	}
	.primary {
		border: 0;
		background: var(--accent);
		color: var(--accent-text);
	}
	.primary:hover:not(:disabled) {
		background: var(--accent-hover);
	}
	.primary:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
	.primary :global(.spin) {
		animation: spin 900ms linear infinite;
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
</style>
