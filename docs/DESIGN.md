# Design

## Pieces

| Piece | File | Runs |
| --- | --- | --- |
| Pool config | `config/pool.json` | build time |
| Parent generator | `tools/make_vdata.py` | build time; writes `scripts/ping_wheel_messages.vdata` |
| Page data | `tools/gen_mod_data.py` -> `cw_data.js` (`CW_DATA`: base, pool, bindable phrases) | build time, into the build directory only |
| Pure logic | `src/panorama/scripts/cw_core.js` (ids, triples, wheel grouping, classification) | game and Node tests |
| Settings page | `src/panorama/scripts/cw_chatwheel.js` | game, in the native wheel layout's context |
| Layout override | native `citadel_ui_radial_commswheel.xml` plus `ql_settings` stylesheet and the scripts | game |

## Why a pool of parents

Nested child lists exist only in `ping_wheel_messages.vdata`, loaded once at launch, and Panorama cannot write a
VPK. So the pool is baked in with a parent for every set of four pool phrases and every choice of which of them the
parent shows (`CW <id>`, not bindable so the native settings dropdown is not flooded, and not keybindable). The page
picks a combination per slot and writes its parent id to `ping_wheel_phrase_<slot>`. Each parent copies the label and
fields of the phrase it shows; its four children are the pool phrases themselves, in pool order.

**What reaches other players.** A ping travels with its option id and a real server only knows the game's own ids
(reported from a real match: a first design, where the sector was a separate sendable phrase with a generated id,
did not reach teammates, while the sub-options did). So every sendable thing has to be a native phrase: the four
options are. The generated parent is only a title; releasing on it sends nothing useful to others.

Counting: four phrases in any order with a separate sector phrase is N(N-1)(N-2)(N-3) parents and grows with the
fourth power (34 phrases is 1.1M parents and 7.8 GB peak; 36 passed the 8 GB limit). Keeping the four options in pool
order and showing one of them is 4 x C(N,4): 143,840 parents for 32 phrases. Entries are named `CW <id>`; the resource
compiler keeps entry names by a 32-bit hash and refuses a file in which two hash alike, so `make_vdata.py` renames a
colliding entry (`CW <id>_1`).

**Sub-option ring size.** The game reads `RingInner`, `RingOuter`, `RingIconRadiusGap`, `RingIconAngularGap` and
`RingIconMinSize` (with a `_Depth1` suffix for the sub-option ring) from the wheel's stylesheet by name (the names are in
`client.dll`), and the measured icon radius equals the middle of the stylesheet's ring. `config/wheel_style.json` sets
them and a label size; `tools/wheel_style.py` writes the result into the build only.

Four sub-options fit the wheel: the game divides the sector's 45 degrees among them (icons 11 degrees apart for four,
15 for three) and shows all of them; the one native lane group that has four children shows three only because the
game hides the fourth lane. Long labels of neighbouring options can overlap (two long ones overlapped by about 64 x 25
px in the measurement).

## Readback

Panorama cannot read convars (see EVIDENCE: slider, console output, `GameUI`). The wheel shows what the convars
hold, so `cw_chatwheel.js` reads `RadialContentContainer` (sector label, then its sub-option labels) and matches
labels back to pool positions and phrase ids (`cw_core.js: buildIndex / classifySlot`):

- four sub-option labels that are pool phrases in pool order and a sector label equal to one of them: a quad, id
  recomputed from the positions and the shown index. The game lists the sub-options of the lower sectors (slots 4, 5
  and 6, counting from 1) right to left, so their labels are reversed before decoding;
- one phrase: its id (several phrases can share a label; the first is used and the status line says so);
- children that are not ours (the game's lane groups): a native group, shown but not editable until replaced;
- no label: empty (the contextual slot while it is on).

The wheel is opened for the read by `+chatwheel` and closed by `-chatwheel`; the read also happens passively
whenever the user opens the wheel. After the page writes a slot it updates its own model; the next read must agree.

## Overlay

Created inside `SettingsWindow` (832x764 when the escape menu is open) so QOLLOCK's scoped styles apply to the
dropdowns. Left: a ring preview, slot 1 at the top, clockwise, chips with the sector's shown phrase and its four
options below it. Right: Single phrase / Four options, then for four options the four option dropdowns, "the sector
shows the name of" and a note that the sector itself is only a title; status, Read wheel, Close. Switching to
Single phrase writes the phrase the sector shows; switching to Four options starts from the current phrase. Dropdown
selections apply at once; options stay in pool order, so the controls are rebuilt after a change.

## Saving

Nothing is stored by the mod. The game archives `ping_wheel_phrase_<slot>` and `citadel_use_contextual_ping_wheel_option`
(`user_convars_0_slot0.vcfg`, mirrored to Steam Cloud) and restores them at start; the page reads them back from the
wheel. The file is written on a clean exit or `host_writeconfig`, so the page dispatches `host_writeconfig` 1.5 s
after the last change.

## Limits

- Changing the pool needs a rebuild and restart; the page can only choose among baked-in combinations. Keep the
  order of phrases in use; new phrases go at the end.
- Labels of generated parents reuse the first child's tokens; a distinct label would need a localization token,
  and shipping localization from an addon is untested.
- The automatic read can send a ping if the cursor is over a sector when the wheel closes.
