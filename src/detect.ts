// "Did the user just press Enter at the end of a line?" - read from a CodeMirror
// transaction instead of a key event, because Android soft keyboards do not send
// a real Enter key. Depends only on @codemirror/state (testable without a DOM).

import { Transaction } from '@codemirror/state';

export interface EnterHit {
	lineNumber: number; // 1-based line that was just finished
	text: string;
}

/** Only typing counts. Every real Enter carries an "input" user event (CodeMirror's
 *  Enter command, Obsidian's list continuation, Android/IME input). A sync, a file reload
 *  ("set") or another plugin's edit carries none. Obsidian's Vim adapter labels the newline
 *  of normal-mode `o` / `O` "input.type.compose.start" (the first change of a Vim operation;
 *  CodeMirror itself never emits that label), so `o` on an old `//` line does not send, while
 *  Enter typed in insert mode goes through the normal Enter command and still does. */
export function isTypedInput(tr: Transaction): boolean {
	if (!tr.isUserEvent('input')) return false;
	if (tr.isUserEvent('input.paste') || tr.isUserEvent('input.drop')) return false;
	if (tr.isUserEvent('input.type.compose.start')) return false; // Vim normal-mode command
	return true;
}

export function findEnterLine(tr: Transaction): EnterHit | null {
	if (!tr.docChanged) return null;
	if (tr.annotation(Transaction.remote)) return null;
	if (!isTypedInput(tr)) return null;

	let changes = 0;
	let hit: EnterHit | null = null;
	const oldDoc = tr.startState.doc;
	const newDoc = tr.newDoc;
	const head = tr.newSelection.main.head;

	tr.changes.iterChanges((fromA, toA, fromB, toB, inserted) => {
		changes++;
		if (inserted.lines !== 2) return; // exactly one new line
		if (oldDoc.lineAt(fromA).number !== oldDoc.lineAt(toA).number) return; // not a multi-line replace
		// What lands on the fresh line may only be indentation or a continued list bullet.
		if (!/^\s*(?:(?:>\s*)*(?:[-*+]|\d+[.)])?\s*(?:\[.\]\s*)?)?$/.test(inserted.line(2).text)) return;
		if (newDoc.lineAt(toB).to !== toB) return; // Enter in the middle of a line splits it; ignore
		if (head < fromB || head > toB) return; // the cursor must be where the newline went in
		const finished = newDoc.lineAt(fromB + inserted.line(1).length);
		hit = { lineNumber: finished.number, text: finished.text };
	});

	return changes === 1 ? hit : null;
}
