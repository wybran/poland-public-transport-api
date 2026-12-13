import assert from "node:assert/strict";
import { test } from "node:test";
import { assignMarks, parseStopLines, parseTimetableMarks } from "./timetable-marks.ts";

// Trimmed from rj.mzk.zgora.pl (December 2026)
const STOP = `<h5>Linie na tym przystanku:</h5> <button class="route-box-variant-1 me-md-3 " tabindex="0" aria-label="Załaduj odjazdy linii numer 0" role="button" onclick="javascript:window.location='https://rj.mzk.zgora.pl/Timetable?stopId=11&amp;routeId=75757&amp;place=%23routes&amp;dir=1&amp;tId=0&amp;hour=5'"> 0 </button> <button class="route-box-variant-1 me-md-3 active" tabindex="0" aria-label="Załaduj odjazdy linii numer 1" role="button" onclick="javascript:window.location='https://rj.mzk.zgora.pl/Timetable?stopId=11&amp;routeId=75749&amp;place=%23routes&amp;dir=2&amp;tId=0&amp;hour=5'"> 1 </button>`;

const DAY = `<div class="tt-deparuters d-flex align-content-around flex-wrap"> <table class="tt-hidden-table"> <tr> <td colspan="2" class="dayName" aria-label="Odjazdy dla rozkładowego typu dnia: ROBOCZY SZKOLNY"> ROBOCZY SZKOLNY </td> </tr> <tr hour-value="5"> <td class="hour" aria-hidden="true"> 5 </td> <td> <div class="departures">
<span class="departure noactive 541019_0" role="button" onclick="window.location.href='https://rj.mzk.zgora.pl/Trip/Index/5463838?busStopId=11&amp;tId=0&amp;tIdCurr=7400'"> <span class="minute" tabindex="0" aria-label="05:25" > 25 </span> <span class="notes" tabindex="0" > <span class="note" role="button" data-toggle="tooltip" data-placement="top" title="kurs przez ulic&#x119; S&#x142;ubick&#x105;" aria-label="kurs przez ulic&#x119; S&#x142;ubick&#x105;" >B</span> </span> </span>
<span class="departure noactive 541015_0" role="button" onclick="window.location.href='https://rj.mzk.zgora.pl/Trip/Index/5463873?busStopId=11&amp;tId=0&amp;tIdCurr=7400'"> <span class="minute" tabindex="0" aria-label="05:36" > 36 </span> <span class="notes" tabindex="0" > <span class="note" role="button" title="kurs przez ulic&#x119; S&#x142;ubick&#x105;" >B</span> <span class="note" role="button" title="od przystanku Chyn&#xF3;w…" >k</span> </span> </span>
</div> </td> </tr> <tr hour-value="8"> <td class="hour"> 8 </td> <td> <div class="departures">
<span class="departure noactive 541012_0" role="button" onclick="window.location.href='https://rj.mzk.zgora.pl/Trip/Index/5463900?busStopId=11&amp;tId=0'"> <span class="minute" tabindex="0" aria-label="08:08" > 08 </span> </span>
</div> </td> </tr> </table> </div> <div class="tt-legend"> <span class="title" tabindex="0" role="contentinfo">Legenda</span> <div class="spacer-1"></div> <ul> <li><b>B</b> - kurs przez ulic&#x119; S&#x142;ubick&#x105;</li> <li><b>E</b> - kurs do: Jany przez: Kr&#x119;pa, Zawada</li> <li><b>k</b> - od przystanku Chyn&#xF3;w autobus kontynuuje jazd&#x119; jako linia 22 do Kr&#x119;py i Zawady</li> </ul> </div>`;

test("stop page: each line's route id and direction", () => {
	assert.deepEqual(parseStopLines(STOP), [
		{ line: "0", routeId: 75757, dir: 1 },
		{ line: "1", routeId: 75749, dir: 2 },
	]);
});

test("timetable page: marks per departure (several at once) and the legend", () => {
	assert.deepEqual(parseTimetableMarks(DAY), {
		departures: [
			{ time: "05:25", marks: ["B"] },
			{ time: "05:36", marks: ["B", "k"] },
			{ time: "08:08", marks: [] },
		],
		legend: [
			{ mark: "B", text: "kurs przez ulicę Słubicką" },
			{ mark: "E", text: "kurs do: Jany przez: Krępa, Zawada" },
			{ mark: "k", text: "od przystanku Chynów autobus kontynuuje jazdę jako linia 22 do Krępy i Zawady" },
		],
	});
});

test("a page without a timetable gives nothing", () => {
	assert.deepEqual(parseTimetableMarks("<html>Błąd</html>"), { departures: [], legend: [] });
});

test("marks go to departures of the same direction and minute, in order", () => {
	const marked = new Map([
		[1, [{ time: "05:25", marks: ["B"] }, { time: "05:25", marks: ["k"] }]],
		[0, [{ time: "05:30", marks: ["A"] }]],
	]);
	const result = assignMarks(
		[
			{ time: "05:25", directionId: 1 },
			{ time: "05:25", directionId: 1 },
			{ time: "05:30", directionId: 1 },
			{ time: "05:30", directionId: 0 },
		],
		marked,
	);
	assert.deepEqual(result.map((d) => d.marks), [["B"], ["k"], [], ["A"]]);
});
