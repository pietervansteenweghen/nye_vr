# 🎆 Voorbeeldje Spelleke NYE

A browser VR party game for phones in Google Cardboard-style headsets. No app
install: open a link, tap **Speel**, and you're in. All in-game text is Dutch.

**Mini-game 1: the pig farm.** You stand in the alley between the two pig barns
(modelled on the real farm from the aerial photo and Street View). A farmer
welcomes you, then pigs charge at you from **both ends** of the alley. Look at
a pig and your laser locks on; keep looking until it swells up and explodes in
a shower of blocks. **One life**: if a pig reaches you, it's over. Score points;
quick kills build a combo multiplier, golden pigs are worth 5x.

**Living-room mode.** Press the headset button (or look at your feet) and the
farm crumbles away around you over ~2.5 seconds, revealing your real room
through the phone's back camera. The pigs keep coming, now popping into your
room from every direction. Press again and the farm builds back up around you.

## How to play

| Mode | How |
|---|---|
| 📱 Phone | Hold the phone up and look around through it. Tap = extra laser burst (or skip the farmer's line). 🏠 = living room / farm, ⟲ recenters, 🎵 toggles music. |
| 🥽 Cardboard | Tap *Play in Cardboard*, turn the phone sideways, put it in the headset. Look straight ahead during the 3-2-1 countdown (that sets "forward"). Headset button = living room / farm (skips the farmer's line while he talks). |
| 💻 Laptop | Drag the mouse to look, space = laser burst, M = living room / farm (for testing). |

**Switching to the living room**, three ways:
1. **Headset button that taps the screen** (the usual Cardboard v2 lever): works on every phone.
2. **Magnet button** (Cardboard v1 style): *experimental*. Websites can't read
   the compass directly. The game watches for the compass heading jumping
   while the gyroscope says your head didn't turn. Some phones filter that out.
   Test it under *Settings → Magnet test*: the bar should jump when you
   press. On Android you can enable `chrome://flags/#enable-generic-sensor-extra-classes`,
   which gives the game the raw magnetometer (more reliable).
3. **Look at your feet** for 1.5 s (there's a 🏠 disc on the floor): always works.

**Permissions** are asked once when the app opens (one tap: motion, camera,
sound), with a status per item. Nothing can get stuck: every step has a
timeout and there's a *skip* button. Without camera access the game still
works, just without the living-room mode.

**iPhone:** Safari asks for "Motion & Orientation" and camera access. Tap **Allow** for both.
For true full screen, use *Share → Add to Home Screen* and open it from there.

**Cardboard settings** (on the start screen, saved per phone):
- *Lens distance*: if you see double, adjust this until the two images merge.
- *Field of view*: bigger = more zoomed out.
- *Quality*: use *Low* on older phones.
- *Camera image size*: the camera image in the headset. 100% ≈ true size
  (matches your head movement, but leaves black borders); default 125%.

You can also pass these as URL parameters: `?lens=62&fov=85&quality=low`.

## Running it

This is a static site: no build step, no dependencies to install.

- **On a phone:** it must be served over **HTTPS** (browsers block the
  gyroscope otherwise). GitHub Pages does this: every push to `main` deploys
  via `.github/workflows/pages.yml`.
- **Locally on a laptop:** `python3 -m http.server 8000` then open
  http://localhost:8000.

## Code map

| File | What it does |
|---|---|
| `js/main.js` | Permission screen (motion, camera, sound), menu, wake lock, fullscreen, game loop |
| `js/passthrough.js` | Living-room mode: back-camera feed + the farm ⇄ room transition + "look at your feet" switch |
| `js/dissolve.js` | Shader patch that makes the farm crumble away from the player outward |
| `js/magnet.js` | Best-effort Cardboard magnet button detection |
| `js/controls.js` | Gyroscope head tracking + mouse fallback + recenter |
| `js/view.js` | Normal or side-by-side Cardboard rendering (no WebXR, so it works on iPhone) |
| `js/farm.js` | Builds the pig farm (barns, silos, hedges, yard); static meshes merged per colour |
| `js/game.js` | Game rules: farmer intro, pig spawning, gaze targeting, laser, scoring |
| `js/farmer.js` | The talking farmer (blocky character + speech bubble) |
| `js/hud.js` | In-world HUD and reticle (3D, so it works in both eyes) |
| `js/effects.js` | Explosions, confetti, floating scores, laser beam |
| `js/audio.js` | 3D pig grunts, explosions (synthesised) and music playback with crossfade |
| `assets/models` | Low-poly GLB models (Quaternius, CC0), see `CREDITS.md` |

## Farmer face (optional)

Put a square photo at `assets/farmer-face.jpg` and the farmer wears it as his
face. Note the repo/site is public, so only do this with the person's OK.

## Music

Recorded tracks by Kevin MacLeod (incompetech.com, CC BY 4.0, credited on the
start screen): "Hillbilly Swing" for the farmer intro and "Cool Rock" during
the game. To use the other rock track ("Chipper"), change `TRACKS.rock` in
`js/audio.js` to `assets/music/rock-alt.mp3`.

Commercial songs can't go in here: a GitHub Pages site is public even when the
repo is private. For a specific song, play it on the venue speakers.

## Roadmap

1. ✅ Single-player farm shooter (phone mode)
2. 🟡 Cardboard mode: built in, needs tuning on real headsets (lens distance, FOV, maybe lens-distortion correction)
3. ⬜ Multiplayer: up to 20 players, shared seed + start time, host screen with leaderboard
