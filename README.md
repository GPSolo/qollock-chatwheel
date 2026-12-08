# qollock-chatwheel

Standalone Deadlock mod that adds a **Chatwheel** section to [QOLLOCK](https://github.com/civo7/QOLLOCK)'s
settings (HUD tab, below Chat). Its **Customize** page edits the native middle-mouse comms wheel: each of the 8
sectors holds either one phrase or **four options**: hover the sector and pick one of four phrases. Phrases come
from a pool you list in `config/pool.json` (32 now), plus a toggle for the contextual slot. Changes apply
immediately and are saved by the game. It is an add-on for QOLLOCK, not part of it, and needs no QOLLOCK change.

Status: the settings page logic, wheel readback, saving and memory use were checked in the game by script (see
[docs/EVIDENCE.md](docs/EVIDENCE.md)); the page's appearance and real mouse use have not been checked by a person.

## How it works

- `config/pool.json` lists the pool phrases; their order is the left-to-right order of a sector's four options.
  `tools/make_vdata.py` patches the decompiled `scripts/ping_wheel_messages.vdata` with one non-bindable parent
  for every set of four pool phrases and every choice of which of them the sector shows (title). The four options
  are the game's own phrases, so releasing on one sends it to other players. The parent has an ID only your game
  knows, so **releasing on the sector itself sends nothing to others** (a real server ignores the unknown ID).
  The parent id is `base + shown*C(capacity,4) + a + C(b,2) + C(c,3) + C(d,4)` and does not depend on the pool
  size, so adding phrases at the end of the list keeps saved slots valid. Choosing phrases for a slot writes
  `ping_wheel_phrase_<slot> <id>`. Changing the pool needs a rebuild and a game restart.
- Memory grows with the number of generated parents (4 x C(pool size, 4)): 32 phrases is 143,840 parents,
  measured at about +0.5 GB. `tools/pool_candidates.py` and `tools/list_phrases.py` list the usable phrases; see
  "Choosing the pool".
- `config/wheel_style.json` enlarges the sub-option ring: the game reads the ring radii, icon gaps and minimum icon
  size from the wheel's stylesheet, so `tools/wheel_style.py` rewrites those values (and the sub-option label size)
  in a copy of `citadel_ui_radial_commswheel.css` that goes into the VPK. Native: ring 0.17-0.225, icons 30 px.
  Now: ring 0.21-0.40, icons 50 px, labels 22 px. To go back to the native size build with `NO_WHEEL_STYLE=1` or
  delete the file.
- The game stores `ping_wheel_phrase_<slot>` itself and restores it at the next start. The page asks the game to
  write its settings 1.5 s after each change, so the wheel also survives a crash or a killed game.
- The settings page cannot read convars, so it reads what the wheel shows: it opens the wheel for a moment through
  `+chatwheel` / `-chatwheel` and reads the sectors and sub-options from `RadialContentContainer`. This happens a few
  seconds after the game starts, when you press **Read wheel**, and whenever you open the wheel yourself.
  Closing the wheel sends the phrase of the sector under the cursor, so the automatic read may send a ping if
  your cursor is over a sector at that moment.
- The scripts run in the context of the native wheel layout (`citadel_ui_radial_commswheel.xml`, overridden by
  this mod) and add their section to QOLLOCK's settings list by walking the panel tree.
- Sector 1 is at the top and sectors run clockwise. A sector's four options always appear in pool order, left to
  right; a phrase can appear once per sector. The page also picks which option's name the sector shows.

Details: [docs/DESIGN.md](docs/DESIGN.md).

## Choosing the pool

`python3 tools/list_phrases.py native/phrases.json <english localization txt> native/PHRASES.md` writes a table of
every wheel phrase with its ID, English text and whether it can be a pool phrase (the 9 lane/objective groups
cannot; two phrases with the same text cannot both be used). Put the IDs in `config/pool.json` in the order you
want them left to right. Keep the order of phrases already in use and add new ones at the end. Memory use grows
quickly with the pool size: see `docs/memory-by-phrase-count.png` (`python3 tools/measure/plot_memory.py`) and the
table in `docs/EVIDENCE.md`; about 32 phrases cost +0.5 GB, and the estimate reaches 8 GB at about 58.

## Build

Needs Wine (or Windows with the script adapted), Reduced CSDK 13 (`resourcecompiler.exe`), a Python venv with the
`vpk` package, and Source2Viewer-CLI. Extract the three files the build starts from, from your own game install, into
the git-ignored `native/` folder, then make the phrase list:

```
Source2Viewer-CLI -i "<Deadlock>/game/citadel/pak01_dir.vpk" -o native -d -q \
  -f "scripts/ping_wheel_messages.vdata_c,panorama/layout/citadel_ui_radial_commswheel.vxml_c,panorama/styles/citadel_ui_radial_commswheel.vcss_c"
python3 tools/extract_phrases.py native/scripts/ping_wheel_messages.vdata native/phrases.json
```

(The English texts that `list_phrases.py` and `pool_candidates.py` use are the loose file
`<Deadlock>/game/citadel/resource/localization/citadel_main/citadel_main_english.txt`.)

```
tools/build_mod.sh                 # builds builds/qollock_chatwheel.vpk
tools/build_mod.sh --selftest NAME # adds the in-game self test (see below)
tools/test.sh                      # offline tests (Python + Node)
tools/measure/                     # memory / frame-time measurement of a pool (see docs/EVIDENCE.md)
tools/backup_wheel.sh              # back up the wheel slots from the game's settings file
```

Install by copying the VPK into `game/citadel/addons/` as `pakNN_dir.vpk` with an unused number. Nothing here
installs or launches the game. QOLLOCK is optional: with it, the Customize button is in its HUD tab; without it, a
CHATWHEEL button appears in the game's Esc menu (`src/panorama/layout/cw_escape_row.xml`). This mod and QOLLOCK both
ship their own layouts; they do not override the same file.

## Storage page

The wanted wheel is kept in a small page, `docs/store.html`, served by GitHub Pages at
`https://gpsolo.github.io/qollock-chatwheel/store.html` (override with `CW_STORE_URL` when building). The mod loads it
in a hidden browser panel (`src/panorama/scripts/cw_store.js`) and writes the wheel back to the game whenever the game
resets it: at start, after a map change, and every 30 s. Without internet the mod still works for the session.
`tools/selftest/run_ingame.sh SCRIPT.js TAG MARKER` builds, installs, runs the game with a script and prints its
log (the scripts are in `tools/selftest/`).

## Credits

Storage through a hidden browser panel and a page's local storage follows the technique of QOLLOCK by Predi_i,
Hanturaya and BubbleGumXD (Apache-2.0); this implementation is written separately. List the same three names in the
GameBanana credits.

The in-game self test (`tools/selftest/cw_selftest.js`) selects QOLLOCK's HUD tab, opens the escape menu and the
overlay, checks layout geometry, writes and reads back a four-option sector and a single phrase, clicks the controls by
script, then puts both slots back as it found them, saves the config and quits the game. Start the game with `-condebug` and read the
`[CW-SELFTEST]` lines in `game/citadel/console.log`. Use it only on a game you are willing to have restarted.

## Repo rules

- Do not copy game files, extracted layouts, captures, or third-party mod files into this repo. `captures/`,
  `native/` and `builds/` are git-ignored.
- The maintainer publishes from `GPSolo/qollock-chatwheel` (GitHub Pages serves `docs/`).
- No license is chosen yet. QOLLOCK is Apache-2.0; the choice is the maintainer's.
