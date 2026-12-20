import assert from "node:assert/strict";
import { test } from "node:test";
import { zPlaceInput } from "./places.ts";

const place = {
	kind: "event",
	sponsored: false,
	enabled: true,
	title: "Dzień otwarty Wieży Braniborskiej",
	category: null,
	body: "Wstęp wolny.",
	notice: false,
	points: [{ x: 15.5, y: 51.93 }],
	icon: `icon-${"a".repeat(32)}.png`,
	poster: null,
	posterAlt: null,
	actionLabel: "Program",
	actionUrl: "https://example.com/program",
	visibleFrom: "2026-12-20",
	visibleTo: "2026-12-20",
	eventStart: "2026-12-20T10:00",
	eventEnd: "2026-12-20T16:00",
};

/** First invalid field after changing a valid place, or null. */
const invalidField = (change: object) => {
	const result = zPlaceInput.safeParse({ ...place, ...change });
	return result.success ? null : result.error.issues[0]?.path[0];
};

test("accepts a complete place", () => {
	assert.equal(invalidField({}), null);
	assert.equal(invalidField({ notice: true, points: [], icon: null }), null);
});

test("names the field to fix", () => {
	assert.equal(invalidField({ points: [] }), "points");
	assert.equal(invalidField({ icon: null }), "icon");
	assert.equal(invalidField({ icon: `poster-${"a".repeat(32)}.jpg` }), "icon");
	assert.equal(invalidField({ poster: `poster-${"a".repeat(32)}.jpg` }), "posterAlt");
	assert.equal(invalidField({ visibleTo: "2026-12-19" }), "visibleTo");
	assert.equal(invalidField({ visibleFrom: "2026-02-30" }), "visibleFrom");
	assert.equal(invalidField({ eventStart: null, eventEnd: null }), "eventStart");
	assert.equal(invalidField({ eventEnd: "2026-12-20T09:00" }), "eventEnd");
});

test("a button needs a label and an https address", () => {
	assert.equal(invalidField({ actionLabel: null }), "actionUrl");
	assert.equal(invalidField({ actionUrl: null }), "actionUrl");
	assert.equal(invalidField({ actionUrl: "javascript:alert(1)" }), "actionUrl");
	assert.equal(invalidField({ actionUrl: "http://example.com" }), "actionUrl");
	assert.equal(invalidField({ actionLabel: null, actionUrl: null }), null);
});
