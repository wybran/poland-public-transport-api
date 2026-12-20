import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../lib/env";
import { verifyAccessToken } from "./access-token";

/**
 * Only requests that went through Cloudflare Access; everyone else gets the same 404 as for an unknown URL.
 * Not configured = closed. `ADMIN_NO_LOGIN=1` in .dev.vars opens the panel on localhost, never set it in production.
 */
export const requireAccess = createMiddleware<AppEnv>(async (c, next) => {
	// Workers Caching sits in front of us and would serve a cached copy without the check
	c.header("Cache-Control", "no-store");
	const { ACCESS_TEAM_DOMAIN, ACCESS_AUD, ADMIN_NO_LOGIN } = c.env;
	if (ADMIN_NO_LOGIN !== "1") {
		const token = c.req.header("Cf-Access-Jwt-Assertion");
		if (!ACCESS_TEAM_DOMAIN || !ACCESS_AUD || !token) return c.notFound();
		try {
			await verifyAccessToken(token, ACCESS_TEAM_DOMAIN, ACCESS_AUD);
		} catch (error) {
			console.warn("admin: Access token refused", String(error));
			return c.notFound();
		}
	}
	await next();
});
