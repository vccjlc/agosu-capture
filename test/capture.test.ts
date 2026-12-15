import test from 'node:test';
import assert from 'node:assert/strict';
import { EditorState, Transaction } from '@codemirror/state';
import { findEnterLine } from '../src/detect.ts';
import { inCodeOrFrontmatter } from '../src/lines.ts';
import { prepare, submit, trigger } from '../src/capture.ts';

const clock = new Date('2026-03-28T15:00:00Z');

test('invalid input fails locally before submission', () => {
	assert.throws(() => prepare('  ', 'UTC', clock));
	assert.throws(() => prepare('Buy coffee', 'Unknown/City', clock));
});

test('only Enter at the end of a typed line qualifies', () => {
	const state = EditorState.create({ doc: '// Read' });
	const enter = (event: string, from = 7) => findEnterLine(state.update({
		changes: { from, insert: '\n' }, selection: { anchor: from + 1 },
		annotations: Transaction.userEvent.of(event),
	}));
	assert.equal(enter('input.type')?.text, '// Read');
	assert.equal(enter('input.type', 4), null);
	assert.equal(enter('input.paste'), null);
	assert.equal(enter('input.drop'), null);
	assert.equal(enter('remote'), null);
	assert.equal(trigger.exec('// Read')?.[1], 'Read');
	for (const line of ['///', '  // comment', '//  ', 'a // b']) assert.equal(trigger.test(line), false);
});

test('frontmatter, fences, comments and display math stay local', () => {
	for (const marker of ['---', '```ts', '~~~', '%%', '<!--', '$$']) {
		assert.ok(inCodeOrFrontmatter([marker, '// Read'], 1));
	}
	assert.equal(inCodeOrFrontmatter(['~~~', '~~~', '// Read'], 2), false);
});

test('tomorrow keeps local time across the daylight saving change', () => {
	const { task } = prepare('Buy coffee tomorrow 08:15', 'Europe/Paris', clock);
	assert.equal(task.startDate, '2026-03-29T06:15:00.000+0000');
	assert.equal(task.title, 'Buy coffee');
});

test('a separator protects title words and URLs', () => {
	const { task } = prepare('Tomorrow https://example.org // every Friday 09:00', 'UTC', clock);
	assert.equal(task.title, 'Tomorrow https://example.org');
	assert.match(task.repeatFlag!, /BYDAY=FR/);
});

test('list matching is exact and fails closed before any write', async () => {
	const plan = prepare('Buy rice ~Market', 'UTC', clock);
	for (const rows of [[], [{ id: 'a', name: 'Market' }, { id: 'b', name: 'market' }]]) {
		let writes = 0;
		await assert.rejects(submit(plan, async (_path, data) => {
			if (data) writes++;
			return rows;
		}));
		assert.equal(writes, 0);
	}
	const calls: string[] = [];
	await submit(plan, async (path, data) => {
		calls.push(path);
		if (!data) return [{ id: 'chosen', name: 'Market' }];
		assert.equal(data.projectId, 'chosen');
		assert.equal(data.title, 'Buy rice');
		return { id: 'created' };
	});
	assert.deepEqual(calls, ['/project', '/task']);
});

test('lost receipts never trigger an automatic retry', async () => {
	let writes = 0;
	await assert.rejects(submit(prepare('Read', 'UTC', clock), async () => { writes++; return {}; }));
	assert.equal(writes, 1);
});
