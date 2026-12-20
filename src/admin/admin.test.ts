import assert from "node:assert/strict";
import type { webcrypto } from "node:crypto";
import { test } from "node:test";
import { sign } from "hono/jwt";
import { verifyAccessToken } from "./access-token.ts";
import { deleteUnusedPosters } from "./clean-images.ts";
import { imageKey } from "./image-key.ts";

const TEAM = "https://team.cloudflareaccess.com";
const keyPair = async () => {
	const { privateKey, publicKey } = (await crypto.subtle.generateKey(
		{ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
		true,
		["sign", "verify"],
	)) as webcrypto.CryptoKeyPair;
	const jwk = async (key: webcrypto.CryptoKey) => ({ ...(await crypto.subtle.exportKey("jwk", key)), kid: "k1", alg: "RS256" });
	return { priv: await jwk(privateKey), pub: await jwk(publicKey) };
};

test("only tokens of our Access application get in", async () => {
	const ours = await keyPair();
	const theirs = await keyPair();
	const now = Math.floor(Date.now() / 1000);
	const claims = { iss: TEAM, aud: ["panel"], iat: now, exp: now + 60 };
	const check = async (payload: object, signer = ours) =>
		verifyAccessToken(await sign({ ...payload }, signer.priv, "RS256"), TEAM, "panel", [ours.pub]);

	await check(claims);
	await assert.rejects(check({ ...claims, aud: ["other-app"] }));
	await assert.rejects(check({ ...claims, iss: "https://evil.cloudflareaccess.com" }));
	await assert.rejects(check({ ...claims, exp: now - 60 }));
	await assert.rejects(check(claims, theirs));
	await assert.rejects(verifyAccessToken("not-a-token", TEAM, "panel", [ours.pub]));
});

test("uploaded images: format checked by content, same bytes = same key", async () => {
	const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2]);
	const key = await imageKey(png, "image/png");
	assert.match(key ?? "", /^icon-[0-9a-f]{32}\.png$/);
	assert.equal(await imageKey(png, "image/png"), key);
	assert.equal(await imageKey(png, "image/jpeg"), null);
	assert.equal(await imageKey(new TextEncoder().encode("<svg onload=x>"), "image/png"), null);
});

test("only posters no place shows are deleted", async () => {
	const deleted: string[] = [];
	const images = {
		list: async ({ prefix }: { prefix: string }) => ({
			keys: ["icon-unused", "poster-shown", "poster-old"].filter((k) => k.startsWith(prefix)).map((name) => ({ name })),
		}),
		delete: async (key: string) => void deleted.push(key),
	};
	await deleteUnusedPosters(images, async (key) => key === "poster-shown");
	assert.deepEqual(deleted, ["poster-old"]);
});
