import assert from 'node:assert/strict';

// Observe actual Web Audio transport starts without exposing game internals to the page.
export function observeMusic() {
  const start = AudioBufferSourceNode.prototype.start;
  window.__musicStarts = [];
  AudioBufferSourceNode.prototype.start = function (...args) {
    if (this.loop && this.buffer?.numberOfChannels === 2) {
      window.__musicStarts.push({source: this, offset: args[1]});
    }
    return start.apply(this, args);
  };
}

export async function checkRaceAudio(page) {
  await page.waitForFunction(() => window.__musicStarts.length > 0);
  const loop = await page.evaluate(() => {
    const {source, offset} = window.__musicStarts[0];
    const {audioContext, audioStream} = window.__registered;
    const monitor = audioContext.createMediaStreamSource(audioStream);
    const analyser = audioContext.createAnalyser();
    monitor.connect(analyser);
    window.__mixLevel = () => {
      const samples = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(samples);
      return Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length);
    };
    return {offset, start: source.loopStart, end: source.loopEnd, duration: source.buffer.duration,
            rate: source.playbackRate.value, tracks: audioStream.getAudioTracks().length};
  });
  assert.equal(loop.tracks, 1);
  assert.equal(loop.rate, 1);
  assert.equal(loop.offset, loop.start);
  assert.ok(loop.start > 0 && loop.end < loop.duration);
  assert.ok(Math.abs(loop.end - loop.start - 61.44) < .001);

  const audible = () => page.waitForFunction(() => window.__mixLevel() > .006);
  const quiet = () => page.waitForFunction(() => window.__mixLevel() < .0001);
  const set = (id, value) => page.evaluate(([id, value]) => {
    window.__registered.scene.controls.find(c => c.id === id).apply(value);
  }, [id, value]);

  await page.locator('#restart').click();
  await page.waitForTimeout(350); // Let the UI cue decay. Only the score is playing in ready.
  await audible();
  await set('musicVolume', 0);
  await quiet();
  await set('musicVolume', 65);
  await audible();

  await page.locator('#start').click();
  await set('pause', true);
  await page.evaluate(() => window.__registered.recording.prepareRestart());
  await page.evaluate(() => window.__registered.recording.launch());
  await page.evaluate(() => {
    const snapshot = window.__registered.snapshot.save();
    snapshot.phase = 'finished';
    delete snapshot.settings.musicVolume;
    window.__registered.snapshot.restore(snapshot);
  });
  assert.equal(await page.inputValue('#musicVolume'), '65');
  await page.locator('#start').click(); // Start another race from the results screen.
  await set('speed', 2);
  await page.evaluate(() => window.__registered.recording.prepareRestart());
  await page.waitForTimeout(350);
  await audible();
  await set('volume', 0);
  await quiet();
  await set('volume', 80);
  await audible();
  assert.equal(await page.evaluate(() => window.__musicStarts.length), 1);
  assert.equal(await page.evaluate(() => window.__musicStarts[0].source.playbackRate.value), 1);
}
