# Recording fixes and validation boundaries

CI run 47230876774 on source commit `503790ddb23e7c9a63f6a749fc00b4aa4cb657a3` completed the live six-car seed 3 race with matching finish ticks, then exposed two distinct recording problems. Recreating streaming WebM preview elements produced failed range requests. More seriously, the final decoded finish frame displayed 84.033 seconds although the selected shot ended at 84.600. A recording map reaching the target time did not prove that the encoder received that image.

## Seekable local files

The app now calls `MediaRecorder.start()` without a timeslice. Chromium's native file mode can write duration and seek indexes when a timeslice is omitted. The app retains every recording until stop in either mode, so it does not need periodic streaming chunks. Preview elements remain attached when the companion orientation finishes and load on demand.

Primary implementation: [Chromium change ce2bf18 — seekable WebM when timeslice is unset](https://chromium.googlesource.com/chromium/src.git/+/ce2bf18c6bd7dad5c35fd72abaf92053a4ec6655).

## Final-frame delivery

Canvas capture is asynchronous. Each orientation uses a private canvas and manually requests captured frames after rendering. On stop, its image is frozen independently of any later replay seek or results screen. Both feeds must acknowledge two consecutive capture rounds before the recorders stop. Expensive 3D rendering pauses during this barrier; the final still-image tail is silent. An eight-second timeout leaves an explicit unconfirmed result instead of claiming success.

Primary specification: [W3C Media Capture from DOM Elements — canvas capture and requestFrame](https://www.w3.org/TR/mediacapture-fromelement/#html-canvas-element-media-capture-extensions).

The acknowledgement observes captured frames; it is not alone proof of an encoded final frame. The browser test also opens the actual recorded files, checks finite duration, seeks forward and backward, saves the final decoded image, and compares the landscape race-clock glyphs with the completed source frame. The media verifier checks video and audio packet endpoints separately. Missing video-packet duration is reported explicitly, rather than assigning an invented frame rate or last-frame hold.

## Timing map

The recording map contains render-time race/file pairs, frozen capture identity, and `captureFlush` confirmation for each orientation. Its timestamps remain subject to the delivered frame spacing and browser capture latency. Timeline cuts interpolate those observations and reject uncovered race ranges. They do not convert a low-frame-rate source into smooth motion or certify perceptual audio/video synchronization.

The 120 Hz physics budget accepts ordinary render gaps up to two seconds and reports longer discarded gaps. Deterministic race state and finish ticks are tested separately from real-time rendering and recording.
