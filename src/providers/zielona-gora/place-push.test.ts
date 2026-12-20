import assert from "node:assert/strict";
import { test } from "node:test";
import { placeMessage } from "./place-push.ts";

const place = { id: 7, title: "Piekarnia", sponsored: true, shareKey: "0123456789abcdef" };

test("a push goes to the app news topics only, local ones to dev builds, and an ad says it is one", () => {
	const message = placeMessage(place, "Nowe drożdżówki", false);
	assert.equal(
		message.condition,
		"'news-pl' in topics || 'news-en' in topics || 'news-de' in topics || 'news-uk' in topics",
	);
	assert.equal(message.body, "Reklama · Nowe drożdżówki");
	assert.deepEqual(message.data, { place: "0123456789abcdef" });

	const dev = placeMessage({ ...place, sponsored: false }, "Nowe drożdżówki", true);
	assert.equal(dev.body, "Nowe drożdżówki");
	assert.ok(dev.condition?.split(" || ").every((topic) => topic.startsWith("'dev-news-")));
});
