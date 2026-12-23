# Lantern Wharf Kart Cup

[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/aangerk/kart-racer-20261223/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/aangerk/kart-racer-20261223/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)

An original top-down kart racer. Eight karts line up on a moonlit harbour
wharf — lanterns, moored boats, cargo crates and a checkered start line
under a red gantry banner — and race **3 laps** of the whole circuit, which
fits in a single 1280×480 frame so you always see the track, every rival,
the item crates and the finish you are chasing.

See the bounty: https://make.fun/bounty/best-kart-racer-game-20261222-1600

## Play

Open `game/index.html` in a desktop browser. No network request, no build
step, no image or sound files: the harbour is painted in code (Canvas 2D)
and the engine hum, pickups, spins and victory fanfare are synthesised
with WebAudio.

- **Keyboard:** `↑↓←→` / `WASD` drive, `Space` use item, `Shift` drift,
  `P` pause, `M` mute, `R` restart.
- **Mouse:** hold to steer toward the pointer (auto-accelerates),
  right-click / double-click to use your item; click to start.
- **The race:** you start 4th of 8 against Momo, Skipper Moss, Vespa,
  Old Tom, Lulu, Finn and Baron Coal. A live **LAP counter**, **POS 1–8**,
  race clock, best lap, speedometer and a kart-coloured standings strip
  stay on screen; lap times and "FINAL LAP!" are called out as you cross
  the line. Off the asphalt the grass verge and wharf apron slow you, and
  kart-to-kart bumps shove you off your line.
- **Items you pick up:** drive over a glowing lantern crate to draw one
  of three — **Pepper Flare** (a flaming boost), **Soap Slick** (dropped
  behind you; rivals who touch it spin out) or **Bubble Shield** (blocks
  one soap slick). The catch-up draw favours trailing karts (boosts 62%
  of the time from 5th place down, vs 42% up front), and the AI uses its
  items too, so first place is never safe until the checkered line.
  Revving through the 3-2-1 countdown earns a launch boost, and holding
  a `Shift` drift then releasing it fires a drift mini-turbo.
- **The finish:** cross first after lap 3 to lift the cup on a podium
  with the top three karts and full standings; otherwise your finishing
  position, time and best lap are shown, with one-click rematch.

## Hand in

`node main.ts` (Node 22) copies `game/` and `screenshots/` to `/output`
(or `$MAKEFUN_OUTPUT_DIR`) and writes `dossier.json` with `buildDossier`
from the vendored `vendor/makefun-game.ts`, byte-for-byte as the gate
rebuilds it. Screenshots are real renders of the game itself, staged from
seeded states via `?shot=grid|race|finish|win`: the starting grid under
the countdown, a lap-2 boost past the item crates with the lap counter
and standings live, the final-lap run at the checkered line in first
place, and the victory podium.

MIT licensed. All names, places, art and sounds are original to this entry.
