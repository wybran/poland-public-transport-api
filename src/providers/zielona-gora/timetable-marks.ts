import { decodeEntities } from "../../lib/entities.ts";

// MZK's own trip marks ("B", "k", …) and their legend, as on the paper timetable. Neither GTFS nor any JSON
// endpoint has them, only the server-rendered timetable pages on rj.mzk.zgora.pl — parsed with regexes on their
// markup, like news-parse.ts (no HTMLRewriter: `node --test` must run this).
// /Timetable?stopId=11                                   → buttons per line: routeId and dir (= GTFS direction_id + 1)
// /Timetable?stopId=11&routeId=75749&dir=2&tId=0&date=… → that day's departures, each with its marks, plus the legend

export type StopLine = { line: string; routeId: number; dir: number };
export type MarkedDeparture = { time: string; marks: string[] };
export type LegendEntry = { mark: string; text: string };

const plain = (html: string) => decodeEntities(html.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();

/** Line buttons on a stop's timetable page. */
export const parseStopLines = (html: string): StopLine[] =>
	[...html.matchAll(/linii numer ([^"]+)"[^>]*?routeId=(\d+)[^'"]*?dir=(\d)/g)].map(([, line = "", routeId, dir]) => ({
		line: plain(line),
		routeId: Number(routeId),
		dir: Number(dir),
	}));

/** One day's departures of one line and direction, with marks, and the legend under them. */
export const parseTimetableMarks = (html: string): { departures: MarkedDeparture[]; legend: LegendEntry[] } => {
	const start = html.indexOf('class="tt-deparuters');
	const legendStart = html.indexOf('class="tt-legend"');
	if (start < 0) return { departures: [], legend: [] };
	const table = html.slice(start, legendStart > start ? legendStart : undefined);
	const departures: MarkedDeparture[] = [];
	for (const chunk of table.split('<span class="departure ').slice(1)) {
		const time = chunk.match(/class="minute"[^>]*aria-label="(\d{1,2}:\d{2})"/)?.[1];
		if (!time) continue;
		const marks = [...chunk.matchAll(/<span class="note"[^>]*>([^<]*)<\/span>/g)]
			.map(([, mark = ""]) => plain(mark))
			.filter(Boolean);
		departures.push({ time: time.padStart(5, "0"), marks });
	}
	const legendHtml = legendStart < 0 ? "" : html.slice(legendStart, html.indexOf("</ul>", legendStart));
	const legend = [...legendHtml.matchAll(/<li>\s*<b>([\s\S]*?)<\/b>\s*-?\s*([\s\S]*?)<\/li>/g)]
		.map(([, mark = "", text = ""]) => ({ mark: plain(mark), text: plain(text) }))
		.filter((e) => e.mark && e.text);
	return { departures, legend };
};

/**
 * Hands each scheduled departure its MZK marks, matched by direction and minute (MZK's trip ids aren't GTFS's).
 * Same-minute departures of one direction take them in order. No match → no marks.
 */
export const assignMarks = <T extends { time: string; directionId?: number }>(
	departures: T[],
	byDirection: Map<number, MarkedDeparture[]>,
): (T & { marks: string[] })[] => {
	const queues = new Map<string, string[][]>();
	for (const [directionId, list] of byDirection) {
		for (const d of list) {
			const key = `${directionId}|${d.time}`;
			queues.set(key, [...(queues.get(key) ?? []), d.marks]);
		}
	}
	return departures.map((d) => ({ ...d, marks: queues.get(`${d.directionId ?? 0}|${d.time}`)?.shift() ?? [] }));
};
