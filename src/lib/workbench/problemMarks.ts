/** The problems of a file as marks on its text, for the text editor. */
import { byteToUtf16 } from '#lib/project/elements.ts';
import type { Workspace } from '#lib/project/workspace.svelte.ts';

export interface ProblemMark {
	/** Where in the file's text (UTF-16 offsets). */
	from: number;
	to: number;
	severity: 'error' | 'warning' | 'info';
	message: string;
	source: string;
}

/**
 * The marks for `text`, or null when it isn't the text the problems were
 * found in: while typing, their places are of the text before, so the marks
 * there are stay (the editor moves them along) until the model is read again.
 */
export function problemMarks(
	workspace: Workspace,
	path: string,
	text: string | undefined
): ProblemMark[] | null {
	const read = workspace.analysedTexts[path];
	const problems = workspace.problems;
	if (text === undefined || text !== read) return null;
	return problems
		.filter((p) => p.file === path)
		.map((p) => ({
			from: p.span.from ?? byteToUtf16(text, p.span.start_byte),
			to: p.span.to ?? byteToUtf16(text, p.span.end_byte),
			severity: p.severity === 'note' ? 'info' : p.severity,
			message: p.suggestion ? `${p.message}. ${p.suggestion}` : p.message,
			source: p.code
		}));
}
