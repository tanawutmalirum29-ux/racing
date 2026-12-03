import test from 'node:test';
import assert from 'node:assert/strict';
import {RaceAudio} from '../game/audio.mjs';
import {Track, Vehicle} from '../game/physics.mjs';

function listen(car) {
  const audio = Object.create(RaceAudio.prototype);
  const events = [];
  Object.assign(audio, {
    ctx: {state: 'running', currentTime: 0},
    previous: {}, driving: false, voices: new Set(),
    cue: name => events.push(name),
    tone: () => events.push('tone'),
    burst: () => events.push('burst')
  });
  audio.reset(car);
  return {audio, events};
}

test('race lights sound once per visible digit, including after a restart or mid-count restore', () => {
  const car = new Vehicle(new Track());
  const {audio, events} = listen(car);
  for (const n of [3, 3, 2, 2, 1, 0, 0]) audio.countdown(n);
  assert.deepEqual(events.splice(0), ['countdown', 'countdown', 'countdown', 'go']);
  audio.reset(car, 1);
  audio.countdown(1);
  audio.countdown(0);
  audio.reset(car);
  audio.ctx.state = 'suspended';
  audio.countdown(3);
  audio.ctx.state = 'running';
  audio.countdown(2);
  assert.deepEqual(events, ['go', 'countdown']);
});

test('car cues follow new physics events and snapshot counters establish a quiet baseline', () => {
  const car = new Vehicle(new Track());
  const {audio, events} = listen(car);
  const command = {allowBoost: true};
  Object.assign(car, {miniCount: 4, nitroCount: 2, earnedStock: 3, wallHits: 1, lap: 1, gear: 3});
  audio.reset(car);
  audio.step(car, 3, command, true);
  assert.deepEqual(events, []);

  Object.assign(car, {miniCount: 5, combo: 'BEST CWW'});
  audio.step(car, 3, command, true);
  audio.step(car, 3, command, true);
  assert.deepEqual(events.splice(0), ['tone', 'BEST CWW']);

  car.nitroCount++;
  car.earnedStock++;
  audio.step(car, 3, command, true);
  assert.deepEqual(events.splice(0), ['stock', 'tone', 'burst']);

  car.wallHits++;
  car.wallImpact = .19;
  audio.step(car, 3, command, true);
  audio.step(car, 3, command, true);
  assert.deepEqual(events.splice(0), ['tone', 'burst']);

  car.lap++;
  audio.step(car, 3, command, true);
  car.lap++;
  audio.step(car, 3, command, true);
  assert.deepEqual(events, ['lap', 'finish']);
});
