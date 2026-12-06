import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToMarkdown, parseNewsArticle, parseNewsList } from "./news-parse.ts";

// Trimmed from www.mzk.zgora.pl (December 2026)
const LIST = `<div class="news flex"><div class="flex__col"><div class="article"><a href="/aktualnosci/mikolaj-w-autobusie-i1028"><div class="ovh"><figure class="abs"><img loading="lazy" src="/storage/news/mikolaj_2026_bcmntm.jpg" alt="plakat" width="357" height="300" /></figure><time datetime="2026-12-02">02.12.2026</time></div><h3>MIKOŁAJ W AUTOBUSIE</h3></a></div></div><div class="flex__col"><div class="article"><a href="/aktualnosci/zawieszenie-funkcjonowania-przystanku-ketrzynska-i988"><div class="ovh"><figure class="abs"><img loading="lazy" src="/resources/images/nofoto.jpg" alt="x" /></figure><time datetime="2026-03-15">15.03.2026</time></div><h3>Zawieszenie funkcjonowania przystanku "Kętrzyńska"</h3></a></div></div></div>`;

const ARTICLE = `<div class="page"><time datetime="2026-12-02">02.12.2026</time><h2 class="page__hdr">Czasowa zmiana tras linii 10 i 30</h2><figure class="ac"><a href="/storage/news/a.jpg"><img src="/storage/news/a.jpg" alt="" /></a></figure><div class="text"><p style="text-align: justify;">Autobusy linii nr <strong>10 </strong>i <strong>30 </strong>omijają &bdquo;Racula&rdquo;.</p>
<ul><li>10:00 - Agrestowa</li><li>10:25 - <a href="/komunikaty">Komunikaty</a></li></ul></div></div><div id="fb-root"></div><div class="panel">baner</div>`;

test("list: id, slug, absolute urls, no placeholder picture", () => {
	assert.deepEqual(parseNewsList(LIST).news, [
		{
			id: 1028,
			slug: "mikolaj-w-autobusie-i1028",
			title: "MIKOŁAJ W AUTOBUSIE",
			date: "2026-12-02",
			imageUrl: "https://www.mzk.zgora.pl/storage/news/mikolaj_2026_bcmntm.jpg",
			sourceUrl: "https://www.mzk.zgora.pl/aktualnosci/mikolaj-w-autobusie-i1028",
		},
		{
			id: 988,
			slug: "zawieszenie-funkcjonowania-przystanku-ketrzynska-i988",
			title: 'Zawieszenie funkcjonowania przystanku "Kętrzyńska"',
			date: "2026-03-15",
			imageUrl: null,
			sourceUrl: "https://www.mzk.zgora.pl/aktualnosci/zawieszenie-funkcjonowania-przystanku-ketrzynska-i988",
		},
	]);
});

test("article: text as markdown, stops before the side panel", () => {
	const article = parseNewsArticle(ARTICLE, "czasowa-zmiana-tras-linii-10-i-30-i1029");
	assert.equal(article?.id, 1029);
	assert.equal(article?.imageUrl, "https://www.mzk.zgora.pl/storage/news/a.jpg");
	assert.equal(article?.sourceUrl, "https://www.mzk.zgora.pl/aktualnosci/czasowa-zmiana-tras-linii-10-i-30-i1029");
	assert.equal(
		article?.markdown,
		"Autobusy linii nr **10** i **30** omijają „Racula”.\n\n- 10:00 - Agrestowa\n- 10:25 - [Komunikaty](https://www.mzk.zgora.pl/komunikaty)",
	);
});

test("article: the list page (MZK's redirect for an unknown slug) is not an article", () => {
	assert.equal(parseNewsArticle(LIST, "x-i1"), null);
});

test("markdown: headings, line breaks, images", () => {
	assert.equal(
		htmlToMarkdown(`<h3>Uwaga</h3><p>a<br>b <img src="/x.png" alt="mapa"></p>`),
		"### Uwaga\n\na\nb ![mapa](https://www.mzk.zgora.pl/x.png)",
	);
});
