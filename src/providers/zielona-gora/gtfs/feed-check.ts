// No imports: scripts/gtfs/build.ts and `node --test` load this without a bundler.

type Row = Record<string, string | undefined>;

/** What matters when deciding whether a freshly downloaded feed may replace the last good one. */
export type FeedStats = { dates: Set<string>; trips: number };

const iso = (yyyymmdd: string) => `${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}`;

/** Dates (YYYY-MM-DD) on which any service runs, from calendar.txt and calendar_dates.txt. */
export function serviceDates(calendar: Row[], calendarDates: Row[]): Set<string> {
	const weekdays = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
	const byDate = new Map<string, Set<string>>();
	const add = (date: string, id: string) => byDate.set(date, (byDate.get(date) ?? new Set()).add(id));
	for (const row of calendar) {
		const end = new Date(`${iso(row.end_date ?? "")}T00:00:00Z`);
		for (let d = new Date(`${iso(row.start_date ?? "")}T00:00:00Z`); d <= end; d = new Date(d.getTime() + 86_400_000)) {
			if (row[weekdays[d.getUTCDay()] ?? ""] === "1") add(d.toISOString().slice(0, 10), row.service_id ?? "");
		}
	}
	for (const row of calendarDates) {
		const date = iso(row.date ?? "");
		if (row.exception_type === "1") add(date, row.service_id ?? "");
		if (row.exception_type === "2") byDate.get(date)?.delete(row.service_id ?? "");
	}
	return new Set([...byDate].filter(([, ids]) => ids.size > 0).map(([date]) => date));
}

/** A new feed with under this share of the last good one's trips is more likely broken than a smaller network. */
const MIN_TRIP_SHARE = 0.5;

/**
 * Keep the last good feed instead of a fresh one that would leave today without a timetable (one starting in the
 * future, or a broken export) or that lost most of its trips. A last feed that no longer covers today is no
 * better, so then the fresh one wins whatever it is.
 */
export function chooseFeed(fresh: FeedStats, last: FeedStats | undefined, today: string): { use: "fresh" | "last"; reason?: string } {
	if (!last || !last.dates.has(today)) return { use: "fresh" };
	if (!fresh.dates.has(today)) return { use: "last", reason: `the new feed has no service on ${today}` };
	if (fresh.trips < last.trips * MIN_TRIP_SHARE) {
		return { use: "last", reason: `the new feed has ${fresh.trips} trips, the last one ${last.trips}` };
	}
	return { use: "fresh" };
}

/** Today's date in Poland as YYYY-MM-DD. */
export const todayInPoland = (now = new Date()) =>
	new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
