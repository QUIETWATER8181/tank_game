import test from 'node:test';
import assert from 'node:assert/strict';
import { createRadio, strikeCallLine, strikeImpactLine, RADIO_LINES } from '../js/three/radio.mjs';

test('the barrage call has a calm line and an in-zone warning', () => {
  assert.match(strikeCallLine(false).text, /五发覆盖/);
  assert.equal(strikeCallLine(false).tone, 'warn');
  const warning = strikeCallLine(true);
  assert.match(warning.text, /覆盖区内/);
  assert.equal(warning.tone, 'bad');
});

test('only the first and last shells of a barrage speak', () => {
  assert.equal(strikeImpactLine(0, 5), RADIO_LINES.firstImpact);
  assert.equal(strikeImpactLine(2, 5), null);
  assert.equal(strikeImpactLine(4, 5), RADIO_LINES.lastImpact);
  assert.equal(strikeImpactLine(0, 0), null);
});

test('the radio falls back to a chirp when speech is unavailable, and stops after dispose', () => {
  const lines = [];
  let chirps = 0;
  const radio = createRadio({ onLine: line => lines.push(line.text), speak: () => false, beep: () => { chirps++; } });
  assert.equal(radio.say(RADIO_LINES.call), false);
  assert.equal(lines.length, 1);
  assert.equal(chirps, 1, 'no fallback chirp when speech failed');
  radio.dispose();
  assert.equal(radio.say(RADIO_LINES.lastImpact), false);
  assert.equal(lines.length, 1, 'a disposed radio kept subtitling');
});

test('a spoken line does not double up with the fallback chirp', () => {
  let chirps = 0;
  const radio = createRadio({ speak: () => true, beep: () => { chirps++; } });
  assert.equal(radio.say(RADIO_LINES.call), true);
  assert.equal(chirps, 0);
  radio.dispose();
});
