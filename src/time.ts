// Wall-clock <-> UTC helpers for a named time zone. Pure (Intl only).

import type { Wall } from './parser.ts';

function partsAt(tz: string, utcMs: number): Wall & { s: number } {
	const fmt = new Intl.DateTimeFormat('en-GB', {
		timeZone: tz,
		hourCycle: 'h23',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
	});
	const out: Record<string, number> = {};
	for (const p of fmt.formatToParts(new Date(utcMs))) {
		if (p.type !== 'literal') out[p.type] = parseInt(p.value, 10);
	}
	return {
		y: out['year'] ?? 1970,
		mo: out['month'] ?? 1,
		d: out['day'] ?? 1,
		h: out['hour'] ?? 0,
		mi: out['minute'] ?? 0,
		s: out['second'] ?? 0,
	};
}

/** Current wall clock in the given zone. */
export function nowWall(tz: string, at: Date = new Date()): Wall {
	const p = partsAt(tz, at.getTime());
	return { y: p.y, mo: p.mo, d: p.d, h: p.h, mi: p.mi };
}

function offsetMs(tz: string, utcMs: number): number {
	const p = partsAt(tz, utcMs);
	const asUtc = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s);
	return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** UTC instant of a wall-clock time in the given zone (DST-aware). */
export function wallToUtcMs(w: Wall, tz: string): number {
	const guess = Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, 0);
	const first = guess - offsetMs(tz, guess);
	const second = guess - offsetMs(tz, first);
	return second;
}

/** TickTick Open API date: 2026-11-24T19:00:00.000+0000 */
export function toTickTickDate(utcMs: number): string {
	return new Date(utcMs).toISOString().replace(/\.\d{3}Z$/, '.000+0000');
}
