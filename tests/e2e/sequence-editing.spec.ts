import { expect, test, type Locator, type Page } from '@playwright/test';
import { analyze } from './axe';

/** The demo's delivery, drawn. */
async function openSequence(page: Page, phone = false) {
	await page.goto('/p/demo');
	await expect(page.getByRole('status').filter({ hasText: 'Model ready' }).first()).toBeAttached({
		timeout: 30_000
	});
	if (phone)
		await page
			.getByRole('navigation', { name: 'Sections' })
			.getByRole('button', { name: 'Views' })
			.click();
	await page
		.getByRole('button', { name: /^Delivery sequence( Diagram)?$/ })
		.filter({ visible: true })
		.first()
		.click();
	const diagram = page.getByRole('group', { name: 'Delivery sequence diagram' });
	await expect(diagram.getByRole('button', { name: /^Message 1:/ })).toBeVisible({
		timeout: 15_000
	});
	return diagram;
}

/** The names of the messages, top to bottom. */
const names = (diagram: Locator) =>
	diagram
		.getByRole('list', { name: 'Messages, in time order' })
		.getByRole('button')
		.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.name));

const noNewProblems = (page: Page) =>
	expect(page.getByRole('button', { name: 'Problems: 0 errors, 2 warnings' })).toBeVisible({
		timeout: 20_000
	});

test('a message is drawn between two lifelines, changed, moved and deleted', async ({ page }) => {
	const diagram = await openSequence(page);
	const middle = async (name: RegExp) => {
		const box = (await diagram.getByRole('button', { name }).boundingBox())!;
		return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	};
	// From the drone's lifeline to the ground station's, just below the second message.
	const drone = await middle(/^Lifeline «ref part» drone/);
	const station = await middle(/^Lifeline «ref part» groundStation/);
	const y = (await middle(/^Message 2:/)).y + 34;
	await page.mouse.move(drone.x, y);
	await page.mouse.down();
	await page.mouse.move((drone.x + station.x) / 2, y, { steps: 4 });
	await page.mouse.move(station.x + 6, y, { steps: 4 });
	await page.mouse.up();

	const form = page.getByRole('dialog', { name: 'New message' });
	await expect(form.getByRole('combobox', { name: 'From' })).toHaveValue('drone');
	await expect(form.getByRole('combobox', { name: 'To' })).toHaveValue('groundStation');
	await expect(form.getByRole('combobox', { name: 'When' })).toHaveValue('uploadPlan');
	await form.getByLabel('Name').fill('confirmPlan');
	await form.getByLabel(/^Carries/).fill('plan accepted');
	await expect(form.getByText('PlanAccepted is new')).toBeVisible();
	await expect(form.getByLabel('SysML that will be written')).toHaveText(
		'item def PlanAccepted; then message confirmPlan of PlanAccepted from drone to groundStation;'
	);
	await form.getByRole('button', { name: 'Add message' }).click();
	const added = diagram.getByRole('button', { name: /^Message 3: confirmPlan of PlanAccepted/ });
	await expect(added).toHaveAttribute('aria-current', 'true');
	await expect(added).toBeFocused();
	await noNewProblems(page);

	// Later with the keyboard, back with the toolbar.
	await page.keyboard.press('Alt+ArrowDown');
	await expect(diagram.getByRole('button', { name: /^Message 4: confirmPlan/ })).toBeFocused();
	const tools = diagram.getByRole('toolbar', { name: 'Diagram tools' });
	await tools.getByRole('button', { name: 'Earlier' }).click();
	await expect(diagram.getByRole('button', { name: /^Message 3: confirmPlan/ })).toBeVisible();

	// Changed: another name, nothing carried, to the operator.
	await diagram.getByRole('button', { name: /^Message 3: confirmPlan/ }).dblclick();
	const edit = page.getByRole('dialog', { name: 'Message confirmPlan' });
	await edit.getByLabel('Name').fill('ready');
	await edit.getByLabel(/^Carries/).fill('');
	await edit.getByRole('combobox', { name: 'To' }).selectOption('operator');
	await edit.getByRole('button', { name: 'Save' }).click();
	const changed = diagram.getByRole('button', {
		name: 'Message 3: ready, from drone to operator'
	});
	await expect(changed).toBeVisible();
	await noNewProblems(page);

	// Deleted from its menu, after a look at what goes; undone in one step.
	await changed.click({ button: 'right' });
	const menu = page.getByRole('menu');
	await expect(menu.getByRole('menuitem', { name: /^Move earlier/ })).toBeVisible();
	await menu.getByRole('menuitem', { name: /^Delete/ }).click();
	const question = page.getByRole('alertdialog', { name: 'Delete this message?' });
	await expect(question).toContainText('then message ready from drone to operator;');
	await question.getByRole('button', { name: 'Delete' }).click();
	await expect.poll(() => names(diagram)).not.toContain('ready');
	await page
		.locator('.toast')
		.filter({ hasText: 'Deleted the message ready' })
		.getByRole('button', { name: 'Undo' })
		.click();
	await expect.poll(async () => (await names(diagram))[2]).toBe('ready');
});

test('a lifeline is added from what the project has, and goes with its messages', async ({
	page
}) => {
	const diagram = await openSequence(page);
	const tools = diagram.getByRole('toolbar', { name: 'Diagram tools' });
	await tools.getByRole('button', { name: 'Lifeline' }).click();
	const form = page.getByRole('dialog', { name: 'Add a lifeline' });
	await form.getByRole('tab', { name: 'Existing' }).click();
	await form.getByRole('searchbox').fill('Battery');
	await form.getByRole('button', { name: /^Battery\b.*part def/ }).click();
	await expect(form.getByLabel('SysML that will be added')).toHaveText(
		'ref part battery : Battery;'
	);
	const accessible = await analyze(page);
	expect(
		accessible.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join()}`)
	).toEqual([]);
	await form.getByRole('button', { name: 'Add', exact: true }).click();
	const battery = diagram.getByRole('button', { name: /^Lifeline «ref part» battery : Battery/ });
	await expect(battery).toHaveAttribute('aria-current', 'true');

	// It is the one a new message starts from.
	await tools.getByRole('button', { name: 'Message' }).click();
	const message = page.getByRole('dialog', { name: 'New message' });
	await expect(message.getByRole('combobox', { name: 'From' })).toHaveValue('battery');
	await message.getByRole('combobox', { name: 'To' }).selectOption('drone');
	await message.getByLabel('Name').fill('lowCharge');
	await message.getByRole('combobox', { name: 'When' }).selectOption('');
	await message.getByRole('button', { name: 'Add message' }).click();
	await expect(diagram.getByRole('button', { name: /^Message 1: lowCharge/ })).toBeVisible();
	await expect(diagram.getByRole('button', { name: /^Message 2: planDelivery/ })).toBeVisible();
	await noNewProblems(page);

	await battery.focus();
	await page.keyboard.press('Delete');
	const question = page.getByRole('alertdialog', { name: 'Delete battery?' });
	await expect(question).toContainText('Deleted battery and its message.');
	await question.getByRole('button', { name: 'Delete' }).click();
	await expect(battery).toHaveCount(0);
	await expect(diagram.getByRole('button', { name: /^Message 1: planDelivery/ })).toBeVisible();
	await noNewProblems(page);
});

test('closing a menu, a question or a form puts the focus back in the diagram', async ({
	page
}) => {
	const failures: string[] = [];
	page.on('pageerror', (error) => failures.push(error.message));
	const diagram = await openSequence(page);
	const message = diagram.getByRole('button', { name: /^Message 2:/ });
	await message.focus();
	await page.keyboard.press('Shift+F10');
	await expect(page.getByRole('menu')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('menu')).toHaveCount(0);
	await expect(message).toBeFocused();

	await page.keyboard.press('Delete');
	const question = page.getByRole('alertdialog');
	await question.getByRole('button', { name: 'Cancel' }).click();
	await expect(question).toHaveCount(0);
	await expect(message).toBeFocused();

	const drone = diagram.getByRole('button', { name: /^Lifeline «ref part» drone/ });
	await drone.focus();
	await page.keyboard.press('F2');
	const rename = page.getByRole('dialog', { name: /^Rename/ });
	await expect(rename).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(rename).toHaveCount(0);
	await expect(drone).toBeFocused();
	expect(failures).toEqual([]);
});

test('an interaction is started from nothing', async ({ page }) => {
	await openSequence(page);
	const explorer = page.getByRole('navigation', { name: 'Explorer' });
	await explorer.getByRole('searchbox').fill('DeliverySequence');
	await explorer.getByRole('button', { name: /^DeliverySequence\b/ }).click();
	await page
		.getByRole('complementary', { name: 'Inspector' })
		.getByRole('button', { name: 'Add inside' })
		.click();
	const add = page.getByRole('dialog');
	await add.getByLabel('Kind').selectOption({ label: 'Interaction' });
	await add.getByLabel('Name').fill('Recall');
	await add.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(
		page.getByRole('complementary', { name: 'Inspector' }).getByRole('heading', { level: 2 })
	).toContainText('Recall');

	await page.getByRole('button', { name: 'New view' }).first().click();
	const view = page.getByRole('dialog', { name: 'New view' });
	await view.getByText('Sequence diagram', { exact: true }).click();
	await view.getByRole('button', { name: 'Next' }).click();
	await view.getByRole('radio', { name: /Recall/ }).check();
	await view.getByRole('button', { name: 'Next' }).click();
	await view.getByRole('button', { name: 'Create' }).click();

	// Nothing in it: it says what to do, step by step.
	const diagram = page.getByRole('group', { name: /diagram$/ });
	await expect(diagram.getByText('Nobody takes part yet.')).toBeVisible({ timeout: 15_000 });
	await diagram.getByRole('button', { name: 'Add a lifeline' }).click();
	const part = page.getByRole('dialog', { name: 'Add a lifeline' });
	await part.getByRole('textbox', { name: /^Name/ }).fill('base');
	await part.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(diagram.getByRole('button', { name: /^Lifeline «ref part» base/ })).toBeVisible();
	await diagram.getByRole('button', { name: 'Add a message' }).click();
	const message = page.getByRole('dialog', { name: 'New message' });
	await expect(message.getByRole('combobox', { name: 'When' })).toHaveCount(0);
	await message.getByLabel('Name').fill('checkRadio');
	await message.getByRole('button', { name: 'Add message' }).click();
	await expect(
		diagram.getByRole('button', { name: 'Message 1: checkRadio, from base to itself' })
	).toBeVisible();
	await noNewProblems(page);
});

test.describe('on a phone', () => {
	test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

	test('a message is added and moved with the toolbar, in a sheet', async ({ page }) => {
		const diagram = await openSequence(page, true);
		await diagram.getByRole('button', { name: /^Message 1:/ }).tap();
		const tools = diagram.getByRole('toolbar', { name: 'Diagram tools' });
		await tools.getByRole('button', { name: 'Message' }).tap();
		const form = page.getByRole('dialog', { name: 'New message' });
		await expect(form.getByRole('combobox', { name: 'When' })).toHaveValue('planDelivery');
		await form.getByLabel('Name').fill('askWeather');
		await form.getByRole('button', { name: 'Add message' }).tap();
		await expect.poll(async () => (await names(diagram))[1]).toBe('askWeather');
		await tools.getByRole('button', { name: 'Later' }).tap();
		await expect.poll(async () => (await names(diagram))[2]).toBe('askWeather');
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
			390
		);
	});
});
