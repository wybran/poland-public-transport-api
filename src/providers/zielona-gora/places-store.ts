import { todayInPoland } from "./gtfs/store";
import type { PlaceInput, zPlace, zPlacesResponse, zSharedPlace, zStatsInput } from "./schema/places";
import type { z } from "../../lib/zod";

type Row = {
	id: number;
	kind: PlaceInput["kind"];
	sponsored: number;
	enabled: number;
	title: string;
	category: string | null;
	body: string;
	notice: number;
	points: string;
	icon: string | null;
	poster: string | null;
	poster_alt: string | null;
	action_label: string | null;
	action_url: string | null;
	visible_from: string;
	visible_to: string;
	event_start: string | null;
	event_end: string | null;
	share_key: string;
	pushed_at: string | null;
};

const COLUMNS = [
	"kind", "sponsored", "enabled", "title", "category", "body", "notice", "points", "icon", "poster",
	"poster_alt", "action_label", "action_url", "visible_from", "visible_to", "event_start", "event_end",
] as const;

/** Values in the order of COLUMNS. */
const toValues = (p: PlaceInput) => [
	p.kind, Number(p.sponsored), Number(p.enabled), p.title, p.category, p.body, Number(p.notice),
	JSON.stringify(p.points), p.icon, p.poster, p.posterAlt, p.actionLabel, p.actionUrl, p.visibleFrom,
	p.visibleTo, p.eventStart, p.eventEnd,
];

type SavedPlace = PlaceInput & { id: number; shareKey: string; pushedAt: string | null };

const toSaved = (row: Row): SavedPlace => ({
	id: row.id,
	kind: row.kind,
	sponsored: row.sponsored === 1,
	enabled: row.enabled === 1,
	title: row.title,
	category: row.category,
	body: row.body,
	notice: row.notice === 1,
	points: JSON.parse(row.points),
	icon: row.icon,
	poster: row.poster,
	posterAlt: row.poster_alt,
	actionLabel: row.action_label,
	actionUrl: row.action_url,
	visibleFrom: row.visible_from,
	visibleTo: row.visible_to,
	eventStart: row.event_start,
	eventEnd: row.event_end,
	shareKey: row.share_key,
	pushedAt: row.pushed_at,
});

const imagePath = (key: string | null) => key && `/v1/zg/images/${key}`;

/** What the app gets. */
const toPublic = (p: SavedPlace): z.infer<typeof zPlace> => ({
	id: p.id,
	kind: p.kind,
	sponsored: p.sponsored || p.kind === "ad",
	title: p.title,
	category: p.category,
	body: p.body,
	notice: p.notice,
	points: p.points,
	icon: imagePath(p.icon),
	poster: imagePath(p.poster),
	posterAlt: p.posterAlt,
	action: p.actionLabel && p.actionUrl ? { label: p.actionLabel, url: p.actionUrl } : null,
	visibleTo: p.visibleTo,
	eventStart: p.eventStart,
	eventEnd: p.eventEnd,
});

/** Same rule as in activePlaces. */
export const isActive = (p: SavedPlace) =>
	p.enabled && p.visibleFrom <= todayInPoland() && todayInPoland() <= p.visibleTo;

/** Places the app shows today. */
export async function activePlaces(db: D1Database): Promise<z.infer<typeof zPlacesResponse>["places"]> {
	const { results } = await db
		.prepare("SELECT * FROM places WHERE enabled = 1 AND ?1 BETWEEN visible_from AND visible_to ORDER BY id")
		.bind(todayInPoland())
		.all<Row>();
	return results.map(toSaved).map((p) => ({ ...toPublic(p), shareKey: p.shareKey }));
}

/** The place behind a link, published or not. */
export async function sharedPlace(db: D1Database, key: string): Promise<z.infer<typeof zSharedPlace> | null> {
	const row = await db.prepare("SELECT * FROM places WHERE share_key = ?").bind(key).first<Row>();
	if (!row) return null;
	const place = toSaved(row);
	return { ...toPublic(place), active: isActive(place) };
}

export async function savedPlace(db: D1Database, id: number) {
	const row = await db.prepare("SELECT * FROM places WHERE id = ?").bind(id).first<Row>();
	return row && toSaved(row);
}

export const markPushed = (db: D1Database, id: number, at: string) =>
	db.prepare("UPDATE places SET pushed_at = ? WHERE id = ?").bind(at, id).run();

export async function allPlaces(db: D1Database) {
	const { results } = await db.prepare("SELECT * FROM places ORDER BY id DESC").all<Row>();
	return results.map(toSaved);
}

export async function createPlace(db: D1Database, place: PlaceInput) {
	const { meta } = await db
		.prepare(`INSERT INTO places (${COLUMNS.join(", ")}, share_key)
			VALUES (${COLUMNS.map(() => "?").join(", ")}, lower(hex(randomblob(8))))`)
		.bind(...toValues(place))
		.run();
	return meta.last_row_id;
}

/** false when there is no such place. */
export async function updatePlace(db: D1Database, id: number, place: PlaceInput) {
	const { meta } = await db
		.prepare(`UPDATE places SET ${COLUMNS.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`)
		.bind(...toValues(place), id)
		.run();
	return meta.changes > 0;
}

/** Deletes a place with its statistics. Its poster is deleted by src/admin/clean-images.ts. */
export async function deletePlace(db: D1Database, id: number) {
	const [place] = await db.batch([
		db.prepare("DELETE FROM places WHERE id = ?").bind(id),
		db.prepare("DELETE FROM stats WHERE place_id = ?").bind(id),
	]);
	return (place?.meta.changes ?? 0) > 0;
}

/** Adds an app's report to today's counters. Events of places that don't exist are ignored. */
export async function recordStats(
	db: D1Database,
	client: { platform: string; version: string },
	report: z.infer<typeof zStatsInput>,
) {
	const day = todayInPoland();
	const upsert = "ON CONFLICT DO UPDATE SET count = count + excluded.count";
	const statements = (report.events ?? []).map((event) =>
		db
			.prepare(
				`INSERT INTO stats (day, metric, place_id, platform, version, count)
				SELECT ?, ?, id, ?, ?, ? FROM places WHERE id = ? ${upsert}`,
			)
			.bind(day, event.type, client.platform, client.version, event.count, event.placeId),
	);
	if (report.open) {
		statements.push(
			db
				.prepare(
					`INSERT INTO stats (day, metric, platform, version, count) VALUES (?, 'open', ?, ?, 1) ${upsert}`,
				)
				.bind(day, client.platform, client.version),
		);
	}
	if (statements.length > 0) await db.batch(statements);
}

/** Counters of the last `days` days, today included. */
export async function readStats(db: D1Database, days: number) {
	const today = todayInPoland();
	const from = new Date(Date.parse(today) - (days - 1) * 86_400_000).toISOString().slice(0, 10);
	const [opens, places] = await db.batch([
		db
			.prepare("SELECT day, platform, version, count FROM stats WHERE metric = 'open' AND day >= ? ORDER BY day")
			.bind(from),
		db
			.prepare(
				`SELECT day, place_id AS placeId,
					SUM(CASE metric WHEN 'view' THEN count ELSE 0 END) AS views,
					SUM(CASE metric WHEN 'click' THEN count ELSE 0 END) AS clicks
				FROM stats WHERE place_id > 0 AND day >= ? GROUP BY day, place_id ORDER BY day DESC`,
			)
			.bind(from),
	]);
	return { from, today, opens: opens?.results ?? [], places: places?.results ?? [] };
}

/** Is this image the icon or poster of any saved place? */
export const imageInUse = async (db: D1Database, key: string) =>
	(await db.prepare("SELECT 1 FROM places WHERE icon = ?1 OR poster = ?1 LIMIT 1").bind(key).first()) !== null;
