import { fcmSender } from "../../lib/fcm";
import { mzkClient } from "./client";
import { notificationBody, planAlertPush, type SeenAlerts } from "./alert-push-plan";

/** Bindings the cron needs; all optional so a deploy without them just skips pushing. */
export type AlertPushEnv = {
	/** KV for the hashes of announcements already seen. */
	ALERTS_STATE?: KVNamespace;
	/** Firebase service account key (JSON) — a secret: `wrangler secret put FIREBASE_SERVICE_ACCOUNT`. */
	FIREBASE_SERVICE_ACCOUNT?: string;
	/** FCM topic the app subscribes to (`alerts`; dev builds use `dev-alerts`). */
	ALERTS_TOPIC?: string;
};

const STATE_KEY = "zg:alerts:seen";

/**
 * Cron: a new MZK announcement → a push to the app's `alerts` topic (Polish, like MZK's text).
 * The first run only remembers the current list. A failed MZK call throws and is retried next run;
 * a failed send is logged and not retried (the announcement is still in the app's list).
 */
export async function pushNewAlerts(env: AlertPushEnv) {
	if (!env.ALERTS_STATE || !env.FIREBASE_SERVICE_ACCOUNT) {
		console.warn("alert push: ALERTS_STATE or FIREBASE_SERVICE_ACCOUNT missing, skipped");
		return;
	}
	const { alerts } = await mzkClient.getAlerts();
	const hashes = alerts.map((alert) => alert.key);
	const seen = await env.ALERTS_STATE.get<SeenAlerts>(STATE_KEY, "json");
	const plan = planAlertPush(hashes, seen, Date.now());

	// Remember first: a crash mid-send must not repeat the pushes on the next run
	if (plan.changed) await env.ALERTS_STATE.put(STATE_KEY, JSON.stringify(plan.seen));

	const send = fcmSender(env.FIREBASE_SERVICE_ACCOUNT);
	const topic = env.ALERTS_TOPIC ?? "alerts";
	for (const index of plan.send) {
		const alert = alerts[index];
		if (!alert) continue;
		const hash = alert.key;
		try {
			await send({
				topic,
				title: "Komunikat MZK",
				body: notificationBody(alert.text),
				// The app finds the announcement by its key (positions shift when MZK edits the list)
				data: { path: `/alert/${alert.key}` },
				collapseId: hash,
			});
			console.log("alert push: sent", { topic, hash });
		} catch (error) {
			console.error("alert push: send failed", { topic, hash, error: String(error) });
		}
	}
}
