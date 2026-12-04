/**
 * Which MZK announcements to push — pure rules, no Worker APIs, so `node --test` can check them.
 *
 * MZK's list has no ids, so an announcement is known by its `key` (a hash of its text, see lib/text-key). We remember every hash
 * seen in the last week (not just the current list): when MZK's list briefly comes back empty or
 * reshuffled, announcements already pushed don't go out a second time.
 */

/** Hash → when it was last in MZK's list (ms). */
export type SeenAlerts = Record<string, number>;

/** Forget an announcement a week after it left the list. */
const FORGET_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
/** Refresh "last seen" at most daily, to keep KV writes low (the cron runs every few minutes). */
const REFRESH_AFTER_MS = 24 * 60 * 60 * 1000;
/** A burst of new announcements is rare; past this many it's likely our state was lost — don't spam. */
export const MAX_PUSHES_PER_RUN = 3;

/**
 * @param hashes the current list's hashes, in MZK's order
 * @param seen the stored state, `null` on the very first run — then everything is remembered, nothing sent
 * @returns indexes (into the current list) to push, the next state, and whether it needs saving
 */
export function planAlertPush(
	hashes: readonly string[],
	seen: SeenAlerts | null,
	now: number,
) {
	const next: SeenAlerts = {};
	let changed = seen === null;
	for (const [hash, at] of Object.entries(seen ?? {})) {
		if (now - at < FORGET_AFTER_MS) next[hash] = at;
		else changed = true;
	}
	const fresh: number[] = [];
	hashes.forEach((hash, index) => {
		const at = next[hash];
		if (at === undefined) {
			if (seen !== null && !fresh.some((i) => hashes[i] === hash)) fresh.push(index);
			changed = true;
			next[hash] = now;
		} else if (now - at >= REFRESH_AFTER_MS) {
			changed = true;
			next[hash] = now;
		}
	});
	return { send: fresh.slice(0, MAX_PUSHES_PER_RUN), seen: next, changed };
}

/** A notification shows a few lines — cut on a word, with an ellipsis. The app shows the full text. */
export function notificationBody(text: string, max = 180) {
	const flat = text.replace(/\s+/g, " ").trim();
	if (flat.length <= max) return flat;
	const cut = flat.slice(0, max - 1);
	const space = cut.lastIndexOf(" ");
	return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,.;:–-]+$/, "")}…`;
}
