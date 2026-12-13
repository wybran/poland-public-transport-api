import { Hono } from "hono";
import { describeRoute } from "hono-openapi";
import { CACHE, edgeCache } from "../../../lib/cache";
import type { AppEnv } from "../../../lib/env";
import { NotFoundError, UpstreamError } from "../../../lib/errors";
import {
	errorResponses,
	idParam,
	jsonResponse,
	matchesLine,
	query,
	slugParam,
	zDateParam,
	zLineParam,
} from "../../../lib/openapi";
import {
	GtfsStore,
	httpDateToIso,
	normalizeTime,
	todayInPoland,
	toPath,
} from "../gtfs/store";
import { mzkClient } from "../client";
import { lineColors } from "../line-colors";
import { assignMarks, type LegendEntry, type MarkedDeparture } from "../timetable-marks";
import {
	zCalendarResponse,
	zCourseResponse,
	zLineResponse,
	zLinesResponse,
	zScheduleResponse,
	zShapeResponse,
	zTimetableBundleResponse,
} from "../schema/timetable";
import { BUNDLE_FORMAT, GTFS_PATHS } from "../gtfs/files";

/** Longest a schedule waits for MZK's trip marks (cached a day once fetched) before going out without them. */
const MARKS_DEADLINE_MS = 2_500;

/** MZK's marks for one line at a stop on a date, per GTFS direction (MZK's `dir` is direction_id + 1). */
async function timetableMarks(stopId: number, lineNumber: string, date: string, directions: number[]) {
	const route = (await mzkClient.getStopTimetableLines({ stopId })).find(
		(l) => l.line.toUpperCase() === lineNumber,
	);
	if (!route) return null;
	const pages = await Promise.all(
		directions.map(async (directionId) => ({
			directionId,
			page: await mzkClient.getTimetableMarks({ stopId, routeId: route.routeId, dir: directionId + 1, date }),
		})),
	);
	const byDirection = new Map<number, MarkedDeparture[]>(pages.map((p) => [p.directionId, p.page.departures]));
	const legend = new Map<string, LegendEntry>();
	for (const { page } of pages) for (const entry of page.legend) legend.set(entry.mark, entry);
	return { byDirection, legend: [...legend.values()] };
}

/**
 * Scheduled timetable from MZK's GTFS feed (refreshed daily, see scripts/gtfs).
 * Complements the live routes: courseId and stop ids are the same in both.
 */
export const timetable = new Hono<AppEnv>()
	.get(
		"/calendar",
		describeRoute({
			operationId: "getZgCalendar",
			description: "Days covered by the timetable and the day type of each",
			responses: {
				200: jsonResponse(zCalendarResponse, "Timetable validity and day types"),
				502: errorResponses[502],
			},
		}),
		edgeCache(CACHE.DAILY),
		async (c) => {
			const gtfs = new GtfsStore(c.env.ASSETS);
			const [meta, days] = await Promise.all([gtfs.meta(), gtfs.calendar()]);
			return c.json({
				feed: {
					publisher: meta.publisher,
					version: meta.feedVersion,
					validFrom: meta.validFrom,
					validTo: meta.validTo,
					publishedAt: httpDateToIso(meta.sourceLastModified),
					generatedAt: meta.generatedAt,
				},
				days: days.map(({ date, dayType, serviceId }) => ({
					date,
					dayType,
					serviceId,
				})),
			});
		},
	)

	.get(
		"/lines",
		describeRoute({
			operationId: "getZgLines",
			description: "All lines",
			responses: {
				200: jsonResponse(zLinesResponse, "Lines"),
				502: errorResponses[502],
			},
		}),
		edgeCache(CACHE.DAILY),
		async (c) => {
			const lines = await new GtfsStore(c.env.ASSETS).lines();
			return c.json({ lines: lines.map((l) => ({ ...l, ...lineColors(l.name) })) });
		},
	)

	.get(
		"/lines/:lineId",
		describeRoute({
			operationId: "getZgLine",
			description: "Line with its route variants (stop sequences) per direction",
			responses: {
				200: jsonResponse(zLineResponse, "Line details"),
				...errorResponses,
			},
		}),
		edgeCache(CACHE.DAILY),
		slugParam("lineId"),
		async (c) => {
			const { lineId } = c.req.valid("param");
			const line = await new GtfsStore(c.env.ASSETS).line(lineId);
			return c.json({ ...line, ...lineColors(line.name) });
		},
	)

	.get(
		"/stops/:stopId/schedule",
		describeRoute({
			operationId: "getZgStopSchedule",
			description:
				"Full-day scheduled departures from a stop. `?line=27` gives the classic per-line timetable.",
			responses: {
				200: jsonResponse(zScheduleResponse, "Departures for the day"),
				...errorResponses,
			},
		}),
		edgeCache(CACHE.DAILY),
		idParam("stopId"),
		query({ date: zDateParam, line: zLineParam }),
		async (c) => {
			const { stopId } = c.req.valid("param");
			const { line, date: dateParam } = c.req.valid("query");
			const date = dateParam ?? todayInPoland();
			const gtfs = new GtfsStore(c.env.ASSETS);

			const [days, stops, lines] = await Promise.all([
				gtfs.servicesOn(date),
				gtfs.stops(),
				gtfs.lines(),
			]);
			const stop = stops.find((s) => s.id === stopId);
			if (!stop) throw new NotFoundError("Stop not found", "STOP_NOT_FOUND");

			const lineName = new Map(lines.map((l) => [l.id, l.name]));
			const departures = (
				await Promise.all(days.map((d) => gtfs.stopSchedule(d.serviceId, stopId)))
			)
				.flat()
				.filter((d) => matchesLine(line, lineName.get(d.lineId) ?? d.lineId))
				.sort((a, b) => a.time.localeCompare(b.time));

			const rows = departures.map((d) => ({
				...normalizeTime(d.time),
				lineNumber: lineName.get(d.lineId) ?? d.lineId,
				headsign: d.headsign,
				courseId: d.courseId,
				onRequest: d.onRequest,
				dropOffOnly: d.dropOffOnly,
				directionId: d.directionId,
			}));

			// MZK's trip marks for the classic one-line timetable. Best effort: the schedule never waits long
			// for MZK, and never fails because of it.
			const single = line?.size === 1 ? [...line][0] : undefined;
			const directions = [...new Set(rows.map((d) => d.directionId ?? 0))];
			const pending = single
				? timetableMarks(stopId, single, date, directions).catch(() => null)
				: Promise.resolve(null);
			try {
				// Finishes (and fills the upstream cache for the next request) even after the deadline below
				c.executionCtx.waitUntil(pending);
			} catch {
				// No ExecutionContext (tests)
			}
			const marked = await Promise.race([
				pending,
				new Promise<null>((resolve) => setTimeout(() => resolve(null), MARKS_DEADLINE_MS)),
			]);
			const withMarks = assignMarks(rows, marked?.byDirection ?? new Map());
			const used = new Set(withMarks.flatMap((d) => d.marks));

			return c.json({
				date,
				dayTypes: days.map((d) => d.dayType),
				stop: { id: stop.id, name: stop.name },
				departures: withMarks,
				legend: (marked?.legend ?? []).filter((e) => used.has(e.mark)),
			});
		},
	)

	.get(
		"/courses/:courseId",
		describeRoute({
			operationId: "getZgCourse",
			description:
				"Scheduled course (kurs): all stops with times and route geometry. `courseId` comes from /v1/zg/vehicles, departures or schedules.",
			responses: {
				200: jsonResponse(zCourseResponse, "Course"),
				...errorResponses,
			},
		}),
		edgeCache(CACHE.DAILY),
		idParam("courseId"),
		query({ date: zDateParam }),
		async (c) => {
			const { courseId } = c.req.valid("param");
			const date = c.req.valid("query").date ?? todayInPoland();
			const gtfs = new GtfsStore(c.env.ASSETS);

			const days = await gtfs.servicesOn(date);
			for (const day of days) {
				const trip = await gtfs.trip(day.version, courseId);
				if (!trip || trip.serviceId !== day.serviceId) continue;

				const [lines, shape] = await Promise.all([
					gtfs.lines(),
					trip.shapeId ? gtfs.shape(trip.shapeId).catch(() => []) : [],
				]);

				return c.json({
					date,
					dayType: day.dayType,
					courseId: trip.courseId,
					lineNumber:
						lines.find((l) => l.id === trip.lineId)?.name ?? trip.lineId,
					headsign: trip.headsign,
					directionId: trip.directionId,
					shapeId: trip.shapeId,
					stops: trip.stops.map((s, i) => ({
						sequence: i + 1,
						id: s.id,
						name: s.name,
						arrival: normalizeTime(s.arrival),
						departure: normalizeTime(s.departure),
						onRequest: s.onRequest,
						noPickup: s.noPickup,
						noDropOff: s.noDropOff,
					})),
					path: toPath(shape),
				});
			}
			throw new NotFoundError(
				`Course ${courseId} doesn't run on ${date}`,
				"COURSE_NOT_RUNNING",
			);
		},
	)

	.get(
		"/timetable",
		describeRoute({
			operationId: "getZgTimetableBundle",
			description:
				"The whole timetable in one gzipped response, for apps that keep it on the device (offline). Download it again only when `feed.version` in /v1/zg/calendar changes. Supports `If-None-Match` (ETag = format and feed version).",
			responses: {
				200: jsonResponse(zTimetableBundleResponse, "Timetable bundle"),
				502: errorResponses[502],
			},
		}),
		async (c) => {
			const gtfs = new GtfsStore(c.env.ASSETS);
			const etag = `"${BUNDLE_FORMAT}-${(await gtfs.meta()).feedVersion}"`;
			const headers = {
				ETag: etag,
				// Same URL for every feed version — the ETag tells apps whether theirs is current
				"Cache-Control": "public, max-age=3600",
				Vary: "Accept-Encoding",
			};
			if (c.req.header("If-None-Match") === etag) {
				return new Response(null, { status: 304, headers });
			}
			// Pre-gzipped at build time: no CPU spent compressing ~7 MB per request
			const gzip = /\bgzip\b/.test(c.req.header("Accept-Encoding") ?? "");
			const path = gzip ? `${GTFS_PATHS.bundle}.gz` : GTFS_PATHS.bundle;
			const file = await c.env.ASSETS.fetch(`https://assets.local${path}`);
			if (!file.ok) {
				throw new UpstreamError("Timetable bundle not built — run `pnpm gtfs`", {
					code: "TIMETABLE_UNAVAILABLE",
				});
			}
			return new Response(file.body, {
				headers: {
					...headers,
					"Content-Type": "application/json; charset=utf-8",
					...(gzip ? { "Content-Encoding": "gzip" } : {}),
				},
				// Body is already gzip: the runtime must send it as is
				encodeBody: gzip ? "manual" : "automatic",
			});
		},
	)

	.get(
		"/shapes/:shapeId",
		describeRoute({
			operationId: "getZgShape",
			description: "Route geometry for a shapeId from /v1/zg/lines/{lineId}",
			responses: {
				200: jsonResponse(zShapeResponse, "Polyline"),
				...errorResponses,
			},
		}),
		edgeCache(CACHE.DAILY),
		slugParam("shapeId"),
		async (c) => {
			const { shapeId } = c.req.valid("param");
			const shape = await new GtfsStore(c.env.ASSETS).shape(shapeId);
			return c.json({ id: shapeId, path: toPath(shape) });
		},
	);
