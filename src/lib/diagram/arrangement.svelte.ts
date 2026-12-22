/**
 * How one diagram is arranged, kept in the project's layout file
 * (`layout/diagrams.json`): where its nodes are pinned, what it hides, and
 * what it adds to what its scope draws.
 */
import type { Workspace } from '#lib/project/workspace.svelte.ts';
import { toasts } from '#lib/ui/toasts.svelte.ts';
import {
	changeLayout,
	LAYOUT_FILE,
	NOTHING_CHANGED,
	parseLayout,
	parseShown,
	withPositions,
	withShown,
	type DiagramPositions,
	type DiagramShown,
	type XY
} from './positions.ts';

export class Arrangement {
	readonly #workspace: () => Workspace;
	readonly #key: () => string;
	/** Why positions couldn't be saved, said once: they are saved with every drag. */
	#refused: string | null = null;

	/** `key` names the diagram in the file (`diagramKey`). */
	constructor(workspace: () => Workspace, key: () => string) {
		this.#workspace = workspace;
		this.#key = key;
	}

	/** What this diagram hides, and adds to what its scope draws. */
	readonly shown: DiagramShown = $derived.by(
		() => parseShown(this.#workspace().text(LAYOUT_FILE))[this.#key()] ?? NOTHING_CHANGED
	);

	/** The nodes pinned to a place. */
	pinned(): DiagramPositions {
		return parseLayout(this.#workspace().text(LAYOUT_FILE))[this.#key()] ?? {};
	}

	/** Whether someone arranged the diagram by hand. */
	get byHand(): boolean {
		return Object.keys(this.pinned()).length > 0;
	}

	/** Pin positions (merged), without the nodes in `drop`; `null` clears them all. */
	pin(update: Record<string, XY> | null, drop: string[] = []) {
		const key = this.#key();
		const refused = write(this.#workspace(), (file) => {
			if (drop.length && file[key]) {
				const kept = { ...file[key] };
				for (const id of drop) delete kept[id];
				file = { ...file, [key]: kept };
			}
			return { file: withPositions(file, key, update) };
		});
		if (refused && refused !== this.#refused) toasts.show(refused, { tone: 'error' });
		this.#refused = refused;
	}

	/** Copy the whole arrangement to another diagram; part of the step `workspace` belongs to. */
	copyTo(workspace: Workspace, to: string): string | null {
		const key = this.#key();
		if (to === key || (!this.byHand && this.shown === NOTHING_CHANGED)) return null;
		return write(workspace, (positions, shown) => ({
			file: withPositions(
				positions,
				to,
				Object.fromEntries(
					Object.entries(positions[key] ?? {}).map(([id, [x, y]]) => [id, { x, y }])
				)
			),
			...(shown[key] ? { shown: withShown(shown, to, shown[key]) } : {})
		}));
	}

	/** Change what this diagram hides or adds; part of the undoable step `workspace` belongs to. */
	show(workspace: Workspace, change: Partial<DiagramShown>): string | null {
		return write(workspace, (_, shown) => ({ shown: withShown(shown, this.#key(), change) }));
	}
}

/** Change the layout file, or say why it can't be written. */
function write(workspace: Workspace, change: Parameters<typeof changeLayout>[1]): string | null {
	const current = workspace.text(LAYOUT_FILE);
	const next = changeLayout(current, change);
	if ('refused' in next) return next.refused;
	if (next.text !== (current ?? '{}\n')) workspace.setText(LAYOUT_FILE, next.text);
	return null;
}
