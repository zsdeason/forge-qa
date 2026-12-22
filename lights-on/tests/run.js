/* On a Mac, with nothing installed:
   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc plan.js tests/run.js */
const P = typeof Plan === 'object' ? Plan : require('../plan.js');
const out = typeof print === 'function' ? print : console.log;
let ran = 0, bad = 0;
function test(name, check) {
  ran++;
  try { check(); } catch (e) { bad++; out(`FAILED ${name}: ${e.message}`); }
}
function same(a, b) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} is not ${JSON.stringify(b)}`); }
function ok(yes, why) { if (!yes) throw new Error(why || 'not true'); }
function everyPlan(check) {
  for (const kind in P.KINDS) for (let n = 1; n <= P.KINDS[kind].most; n++) for (const pace of [0, 1, 2]) check(P.make(kind, n, pace), `${kind} ${n} ${pace}`);
}
const day = (y, m, d) => new Date(y, m - 1, d);
const perDay = (steps) => Object.values(steps.reduce((all, x) => ({ ...all, [x.day]: (all[x.day] || 0) + 1 }), {}));

test('no step is longer than ten minutes, and the first one is tiny', () => everyPlan((steps, name) => {
  ok(steps.every((x) => x.minutes >= 2 && x.minutes <= 10), name);
  same(steps[0].minutes, 2);
}));
test('every step reads well and has a way out when you are stuck', () => everyPlan((steps, name) => {
  for (const x of steps) for (const t of [x.text, x.tiny]) ok(/^[A-Z].*[.?"]$/.test(t) && !/undefined|NaN|  |\b1 (?:problems|pages)\b/.test(t), `${name}: ${t}`);
}));
test('every problem and page is in exactly one step', () => {
  for (const kind of ['problems', 'reading']) for (let n = 1; n <= P.KINDS[kind].most; n++) for (const pace of [0, 1, 2]) {
    const counted = P.make(kind, n, pace).filter((x) => x.unit);
    let at = 0;
    for (const x of counted) { at += x.amount; same(x.upTo, at); }
    same(at, n);
  }
});
test('harder homework never gets fewer steps', () => {
  for (const kind in P.KINDS) for (let n = 1; n <= P.KINDS[kind].most; n++) {
    const [easy, okay, hard] = [0, 1, 2].map((pace) => P.make(kind, n, pace).length);
    ok(easy <= okay && okay <= hard, `${kind} ${n}`);
  }
});
test('strange numbers are put right', () => same([0, -5, 'abc', '', 2.6, 1e9].map((n) => P.size('essay', n)), [1, 1, 1, 1, 3, 10]));

test('splitting keeps the same work and the same time', () => everyPlan((steps, name) => {
  for (const x of steps.filter(P.canSplit)) {
    const two = P.split({ ...x, day: 7 });
    same(P.minutes(two), x.minutes);
    ok(two.every((y) => y.day === 7 && y.minutes > 0), name);
    if (x.unit && x.amount > 1) same([two[0].amount + two[1].amount, two[1].upTo], [x.amount, x.upTo]);
  }
}));
test('splitting a counted step says how far each half gets you', () => same(P.split(P.make('problems', 12, 1)[2]).map((x) => x.text),
  ['Do 2 problems. That gets you to 2 of 12. Stuck on one? Circle it and move on.', 'Do 2 problems. That gets you to 4 of 12. Stuck on one? Circle it and move on.']));
test('a step in your own words keeps them, however often you split it', () => {
  const [a] = P.split({ minutes: 10, text: 'Call grandma', done: false });
  same([a.text, P.split(a)[1].text], ['First half: Call grandma', 'Second half: Call grandma']);
});
test('finished and tiny steps stay whole', () => ok(!P.canSplit({ minutes: 2 }) && !P.canSplit({ minutes: 10, done: true })));

test('the last day stays free when there is time', () => {
  const steps = P.spread(P.make('essay', 2, 1), day(2026, 12, 7), day(2026, 12, 11));
  same(perDay(steps), [6, 6, 5]);
  same(steps[steps.length - 1].day, P.dayNumber(day(2026, 12, 9)));
});
test('due tomorrow, today or last week all mean today', () => {
  for (const due of [day(2026, 12, 8), day(2026, 12, 7), day(2026, 12, 1), new Date(NaN)]) same(perDay(P.spread(P.make('reading', 24, 1), day(2026, 12, 7), due)), [5]);
});
test('nothing is planned for the day it is due, or later', () => {
  for (let d = 1; d <= 14; d++) for (const kind in P.KINDS) ok(P.spread(P.make(kind, 5, 1), day(2026, 12, 7), day(2026, 12, 7 + d)).every((x) => x.day >= P.dayNumber(day(2026, 12, 7)) && x.day < P.dayNumber(day(2026, 12, 7 + d))), `${kind} ${d}`);
});
test('a far-off date does not make days with one step', () => ok(perDay(P.spread(P.make('essay', 1, 0), day(2026, 12, 1), day(2027, 1, 30))).every((n) => n >= 2)));
test('steps stay in order and finished ones do not move', () => {
  const steps = P.make('test', 6, 1);
  steps[0].done = true; steps[0].day = 1;
  P.spread(steps, day(2026, 12, 7), day(2026, 12, 12));
  same(steps[0].day, 1);
  ok(steps.slice(1).every((x, i, all) => !i || x.day >= all[i - 1].day));
});
test('clock changes do not add or lose a day', () => same([[2027, 3, 13, 15], [2026, 10, 31, 33]].map(([y, m, a, b]) => P.dayNumber(day(y, m, b)) - P.dayNumber(day(y, m, a))), [2, 2]));
test('late at night is still today', () => same(P.dayNumber(new Date(2026, 11, 7, 23, 30)), P.dayNumber(day(2026, 12, 7))));
test('time is said the way people say it', () => same([1, 35, 60, 95, 121].map(P.say), ['1 minute', '35 minutes', '1 hour', '1 hour 35 minutes', '2 hours 1 minute']));

out(`${ran - bad} of ${ran} passed`);
if (bad) throw new Error(`${bad} failed`);
