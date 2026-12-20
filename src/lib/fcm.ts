/**
 * Firebase Cloud Messaging (HTTP v1) from a Worker, without the Admin SDK:
 * a service account's key signs a JWT (RS256, WebCrypto), Google swaps it for
 * an OAuth token, and one POST sends a message to topics. No device tokens
 * here — the app subscribes itself to topics.
 */

/** The JSON key Firebase gives for a service account (Project settings → Service accounts). */
type ServiceAccount = {
	project_id: string;
	client_email: string;
	private_key: string;
};

/** To one topic, or to topics picked by a condition (`'a' in topics || 'b' in topics`, at most 5). */
export type FcmMessage = ({ topic: string; condition?: never } | { topic?: never; condition: string }) & {
	title: string;
	body: string;
	/** String key/values for the app, e.g. `{ path: "/alert/0" }`. */
	data?: Record<string, string>;
	/** Same id = the newer notification replaces the older one on the device. */
	collapseId?: string;
};

const SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

const base64url = (bytes: ArrayBuffer | Uint8Array | string) => {
	const raw =
		typeof bytes === "string"
			? bytes
			: String.fromCharCode(...new Uint8Array(bytes));
	return btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const pemToDer = (pem: string) =>
	Uint8Array.from(
		atob(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "")),
		(c) => c.charCodeAt(0),
	);

async function accessToken(account: ServiceAccount) {
	const now = Math.floor(Date.now() / 1000);
	const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
	const claims = base64url(
		JSON.stringify({
			iss: account.client_email,
			scope: SCOPE,
			aud: TOKEN_URL,
			iat: now,
			exp: now + 3600,
		}),
	);
	const key = await crypto.subtle.importKey(
		"pkcs8",
		pemToDer(account.private_key),
		{ name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
		false,
		["sign"],
	);
	const signature = await crypto.subtle.sign(
		"RSASSA-PKCS1-v1_5",
		key,
		new TextEncoder().encode(`${header}.${claims}`),
	);
	const res = await fetch(TOKEN_URL, {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
			assertion: `${header}.${claims}.${base64url(signature)}`,
		}),
	});
	if (!res.ok) throw new Error(`FCM auth ${res.status}: ${await res.text()}`);
	return ((await res.json()) as { access_token: string }).access_token;
}

/** A sender for one service account; the OAuth token is fetched once and reused. */
export function fcmSender(serviceAccountJson: string) {
	const account = JSON.parse(serviceAccountJson) as ServiceAccount;
	let token: Promise<string> | undefined;

	return async (message: FcmMessage) => {
		token ??= accessToken(account);
		const res = await fetch(
			`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`,
			{
				method: "POST",
				headers: {
					Authorization: `Bearer ${await token}`,
					"Content-Type": "application/json",
				},
				body: JSON.stringify({
					message: {
						topic: message.topic,
						condition: message.condition,
						notification: { title: message.title, body: message.body },
						data: message.data,
						android: {
							collapse_key: message.collapseId,
							notification: { tag: message.collapseId },
						},
						apns: {
							headers: message.collapseId
								? { "apns-collapse-id": message.collapseId }
								: undefined,
							payload: { aps: { sound: "default" } },
						},
					},
				}),
			},
		);
		if (!res.ok) throw new Error(`FCM send ${res.status}: ${await res.text()}`);
	};
}
