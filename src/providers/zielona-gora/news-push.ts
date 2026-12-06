import { fcmSender } from "../../lib/fcm";
import type { AlertPushEnv } from "./alert-push";
import { notificationBody, planAlertPush, type SeenAlerts } from "./alert-push-plan";
import { mzkClient } from "./client";

export type NewsPushEnv = AlertPushEnv & {
	/** "off" stops all fetching of MZK's website: cron and /news (wrangler.jsonc `vars`). */
	NEWS_SCRAPER?: string;
	/** FCM topic for news posts (`mzk-news`; dev builds use `dev-mzk-news`). Separate from alerts so users can mute one. */
	NEWS_TOPIC?: string;
};

const STATE_KEY = "zg:news:seen";

/** Kill switch (wrangler.jsonc `vars`). Typed loosely: generated types pin it to the configured value. */
export const newsScraperOff = (env: { NEWS_SCRAPER?: string }) => env.NEWS_SCRAPER === "off";

/** Must match its entry in wrangler.jsonc `triggers.crons`. */
export const NEWS_CRON = "0 * * * *";

/**
 * Hourly cron: a new post on www.mzk.zgora.pl/aktualnosci → a push to the `mzk-news` topic.
 * Same rules as announcements (planAlertPush), keyed by MZK's post id: the first run only
 * remembers, at most 3 pushes per run, state saved before sending.
 */
export async function pushNewNews(env: NewsPushEnv) {
	if (newsScraperOff(env)) return;
	if (!env.ALERTS_STATE || !env.FIREBASE_SERVICE_ACCOUNT) {
		console.warn("news push: ALERTS_STATE or FIREBASE_SERVICE_ACCOUNT missing, skipped");
		return;
	}
	const { news } = await mzkClient.getNews();
	const seen = await env.ALERTS_STATE.get<SeenAlerts>(STATE_KEY, "json");
	const plan = planAlertPush(news.map((item) => String(item.id)), seen, Date.now());

	if (plan.changed) await env.ALERTS_STATE.put(STATE_KEY, JSON.stringify(plan.seen));

	const send = fcmSender(env.FIREBASE_SERVICE_ACCOUNT);
	const topic = env.NEWS_TOPIC ?? "mzk-news";
	for (const index of plan.send) {
		const item = news[index];
		if (!item) continue;
		try {
			await send({
				topic,
				title: "Aktualności MZK",
				body: notificationBody(item.title),
				data: { path: `/news/${item.slug}`, sourceUrl: item.sourceUrl },
				collapseId: `news-${item.id}`,
			});
			console.log("news push: sent", { topic, id: item.id });
		} catch (error) {
			console.error("news push: send failed", { topic, id: item.id, error: String(error) });
		}
	}
}
