/**
 * Downloads MZK Zielona Góra's GTFS feed and turns it into small static JSON
 * files served by the Worker as Static Assets (see wrangler.jsonc "assets").
 *
 *   node scripts/gtfs/build.ts                  # download from MZK
 *   node scripts/gtfs/build.ts --zip feed.zip   # use a local file
 *   node scripts/gtfs/build.ts --out public     # output root (default: public)
 *   node scripts/gtfs/build.ts --cache-dir .gtfs-cache
 *       keep the last downloaded zip there and fall back to it when MZK is
 *       unreachable (their server often times out for non-Polish IPs)
 *
 * Requires Node >= 23.6 (runs TypeScript natively).
 */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import { unzipSync } from "fflate";
import { lineColors } from "../../src/providers/zielona-gora/line-colors.ts";
import {
	BUNDLE_FORMAT,
	BUNDLE_STOP_FLAGS,
	GTFS_PATHS,
	GTFS_SOURCE_URL,
	type GtfsBundle,
	type GtfsCalendarDay,
	type GtfsDeparture,
	type GtfsLine,
	type GtfsLineDetails,
	type GtfsLineVariant,
	type GtfsMeta,
	type GtfsShape,
	type GtfsStop,
	type GtfsStopDirections,
	type GtfsStopLines,
	type GtfsTrip,
	type GtfsTripBucket,
} from "../../src/providers/zielona-gora/gtfs/files.ts";
import { chooseFeed, type FeedStats, serviceDates, todayInPoland } from "../../src/providers/zielona-gora/gtfs/feed-check.ts";
import { parseCsv } from "./csv.ts";

// CI downloads through our Worker's mirror (MZK times out for GitHub's IPs); meta keeps the MZK URL
const DOWNLOAD_URL = process.env.GTFS_URL || GTFS_SOURCE_URL;

const { values: args } = parseArgs({
	options: {
		zip: { type: "string" },
		out: { type: "string", default: "public" },
		"cache-dir": { type: "string" },
	},
});

// ---------- load ----------

type Source = {
	files: Record<string, Uint8Array>;
	etag: string | null;
	lastModified: string | null;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const download = async (): Promise<Omit<Source, "files"> & { zip: Uint8Array }> => {
	const delays = [0, 5_000, 15_000, 30_000];
	let lastError: unknown;
	for (const [attempt, delay] of delays.entries()) {
		await sleep(delay);
		try {
			const res = await fetch(DOWNLOAD_URL, {
				headers: {
					"User-Agent": "poland-public-transport-api GTFS builder",
					"X-Mirror-Token": process.env.GTFS_MIRROR_TOKEN ?? "",
				},
				signal: AbortSignal.timeout(60_000),
			});
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return {
				zip: new Uint8Array(await res.arrayBuffer()),
				etag: res.headers.get("etag"),
				lastModified: res.headers.get("last-modified"),
			};
		} catch (error) {
			lastError = error;
			console.warn(
				`GTFS download attempt ${attempt + 1}/${delays.length} failed:`,
				error instanceof Error ? (error.cause ?? error.message) : error,
			);
		}
	}
	throw new Error("GTFS download failed", { cause: lastError });
};

const loadSource = async (): Promise<Source> => {
	if (args.zip) {
		return {
			files: unzipSync(await readFile(args.zip)),
			etag: null,
			lastModified: null,
		};
	}

	const cacheDir = args["cache-dir"];
	const cachedZip = cacheDir && join(cacheDir, "feed.zip");
	const cachedMeta = cacheDir && join(cacheDir, "feed.json");

	let fresh: Awaited<ReturnType<typeof download>>;
	try {
		fresh = await download();
	} catch (error) {
		if (!cachedZip || !cachedMeta) throw error;
		console.warn(`MZK unreachable — building from cached ${cachedZip}`);
		return readCached(cachedZip, cachedMeta);
	}

	// A new feed must not leave today without a timetable: keep the last good one while it still covers today.
	if (cachedZip && cachedMeta && (await exists(cachedZip))) {
		const last = await readCached(cachedZip, cachedMeta);
		const choice = chooseFeed(feedStats(unzipSync(fresh.zip)), feedStats(last.files), todayInPoland());
		if (choice.use === "last") {
			// Shown as an annotation on the GitHub Actions run
			console.log(`::warning title=GTFS feed not used::Kept the last feed: ${choice.reason}`);
			return last;
		}
	}

	const { zip, etag, lastModified } = fresh;
	if (cachedZip && cachedMeta) {
		await mkdir(cacheDir, { recursive: true });
		await writeFile(cachedZip, zip);
		await writeFile(cachedMeta, JSON.stringify({ etag, lastModified }));
	}
	return { files: unzipSync(zip), etag, lastModified };
};

const exists = (path: string) => readFile(path).then(() => true, () => false);

const readCached = async (zipPath: string, metaPath: string): Promise<Source> => {
	const meta = JSON.parse(await readFile(metaPath, "utf8")) as {
		etag: string | null;
		lastModified: string | null;
	};
	return { files: unzipSync(await readFile(zipPath)), ...meta };
};

const feedStats = (files: Record<string, Uint8Array>): FeedStats => {
	const rows = (name: string) => (files[name] ? parseCsv(new TextDecoder("utf-8").decode(files[name])) : []);
	return {
		dates: serviceDates(rows("calendar.txt"), rows("calendar_dates.txt")),
		trips: rows("trips.txt").length,
	};
};

const source = await loadSource();
const decoder = new TextDecoder("utf-8");
const table = (name: string) => {
	const file = source.files[name];
	if (!file) throw new Error(`${name} missing in GTFS zip`);
	return parseCsv(decoder.decode(file));
};

const agency = table("agency.txt");
const feedInfo = table("feed_info.txt");
const stops = table("stops.txt");
const routes = table("routes.txt");
const trips = table("trips.txt");
const stopTimes = table("stop_times.txt");
const calendar = source.files["calendar.txt"] ? table("calendar.txt") : [];
const calendarDates = source.files["calendar_dates.txt"]
	? table("calendar_dates.txt")
	: [];
const shapes = source.files["shapes.txt"] ? table("shapes.txt") : [];

// ---------- helpers ----------

const isoDate = (yyyymmdd: string) =>
	`${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}`;

/** "18:39:00" → "18:39" */
const hhmm = (time: string) => time.trim().slice(0, 5).padStart(5, "0");

/** MZK service ids look like "<timetableVersion>_<dayType>", e.g. "7387_RO". */
const splitServiceId = (serviceId: string) => {
	const [version = serviceId, dayType = ""] = serviceId.split("_");
	return { version, dayType };
};

/** MZK trip ids are "<timetableVersion>_<courseId>"; courseId matches the live API. */
const courseIdOf = (tripId: string) => Number(tripId.split("_").at(-1));

const naturalCompare = (a: string, b: string) =>
	a.localeCompare(b, "pl", { numeric: true });

// ---------- calendar ----------

const WEEKDAYS = [
	"sunday",
	"monday",
	"tuesday",
	"wednesday",
	"thursday",
	"friday",
	"saturday",
] as const;

const servicesByDate = new Map<string, Set<string>>();
const addService = (date: string, serviceId: string) => {
	const set = servicesByDate.get(date) ?? new Set<string>();
	set.add(serviceId);
	servicesByDate.set(date, set);
};

for (const row of calendar) {
	const start = new Date(`${isoDate(row.start_date ?? "")}T00:00:00Z`);
	const end = new Date(`${isoDate(row.end_date ?? "")}T00:00:00Z`);
	for (let d = start; d <= end; d = new Date(d.getTime() + 86_400_000)) {
		const weekday = WEEKDAYS[d.getUTCDay()];
		if (weekday && row[weekday] === "1") {
			addService(d.toISOString().slice(0, 10), row.service_id ?? "");
		}
	}
}
for (const row of calendarDates) {
	const date = isoDate(row.date ?? "");
	if (row.exception_type === "1") addService(date, row.service_id ?? "");
	if (row.exception_type === "2") servicesByDate.get(date)?.delete(row.service_id ?? "");
}

const calendarDays: GtfsCalendarDay[] = [...servicesByDate]
	.flatMap(([date, ids]) =>
		[...ids].map((serviceId) => ({
			date,
			serviceId,
			...splitServiceId(serviceId),
		})),
	)
	.sort((a, b) => a.date.localeCompare(b.date));

// ---------- stops, routes, trips ----------

const stopName = new Map(stops.map((s) => [s.stop_id ?? "", s.stop_name ?? ""]));

const lines: GtfsLine[] = routes
	.map((r) => ({
		id: r.route_id ?? "",
		name: r.route_short_name || r.route_long_name || r.route_id || "",
	}))
	.sort((a, b) => naturalCompare(a.name, b.name));

type TripRow = (typeof trips)[number];
const tripById = new Map<string, TripRow>(trips.map((t) => [t.trip_id ?? "", t]));

// stop_times grouped by trip, in sequence order
const stopTimesByTrip = new Map<string, typeof stopTimes>();
for (const st of stopTimes) {
	const list = stopTimesByTrip.get(st.trip_id ?? "") ?? [];
	list.push(st);
	stopTimesByTrip.set(st.trip_id ?? "", list);
}
for (const list of stopTimesByTrip.values()) {
	list.sort((a, b) => Number(a.stop_sequence) - Number(b.stop_sequence));
}

// ---------- outputs ----------

const outFiles = new Map<string, unknown>();
const emit = (path: string, data: unknown) => outFiles.set(path, data);

// trips (bucketed) + stop schedules + line variants
const schedules = new Map<string, GtfsDeparture[]>(); // key: serviceId|stopId
const variants = new Map<string, GtfsLineVariant>(); // key: lineId|dir|shape|stops
const buckets = new Map<string, GtfsTripBucket>();
const allTrips: GtfsTrip[] = [];

for (const [tripId, times] of stopTimesByTrip) {
	const trip = tripById.get(tripId);
	if (!trip) continue;

	const serviceId = trip.service_id ?? "";
	const lineId = trip.route_id ?? "";
	const headsign = trip.trip_headsign ?? "";
	const courseId = courseIdOf(tripId);
	const shapeId = trip.shape_id || null;
	const directionId = Number(trip.direction_id || 0);

	const tripOut: GtfsTrip = {
		courseId,
		serviceId,
		lineId,
		headsign,
		directionId,
		shapeId,
		stops: times.map((st) => ({
			id: Number(st.stop_id),
			name: stopName.get(st.stop_id ?? "") ?? "",
			arrival: hhmm(st.arrival_time ?? ""),
			departure: hhmm(st.departure_time ?? ""),
			onRequest: st.pickup_type === "3" || st.drop_off_type === "3",
			noPickup: st.pickup_type === "1",
			noDropOff: st.drop_off_type === "1",
		})),
	};

	allTrips.push(tripOut);
	const bucketPath = GTFS_PATHS.tripBucket(
		splitServiceId(serviceId).version,
		courseId,
	);
	const bucket = buckets.get(bucketPath) ?? {};
	bucket[courseId] = tripOut;
	buckets.set(bucketPath, bucket);

	for (const stop of tripOut.stops) {
		if (stop.noPickup && stop.noDropOff) continue; // passes without stopping
		const key = `${serviceId}|${stop.id}`;
		const list = schedules.get(key) ?? [];
		list.push({
			time: stop.departure,
			lineId,
			headsign,
			courseId,
			onRequest: stop.onRequest,
			dropOffOnly: stop.noPickup,
			directionId,
		});
		schedules.set(key, list);
	}

	const stopIds = tripOut.stops.map((s) => s.id).join(",");
	const variantKey = `${lineId}|${directionId}|${headsign}|${stopIds}`;
	const variant = variants.get(variantKey);
	if (variant) {
		variant.tripCount++;
	} else {
		variants.set(variantKey, {
			directionId,
			headsign,
			shapeId,
			tripCount: 1,
			// Only real stops: points the bus just passes (no pickup, no drop-off — e.g. a terminus loop's technical
			// platform) aren't shown to passengers.
			stops: tripOut.stops
				.filter((s) => !(s.noPickup && s.noDropOff))
				.map(({ id, name, onRequest, noPickup }) => ({ id, name, onRequest, dropOffOnly: noPickup })),
		});
	}
}

for (const [path, bucket] of buckets) emit(path, bucket);

for (const [key, departures] of schedules) {
	const [serviceId = "", stopId = ""] = key.split("|");
	departures.sort(
		(a, b) => a.time.localeCompare(b.time) || naturalCompare(a.lineId, b.lineId),
	);
	emit(GTFS_PATHS.stopSchedule(serviceId, Number(stopId)), departures);
}

const variantsByLine = new Map<string, GtfsLineVariant[]>();
for (const [key, variant] of variants) {
	const lineId = key.split("|")[0] ?? "";
	const list = variantsByLine.get(lineId) ?? [];
	list.push(variant);
	variantsByLine.set(lineId, list);
}
const lineDetails: GtfsLineDetails[] = [];
for (const line of lines) {
	const details: GtfsLineDetails = {
		...line,
		variants: (variantsByLine.get(line.id) ?? []).sort(
			(a, b) => a.directionId - b.directionId || b.tripCount - a.tripCount,
		),
	};
	emit(GTFS_PATHS.line(line.id), details);
	lineDetails.push(details);
}

// shapes
const shapeById: Record<string, GtfsShape> = {};
const shapePoints = new Map<string, { seq: number; lat: number; lon: number }[]>();
for (const p of shapes) {
	const list = shapePoints.get(p.shape_id ?? "") ?? [];
	list.push({
		seq: Number(p.shape_pt_sequence),
		lat: Number(p.shape_pt_lat),
		lon: Number(p.shape_pt_lon),
	});
	shapePoints.set(p.shape_id ?? "", list);
}
for (const [shapeId, points] of shapePoints) {
	const shape: GtfsShape = points
		.sort((a, b) => a.seq - b.seq)
		.map((p) => [p.lat, p.lon]);
	emit(GTFS_PATHS.shape(shapeId), shape);
	shapeById[shapeId] = shape;
}

const info = feedInfo[0] ?? {};
const meta: GtfsMeta = {
	publisher: agency[0]?.agency_name ?? "",
	feedVersion: info.feed_version ?? "",
	validFrom: isoDate(info.feed_start_date ?? calendarDays[0]?.date.replaceAll("-", "") ?? ""),
	validTo: isoDate(info.feed_end_date ?? calendarDays.at(-1)?.date.replaceAll("-", "") ?? ""),
	sourceUrl: args.zip ? `file:${args.zip}` : GTFS_SOURCE_URL,
	sourceEtag: source.etag,
	sourceLastModified: source.lastModified,
	generatedAt: new Date().toISOString(),
};
emit(GTFS_PATHS.meta, meta);
emit(GTFS_PATHS.calendar, calendarDays);
emit(GTFS_PATHS.lines, lines);

// stop → lines stopping there (boarding or alighting), for map filters
const lineName = new Map(lines.map((l) => [l.id, l.name]));
const linesAtStop = new Map<string, Set<string>>();
for (const [key, departures] of schedules) {
	const stopId = key.split("|")[1] ?? "";
	const set = linesAtStop.get(stopId) ?? new Set<string>();
	for (const d of departures) set.add(lineName.get(d.lineId) ?? d.lineId);
	linesAtStop.set(stopId, set);
}
const stopLines: GtfsStopLines = Object.fromEntries(
	[...linesAtStop].map(([stopId, set]) => [stopId, [...set].sort(naturalCompare)]),
);
emit(GTFS_PATHS.stopLines, stopLines);

// stop → where buses boarding there head, busiest first: "Planetarium → Os. Śląskie" vs "→ Zawadzkiego"
const headsignsAtStop = new Map<string, Map<string, number>>();
for (const [key, departures] of schedules) {
	const stopId = key.split("|")[1] ?? "";
	const counts = headsignsAtStop.get(stopId) ?? new Map<string, number>();
	for (const d of departures) {
		if (!d.dropOffOnly && d.headsign) counts.set(d.headsign, (counts.get(d.headsign) ?? 0) + 1);
	}
	headsignsAtStop.set(stopId, counts);
}
const stopDirections: GtfsStopDirections = Object.fromEntries(
	[...headsignsAtStop].map(([stopId, counts]) => [
		stopId,
		[...counts].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([headsign]) => headsign),
	]),
);
emit(GTFS_PATHS.stopDirections, stopDirections);
const gtfsStops = stops.map(
	(s): GtfsStop => ({
		id: Number(s.stop_id),
		name: s.stop_name ?? "",
		lat: Number(s.stop_lat),
		lon: Number(s.stop_lon),
	}),
);
emit(GTFS_PATHS.stops, gtfsStops);

// ---------- bundle: everything above in one file, for offline apps ----------

/** "25:10" → 1510 */
const minutes = (time: string) => {
	const [h = 0, m = 0] = time.split(":").map(Number);
	return h * 60 + m;
};
const flagsOf = (s: GtfsTrip["stops"][number]) =>
	(s.onRequest ? BUNDLE_STOP_FLAGS.onRequest : 0) |
	(s.noPickup ? BUNDLE_STOP_FLAGS.noPickup : 0) |
	(s.noDropOff ? BUNDLE_STOP_FLAGS.noDropOff : 0);
const publishedAt = source.lastModified ? new Date(source.lastModified) : null;
const bundle: GtfsBundle = {
	format: BUNDLE_FORMAT,
	feed: {
		publisher: meta.publisher,
		version: meta.feedVersion,
		validFrom: meta.validFrom,
		validTo: meta.validTo,
		publishedAt: publishedAt && !Number.isNaN(publishedAt.getTime()) ? publishedAt.toISOString() : null,
		generatedAt: meta.generatedAt,
	},
	days: calendarDays.map(({ date, dayType, serviceId }) => ({ date, dayType, serviceId })),
	stops: gtfsStops.map((s) => ({
		...s,
		lines: stopLines[s.id] ?? [],
		directions: stopDirections[s.id] ?? [],
	})),
	lines: lineDetails.map((l) => ({ ...l, ...lineColors(l.name) })),
	shapes: shapeById,
	trips: allTrips.map((t) => [
		t.courseId,
		t.serviceId,
		t.lineId,
		t.headsign,
		t.directionId,
		t.shapeId,
		t.stops.flatMap((s) => [s.id, minutes(s.arrival), minutes(s.departure), flagsOf(s)]),
	]),
};
emit(GTFS_PATHS.bundle, bundle);

// ---------- write ----------

const outRoot = args.out ?? "public";
await rm(join(outRoot, "gtfs"), { recursive: true, force: true });

let bytes = 0;
for (const [path, data] of outFiles) {
	const file = join(outRoot, path);
	const json = JSON.stringify(data);
	bytes += Buffer.byteLength(json);
	await mkdir(dirname(file), { recursive: true });
	await writeFile(file, json);
	// The bundle is big: also stored gzipped, served as is by the Worker (no compression per request)
	if (path === GTFS_PATHS.bundle) await writeFile(`${file}.gz`, gzipSync(json, { level: 9 }));
}

console.log(
	`GTFS ${meta.feedVersion} (${meta.validFrom} → ${meta.validTo}): ` +
		`${outFiles.size} files, ${(bytes / 1024 / 1024).toFixed(1)} MB → ${outRoot}/gtfs`,
);
console.log(
	`  ${lines.length} lines, ${stops.length} stops, ${trips.length} trips, ` +
		`${schedules.size} stop schedules, ${shapePoints.size} shapes, ${calendarDays.length} calendar days`,
);
