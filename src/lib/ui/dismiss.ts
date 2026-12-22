import type { Attachment } from 'svelte/attachments';

/**
 * Closes a small panel on Escape or a press outside the element it is on
 * (the panel with the button that opens it), giving Escape's focus back to
 * that button.
 */
export function dismiss(isOpen: () => boolean, close: () => void): Attachment<HTMLElement> {
	return (node) => {
		const down = (event: PointerEvent) => {
			if (isOpen() && event.target instanceof Node && !node.contains(event.target)) close();
		};
		const key = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || !isOpen()) return;
			event.stopPropagation();
			event.preventDefault();
			close();
			node.querySelector<HTMLElement>('button')?.focus();
		};
		document.addEventListener('pointerdown', down, true);
		node.addEventListener('keydown', key);
		return () => {
			document.removeEventListener('pointerdown', down, true);
			node.removeEventListener('keydown', key);
		};
	};
}
