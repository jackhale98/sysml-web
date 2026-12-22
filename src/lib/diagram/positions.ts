/**
 * Diagram layout the person controls: node positions they set by dragging,
 * kept per diagram in the project file `layout/diagrams.json`
 * (`{ "<view>:<scope>": { "<nodeId>": [x, y] } }`). Layout is not SysML, so
 * it lives beside the model, but it is saved and exported with it.
 *
 * Beside the positions, a diagram can keep what it shows: the nodes taken
 * off it (`"#hidden": [ids]`) and, for a diagram that is not a saved view,
 * elements added to it (`"#added": [qualified names]`). A saved view says
 * what it shows in its `expose` lines instead, where it can.
 *
 * The file says which version of this format it is in (`"#format": 1`);
 * files written before it did are version 1. Readers ignore keys they
 * don't know and writers keep them, so an addition keeps the number; a
 * change older readers would misread raises it. A file of a newer format, or
 * one that can't be read (Git's conflict marks in it, say), is never written
 * over: `changeLayout` refuses.
 */

export const LAYOUT_FILE = 'layout/diagrams.json';

/** The layout file's format version, written as `"#format"`. */
export const LAYOUT_FORMAT = 1;
const FORMAT = '#format';

/** The format version a layout file says it is in (1 when it says none, or isn't JSON). */
export function layoutFormat(text: string | undefined): number {
	try {
		const format = (JSON.parse(text ?? '') as Record<string, unknown> | null)?.[FORMAT];
		return typeof format === 'number' && Number.isInteger(format) && format > 0 ? format : 1;
	} catch {
		return 1;
	}
}

/** The layout file as it is written: its entries by key, or null when it can't be read. */
function rawLayout(text: string | undefined): Record<string, unknown> | null {
	if (!text?.trim()) return {};
	try {
		const raw: unknown = JSON.parse(text);
		return isRecord(raw) ? raw : null;
	} catch {
		return null;
	}
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isPoint(value: unknown): value is Point {
	return (
		Array.isArray(value) &&
		value.length === 2 &&
		value.every((n) => typeof n === 'number' && Number.isFinite(n))
	);
}

/** Why the layout file can't be written, in words for the person; null when it can. */
export function layoutRefusal(text: string | undefined): string | null {
	if (!rawLayout(text))
		return `Can’t save changes to diagrams: ${LAYOUT_FILE} is damaged. Correct its text or delete it.`;
	if (layoutFormat(text) > LAYOUT_FORMAT)
		return `Can’t save changes to diagrams: a newer version of Tessera wrote ${LAYOUT_FILE}. Reload the page to get the newer version.`;
	return null;
}

/**
 * The layout file's text with its positions, and what diagrams hide and add,
 * changed; what this version doesn't know in it stays. Refused when the
 * file is damaged or of a newer format, rather than losing what is in it.
 */
export function changeLayout(
	text: string | undefined,
	change: (file: LayoutFile, shown: ShownFile) => { file?: LayoutFile; shown?: ShownFile }
): { text: string } | { refused: string } {
	const refused = layoutRefusal(text);
	if (refused) return { refused };
	const file = parseLayout(text);
	const shown = parseShown(text);
	const next = change(file, shown);
	return { text: serializeLayout(next.file ?? file, next.shown ?? shown, text) };
}

export type Point = [number, number];
export type DiagramPositions = Record<string, Point>;
export type LayoutFile = Record<string, DiagramPositions>;

export interface XY {
	x: number;
	y: number;
}

export interface Box extends XY {
	id: string;
	width: number;
	height: number;
}

/** What a diagram leaves out of, or adds to, what its scope draws. */
export interface DiagramShown {
	/** Node ids taken off the diagram (the elements stay in the model). */
	hidden: string[];
	/** Qualified names of elements drawn besides the scope's own. */
	added: string[];
	/** An action flow drawn in swimlanes. */
	lanes?: boolean;
}
export type ShownFile = Record<string, DiagramShown>;

const HIDDEN = '#hidden';
const ADDED = '#added';
const LANES = '#lanes';
export const NOTHING_CHANGED: DiagramShown = { hidden: [], added: [] };

const showsMore = (s: DiagramShown | undefined) =>
	!!s && (s.hidden.length > 0 || s.added.length > 0 || !!s.lanes);

/** The key of one diagram in the layout file. */
export function diagramKey(view: string, scope: string | null): string {
	return `${view}:${scope ?? ''}`;
}

/** Read the layout file, ignoring anything that is not a position. */
export function parseLayout(text: string | undefined): LayoutFile {
	const file: LayoutFile = {};
	for (const [key, value] of Object.entries(rawLayout(text) ?? {})) {
		if (!isRecord(value)) continue;
		const positions: DiagramPositions = {};
		for (const [id, point] of Object.entries(value))
			if (isPoint(point)) positions[id] = [point[0], point[1]];
		if (Object.keys(positions).length) file[key] = positions;
	}
	return file;
}

/** Read what each diagram hides and adds, ignoring anything else. */
export function parseShown(text: string | undefined): ShownFile {
	const names = (list: unknown) =>
		Array.isArray(list) ? list.filter((s): s is string => typeof s === 'string' && !!s) : [];
	const file: ShownFile = {};
	for (const [key, entry] of Object.entries(rawLayout(text) ?? {})) {
		if (!isRecord(entry)) continue;
		const shown: DiagramShown = {
			hidden: names(entry[HIDDEN]),
			added: names(entry[ADDED]),
			...(entry[LANES] === true ? { lanes: true } : {})
		};
		if (showsMore(shown)) file[key] = shown;
	}
	return file;
}

/**
 * Stable, diff-friendly JSON: the format version, then one node per line,
 * keys sorted; what is hidden or added first. Nothing to keep is `{}`.
 * What `was` (the text it replaces) has that this version doesn't know is kept.
 */
export function serializeLayout(file: LayoutFile, shown: ShownFile = {}, was?: string): string {
	const others: Record<string, string> = {};
	const unknown: Record<string, Record<string, unknown>> = {};
	for (const [key, value] of Object.entries(rawLayout(was) ?? {})) {
		if (key === FORMAT) continue;
		if (!isRecord(value)) others[key] = `\t${JSON.stringify(key)}: ${JSON.stringify(value)}`;
		else
			unknown[key] = Object.fromEntries(
				Object.entries(value).filter(
					([id, v]) => id !== HIDDEN && id !== ADDED && id !== LANES && !isPoint(v)
				)
			);
	}
	const keys = [...new Set([...Object.keys(file), ...Object.keys(shown), ...Object.keys(unknown)])]
		.filter((k) => Object.keys({ ...unknown[k], ...file[k] }).length || showsMore(shown[k]))
		.sort();
	if (!keys.length && !Object.keys(others).length) return '{}\n';
	const list = (names: string[]) =>
		`[${[...names]
			.sort()
			.map((n) => JSON.stringify(n))
			.join(', ')}]`;
	const diagrams = keys.map((key) => {
		const entries: Record<string, unknown> = { ...unknown[key], ...file[key] };
		const lines: string[] = [];
		if (shown[key]?.added.length) lines.push(`\t\t"${ADDED}": ${list(shown[key].added)}`);
		if (shown[key]?.hidden.length) lines.push(`\t\t"${HIDDEN}": ${list(shown[key].hidden)}`);
		if (shown[key]?.lanes) lines.push(`\t\t"${LANES}": true`);
		for (const id of Object.keys(entries).sort()) {
			const value = entries[id];
			lines.push(
				`\t\t${JSON.stringify(id)}: ${isPoint(value) ? `[${Math.round(value[0])}, ${Math.round(value[1])}]` : JSON.stringify(value)}`
			);
		}
		return `\t${JSON.stringify(key)}: {\n${lines.join(',\n')}\n\t}`;
	});
	return `{\n\t"${FORMAT}": ${LAYOUT_FORMAT},\n${[...Object.values(others), ...diagrams].join(',\n')}\n}\n`;
}

/** The file with one diagram's hidden and added elements changed (unknown ids kept as they are). */
export function withShown(file: ShownFile, key: string, change: Partial<DiagramShown>): ShownFile {
	const was = file[key] ?? NOTHING_CHANGED;
	const next: DiagramShown = {
		hidden: [...new Set(change.hidden ?? was.hidden)].sort(),
		added: [...new Set(change.added ?? was.added)].sort(),
		...((change.lanes ?? was.lanes) ? { lanes: true } : {})
	};
	const rest = { ...file };
	if (showsMore(next)) rest[key] = next;
	else delete rest[key];
	return rest;
}

/** The file with one diagram's positions merged in (`null` clears that diagram). */
export function withPositions(
	file: LayoutFile,
	key: string,
	positions: Record<string, XY> | null
): LayoutFile {
	const next = { ...file };
	if (positions === null) {
		delete next[key];
		return next;
	}
	const merged: DiagramPositions = { ...(next[key] ?? {}) };
	for (const [id, p] of Object.entries(positions)) merged[id] = [Math.round(p.x), Math.round(p.y)];
	next[key] = merged;
	return next;
}

/**
 * When exactly one node went away and one appeared, it was most likely
 * renamed: return [old id, new id] so its position can follow.
 */
export function renamedNode(before: string[], after: string[]): [string, string] | null {
	const next = new Set(after);
	const prev = new Set(before);
	const gone = before.filter((id) => !next.has(id));
	const added = after.filter((id) => !prev.has(id));
	if (gone.length !== 1 || added.length !== 1) return null;
	return [gone[0]!, added[0]!];
}

const GAP = 28;

function overlaps(a: Box, b: Box): boolean {
	return (
		a.x < b.x + b.width + GAP &&
		b.x < a.x + a.width + GAP &&
		a.y < b.y + b.height + GAP &&
		b.y < a.y + a.height + GAP
	);
}

/**
 * Place nodes around the ones whose position is fixed. `auto` is ELK's
 * layout of the whole graph; free nodes keep their place relative to the
 * fixed ones (ELK's arrangement shifted onto them) and step aside, nearest
 * first, when that spot is taken.
 */
export function placeAround(auto: Box[], fixed: Map<string, XY>): Map<string, XY> {
	const result = new Map<string, XY>();
	const anchored = auto.filter((b) => fixed.has(b.id));
	if (!anchored.length) {
		for (const b of auto) result.set(b.id, { x: b.x, y: b.y });
		return result;
	}
	let dx = 0;
	let dy = 0;
	for (const b of anchored) {
		const p = fixed.get(b.id)!;
		dx += p.x - b.x;
		dy += p.y - b.y;
	}
	dx /= anchored.length;
	dy /= anchored.length;

	const placed: Box[] = anchored.map((b) => ({ ...b, ...fixed.get(b.id)! }));
	for (const b of placed) result.set(b.id, { x: b.x, y: b.y });
	for (const b of auto) {
		if (fixed.has(b.id)) continue;
		const box = { ...b, x: Math.round(b.x + dx), y: Math.round(b.y + dy) };
		const spot = freeSpot(box, placed);
		placed.push(spot);
		result.set(b.id, { x: spot.x, y: spot.y });
	}
	return result;
}

/** The nearest position to `box` that overlaps nothing in `placed`. */
export function freeSpot(box: Box, placed: Box[]): Box {
	if (!placed.some((p) => overlaps(box, p))) return box;
	const step = 40;
	for (let ring = 1; ring < 60; ring++) {
		const candidates: Box[] = [];
		for (let i = -ring; i <= ring; i++) {
			candidates.push(
				{ ...box, x: box.x + i * step, y: box.y + ring * step },
				{ ...box, x: box.x + ring * step, y: box.y + i * step },
				{ ...box, x: box.x + i * step, y: box.y - ring * step },
				{ ...box, x: box.x - ring * step, y: box.y + i * step }
			);
		}
		candidates.sort(
			(a, b) => Math.hypot(a.x - box.x, a.y - box.y) - Math.hypot(b.x - box.x, b.y - box.y)
		);
		const free = candidates.find((c) => !placed.some((p) => overlaps(c, p)));
		if (free) return free;
	}
	return box;
}
