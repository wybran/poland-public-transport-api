import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_PUSHES_PER_RUN, notificationBody, planAlertPush } from "./alert-push-plan.ts";

const DAY = 24 * 60 * 60 * 1000;

test("first run remembers the current list and sends nothing", () => {
	const plan = planAlertPush(["a", "b"], null, 0);
	assert.deepEqual(plan, { send: [], seen: { a: 0, b: 0 }, changed: true });
});

test("a new announcement is sent once", () => {
	const first = planAlertPush(["a", "b"], { a: 0 }, 1000);
	assert.deepEqual(first.send, [1]);
	assert.equal(first.changed, true);
	const again = planAlertPush(["a", "b"], first.seen, 2000);
	assert.deepEqual(again, { send: [], seen: first.seen, changed: false });
});

test("an announcement back after an empty list isn't sent again", () => {
	const empty = planAlertPush([], { a: 0 }, 1000);
	assert.equal(empty.changed, false);
	assert.deepEqual(planAlertPush(["a"], empty.seen, 2000).send, []);
});

test("forgotten after a week away", () => {
	const plan = planAlertPush([], { a: 0 }, 8 * DAY);
	assert.deepEqual(plan, { send: [], seen: {}, changed: true });
});

test("last seen refreshed daily, not every run", () => {
	assert.equal(planAlertPush(["a"], { a: 0 }, DAY - 1).changed, false);
	assert.deepEqual(planAlertPush(["a"], { a: 0 }, DAY).seen, { a: DAY });
});

test("a burst is capped and duplicates in one list count once", () => {
	const plan = planAlertPush(["x", "x", "b", "c", "d"], {}, 0);
	assert.deepEqual(plan.send, [0, 2, 3].slice(0, MAX_PUSHES_PER_RUN));
});

test("long text cut on a word", () => {
	assert.equal(notificationBody("  krótki \n tekst "), "krótki tekst");
	const body = notificationBody(`${"słowo ".repeat(50)}koniec`, 40);
	assert.ok(body.length <= 40);
	assert.ok(body.endsWith("słowo…"));
});
