/**
 * A dependency matrix as a standalone SVG, as its screen shows it
 * (`DsmGrid.svelte`): what it compares, then the elements down the side and
 * across the top, in each cell a mark per kind of link, and what the marks
 * mean. An N² chart is drawn as they usually are, to be read at the size of
 * a page: the elements on the diagonal alone, and what passes off it. Like
 * `svg.ts`, every colour and font is inline, in the light theme unless
 * asked, and without what is selected or pointed at.
 */
import { escapeXml } from '#lib/dataio/xml.ts';
import type { DependencyKind, DependencyMatrix } from '#lib/engine/types.ts';
import {
	arrange,
	cellMarks,
	cellNames,
	cellsOf,
	itemLabel,
	itemPathLabel,
	KIND_WORDS,
	matrixSummary,
	reviewFlags
} from '#lib/workbench/dsm.ts';
import { mixOklab, TOKENS, type Tokens } from './palette.ts';
import {
	approximateMeasure,
	Drawing,
	text,
	UI_FONT,
	type BuiltSvg,
	type FontSpec,
	type SvgOptions
} from './svg.ts';

const F = {
	summary: { size: 13 },
	name: { size: 12 },
	head: { size: 11.5, weight: 600 },
	number: { size: 10.5, mono: true },
	self: { size: 10.5, weight: 700, mono: true },
	mark: { size: 11, weight: 700 },
	count: { size: 9.5, weight: 700 },
	cell: { size: 12 },
	part: { size: 12, weight: 600 },
	band: { size: 10.5, weight: 600 },
	flag: { size: 10.5, weight: 600 },
	legend: { size: 11.5 }
} satisfies Record<string, FontSpec>;

const MARGIN = 12;
const SUMMARY = 30;
/** The names of the suggested modules, on the left. */
const BAND = 22;
const MARK = 18;
const LINE = 14;

/** Each kind's colour, as the screen has it. */
const inkOf = (t: Tokens): Record<DependencyKind, string> => ({
	connection: t.kinds.interface,
	flow: t.info,
	binding: t.kinds.structure,
	allocation: t.kinds.behavior,
	typing: t.kinds.package,
	satisfy: t.kinds.requirement,
	succession: t.kinds.behavior,
	derivation: t.kinds.requirement,
	refinement: t.kinds.analysis
});

/** The colours a matrix has besides the tokens. */
export function matrixColors(t: Tokens) {
	const inks = inkOf(t);
	return {
		diagonal: t.surface2,
		self: mixOklab(t.text3, t.surface2, 0.3),
		untyped: mixOklab(t.warnWeak, t.surface, 0.6),
		module: mixOklab(t.accentWeak, t.surface, 0.45),
		band: mixOklab(t.accentWeak, t.surface, 0.7),
		marks: Object.fromEntries(
			Object.entries(inks).map(([kind, ink]) => [
				kind,
				{ line: ink, fill: mixOklab(ink, t.surface, 0.16) }
			])
		) as Record<DependencyKind, { line: string; fill: string }>
	};
}

export function matrixSvg(m: DependencyMatrix, title: string, options: SvgOptions = {}): BuiltSvg {
	const theme = options.theme ?? 'light';
	const t = TOKENS[theme];
	const c = matrixColors(t);
	const measure = options.measure ?? approximateMeasure;
	const draw = new Drawing(t, measure);
	const ground = theme === 'light' ? t.surface : t.bg;

	const named = m.cells === 'names';
	const { order, modules } = arrange(m, m.kinds);
	const cells = cellsOf(m, m.kinds);
	const flags = reviewFlags(m, m.kinds);
	const unlinked = new Set(flags.unlinked);
	const untyped = new Set(flags.untyped);
	const n = order.length;
	const labels = order.map((i) => itemLabel(m.items[i]!));

	// How big a cell is: every one as big as the fullest needs.
	const markWidth = (count: number) =>
		count > 1 ? MARK + Math.ceil(measure(String(count), F.count)) + 1 : MARK;
	const marksIn = (r: number, k: number) => cellMarks(cells.get(`${r}:${k}`) ?? []);
	let cellWidth = named ? 88 : 28;
	let cellHeight = named ? 3 * LINE + 9 : 28;
	/** A cell's marks, two beside each other. */
	const pairs = (r: number, k: number) => {
		const all = marksIn(r, k);
		return all.flatMap((_, i) => (i % 2 ? [] : [all.slice(i, i + 2)]));
	};
	const across = (row: ReturnType<typeof cellMarks>) =>
		row.reduce((sum, x) => sum + markWidth(x.count), 2 * (row.length - 1));
	if (!named)
		for (const r of order)
			for (const k of order) {
				const rows = pairs(r, k);
				cellHeight = Math.max(cellHeight, rows.length * (MARK + 2) + 8);
				for (const row of rows) cellWidth = Math.max(cellWidth, across(row) + 10);
			}

	// The names: down the side with their numbers, across the top reading upwards.
	const flagWidth = (i: number) => (unlinked.has(i) ? measure('No links', F.flag) + 10 : 0);
	const indent = (i: number) => m.items[i]!.depth * 12;
	const numberWidth = Math.ceil(measure(String(n), F.number)) + 8;
	const nameWidth = named
		? 0
		: Math.ceil(
				Math.min(
					280,
					Math.max(
						110,
						...order.map(
							(i, k) => numberWidth + indent(i) + measure(labels[k]!, F.name) + flagWidth(i)
						)
					)
				) + 25
			);
	const headHeight = named
		? 0
		: Math.ceil(Math.min(170, Math.max(40, ...labels.map((l) => measure(l, F.head)))) + 30);

	const left = MARGIN + (modules.length ? BAND : 0);
	const x0 = left + nameWidth;
	const y0 = MARGIN + SUMMARY + headHeight;
	const right = x0 + n * cellWidth;
	const bottom = y0 + n * cellHeight;
	const x = (k: number) => x0 + k * cellWidth;
	const y = (k: number) => y0 + k * cellHeight;
	const rect = (px: number, py: number, w: number, h: number, fill: string) =>
		`<rect x="${px}" y="${py}" width="${w}" height="${h}" fill="${fill}"/>`;

	const summary = matrixSummary(m, m.kinds);
	const body: string[] = [
		text(MARGIN, MARGIN + 10, summary, F.summary, t.text),
		rect(left, y0 - headHeight, right - left, headHeight, t.surface2),
		rect(MARGIN, y0, right - MARGIN, bottom - y0, t.surface)
	];

	// Behind the marks: suggested modules, the diagonal, links to look at.
	let from = 0;
	const blocks = modules.map((items, k) => {
		const block = { k, from, size: items.length };
		from += items.length;
		return block;
	});
	for (const b of blocks) {
		body.push(rect(MARGIN, y(b.from), BAND, b.size * cellHeight, c.band));
		body.push(rect(x(b.from), y(b.from), b.size * cellWidth, b.size * cellHeight, c.module));
	}
	const at = new Map(order.map((item, k) => [item, k]));
	for (const l of untyped) {
		body.push(rect(x(at.get(l.to)!), y(at.get(l.from)!), cellWidth, cellHeight, c.untyped));
		if (l.mutual)
			body.push(rect(x(at.get(l.from)!), y(at.get(l.to)!), cellWidth, cellHeight, c.untyped));
	}
	for (let k = 0; k < n; k++) body.push(rect(x(k), y(k), cellWidth, cellHeight, c.diagonal));

	// The lines between them, and round the whole.
	const lines = [
		...Array.from({ length: n - 1 }, (_, k) => `M${x(k + 1)} ${y0 - headHeight}V${bottom}`),
		...Array.from({ length: n - 1 }, (_, k) => `M${left} ${y(k + 1)}H${right}`)
	];
	body.push(
		`<path d="${lines.join('')}" fill="none" stroke="${t.border}" stroke-width="1"/>`,
		`<path d="M${left} ${y0}H${right}M${x0} ${y0 - headHeight}V${bottom}M${left} ${y0 - headHeight}H${right}V${bottom}H${left}Z" fill="none" stroke="${t.borderStrong}" stroke-width="1"/>`
	);
	for (const b of blocks) {
		const height = b.size * cellHeight;
		body.push(
			`<rect x="${x(b.from)}" y="${y(b.from)}" width="${b.size * cellWidth}" height="${height}" fill="none" stroke="${t.accent}" stroke-width="2"/>`
		);
		const words = [`Suggested module ${b.k + 1}`, `Module ${b.k + 1}`].find(
			(w) => measure(w, F.band) <= height - 8
		);
		body.push(
			upright(
				MARGIN + BAND / 2,
				y(b.from) + height / 2,
				words ?? `${b.k + 1}`,
				F.band,
				t.text,
				'middle'
			)
		);
	}

	if (!named) {
		// The corner says which way a cell is read.
		body.push(
			text(x0 - 8, y0 - headHeight + 14, 'To →', F.flag, t.text3, 'end'),
			text(left + 8, y0 - 12, 'From ↓', F.flag, t.text3)
		);
		order.forEach((item, k) => {
			const cx = x(k) + cellWidth / 2;
			const cy = y(k) + cellHeight / 2;
			const start = left + 12 + numberWidth + indent(item);
			const room = x0 - 12 - start - flagWidth(item);
			const number = String(k + 1);
			body.push(
				text(cx, y0 - headHeight + 11, number, F.number, t.text2, 'middle'),
				upright(cx, y0 - 6, draw.fit(labels[k]!, F.head, headHeight - 30), F.head, t.text),
				text(left + 4 + numberWidth, cy, number, F.number, t.text2, 'end'),
				text(start, cy, draw.fit(labels[k]!, F.name, room), F.name, t.text)
			);
			if (unlinked.has(item)) body.push(text(x0 - 8, cy, 'No links', F.flag, t.warn, 'end'));
		});
	}

	order.forEach((r, k) => {
		order.forEach((to, j) => {
			const cx = x(j) + cellWidth / 2;
			const cy = y(k) + cellHeight / 2;
			if (r === to) {
				if (named) {
					const alone = unlinked.has(r);
					const words = draw.wrap(itemPathLabel(m, r), F.part, cellWidth - 8, alone ? 2 : 3);
					body.push(...centred(cx, alone ? cy - LINE / 2 : cy, words, F.part));
					if (alone)
						body.push(
							text(cx, cy + (LINE * words.length) / 2, 'No links', F.flag, t.warn, 'middle')
						);
				} else {
					body.push(
						`<rect x="${cx - 10}" y="${cy - 10}" width="20" height="20" rx="4" fill="${c.self}"/>`,
						text(cx, cy, String(k + 1), F.self, t.text, 'middle')
					);
				}
				return;
			}
			const links = cells.get(`${r}:${to}`);
			if (!links) return;
			if (named) {
				const words = draw.wrap(cellNames(links, r).join(', '), F.cell, cellWidth - 8, 3);
				body.push(...centred(cx, cy, words, F.cell));
				return;
			}
			const rows = pairs(r, to);
			rows.forEach((row, i) => {
				let mx = cx - across(row) / 2;
				const my = cy + (MARK + 2) * (i - (rows.length - 1) / 2);
				for (const { kind, count } of row) {
					body.push(mark(mx, my, kind, count));
					mx += markWidth(count) + 2;
				}
			});
		});
	});

	/** Lines about the middle of a cell. */
	function centred(cx: number, cy: number, words: string[], font: FontSpec): string[] {
		return words.map((w, i) =>
			text(cx, cy + LINE * (i - (words.length - 1) / 2), w, font, t.text, 'middle')
		);
	}

	/** A kind's mark, from its left edge and its middle. */
	function mark(mx: number, my: number, kind: DependencyKind, count = 1): string {
		const w = markWidth(count);
		const { line, fill } = c.marks[kind];
		const letter = KIND_WORDS[kind].mark;
		return (
			`<rect x="${mx + 0.5}" y="${my - MARK / 2 + 0.5}" width="${w - 1}" height="${MARK - 1}" rx="4" fill="${fill}" stroke="${line}" stroke-width="1"/>` +
			(count > 1
				? text(mx + 5, my, letter, F.mark, t.text) +
					text(mx + w - 4, my + 0.5, String(count), F.count, t.text, 'end')
				: text(mx + w / 2, my, letter, F.mark, t.text, 'middle'))
		);
	}

	// What the marks in it mean, on as many lines as it takes.
	const shown = new Set([...cells.values()].flat().map((l) => l.kind));
	let width = Math.max(right, MARGIN + measure(summary, F.summary), 360);
	const legend: { words: string; swatch?: (lx: number, ly: number) => string }[] = [
		...(named
			? [{ words: 'Interfaces and items, from the row to the column' }]
			: m.kinds
					.filter((kind) => shown.has(kind))
					.map((kind) => ({
						words: KIND_WORDS[kind].legend,
						swatch: (lx: number, ly: number) => mark(lx, ly, kind)
					}))),
		...(untyped.size
			? [
					{
						words: 'no interface definition',
						swatch: (lx: number, ly: number) =>
							`<rect x="${lx + 0.5}" y="${ly - MARK / 2 + 0.5}" width="${MARK - 1}" height="${MARK - 1}" fill="${c.untyped}" stroke="${t.borderStrong}" stroke-width="1"/>`
					}
				]
			: [])
	];
	let lx = MARGIN;
	let ly = bottom + 22;
	for (const { words, swatch } of legend) {
		const w = (swatch ? MARK + 6 : 0) + measure(words, F.legend);
		if (lx > MARGIN && lx + w > width) {
			lx = MARGIN;
			ly += 24;
		}
		if (swatch) body.push(swatch(lx, ly));
		body.push(text(lx + (swatch ? MARK + 6 : 0), ly, words, F.legend, t.text2));
		width = Math.max(width, lx + w);
		lx += w + 18;
	}

	width = Math.ceil(width + MARGIN);
	const height = Math.ceil(ly + 12 + MARGIN);
	return {
		svg: [
			`<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${UI_FONT}">`,
			`<title>${escapeXml(title)}</title>`,
			...(options.fontFaces ? [`<style>${options.fontFaces}</style>`] : []),
			...(options.background === false ? [] : [rect(0, 0, width, height, ground)]),
			...body,
			'</svg>'
		].join('\n'),
		width,
		height
	};
}

/** Text that reads upwards, from (x, y) or about it. */
function upright(
	x: number,
	y: number,
	words: string,
	font: FontSpec,
	fill: string,
	anchor: 'start' | 'middle' = 'start'
): string {
	return `<g transform="translate(${x} ${y}) rotate(-90)">${text(0, 0, words, font, fill, anchor)}</g>`;
}
