/**
 * How the two versions of an element are shown beside each other: each with
 * what it changed marked, word by word, and the lines it left alone folded.
 */
import { diffLines, type DiffOp } from './diff.ts';
import type { Conflict } from './sync.ts';

export interface Segment {
	op: DiffOp;
	text: string;
}
/** A line in its marked parts, or how many unchanged lines are left out here. */
export type VersionLine = Segment[] | number;

/** Versions up to this many lines are shown whole. */
const WHOLE = 12;
const CONTEXT = 2;

const WORD = /\n|[^\S\n]+|[\p{L}\p{N}_]+|[^\s]/gu;

/** `text` in runs of what is as in `before`, what is new, and what is gone. */
export function wordDiff(before: string, text: string): Segment[] {
	const [a, b] = [before.match(WORD) ?? [], text.match(WORD) ?? []];
	const out: Segment[] = [];
	const push = (op: DiffOp, text: string) => {
		const last = out.at(-1);
		if (last?.op === op) last.text += text;
		else out.push({ op, text });
	};
	// What goes and what comes at one place, each in one run: `3 [kg]` → `4 [g]`.
	let gone = '';
	let come = '';
	const flush = () => {
		if (gone) push('del', gone);
		if (come) push('add', come);
		gone = come = '';
	};
	const parts = diffLines(a, b);
	parts.forEach(({ op, a: i, b: j }, at) => {
		if (op === 'del') gone += a[i]!;
		else if (op === 'add') come += b[j]!;
		else if ((gone || come) && a[i] === ' ' && parts[at + 1] && parts[at + 1]!.op !== 'equal') {
			gone += ' ';
			come += ' ';
		} else {
			flush();
			push('equal', a[i]!);
		}
	});
	flush();
	return out;
}

/** A version's lines with its changes since `before` marked (no marks without one). */
export function versionLines(before: string | null, text: string): VersionLine[] {
	const lines: Segment[][] = [[]];
	for (const { op, text: run } of before === null
		? [{ op: 'equal' as const, text }]
		: wordDiff(before, text))
		run.split('\n').forEach((part, i) => {
			if (i) lines.push([]);
			if (part) lines.at(-1)!.push({ op, text: part });
		});
	if (lines.length <= WHOLE) return lines;
	const changed = lines.map((line) => line.some((s) => s.op !== 'equal'));
	const near = lines.map(
		(_, i) => i === 0 || changed.slice(Math.max(0, i - CONTEXT), i + CONTEXT + 1).includes(true)
	);
	if (before === null) near.fill(true, 0, WHOLE);
	const out: VersionLine[] = [];
	lines.forEach((line, i) => {
		if (near[i]) out.push(line);
		else if (typeof out.at(-1) === 'number') out[out.length - 1] = (out.at(-1) as number) + 1;
		else out.push(1);
	});
	return out;
}

/** What there is to choose, in words: `1 element`, `2 elements and 1 file`. */
export function toChoose(conflicts: Conflict[]): string {
	const files = conflicts.filter((c) => !c.elements).length;
	const elements = conflicts.reduce((n, c) => n + (c.elements?.conflicts.length ?? 0), 0);
	const count = (n: number, one: string) => (n ? [`${n} ${one}${n === 1 ? '' : 's'}`] : []);
	return [...count(elements, 'element'), ...count(files, 'file')].join(' and ');
}
