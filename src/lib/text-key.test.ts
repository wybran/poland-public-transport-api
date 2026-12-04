import assert from "node:assert/strict";
import { test } from "node:test";
import { textKey } from "./text-key.ts";

test("same text, same key; different text, different key", () => {
	assert.equal(textKey("Objazd linii 27"), textKey("Objazd linii 27"));
	assert.notEqual(textKey("Objazd linii 27"), textKey("Objazd linii 28"));
});

test("short and URL-safe", () => {
	const key = textKey("Zmiana rozkładu jazdy od 1 grudnia — szczegóły na mzk.zgora.pl");
	assert.match(key, /^[0-9a-z]{1,11}$/);
});
