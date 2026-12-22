/**
 * The toolkit's findings as the app's diagnostics: severities mapped, byte
 * positions turned into the app's spans (via `offsets.ts`, and back through
 * the repair when a unit didn't parse), and the noise a syntax error causes
 * kept out of the way while someone is typing:
 *
 * - **Parse errors** become the file's syntax errors. A parse error within
 *   two lines after another one in the same file is the parser recovering
 *   from the first, so only the first is shown.
 * - **Follow-on findings.** A unit that doesn't parse is repaired by cutting
 *   out the broken member and closing open bodies (`lenientSources`), which
 *   can move or drop declarations: other files then report their names as
 *   unresolved (an unclosed `{` gave 40 such warnings on the demo). While any
 *   file has a syntax error, an "unresolved reference" to a name written in
 *   a file with a syntax error is hidden, and so is a finding in text the
 *   repair put in (`host.ts` repairs a file from its text as it last parsed
 *   where it can); the first syntax error says how many were hidden.
 * - **Severities.** A name that doesn't resolve is an error (KerML 8.2.3.5.1:
 *   the text "fails with a name resolution error"), though the toolkit calls
 *   it a warning: a model with dangling names doesn't read "0 errors". A
 *   circular specialization is allowed (KerML 7.3.2.3, "Specialization
 *   relationships can form cycles"; 8.2.3.5.1) and not shown, though the
 *   toolkit reports it as an error.
 * - **Said twice.** `satisfy spec.lihgt;` is an unresolved name; that it "must
 *   reference a RequirementUsage" too adds nothing, and is not shown.
 * - **Not errors.** `X meta T` and `X @@ T` are about the element X, whatever
 *   it is (KerML 8.2.5.8.1, MetadataAccessExpression), and a connection may be
 *   typed by any association (the standard library's `Flows` does): the
 *   toolkit reports both, the OMG pilot neither.
 * - **Names.** An element the toolkit names by its id (`@1c0f…`) is named as
 *   people write it (`nameOf`).
 */
import type { Diagnostic, Severity, SyntaxError } from '../types';
import type { TkFinding } from './api';
import { BOM_BYTES_MORE } from './bom';
import { toOriginalByte, type UnitInfo } from './model';

export interface Problems {
	syntaxErrors: Map<string, SyntaxError[]>;
	diagnostics: Map<string, Diagnostic[]>;
	/** How many follow-on findings were hidden. */
	hidden: number;
}

/** Lines after a parse error within which another parse error counts as its echo. */
const ECHO_LINES = 2;

export function toProblems(
	parse: TkFinding[],
	session: TkFinding[],
	units: Map<string, UnitInfo>,
	nameOf: (id: string) => string | null = () => null
): Problems {
	const syntaxErrors = new Map<string, SyntaxError[]>();
	const diagnostics = new Map<string, Diagnostic[]>();

	// Parse errors, in the person's text; echoes of an earlier error dropped.
	const byUnit = new Map<string, TkFinding[]>();
	for (const f of parse) {
		if (f.stage !== 'parse') continue;
		const list = byUnit.get(f.unit) ?? [];
		list.push(f);
		byUnit.set(f.unit, list);
	}
	const broken = new Set<string>();
	for (const [path, findings] of byUnit) {
		const unit = units.get(path);
		if (!unit) continue;
		broken.add(path);
		findings.sort((a, b) => a.line - b.line || a.col - b.col);
		const kept: SyntaxError[] = [];
		let lastLine = -Infinity;
		for (const f of findings) {
			if (f.line - lastLine > ECHO_LINES || f.line < lastLine)
				kept.push({ message: f.message, span: spanIn(unit, f, false) });
			lastLine = Math.max(lastLine, f.endLine);
		}
		syntaxErrors.set(path, kept);
	}

	// Names written in the files that don't parse: what a repair may have moved or dropped.
	const brokenWords = new Set<string>();
	for (const path of broken) {
		for (const word of words(units.get(path)!.original.text)) brokenWords.add(word);
	}

	const unresolved = new Set(
		session.filter((f) => UNRESOLVED.test(f.message)).map((f) => `${f.unit}:${f.line}`)
	);

	let hidden = 0;
	for (const f of session) {
		const unit = units.get(f.unit);
		if (!unit) continue;
		if (broken.size && f.stage === 'referential' && followsFromRepair(f, unit, brokenWords)) {
			hidden++;
			continue;
		}
		// About text the repair put in, not the person's: hidden too.
		if (unit.repair?.isInserted(unit.repaired.byteOfLineCol(f.line, f.col))) {
			hidden++;
			continue;
		}
		if (CIRCULAR.test(f.message) || TYPED_BY_ASSOCIATION.test(f.message)) continue;
		if (WRONG_REFERENCE.test(f.message)) {
			let said = false;
			for (let line = f.line; line <= f.endLine; line++)
				said ||= unresolved.has(`${f.unit}:${line}`);
			if (said) continue;
		}
		if (aboutMetadata(f, unit)) continue;
		const diagnostic: Diagnostic = {
			file: unit.path,
			span: spanIn(unit, f, true),
			severity: UNRESOLVED.test(f.message) ? 'error' : severityOf(f.severity),
			code: f.stage,
			message: named(f.message, nameOf)
		};
		const list = diagnostics.get(unit.path) ?? [];
		list.push(diagnostic);
		diagnostics.set(unit.path, list);
	}

	if (hidden) {
		const first = [...syntaxErrors.values()].flat()[0];
		if (first)
			first.message += ` (${hidden} follow-on ${hidden === 1 ? 'problem is' : 'problems are'} hidden until this is fixed)`;
	}
	return { syntaxErrors, diagnostics, hidden };
}

/** A finding's range in the person's text; `repaired` when it is in the session's text. */
function spanIn(unit: UnitInfo, f: TkFinding, repaired: boolean) {
	if (repaired) {
		const start = toOriginalByte(unit, unit.repaired.byteOfLineCol(f.line, f.col));
		const end = toOriginalByte(unit, unit.repaired.byteOfLineCol(f.endLine, f.endCol));
		return unit.original.spanOfBytes(start, Math.max(start, end));
	}
	// Parse errors are in the text as given (a byte-order mark as a space: two bytes fewer on line 1).
	const more = (line: number) => (unit.bom && line === 1 ? BOM_BYTES_MORE : 0);
	const start = unit.original.byteOfLineCol(f.line, f.col + more(f.line));
	const end = unit.original.byteOfLineCol(f.endLine, f.endCol + more(f.endLine));
	return unit.original.spanOfBytes(start, Math.max(start, end));
}

/** A name that doesn't resolve (`unresolved reference \`Nope\``). */
const UNRESOLVED = /^unresolved reference `/;
/** A specialization cycle, which KerML allows. */
const CIRCULAR = /circular specialization/i;

/** `satisfy x;` where x is no requirement: also said of an x that doesn't resolve. */
const WRONG_REFERENCE = /^\w+Usage must reference an? \w+/;
/** `connection : HappensDuring connect a to b;` */
const TYPED_BY_ASSOCIATION =
	/must be typed by AssociationStructure; the declared type is an? Association\b/;

/** A finding that takes X in `X meta T` or `X @@ T` for a feature, or doesn't know what `(X meta T).isAbstract` is. */
function aboutMetadata(f: TkFinding, unit: UnitInfo): boolean {
	const { text } = unit.repaired;
	const at = unit.repaired.offsetOf(f.line, f.col, 'byte');
	if (/must name a feature \[validateFeatureReferenceExpression/.test(f.message))
		return /^[\w:.']*(?:'[^']*')?\s*(?:@@|meta\b)/.test(text.slice(at, at + 200));
	return (
		UNRESOLVED.test(f.message) &&
		/\bmeta\s+[\w:']+\s*\)\s*\.\s*$/.test(text.slice(Math.max(0, at - 200), at))
	);
}

/** `@<id>` in a message, as the element's name. */
function named(message: string, nameOf: (id: string) => string | null): string {
	return message.replace(
		/@([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/g,
		(written, id: string) => {
			const name = nameOf(id);
			return name ?? written;
		}
	);
}

function severityOf(severity: string): Severity {
	return severity === 'error' ? 'error' : severity === 'warning' ? 'warning' : 'note';
}

/**
 * Whether an unresolved reference names something written in a broken file:
 * the name itself, or a name before it in its chain (`fc.motorControl.setPoint`
 * breaks when `fc`'s definition is in the broken file).
 */
function followsFromRepair(f: TkFinding, unit: UnitInfo, brokenWords: Set<string>): boolean {
	const match = /unresolved reference `([^`]+)`/.exec(f.message);
	if (!match) return false;
	const index = unit.repaired;
	const at = index.offsetOf(f.line, f.col, 'byte');
	// The whole reference as written: back over `a.b::'c d'.` from the reported name.
	let start = at;
	while (start > 0 && /[\w.:']/.test(index.text[start - 1]!)) start--;
	const written = index.text.slice(start, at) + match[1]!;
	return written
		.split(/::|\./)
		.map((segment) => segment.replace(/^'|'$/g, ''))
		.some((segment) => brokenWords.has(segment));
}

/** Identifiers and quoted names in a text. */
function words(text: string): Set<string> {
	const out = new Set<string>();
	// A quoted name ends on its line: an apostrophe in a comment doesn't open one.
	for (const m of text.matchAll(/'((?:[^'\\\n]|\\.)*)'|[A-Za-z_][A-Za-z0-9_]*/g))
		out.add(m[1] ?? m[0]);
	return out;
}
