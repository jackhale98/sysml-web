/**
 * Fault trees as a standalone SVG, drawn from the geometry the canvas shows
 * (`faultTreeLayout.ts`): over each tree what the analysis made of it, then
 * its events with their gates and probabilities. Like `svg.ts`, every
 * colour and font is inline, in the light theme unless asked, and without
 * the canvas's selection.
 */
import { escapeXml } from '#lib/dataio/xml.ts';
import { STATUS_LABEL } from '#lib/project/checks.ts';
import {
	FAULT_TREE,
	gateWords,
	probabilityText,
	summaryOf,
	symbolPath,
	type FaultTreeLayout,
	type PlacedEvent
} from '../faultTreeLayout.ts';
import { mixOklab, TOKENS, type Tokens } from './palette.ts';
import {
	approximateMeasure,
	Drawing,
	text,
	UI_FONT,
	type BuiltSvg,
	type FontSpec,
	type Measure,
	type SvgOptions
} from './svg.ts';

const F = {
	name: { size: 12.5, weight: 600 },
	description: { size: 10.5 },
	word: { size: 10.5, weight: 600 },
	probability: { size: 10.5, mono: true },
	vote: { size: 10, weight: 600 },
	summary: { size: 13 },
	verdict: { size: 13, weight: 600 },
	problem: { size: 12 }
} satisfies Record<string, FontSpec>;

/** A line over a tree. */
const LINE = 20;

/** A gate's symbol: as the canvas mixes it. */
export const gateColors = (t: Tokens) => ({
	fill: mixOklab(t.kinds.analysis, t.surface, 0.14),
	stroke: mixOklab(t.kinds.analysis, t.text2, 0.6)
});

export function faultTreeSvg(
	layout: FaultTreeLayout,
	title: string,
	options: SvgOptions = {}
): BuiltSvg {
	const theme = options.theme ?? 'light';
	const t = TOKENS[theme];
	const measure = options.measure ?? approximateMeasure;
	const ground = theme === 'light' ? t.surface : t.bg;
	const line = mixOklab(t.text2, ground, 0.85);
	const { margin } = FAULT_TREE;

	const body: string[] = [];
	let width = layout.width;
	/** How far the lines over the trees so far push them down. */
	let down = 0;
	for (const { drawing, events, links, y } of layout.trees) {
		// Over its top event, where the tree is read from.
		const lines = [
			[
				{ words: summaryOf(drawing), font: F.summary, fill: t.text },
				...(drawing.status
					? [
							{
								words: STATUS_LABEL[drawing.status],
								font: F.verdict,
								fill: { satisfied: t.ok, violated: t.danger, undecided: t.text2 }[drawing.status]
							}
						]
					: [])
			],
			...drawing.problems.map((words) => [{ words, font: F.problem, fill: t.warn }])
		];
		lines.forEach((parts, i) => {
			const widths = parts.map((p) => measure(p.words, p.font));
			const whole = widths.reduce((a, b) => a + b, 0) + 10 * (parts.length - 1);
			let x = Math.max(margin, (events[0]?.cx ?? 0) - whole / 2);
			width = Math.max(width, x + whole + margin);
			parts.forEach((p, k) => {
				body.push(text(x, y + down + LINE * (i + 0.5), p.words, p.font, p.fill));
				x += widths[k]! + 10;
			});
		});
		down += LINE * lines.length + 8;
		body.push(
			`<g transform="translate(0 ${down})">`,
			...links.map((d) => `<path d="${d}" fill="none" stroke="${line}" stroke-width="1.5"/>`),
			...events.map((p) => event(p, t, measure, drawing.status === 'violated')),
			'</g>'
		);
	}
	width = Math.ceil(width);
	const height = Math.ceil(layout.height + down);
	const top = layout.trees[0]?.events[0];
	const out = [
		`<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${UI_FONT}">`,
		`<title>${escapeXml(title)}</title>`,
		...(options.fontFaces ? [`<style>${options.fontFaces}</style>`] : []),
		...(options.background === false
			? []
			: [`<rect width="${width}" height="${height}" fill="${ground}"/>`]),
		...body,
		'</svg>'
	];
	return {
		svg: out.join('\n'),
		width,
		height,
		...(top ? { startX: Math.round(top.cx) } : {})
	};
}

/** An event's box, what it says, and its symbol. */
function event(p: PlacedEvent, t: Tokens, measure: Measure, violated: boolean): string {
	const { boxWidth, boxHeight, symbolHeight } = FAULT_TREE;
	const e = p.event;
	const isTop = e.kind === 'top';
	const over = isTop && violated;
	const gate = gateColors(t);
	const draw = new Drawing(t, measure);
	const room = boxWidth - 23;
	const border = isTop ? 2 : 1.5;
	const out = [
		`<rect x="${p.x + border / 2}" y="${p.y + border / 2}" width="${boxWidth - border}" height="${boxHeight - border}" rx="5" fill="${over ? t.dangerWeak : t.surface}" stroke="${over ? t.danger : isTop ? t.text2 : t.borderStrong}" stroke-width="${border}"${p.repeated ? ' stroke-dasharray="5 4"' : ''}/>`,
		`<path d="${symbolPath(e, p.cx, p.symbolTop)}" fill="${e.gate ? gate.fill : t.surface}" stroke="${e.gate ? gate.stroke : t.text2}" stroke-width="1.5"/>`
	];
	if (e.gate === 'atLeast')
		out.push(
			text(
				p.cx,
				p.symbolTop + symbolHeight - 12.5,
				`${e.k ?? '?'}/${e.inputs.length}`,
				F.vote,
				t.text,
				'middle'
			)
		);

	// The name, at most two lines of what it is, and its figures: in the middle of the box.
	const about = e.description ? draw.wrap(e.description, F.description, room, 2) : [];
	let y = p.y + (boxHeight - (16 + about.length * 13 + 14 + 2)) / 2;
	out.push(text(p.cx, y + 8, draw.fit(e.name, F.name, room), F.name, t.text, 'middle'));
	y += 17;
	for (const words of about) {
		out.push(text(p.cx, y + 6.5, words, F.description, t.text2, 'middle'));
		y += 13;
	}
	y += 1;
	const figures: { text: string; font: FontSpec; fill: string }[] = [
		...(e.gate ? [{ text: gateWords(e), font: F.word, fill: t.text2 }] : []),
		{ text: `P = ${probabilityText(e.probability)}`, font: F.probability, fill: t.text },
		...(p.repeated ? [{ text: 'repeated', font: F.word, fill: t.text2 }] : [])
	];
	const widths = figures.map((f) => measure(f.text, f.font));
	let x = p.cx - (widths.reduce((a, b) => a + b, 0) + 6 * (figures.length - 1)) / 2;
	figures.forEach((f, i) => {
		out.push(text(x, y + 7, f.text, f.font, f.fill));
		x += widths[i]! + 6;
	});
	return out.join('');
}
