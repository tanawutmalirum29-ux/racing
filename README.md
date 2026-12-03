# Racing — Nitro Fury

Phase 02 / version 0.3.2: multi-car arcade racing on Neon Rush. The original fixed-step vehicle, legal drift/boost rules, track, SDK capture and audio are retained. Six racers by default, configurable from one to eight.

## Softer contact v0.3.2

- Ordinary car impacts and solo wall scraping are much less damaging. A 12 m/s normal car impact costs 6.18 HP instead of 27.11; solo 20 m/s wall scraping costs about 5 HP/s instead of 35.4. Sustained compression against a wall adds up to 46 HP/s while sliding, making that the primary hazard.
- Zero-restitution car contacts, reduced rotational/friction impulses, smoother wall deflection and less speed loss. Light wall rubbing (normal speed at most 1.8 m/s) does not cancel active boost. Real impacts still reduce tangential speed and interrupt boost, preserving clean-line and shortcut risk/reward. Collision separation and bridge-height checks remain intact.
- HP and respawn rules and player-only HUD remain unchanged.

## Vehicle integrity v0.3.1

- Every racer has 100 HP, with no passive healing. Only the player's HUD shows a health bar. Rivals reveal damage through paint wear and smoke, not numeric health.
- Relative normal impact speed determines collision damage; sliding contact adds wear per second. Wall contact measures normal/tangential velocity before the collision response. Another car pressing toward the same wall increases the rate by up to 42 HP/s, even when pinned at low speed. Pair impacts are counted once per fixed step, not per solver iteration.
- A crash requires zero HP. Normal respawn restores 100 HP, preserves route/checkpoints/pad credit and gives 1.5 s ghost immunity. Non-lethal AI jam recovery preserves HP and does not count as a crash. Snapshot payload v5 saves HP; v4 saves migrate with full HP (wrecks remain at zero), earlier solo migration remains supported.

## Phase 02 race foundation

- Seeded two-column grid, equal car physics, traffic-aware passing and following, shortcut congestion awareness and actual finish-time ranking. Bots and the player share launch rules.
- Oriented-box vehicle contact with normal/tangent impulses, rotational response, capped separation and height filtering. Continuous wall contact builds scrape damage; 2.5 seconds of accumulated contact triggers a crash (a clear edge allows it to decay).
- After a one-second crash, recover about 8 m back on the same road (try alternate nearby safe slots if occupied); preserve lap, gates and pad credit. Blink with collision immunity for 1.5 seconds, extended briefly only while overlapped.
- Intro: three-second flyover, five-second grid countdown, 1.1-second timing ring with Enter or touch input. Perfect / Great / Good give 20% / 12% / 6% extra drive force for 1.5 seconds. Automatic timing uses seeded skill-dependent error. No free nitro.
- Shared GPU meshes with distinct paint, rival effects, all-car minimap, rank, final times and crashes. Snapshot payload v4 saves every driver, timer and contact state; old v1–v3 payloads restore as solo runs. The SDK snapshot family string stays stable for host compatibility.
- This is a first integrated foundation; device FPS and 100-race balance testing remain separate acceptance work.

## Chase camera continuity v0.2.2

- The chase camera uses the connected road surfaces at shortcut junctions instead of abruptly clamping to the new vehicle road. The default bot's Inside Cut exit at 42.975 s previously produced a 1.699 m camera correction in one 120 Hz sample; the fixed correction is 0.027 m. Vehicle physics and other camera modes are unchanged.
- Regression coverage drives two laps at 70%, 86% and 100% intensity, testing rendered chase-eye continuity at 30, 60 and 120 FPS.

## HUD cleanup v0.2.1

- Removed the on-canvas BRAKE button, touch hit target and visual input feedback in both automatic and manual driving. Steering, DRIFT, PULSE and NITRO retain their existing positions. The autonomous driver's cornering/braking physics is unchanged; manual keyboard Down/S is retained as an optional backup. No brake action is drawn into recordings.

## Neon Rush v0.2.0

The night circuit has a **2.539 km main route**, 12–18 m wide. Downtown Launch opens with a gentle left–right. Two alternating pads lead up Skyline Ramp into the 90° corners and S-bends of Skyline Express. Aurora Bridge has an open nitro straight and an optional right-lane jump. The downhill hairpin and the second U-turn around the Harbor freight yard lead into Metro Tunnel, where a raised island splits the lanes. The final downtown corner opens onto the finish straight.

| Shortcut | Where to enter | Width | Main segment | Cut |
| --- | --- | ---: | ---: | ---: |
| Sky Link | Right, between the expressway decks | 6.8 m | 97 m | 81.5 m |
| Inside Cut | Left, inside the downhill U-turn | 5.8 m | 133 m | 92.2 m |
| Cargo Alley | Right, through the container yard | 6.4 m | 121 m | 100.6 m |

- **Driving.** Amber junction signs and minimap lines identify the cuts. Six cyan chevron pads add thrust for 0.88 s on forward contact, once per pad per validated lap. The pads have their own thrust and leave nitro stock intact. The sky connector, hairpin cut, freight alley, tunnel and road shoulders have different grip.
- **Jump.** Follow the ramp on the right of Aurora Bridge or take the level bypass. Launch speed and ramp contact set vertical velocity. Press PULSE (W) near the apex for one air boost. Landing aligned with the road and within the edges grants 0.65 s of thrust. A poor landing costs speed.
- **Bots.** The existing intensity control changes fork choices. The driver compares travel time, width, approach alignment, available nitro and the risk of a mistake. It looks through the selected route for braking, apex placement and exit speed. At the finish it can spend a remaining tank on the home straight.
- **Race state.** Seven intermediate gates and the finish line require ordered forward crossings. A branch has its own road distance and projects onto the shared lap distance for the HUD. The v3 snapshot records the route, gate, pad mask, airborne state and bot decision. When the host supplies a v1/v2 save, the game maps its completed lap fraction onto the new main road, aligns the car and limits its entry speed to the local cornering envelope. Timers, completed laps and supported boost resources carry over.
- **Presentation.** The night skyline, river crossing, bridge cables, tunnel lighting, chase/hood/side/orbit cameras and 1920 × 1080 capture use the new layout. The other crossing expressways remain part of the scenery.

### Measured balance

First laps from a standing start in the fixed 120 Hz simulation, with default drift and boost settings, took **80.92 s at 35%** (main route), **77.86 s at 70%** (Sky Link and Inside Cut) and **76.83 s at the default 86%** (all three cuts and the jump). The default bot reached **230.6 km/h**. Eight tested intensities from 35% through 100% each completed at least six laps within 510 simulated seconds with zero recorded wall impacts.

The paired trials start 100 m before the fork from a copy of the same moving car and end 35 m past the merge. The nitro trial spends one stocked tank 8 m before entry. The mistake trial applies manual steering toward the outside for 1.05 s halfway through the segment. These elapsed times include recovery and exit speed.

| Route and input | Clean main | Clean cut | Main with mistake | Cut with mistake |
| --- | ---: | ---: | ---: | ---: |
| Sky Link, no nitro | 8.17 s | 7.27 s | 9.72 s | 8.95 s |
| Sky Link, nitro | 8.12 s | 7.17 s | 9.66 s | 8.54 s |
| Inside Cut, no nitro | 9.16 s | 8.05 s | 10.47 s | 9.42 s |
| Inside Cut, nitro | 9.12 s | 8.02 s | 10.39 s | 9.42 s |
| Cargo Alley, no nitro | 10.75 s | 9.96 s | 12.02 s | 11.06 s |
| Cargo Alley, nitro | 10.65 s | 9.84 s | 11.89 s | 10.87 s |

Run `node tests/course-balance.mjs` for all 24 trials, including exit speeds and impacts.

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
- `neon-rush.mjs` defines the main corner radii, widths, elevations, shortcut spines, pads, island and jump.
- `road-network.mjs` samples the roads by arc length, connects the fork and merge corridors, and scores physical checkpoint crossings.
- `physics.mjs` integrates the vehicle at 120 Hz and plans steering and route choices at 30 Hz. It handles tire forces, wall and island contact, pad entry, launch and landing.
- `snapshot.mjs` serializes and validates vehicle and driver state and migrates older single-road saves.
- `boost.mjs`: deterministic drift qualification, energy/stock, edge-triggered boost timers, combo classification and legal AI input planner.
- `renderer.mjs`: dependency-free WebGL 2 renderer, procedural body loft, independent steered/spinning wheels, chunked city meshes, local lighting, fog, bloom, peripheral blur, particles, grade-aware tire marks and damped chase camera.
- `audio.mjs`: continuous soundtrack, synthesized vehicle sounds, race cues and the shared playback/recording mix.
- `app.mjs`: scene lifecycle, 2D HUD composition, standalone and Hosted UI, recording and snapshots.

## Tests
Run `node --test tests/*.test.mjs`. Tests cover circuit continuity, finite geometry, deterministic fixed-step state, autonomous laps, boost and speed, drift and no-drift runs, camera matrices, manifest and source syntax. Browser tests require Playwright and Chromium; see the CI workflow. GPU performance, real-device audio, and recording playback must be verified separately on physical devices.

## Scope / limitations
This is a Phase 01 prototype: one original procedural vehicle and one city circuit. Arcade stability assist is intentional; it is not a full tire/suspension rigid-body simulator. Wheel/body pitch and roll are visual approximations. Airborne motion uses gravity and limited yaw control. Traffic, multi-car collisions, replay and an auto-director are outside this release. Visual quality depends on GPU; choose Low if the frame rate is insufficient. The target is 60 FPS, not a measured device guarantee.
