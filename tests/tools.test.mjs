import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

// Run the shipped scripts against a small fake DOM. No microphone or network.
function load(page, globals = {}) {
  const elements = new Map();
  const listeners = {};
  function element(id) {
    if (!elements.has(id)) {
      elements.set(id, {
        value: '0', style: {}, getAttribute(key) { return this[key]; },
        setAttribute(key, value) { this[key] = value; },
      });
    }
    return elements.get(id);
  }
  const addEventListener = (key, handler) => { listeners[key] = handler; };
  const document = { getElementById: element, addEventListener };
  const source = readFileSync(new URL('../' + page + '.html', import.meta.url), 'utf8');
  const context = vm.createContext({
    document, window: { addEventListener }, setTimeout, clearTimeout, ...globals,
  });
  vm.runInContext(source.match(/<script>([\s\S]*?)<\/script>/)[1], context);
  return { context, element, listeners, document };
}

test('absence, zero and a missing score have different denominators', () => {
  const { context: { calculate } } = load('lesson-review');
  const { group, people } = calculate(0, false);
  assert.equal(group.present, 16);
  assert.equal(group.scored, 15);
  assert.equal(group.missing, 1);
  assert.equal(group.average, '3.67');
  assert.equal(people[3].average, '2.00');
  assert.equal(people[5].average, '—');
  assert.equal(people[5].present, 0);
  assert.equal(people[5].missing, 0);
});

test('a reversible correction affects only lesson three and the combined view', () => {
  const { context: { calculate }, element } = load('lesson-review');
  for (let period = 0; period <= 4; period++) {
    const before = calculate(period, false).group;
    const after = calculate(period, true).group;
    assert.equal(before.pct, after.pct);
    assert.equal(after.scored - before.scored, [0, 3].includes(period) ? 1 : 0);
  }
  element('period').value = '3';
  element('period').onchange();
  const original = element('stats').innerHTML;
  element('fix').onclick();
  assert.notEqual(element('stats').innerHTML, original);
  element('fix').onclick();
  assert.equal(element('stats').innerHTML, original);
});

test('the meter distinguishes silence, clipping, noise and usable levels', () => {
  const { context: { evaluate } } = load('mic-check');
  const classify = (voice, peak = 0.2) => evaluate([-55], [voice], peak).result;
  assert.match(classify(-80), /Very little/);
  assert.match(classify(-20, 0.985), /full scale/);
  assert.match(classify(-45), /close to the room/);
  assert.match(classify(-39), /quiet/);
  assert.match(classify(-25), /stands out/);
});

function microphone(getUserMedia) {
  let processor;
  class AudioContext {
    sampleRate = 8000;
    async resume() {}
    async close() {}
    createMediaStreamSource() { return { connect() {} }; }
    createScriptProcessor() { return processor = { connect() {}, disconnect() {} }; }
    createBuffer(channels, length) {
      const samples = new Float32Array(length);
      return { getChannelData: () => samples };
    }
  }
  const page = load('mic-check', { AudioContext, navigator: { mediaDevices: { getUserMedia } } });
  return { ...page, feed(samples) {
    processor.onaudioprocess({ inputBuffer: { getChannelData: () => samples } });
  } };
}

test('a permission response arriving after cancellation releases its track', async () => {
  let resolve, stopped = 0;
  const { element } = microphone(() => new Promise(done => { resolve = done; }));
  const start = element('start').onclick();
  await new Promise(done => setImmediate(done));
  element('clear').onclick();
  resolve({ getTracks: () => [{ stop: () => stopped++ }] });
  await start;
  assert.equal(stopped, 1);
  assert.equal(element('play').hidden, true);
});

test('a full sample stops capture and a hidden tab clears playback', async () => {
  let stopped = 0;
  const track = { stop: () => stopped++ };
  const page = microphone(async () => ({
    getTracks: () => [track], getAudioTracks: () => [track],
  }));
  await page.element('start').onclick();
  const samples = new Float32Array(11 * 8000).fill(0.001);
  samples.fill(0.1, 3 * 8000);
  for (let i = 0; i < samples.length; i += 2048) page.feed(samples.subarray(i, i + 2048));
  assert.equal(stopped, 1);
  assert.match(page.element('details').textContent, /Difference 40.0 dB/);
  assert.equal(page.element('play').hidden, false);
  page.document.hidden = true;
  page.listeners.visibilitychange();
  assert.equal(page.element('play').hidden, true);
  assert.equal(page.element('details').textContent, '');
});

test('denied permission leaves the page ready to retry', async () => {
  const { element } = microphone(async () => { throw new DOMException('Denied', 'NotAllowedError'); });
  await element('start').onclick();
  assert.equal(element('start').disabled, false);
  assert.match(element('note').textContent, /not granted/);
});
