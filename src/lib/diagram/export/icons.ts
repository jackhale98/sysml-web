/** The icons of element kinds as plain shapes, for pictures drawn without a canvas to read them from. */
import { mount, unmount } from 'svelte';
import { iconOf } from '#lib/ui/kinds.ts';
import type { IconShape } from './svg.ts';

const known = new Map<string, IconShape[] | undefined>();

/** The icon of a kind (Lucide draws it as plain SVG); none where there is no page to draw it on. */
export function iconShapes(kind: string): IconShape[] | undefined {
	if (typeof document === 'undefined') return undefined;
	if (!known.has(kind)) {
		const target = document.createElement('div');
		const icon = mount(iconOf(kind), { target });
		known.set(kind, shapesIn(target));
		void unmount(icon);
	}
	return known.get(kind);
}

function shapesIn(host: Element): IconShape[] | undefined {
	const svg = host.querySelector('svg');
	return (svg &&
		[...svg.children].map((child): IconShape => [
			child.tagName.toLowerCase(),
			Object.fromEntries([...child.attributes].map((a) => [a.name, a.value]))
		])) as IconShape[] | undefined;
}
