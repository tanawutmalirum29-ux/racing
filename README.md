# Racing — Nitro Fury

Phase 01 / version 0.1.9: a single-car arcade racing test with autonomous and manual driving on Neon Rush. Original procedural sports car, 3D city course, physical tire-slip simulation, drift/boost, chase camera and an original electronic score with synthesized race audio. Phase 02 (multi-car competition, overtakes and contact) is deliberately not part of this release.

## Neon Rush — Midnight Express

- 2.374 km horizontal centerline, grade-aware physics, continuous 27.8 m elevation profile, skyline ramp, elevated expressway, cable-stayed Aurora Bridge, river, descent ramp, secondary crossing roads and Metro Tunnel. Auxiliary roads are scenic, not alternate AI routes.
- Procedural night city with architectural silhouettes, emissive facade windows, readable world-space signs, close guardrails/reflectors, wet-road lighting, local vehicle lighting, quarter-resolution bloom and depth-reprojected camera motion blur. Geometry is spatially partitioned and frustum-culled. This is stylized lighting, not ray tracing or physically accurate reflections.
- Lower, road-aware chase camera with dynamic FOV; side/orbit framing avoids camera clipping in tested trajectories. Faster acceleration preserves the horizontal racing line and adds gravity along grade. Capture remains landscape-only.

## Perceptual speed pass (v0.1.3)

- Camera motion vectors are reconstructed from scene depth, the inverse current view-projection matrix and the previous camera matrix. Motion blur depends on actual camera displacement and frame interval, with stronger near-field/peripheral streaks and a bounded shutter. The car is marked in scene alpha and excluded from blur taps. No accumulated frame trails; history is invalidated on camera cuts, pause, reset, snapshot restoration and quality changes.
- Near-field reflector panels, road studs, shoulder stripes, tunnel light ribs, clearer rear/brake emitters, longer two-stage nitro flames, dynamic boost FOV and wind audio work together. The existing Effects toggle disables motion blur, speed streaks and nitro visuals without disabling basic city illumination. The physics speed is unchanged.
- Chromium CI includes paired on/off GPU images at identical high-speed physics poses, pixel difference checks and boost/history lifecycle verification. Real-device FPS and visual comfort still require testing.

## Boost mechanics and input HUD (v0.1.4)

Single-car autonomous driving remains the focus. Inspired by the input-order concepts in Garena Speed Drifters (Double Boost, CWW, WCW); numeric parameters are Nitro Fury's own arcade tuning, not extracted original game constants.

- W is Mini Boost. A controlled drift earns one or two opportunities; the window is 1.95 s, each burst lasts 0.64 s, with no fixed minimum between fresh presses. Best CWW rewards W-to-W spacing 0.55–0.85 s.
- C consumes one of at most two stored nitro tanks (3 s). The fractional charge gauge is earned only during qualifying commanded drift; passive tire slip alone cannot fill it. Holding C cannot consume another tank. A wall impact clears the current boost and mini opportunities without refund.
- WW, CW, CWW, BEST CWW and WCW are classified from accepted input events; Best CWW gets extra overlapping thrust; WCW adds 0.42 s to the nitro duration. The AI plans braking and exit distance, chooses legal input timing and can fall back to simpler moves. The technique option is a preference, not a forced scripted award.
- Mini is amber, nitro blue, overlap violet. Camera/wind/exhaust strength scales with the active combination. The English canvas HUD shows actual steering/drift input, gas/brake, W/C readiness, charge/stock, the accepted combo sequence. It is a read-only bot-input visualization, not manual controls. Toggle it independently from the Thai control panel or Hosted UI.
- v2 snapshots include the new resources/timers and input state; a v1 snapshot can be accepted by the restore function with fresh boost resources. The SDK schema changes to racing.phase01.v2. Capture remains 1920×1080 landscape.
- Boost thrust is an explicit arcade assist, applied separately from the rear-tire friction budget, constrained by the AI's planned target speed, braking and drift. No actual Speed Drifters physics constants or assets are used.
- Initial tuning: in 420-second simulations at eight intensities and three technique preferences, the tested runs completed six laps without recorded wall impacts. Default first lap may still be slower than grip-only because the tank starts empty; further balancing is needed across tracks.

## Two-thumb HUD (v0.1.5)

- Left thumb: steering arrows only. Right thumb: W and C above a larger DRIFT button, with a separate charge gauge, resource pips and the speed/ pedal readouts above the cluster. All graphics remain within the 16:9 capture and outside its central driving area.
- The HUD is read-only bot input visualization; no manual driving mode is added. The layout has automated geometry and browser pixel checks. Vehicle physics and snapshot schema are unchanged.

## Mobile arcade HUD and no boost cooldown (v0.1.6)

- Original translucent chevron steering controls, circular orange DRIFT, smaller mini-flame and brake buttons, two individual nitro stock circles, and a centered speed/charge meter. No timer, WAIT, READY or letter labels on the boost buttons; a filled icon means that a resource is available, and a flash marks the actual input. The HUD is still read-only autonomous input visualization.
- Fresh W/C presses can spend available stock immediately, even while a boost is active. They refresh rather than stack the burst duration. No fixed activation cooldown. The drift-earned opportunity window, finite stock, and boost duration remain; Best CWW rewards timing rather than requiring a cooldown. AI intentionally waits for efficient sequences and avoids wasting stored tanks.

## Nitro Fury cockpit and manual driving (v0.1.7)

- Replaces the previous reference-inspired wedges and round buttons with an original dark alloy, chamfered paddle/cartridge design. Distinct cyan steering, violet DRIFT, lime PULSE and cyan NITRO, coral BRAKE, plus a segmented central energy meter. No countdown on boost controls; filled cells show actual stock.
- Auto/Bot remains the default for recording. Toggle automatic driving exclusively through the Thai control panel: Scene SDK boolean control autoDrive in Game Control when hosted, or the standalone sidebar fallback. No mode-switch button or hit target is drawn into the recorded canvas. In manual mode the left/right, drift, brake, pulse (W), and nitro (C) controls are live. The car accelerates automatically unless braking; manual steering is speed-sensitive with stability assist, not track-following AI.
- Multi-touch pointers are independent; touch release/cancellation, pause, focus loss, reset, restore and mode switches clear pending input. Short boost taps are queued across fixed steps and still consume legitimate drift-earned resources. No activation cooldown. Keyboard: arrows/A,D steering, Shift drift, W pulse, C/X nitro, down/S brake, Space pause, V camera.
- The existing v2 snapshot schema has an additive autoDrive setting (older v2 snapshots default to Auto). Physical inputs are not restored as held. Both modes use the same physics and boost implementation, canvas and SDK audio/recording lifecycle.

## GT bodywork (v0.1.8)

The red GT has raised wheel arches, a curved fastback windscreen, a louvered engine deck and a swept carbon wing. The rear light blades brighten under braking, and twin exhaust tips line up with the boost flames. Five split spokes rotate around the fixed brake calipers.

## Race audio (v0.1.8)

“Neon Rush” is an original 32-bar synthwave loop at 125 BPM. One Web Audio source plays through countdowns, pauses, finishes, restarts and snapshot restores. Music keeps its tempo when simulation speed changes. The music level and master volume apply to both live playback and the SimVerse recording stream.

RPM, tire slip, braking and speed shape the engine, tires and wind. The shoulder has a gravel rumble and Metro Tunnel adds a short engine reflection. Race lights, gear changes, wall hits, drift rewards, mini and nitro activations, combos, laps and the finish line have distinct cues.

## Faithful input feedback (v0.1.8)

- No combo name, combo sequence or combo banner is rendered anywhere in the recorded game, even with the input HUD hidden. Combo physics, timing and the external Scene SDK combo status are unchanged.
- Every finite, nonzero steering command and positive brake command is observed at 120 Hz, with no HUD dead zone. Drift and W/C attempts also light their corresponding buttons. Feedback holds for at least 120 ms of render time and two presented frames; the latch is visual only, including rapid direction changes. Ready, held/pressed and active boost remain distinct. Manual taps between physics steps queue one real step for steering, drift or brake, and cancellation clears an unconsumed continuous tap.
- Opening-course regression: in a 12-second default simulation, 1,125 of 1,422 moving steering samples were hidden by the old 0.035 radian threshold; all are now represented. No change to AI steering or vehicle/boost dynamics.

## Launch

The runtime is dependency-free ES modules. Serve the repository with `python3 -m http.server 8000`, then open http://localhost:8000/game/ . Opening the HTML via file:// is not supported by modern module security policies. Requires WebGL 2. No external CDN, fonts, models or network calls. The source directory is `game/`; no build step is needed. SimVerse discovers the root `simverse.game.json` and imports the directory; it does not need npm install.

- Fixed landscape-only 16:9, 1920 × 1080 capture canvas. Internal render quality: 960 × 540, 1280 × 720 or 1920 × 1080. Default: medium, one lap. Tap Start to begin the countdown. Automatic driving is the default. Space pauses; V cycles camera (C also cycles camera in automatic mode).
- Four 3D views: chase, hood, side, orbit. Portrait and square game modes are intentionally removed. Portrait devices display the whole landscape frame without cropping or stretching; rotate the device for a larger preview. Control labels in Thai; recorded HUD in English.
- Web Audio may require a direct gesture. An audio-unlock button remains available even in Hosted Mode. Synthesized sounds use one context and a shared capture mix.
- SimVerse SDK v9: explicit final composited Canvas registration, Hosted UI controls, recording prepareRestart/launch, versioned snapshot. Capture dimensions never change; no aspect-ratio control is exposed. Internal quality remains locked during recording. The WebGL surface is composited into one capture canvas with HUD. A static test run is prepared before recording and launch starts the countdown.
- Snapshots restore simulation/settings paused; legacy snapshot ratio fields are ignored, so they cannot switch the landscape-only output; transient particles, camera smoothing and tire marks are rebuilt rather than serialized.

## Architecture
- `physics.mjs`: SI units, fixed 120 Hz integration, closed arc-length-resampled spline, curvature speed planning, road grade and slope gravity, 30 Hz driver, front/rear tire forces, weight transfer, stability torque, wall collisions, drift energy and nitro.
- `boost.mjs`: deterministic drift qualification, energy/stock, edge-triggered boost timers, combo classification and legal AI input planner.
- `renderer.mjs`: dependency-free WebGL 2 renderer, procedural body loft, independent steered/spinning wheels, chunked city meshes, local lighting, fog, bloom, peripheral blur, particles, grade-aware tire marks and damped chase camera.
- `audio.mjs`: continuous soundtrack, synthesized vehicle sounds, race cues and the shared playback/recording mix.
- `app.mjs`: scene lifecycle, 2D HUD composition, standalone and Hosted UI, recording and snapshots.

## Tests
Run `node --test tests/*.test.mjs`. Tests cover circuit continuity, finite geometry, deterministic fixed-step state, autonomous laps, boost and speed, drift and no-drift runs, camera matrices, manifest and source syntax. Browser tests require Playwright and Chromium; see the CI workflow. GPU performance, real-device audio, and recording playback must be verified separately on physical devices.

## Scope / limitations
This is a Phase 01 prototype: one original procedural vehicle and one city circuit. Arcade stability assist is intentional; it is not a full tire/suspension rigid-body simulator. Wheel/body pitch and roll are visual approximations. No traffic, multi-car collisions, airborne rigid bodies, replay, auto-director, or external licensed assets yet. Visual quality depends on GPU; choose Low if the frame rate is insufficient. The target is 60 FPS, not a measured device guarantee.
