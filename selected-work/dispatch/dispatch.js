/* Relay. Demo data only. The board treats times as wall times in the dispatcher's day. */
(function (root) {
  'use strict';
  const team = {hold: 'Unassigned', mia: 'Mia Chen', sam: 'Sam Ortiz'};
  const districts = ['North Pier', 'Old Town', 'South Bay', 'Hill Park', 'East Market', 'Cedar Point'];
  function validDay(day) {
    if (!/^(20\d\d)-\d\d-\d\d$/.test(day)) return false;
    const t = new Date(day + 'T12:00:00Z');
    return Number.isFinite(+t) && t.toISOString().slice(0, 10) === day;
  }
  function shift(day, n) {
    if (!validDay(day)) throw Error('Choose a valid day in 2000–2099.');
    const t = new Date(day + 'T12:00:00Z');
    t.setUTCDate(t.getUTCDate() + n);
    return t.toISOString().slice(0, 10);
  }
  function seed(day) {
    const next = validDay(shift(day, 1)) ? shift(day, 1) : shift(day, -1);
    return [
      [1, 'Fern & Field', 1, '10:30', 'hold', 'Drop off', false],
      [2, 'Driftwood Press', 0, '08:30', 'mia', 'Pick up', true],
      [3, 'Bluebird Studio', 3, '12:00', 'mia', 'Drop off', false],
      [4, 'Harbor Coffee', 2, '09:00', 'sam', 'Pick up', true],
      [5, 'Rosehip Bakery', 4, '11:00', 'sam', 'Drop off', false],
      [6, 'Glasshouse', 5, '14:15', 'sam', 'Pick up', false],
      [7, 'Daybreak Books', 0, '08:45', 'hold', 'Pick up', false, next]
    ].map(([id, name, area, time, driver, kind, done, date = day]) =>
      ({id, name, area, time, driver, kind, done, date}));
  }
  function visible(stops, day, filter = 'all') {
    return stops.filter(s => s.date === day && (filter === 'all' ||
      (filter === 'open' && !s.done) || (filter === 'done' && s.done) ||
      (filter === 'hold' && s.driver === 'hold')))
      .sort((a, b) => a.time.localeCompare(b.time) || a.id - b.id);
  }
  function summary(stops, day) {
    const list = visible(stops, day);
    const done = list.filter(s => s.done).length;
    const hold = list.filter(s => s.driver === 'hold').length;
    return {total:list.length, hold, done, active:list.length-hold-done};
  }
  const mins = time => (+time.slice(0, 2)) * 60 + (+time.slice(3));
  function update(stops, change) {
    const source = change.id == null ? null : stops.find(s => s.id === change.id);
    if (change.id != null && !source) throw Error('This stop no longer exists.');
    const next = {...source, ...change};
    next.name = String(next.name || '').trim().replace(/\s+/g, ' ');
    if (!next.name || next.name.length > 55) throw Error('Use a stop name of 1–55 characters.');
    if (!validDay(next.date)) throw Error('Choose a valid date in 2000–2099.');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(next.time) || next.time > '23:30')
      throw Error('Choose a start between midnight and 11:30 PM.');
    if (!Number.isInteger(next.area) || !districts[next.area]) throw Error('Choose a district.');
    if (!Object.hasOwn(team, next.driver)) throw Error('Choose a driver or leave unassigned.');
    if (!['Pick up', 'Drop off'].includes(next.kind)) throw Error('Choose the stop type.');
    if (typeof next.done !== 'boolean') throw Error('Choose the stop status.');
    if (next.done && next.driver === 'hold') throw Error('Assign a driver before completing the stop.');
    if (next.driver !== 'hold') {
      const collision = stops.find(s => s.id !== next.id && s.date === next.date &&
        s.driver === next.driver && Math.abs(mins(s.time) - mins(next.time)) < 30);
      if (collision) throw Error(team[next.driver] + ' has ' + collision.name + ' at ' + collision.time +
        '. Allow 30 minutes per stop or choose another driver.');
    }
    if (source) return stops.map(s => s.id === next.id ? next : s);
    next.id = stops.reduce((max, s) => Math.max(s.id, max), 0) + 1;
    return [...stops, next];
  }
  function csv(stops, day) {
    function quote(x) {
      const v = String(x);
      return '"' + (/^\s*[=+\-@＝＋－＠]/u.test(v) ? "'" : '') + v.replaceAll('"', '""') + '"';
    }
    const header = ['Date', 'Local time', 'Stop', 'District', 'Service', 'Driver', 'Status'];
    const body = visible(stops, day).map(s =>
      [s.date, s.time, s.name, districts[s.area], s.kind, team[s.driver],
        s.done ? 'Complete' : s.driver === 'hold' ? 'Unassigned' : 'Assigned']);
    return [header, ...body].map(row => row.map(quote).join(',')).join('\r\n') + '\r\n';
  }
  const api = {team, districts, validDay, shift, seed, visible, summary, update, csv};
  if (typeof module !== 'undefined') module.exports = api;
  else root.Relay = api;
})(globalThis);
