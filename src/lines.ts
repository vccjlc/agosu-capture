/** True when line `index` sits in frontmatter, a fenced code block, or a multi-line
 *  `%% %%` comment, `<!-- -->` comment or `$$ $$` math block. */
export function inCodeOrFrontmatter(lines: string[], index: number): boolean {
	let i = 0;
	if (lines.length > 0 && lines[0]!.trim() === '---') {
		let end = -1;
		for (let k = 1; k < lines.length; k++) {
			if (lines[k]!.trim() === '---') {
				end = k;
				break;
			}
		}
		// Err on the side of privacy until the user finishes the frontmatter.
		if (end === -1 || index <= end) return true;
		i = end + 1;
	}
	let fence: string | null = null;
	let comment = false; // %% ... %%
	let html = false; // <!-- ... -->
	let math = false; // $$ ... $$
	for (; i <= index && i < lines.length; i++) {
		const line = lines[i]!;
		const inside = fence !== null || comment || html || math;
		if (!comment && !html && !math) {
			const m = /^\s*(?:>\s*)*(`{3,}|~{3,})/.exec(line); // A fence in a callout too
			if (m) {
				const mark = m[1]!;
				if (fence === null) {
					fence = mark;
					if (i === index) return true; // the opening fence line itself
				} else if (mark[0] === fence[0] && mark.length >= fence.length) {
					fence = null;
					if (i === index) return true; // the closing fence line itself
				}
				continue;
			}
		}
		if (fence !== null) continue;
		// Block markers here: "%%", "$$", "<!--" OPEN a block only at the start of a line (after
		// whitespace) and when not closed on that line; inline uses never open one. Inside a
		// block, an odd number of "%%" / "$$", or a "-->" not followed by a new "<!--", closes it.
		const before = `${comment}${html}${math}`;
		const t = line.trimStart();
		const open = line.lastIndexOf('<!--');
		const close = line.lastIndexOf('-->');
		if (comment) {
			if (count(line, '%%') % 2 === 1) comment = false;
		} else if (math) {
			if (count(line, '$$') % 2 === 1) math = false;
		} else if (html) {
			if (close !== -1 && close > open) html = false;
		} else if (t.startsWith('%%')) {
			if (count(line, '%%') % 2 === 1) comment = true;
		} else if (t.startsWith('$$')) {
			if (count(line, '$$') % 2 === 1) math = true;
		} else if (t.startsWith('<!--')) {
			if (open > close) html = true;
		}
		// The line that opens or closes a block is part of it.
		if (i === index) return inside || before !== `${comment}${html}${math}`;
	}
	return fence !== null || comment || html || math;
}

function count(s: string, needle: string): number {
	let n = 0;
	for (let k = s.indexOf(needle); k !== -1; k = s.indexOf(needle, k + needle.length)) n++;
	return n;
}
