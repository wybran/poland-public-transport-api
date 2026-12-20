/** The part of a KV namespace used here (spelled out, the tests have no Worker types). */
type Images = {
	list(options: { prefix: string }): Promise<{ keys: { name: string }[] }>;
	delete(key: string): Promise<void>;
};

/**
 * Deletes posters no place shows any more: replaced, of a deleted place, or uploaded and never saved.
 * Icons stay, they are the panel's library; unused ones are deleted there by hand.
 * shortcut: checks 1000 posters per run, page through the list when there are ever more places than that.
 */
export async function deleteUnusedPosters(images: Images, inUse: (key: string) => Promise<boolean>) {
	const { keys } = await images.list({ prefix: "poster-" });
	for (const { name } of keys) {
		if (!(await inUse(name))) await images.delete(name);
	}
}
