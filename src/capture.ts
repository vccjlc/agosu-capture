import { parseCapture, describe } from './parser.ts';
import { nowWall, toTickTickDate, wallToUtcMs } from './time.ts';

export interface Task {
	title: string;
	projectId?: string;
	startDate: string;
	dueDate: string;
	timeZone: string;
	isAllDay: boolean;
	repeatFlag?: string;
	reminders: string[];
}

// Only explicit column-zero triggers qualify. Ignore slash dividers and quoted code.
export const trigger = /^\/\/(?!\/)\s*(\S.*)$/u;

export function prepare(body: string, timeZone: string, clock = new Date()) {
	const now = nowWall(timeZone, clock);
	const parsed = parseCapture(body, now);
	if (!parsed.title || parsed.listMiss) throw new Error('Empty capture or unknown list');
	const date = toTickTickDate(wallToUtcMs({ ...parsed.date, h: parsed.h, mi: parsed.mi }, timeZone));
	const task: Task = {
		title: parsed.title, startDate: date, dueDate: date, timeZone, isAllDay: false,
		reminders: parsed.bumped ? [] : ['TRIGGER:PT0S'],
	};
	if (parsed.rrule) task.repeatFlag = parsed.rrule;
	return { task, list: parsed.list, preview: [parsed.title, describe(parsed, now), parsed.list ?? 'Inbox'].join(' · ') };
}

type Transport = (path: string, data?: Task) => Promise<unknown>;

export async function submit(plan: ReturnType<typeof prepare>, request: Transport) {
	const task = { ...plan.task };
	if (plan.list) {
		const projects = await request('/project');
		if (!Array.isArray(projects)) throw new Error('Missing lists');
		const matches = projects.filter(p => p.name?.toLowerCase() === plan.list?.toLowerCase());
		if (matches.length !== 1 || !matches[0].id) throw new Error('List missing or ambiguous');
		task.projectId = matches[0].id;
	}
	const created = await request('/task', task);
	if (!created || typeof created !== 'object' || !('id' in created) || !created.id) {
		throw new Error('Missing task receipt');
	}
}
