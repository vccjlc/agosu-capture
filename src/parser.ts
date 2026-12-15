// Specifier parser for capture lines. Pure: no Obsidian, no clock, no network.
// Title + optional time / date / repetition / count
// specifiers anywhere in the line; first match of each category wins, later
// ones stay in the title; "\" escapes a word; a second "//" means "only what
// follows is a specifier, everything before it is the literal title".
// "~name" picks the TickTick list (as in TickTick's own quick add); the parser
// only extracts the name, matching it to a real list is the caller's job.

export interface Ymd {
	y: number;
	mo: number; // 1-12
	d: number;
}

export interface Wall extends Ymd {
	h: number;
	mi: number;
}

export interface Parsed {
	title: string;
	date: Ymd;
	h: number;
	mi: number;
	timeExplicit: boolean;
	dateExplicit: boolean;
	rrule: string | null;
	list: string | null; // "~name" that was accepted, without the "~"
	listMiss: string | null; // "~name" the caller did not recognise; it stays in the title
	bumped: boolean; // no time typed and the default time had passed: landed at now + 2 min
	consumed: Consumed[]; // words taken as specifiers, for the preview (information only)
}

export interface Consumed {
	kind: 'date' | 'time' | 'repeat' | 'count' | 'list';
	text: string;
}

export interface ParseOptions {
	defaultHour?: number; // 20
	defaultMinute?: number; // 0
	bumpMinutes?: number; // 2: after the default time a plain task lands now + 2 min
	separator?: string; // "//"
	isList?: (name: string) => boolean; // absent = accept any "~name"
}

type Rep =
	| { kind: 'daily' | 'weekly' | 'monthly' | 'yearly'; interval: number }
	| { kind: 'weekday'; wd: number }
	| { kind: 'nth'; n: number; wd: number };

interface Match<T> {
	len: number;
	value: T;
}

const DAY = 86400000;
const toMs = (d: Ymd): number => Date.UTC(d.y, d.mo - 1, d.d);
const fromMs = (ms: number): Ymd => {
	const t = new Date(ms);
	return { y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate() };
};
export const addDays = (d: Ymd, n: number): Ymd => fromMs(toMs(d) + n * DAY);
export const weekdayOf = (d: Ymd): number => new Date(toMs(d)).getUTCDay(); // 0 = Sunday
export const daysInMonth = (y: number, mo: number): number => new Date(Date.UTC(y, mo, 0)).getUTCDate();
const sameDay = (a: Ymd, b: Ymd): boolean => a.y === b.y && a.mo === b.mo && a.d === b.d;

const WEEKDAYS: Record<string, number> = {
	sun: 0, sunday: 0,
	mon: 1, monday: 1,
	tue: 2, tues: 2, tuesday: 2,
	wed: 3, wednesday: 3,
	thu: 4, thur: 4, thurs: 4, thursday: 4,
	fri: 5, friday: 5,
	sat: 6, saturday: 6,
};

const MONTHS: Record<string, number> = {
	jan: 1, january: 1,
	feb: 2, february: 2,
	mar: 3, march: 3,
	apr: 4, april: 4,
	may: 5,
	jun: 6, june: 6,
	jul: 7, july: 7,
	aug: 8, august: 8,
	sep: 9, sept: 9, september: 9,
	oct: 10, october: 10,
	nov: 11, november: 11,
	dec: 12, december: 12,
};

const NTH: Record<string, number> = {
	first: 1, '1st': 1,
	second: 2, '2nd': 2,
	third: 3, '3rd': 3,
	fourth: 4, '4th': 4,
	last: -1,
};

const UNITS: Record<string, 'daily' | 'weekly' | 'monthly' | 'yearly'> = {
	day: 'daily', days: 'daily',
	week: 'weekly', weeks: 'weekly',
	month: 'monthly', months: 'monthly',
	year: 'yearly', years: 'yearly',
};

const BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

const has = (map: Record<string, unknown>, key: string | undefined): key is string =>
	key !== undefined && Object.prototype.hasOwnProperty.call(map, key);

function cleanTok(raw: string): string {
	return raw.toLowerCase().replace(/[,;!?.]+$/, '');
}

// ---- repetition ---------------------------------------------------------

function matchRep(t: string[], i: number): Match<Rep> | null {
	const a = t[i];
	if (a === 'daily') return { len: 1, value: { kind: 'daily', interval: 1 } };
	if (a !== 'every') return null;
	const b = t[i + 1];
	const c = t[i + 2];
	if (has(UNITS, b)) return { len: 2, value: { kind: UNITS[b]!, interval: 1 } };
	if (b === 'other' && has(UNITS, c)) return { len: 3, value: { kind: UNITS[c]!, interval: 2 } };
	if (b !== undefined && /^\d{1,3}$/.test(b) && has(UNITS, c)) {
		const n = parseInt(b, 10);
		if (n >= 1) return { len: 3, value: { kind: UNITS[c]!, interval: n } };
	}
	if (has(NTH, b) && has(WEEKDAYS, c)) return { len: 3, value: { kind: 'nth', n: NTH[b]!, wd: WEEKDAYS[c]! } };
	if (has(WEEKDAYS, b)) return { len: 2, value: { kind: 'weekday', wd: WEEKDAYS[b]! } };
	return null;
}

// ---- count ("3 times") --------------------------------------------------

function matchCount(t: string[], i: number): Match<number> | null {
	const a = t[i];
	const b = t[i + 1];
	if (a === undefined || !/^\d{1,3}$/.test(a)) return null;
	if (b !== 'times' && b !== 'time') return null;
	const n = parseInt(a, 10);
	return n >= 1 ? { len: 2, value: n } : null;
}

// ---- date ---------------------------------------------------------------

function isYear(tok: string | undefined, today: Ymd): tok is string {
	if (tok === undefined || !/^20\d\d$/.test(tok)) return false;
	return parseInt(tok, 10) >= today.y;
}

function validDate(y: number, mo: number, d: number): boolean {
	return mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(y, mo);
}

/** Next occurrence of day/month strictly after today (handles 29 Feb). */
function nextDayMonth(d: number, mo: number, today: Ymd): Ymd | null {
	for (let y = today.y; y <= today.y + 8; y++) {
		if (!validDate(y, mo, d)) continue;
		const cand = { y, mo, d };
		if (toMs(cand) > toMs(today)) return cand;
	}
	return null;
}

/** Day N of this month if not passed (today counts), else the next month that has it. */
function nextDayOfMonth(d: number, today: Ymd): Ymd | null {
	let y = today.y;
	let mo = today.mo;
	for (let k = 0; k < 14; k++) {
		if (validDate(y, mo, d)) {
			const cand = { y, mo, d };
			if (toMs(cand) >= toMs(today)) return cand;
		}
		mo++;
		if (mo > 12) {
			mo = 1;
			y++;
		}
	}
	return null;
}

function matchDate(t: string[], i: number, today: Ymd): Match<Ymd> | null {
	const a = t[i];
	const b = t[i + 1];
	const c = t[i + 2];
	if (a === undefined) return null;

	// next month -> 1st of next month
	if (a === 'next' && b === 'month') {
		const mo = today.mo === 12 ? 1 : today.mo + 1;
		return { len: 2, value: { y: today.mo === 12 ? today.y + 1 : today.y, mo, d: 1 } };
	}

	// 14.03.2030
	const dotted = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(a);
	if (dotted) {
		const d = parseInt(dotted[1]!, 10);
		const mo = parseInt(dotted[2]!, 10);
		const y = parseInt(dotted[3]!, 10);
		return validDate(y, mo, d) ? { len: 1, value: { y, mo, d } } : null;
	}

	// 14 March 2030 / 2 jan / 2nd jan
	const dayNum = /^(\d{1,2})(?:st|nd|rd|th)?$/.exec(a);
	if (dayNum && has(MONTHS, b)) {
		const d = parseInt(dayNum[1]!, 10);
		const mo = MONTHS[b]!;
		if (isYear(c, today)) {
			const y = parseInt(c, 10);
			if (validDate(y, mo, d)) return { len: 3, value: { y, mo, d } };
		}
		const next = nextDayMonth(d, mo, today);
		if (next) return { len: 2, value: next };
		return null;
	}

	// Jan 2028 -> 1 Jan 2028 ; Jan -> next 1 Jan
	if (has(MONTHS, a)) {
		const mo = MONTHS[a]!;
		if (isYear(b, today)) return { len: 2, value: { y: parseInt(b, 10), mo, d: 1 } };
		const next = nextDayMonth(1, mo, today);
		return next ? { len: 1, value: next } : null;
	}

	if (a === 'today') return { len: 1, value: today };
	if (a === 'tomorrow') return { len: 1, value: addDays(today, 1) };

	// mon / monday -> nearest such weekday, never today
	if (has(WEEKDAYS, a)) {
		const diff = (WEEKDAYS[a]! - weekdayOf(today) + 7) % 7 || 7;
		return { len: 1, value: addDays(today, diff) };
	}

	// 1st / 14th -> that day of this month, or of the next month once passed
	const ord = /^(\d{1,2})(?:st|nd|rd|th)$/.exec(a);
	if (ord) {
		const next = nextDayOfMonth(parseInt(ord[1]!, 10), today);
		return next ? { len: 1, value: next } : null;
	}
	return null;
}

// ---- time ---------------------------------------------------------------

function matchTime(t: string[], i: number): Match<{ h: number; mi: number }> | null {
	const a = t[i];
	if (a === undefined) return null;
	const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(a) ?? /^([01]\d|2[0-3])([0-5]\d)$/.exec(a);
	if (!m) return null;
	return { len: 1, value: { h: parseInt(m[1]!, 10), mi: parseInt(m[2]!, 10) } };
}

// ---- repetition -> start date + RRULE -------------------------------------

function isNthWeekday(d: Ymd, n: number, wd: number): boolean {
	if (weekdayOf(d) !== wd) return false;
	if (n === -1) return d.d + 7 > daysInMonth(d.y, d.mo);
	return Math.ceil(d.d / 7) === n;
}

function alignStart(start: Ymd, rep: Rep): Ymd {
	if (rep.kind !== 'weekday' && rep.kind !== 'nth') return start;
	let cur = start;
	for (let k = 0; k < 400; k++) {
		const ok = rep.kind === 'weekday' ? weekdayOf(cur) === rep.wd : isNthWeekday(cur, rep.n, rep.wd);
		if (ok) return cur;
		cur = addDays(cur, 1);
	}
	return start;
}

function buildRrule(rep: Rep, start: Ymd, count: number | null): string {
	let body: string;
	switch (rep.kind) {
		case 'daily':
			body = `FREQ=DAILY;INTERVAL=${rep.interval}`;
			break;
		case 'weekly':
			body = `FREQ=WEEKLY;INTERVAL=${rep.interval}`;
			break;
		case 'monthly': {
			// 31st = "last day" so shorter months still fire; 29/30 follow TickTick's own rule.
			const day = start.d === 31 ? -1 : start.d;
			body = `FREQ=MONTHLY;INTERVAL=${rep.interval};BYMONTHDAY=${day}`;
			break;
		}
		case 'yearly':
			body = `FREQ=YEARLY;INTERVAL=${rep.interval};BYMONTH=${start.mo};BYMONTHDAY=${start.d}`;
			break;
		case 'weekday':
			body = `FREQ=WEEKLY;WKST=MO;INTERVAL=1;BYDAY=${BYDAY[rep.wd]}`;
			break;
		case 'nth':
			body = `FREQ=MONTHLY;INTERVAL=1;BYDAY=${rep.n}${BYDAY[rep.wd]}`;
			break;
	}
	return `RRULE:${body}${count !== null ? `;COUNT=${count}` : ''}`;
}

// ---- main -----------------------------------------------------------------

/** Index of the last "//" that is a separator (not escaped, not inside a URL).
 *  A "//" inside a token that holds a URL scheme (`https://a//b`, `file:///x`) keeps
 *  its slashes. */
function findSeparator(text: string, sep: string): number {
	let idx = text.lastIndexOf(sep);
	while (idx >= 0) {
		if (isSeparatorAt(text, idx, sep)) return idx;
		idx = idx > 0 ? text.lastIndexOf(sep, idx - 1) : -1;
	}
	return -1;
}

function isSeparatorAt(text: string, idx: number, sep: string): boolean {
	const prev = idx > 0 ? text[idx - 1] : '';
	if (prev === ':' || prev === '\\') return false;
	if (sep !== '//') return true;
	const start = text.slice(0, idx).search(/\S*$/);
	// only the token up to and including this "//" decides: a URL scheme in it = inside a URL
	return !/[a-z][a-z0-9+.-]*:\/\//i.test(text.slice(start, idx + 2));
}

export function parseCapture(text: string, now: Wall, opts: ParseOptions = {}): Parsed {
	const defH = opts.defaultHour ?? 20;
	const defMi = opts.defaultMinute ?? 0;
	const bump = opts.bumpMinutes ?? 2;
	const sep = opts.separator ?? '//';
	const today: Ymd = { y: now.y, mo: now.mo, d: now.d };

	let literal = '';
	let spec = text;
	const sepAt = sep ? findSeparator(text, sep) : -1;
	if (sepAt >= 0) {
		literal = text.slice(0, sepAt).split('\\' + sep).join(sep).trim().replace(/\s+/g, ' ');
		spec = text.slice(sepAt + sep.length);
	}

	const raw = spec.split(/\s+/).filter((s) => s.length > 0);
	const clean = raw.map(cleanTok);
	const keep: (string | null)[] = raw.slice();
	const consumed: Consumed[] = [];
	const consume = (i: number, len: number, kind: Consumed['kind']): void => {
		consumed.push({ kind, text: raw.slice(i, i + len).join(' ') });
		for (let k = i; k < i + len; k++) keep[k] = null;
	};

	let rep: Rep | null = null;
	let count: number | null = null;
	let countAt = -1;
	let date: Ymd | null = null;
	let time: { h: number; mi: number } | null = null;
	let list: string | null = null;
	let listMiss: string | null = null;

	let i = 0;
	while (i < raw.length) {
		if (raw[i]!.startsWith('\\')) {
			keep[i] = raw[i]!.slice(1);
			i++;
			continue;
		}
		// ~name -> list. Must start with a letter, so "~5 min" and "~~struck~~" stay text.
		const lm = /^~(\p{L}.*)$/u.exec(raw[i]!.replace(/[,;!?.]+$/, ''));
		if (lm) {
			if (list === null && listMiss === null) {
				if (!opts.isList || opts.isList(lm[1]!)) {
					list = lm[1]!;
					consume(i, 1, 'list');
				} else {
					listMiss = lm[1]!;
				}
			}
			i++;
			continue;
		}
		const r = matchRep(clean, i);
		if (r) {
			if (!rep) {
				rep = r.value;
				consume(i, r.len, 'repeat');
			}
			i += r.len;
			continue;
		}
		const c = matchCount(clean, i);
		if (c) {
			if (count === null) {
				count = c.value;
				countAt = i;
				consume(i, c.len, 'count');
			}
			i += c.len;
			continue;
		}
		const d = matchDate(clean, i, today);
		if (d) {
			if (!date) {
				date = d.value;
				consume(i, d.len, 'date');
			}
			i += d.len;
			continue;
		}
		const tm = matchTime(clean, i);
		if (tm) {
			if (!time) {
				time = tm.value;
				consume(i, 1, 'time');
			}
			i += 1;
			continue;
		}
		i++;
	}

	// "3 times" only means something next to a repetition; otherwise it is title text.
	if (count !== null && !rep) {
		keep[countAt] = raw[countAt]!;
		keep[countAt + 1] = raw[countAt + 1]!;
		count = null;
		const k = consumed.findIndex((c) => c.kind === 'count');
		if (k !== -1) consumed.splice(k, 1);
	}

	let start: Ymd = date ?? today;
	if (rep) start = alignStart(start, rep);

	let h = defH;
	let mi = defMi;
	let bumped = false;
	if (time) {
		h = time.h;
		mi = time.mi;
	} else if (!rep && sameDay(start, today) && now.h * 60 + now.mi >= defH * 60 + defMi) {
		// Past the default time: a plain task for today lands a moment from now, not born overdue.
		const t = new Date(Date.UTC(now.y, now.mo - 1, now.d, now.h, now.mi + bump));
		start = { y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate() };
		h = t.getUTCHours();
		mi = t.getUTCMinutes();
		bumped = true;
	}

	const rest = keep.filter((s): s is string => s !== null && s.length > 0).join(' ');
	let title = [literal, rest].filter((s) => s.length > 0).join(' ');
	if (!title) title = text.trim().replace(/\s+/g, ' ');

	return {
		title,
		date: start,
		h,
		mi,
		timeExplicit: time !== null,
		dateExplicit: date !== null,
		rrule: rep ? buildRrule(rep, start, count) : null,
		list,
		listMiss,
		bumped,
		consumed,
	};
}

const WD_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MO_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number): string => String(n).padStart(2, '0');

/** "Tue 24 Nov 20:00" (+ year when it is not this year, + "repeats"). */
export function describe(p: Parsed, now: Wall): string {
	const year = p.date.y !== now.y ? ` ${p.date.y}` : '';
	const when = `${WD_SHORT[weekdayOf(p.date)]} ${p.date.d} ${MO_SHORT[p.date.mo - 1]}${year} ${pad(p.h)}:${pad(p.mi)}`;
	return p.rrule ? `${when}, repeats` : when;
}
