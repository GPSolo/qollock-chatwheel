# Evidence

Everything here was observed on the maintainer's client on 2026-12-06 or read from
files on disk. Items under "Not verified" must not be built on.

## Verified: the wheel is `CitadelRadialCommsWheel`

HUD-Dumper captures (wheel closed, open, and with a sector selected). Capture root
was the unnamed `Hud` child that contains the radial panels. `ChatWheel`
(`CitadelChatWheel`) was **not found** in hideout or sandbox in this build, though an
October 2026 hero-testing capture had it.

```
Panel#                         hittest=false hittestchildren=false
├─ CitadelRadialMinimapPing#   (separate radial; not this feature)
└─ CitadelRadialCommsWheel#    no id; layout panorama\layout\citadel_ui_radial_commswheel.xml
   ├─ Panel#RadialPanel
   │  ├─ Panel#RadialBackgroundsContainer   8 unnamed Panel children when open
   │  └─ Panel#RadialContentContainer       8 unnamed Panel children when open
   │     └─ Panel#                          per sector
   │        ├─ Image#PingIcon
   │        └─ Panel#PingDescriptionAnchor > Label#PingDescription  (text)
   └─ Panel#HoverLabel > Label#HoverLabelText
```

| | closed | open | sector selected |
|---|---|---|---|
| panels | 15 | 55 | 55 |
| comms wheel `hittest` | false | true | true |
| both containers | empty | 8 children | 8 children |
| `HoverLabelText` | "" | "" | "Going to Rat!" |

- Open vs selected differ only by `HoverLabelText` **for the phrases that were configured
  then** ("Going to Rat" etc.). Those phrases have no sub-options. This capture did NOT test a
  phrase that has native sub-options (see "Native nested options" below), so it does not show
  that the native wheel lacks them.
- All sector panels are `hittest=false`; selection is not panel-hover driven.
- Sector order (maintainer confirmed), clockwise from north:
  Yes, Help, Thanks, Wait/Hold Up, (contextual, empty label, hidden icon),
  Retreat, Going to Rat, No.
- Class lists were unavailable in these captures (`GetClassesUnavailable`).

## Verified: sector content is console variables

Maintainer ran in the in-game console:

- `ping_wheel_phrase_0` prints `ping_wheel_phrase_0 = 3`.
- `ping_wheel_phrase_0 63` prints nothing and changes the top sector to
  "Going to Rat".

Registry (`QOLLOCK/scripts/data/game_api_registry.json`, names only):

- `ping_wheel_phrase_0` .. `ping_wheel_phrase_7`: flags `cl, a, per_user`.
- `citadel_use_contextual_ping_wheel_option`: flags `cl, a`; default `true`.
  When false, slot 5 uses `ping_wheel_phrase_4`.
- Slot index n is clockwise from north (0 = north, 4 = south).
- Commands `chatwheel`, `chatwheel_pingwheel`, `herochatwheel`, `ping_quick_response`
  exist with the `release` flag; the phrase convars do not have `release`.
- Events registered by name only: `CitadelContextualPingOptionChanged`,
  `CitadelRadialPanelClick`, `CitadelRadialForceMousePosition`,
  `CitadelSelectedChatWheelBind`, `CitadelPlayChatWheelSound`.

Phrase IDs map to messages in the game file `scripts/ping_wheel_messages.vdata_c`
(`PingWheelMessage_t`: label token `#citadel_chatwheel_*`, icon, concept, sound,
recipients, `OptionID`). The ID 63 -> "Going to Rat!" match was checked against the
capture. A full ID list has not yet been extracted from the game file.

## Verified by probe v1 (client, 2026-12-06)

- The mod can override `citadel_ui_radial_commswheel.xml` with its own script include.
  The script's context panel is the `CitadelRadialCommsWheel` itself; it loads at HUD
  load, before the wheel is ever opened.
- `$.DispatchEvent("CitadelConCommand", "ping_wheel_phrase_0 63")` from Panorama works:
  the next wheel open showed sector 0 as "Going to Rat"; `... 3` restored "Yes".
- Open/close signal: context `hittest` is true while the wheel is open, false when
  closed. `visible` stays true always. Detected by 50 ms polling.
- `HoverLabelText` holds the **message** text ("Going to Rat!", "Yes!"), not the
  sector label ("Going to Rat", "Yes"). It is **not cleared on close**: it keeps the
  last hovered value into the next open, so a stale value cannot be told apart from a
  real hover when the same sector is hovered again.
- Contextual slot (index 4) is filled only in certain player states (e.g. on a
  zipline): label "Headed To Lane...", hover "Heading to lane". Otherwise empty.
- Event registration from Panorama: `CitadelContextualPingOptionChanged`,
  `CitadelChatWheelButtonHovered`, `CitadelChatWheelButtonMouseOut`,
  `CitadelChatWheelPhraseDropdownHovered`, `CitadelChatWheelPhraseDropdownOut` register;
  `CitadelRadialPanelClick`, `CitadelRadialForceMousePosition`,
  `CitadelSelectedChatWheelBind`, `CitadelPlayChatWheelSound`,
  `CitadelBindChatWheelButton`, `CitadelCancelChatWheelBind` fail to register.
  None of the five that registered fired during opening, hovering, selecting, or on the
  zipline (contextual) in this session.

## Verified by probe v2 (client, 2026-12-06)

- **Phrase writes apply at the next open only.** Pressing F7 (`ping_wheel_phrase_1 63`)
  while the wheel is held open does not change the live sector list, and the message
  sent on release is the one the wheel was opened with. The next open shows the new
  phrase. A live rewrite while hovering cannot drive the native send.
- `GameUI.GetCursorPosition()` returned nothing in the wheel context (probe logged
  `cursor: "n/a"`); no cursor position is available from this context.
- `GameUI` is `undefined` in the wheel context.
- `$.Localize("#citadel_chatwheel_message_<x>")` equals the hover text exactly:
  GoingToRat -> "Going to Rat!", Yes -> "Yes!", heading_to_lane_generic -> "Heading to lane".
  The label token gives the sector label ("Going to Rat", "Yes").

## Verified by probe v3 (client, maintainer-observed, 2026-12-06)

- Rewriting `HoverLabelText` (F5) changes the displayed text only. The message that is
  sent does not follow it; sending comes from a separate path.
- `ctx.hittest` is writable from Panorama (readback matches), but toggling it false then
  true (F4) did not stop the native send. Sometimes only the sound played and the chat
  text appeared late; the message was still sent.
- Dispatching `-chatwheel` (F3) while the wheel is held closes it. Whether anything is
  sent on that close was not stated.
- Native key bindings (extracted `cfg/citadel_keys.lst`): the wheel key's action is
  `+chatwheel`; separate bindable actions `pingkeypress 1` .. `pingkeypress 12`
  ("PingOption1..12") exist. The registry has no `ping_key_phrase_*` convar; only
  `ping_wheel_phrase_0..7`. How `pingkeypress N` maps to phrase slots is unverified.

## From native files: quick-ping keys

`panorama/layout/popups/popup_settings.xml` (decompiled): twelve `CitadelSettingsPingKeyBinder`
rows (`ChatWheelOption1..12`, bind `PingOption1..12`, tooltip `citadel_hotkeys_tooltip_quick_ping`)
sit beside the wheel key row. The wheel's eight phrase dropdowns are bound directly to the
convars `ping_wheel_phrase_0..7`, with `citadel_use_contextual_ping_wheel_option` as the
slot-5 toggle. Where a quick-ping key stores its phrase is not shown in the layout.

## Console `find ping` / `find phrase` (maintainer-pasted, 2026-12-06)

- `pingkeypress`: "Quick ping keybind pressed. Arg is the slot, 1-12." It is a separate
  quick-ping slot system, not the wheel's eight slots.
- `+in_ability_ping` / `-in_ability_ping`: "Long hold opens comms wheel."
  `citadel_show_chat_wheel_time` (default 0.23): delay after `+ping` before the wheel appears.
- `ping_wheel_phrase_0..7`: flags `client archive per_user`; engine defaults 1, 2, (4), 34, 12,
  (5), 18, 6 (blank default = same as value). No `ping_key_phrase_*` convar exists.
- Convar writes persist: the saved `user_convars` (local and Steam cloud copy) held the
  probe's test values after the session. Any mod that writes these changes the user's saved
  and cloud-synced settings.
- `pingkeypress 1` did not follow `ping_wheel_phrase_0` (maintainer): the quick-ping send
  does not read the wheel's phrase convars.

## Verified by probe v4 (maintainer-observed, 2026-12-06)

- A mod-created panel (`$.CreatePanel` under the ancestor with id `Hud`, 300px, red) is
  displayed and persists after the native wheel is closed with `-chatwheel`.
- With the native chat input open the cursor is free; after `-chatwheel` the cursor
  returns to the game while the panel stays. Mouse events on the panel while the cursor
  is free were not reported in detail.
- The `quick_ping` HUD-Dumper capture used the comms-wheel container as its root, so it
  holds the wheel (55 panels), not the settings screen; quick-ping slot storage is not in it.

## Verified by probe v5 (maintainer log, 2026-12-06)

- **A mod panel receives mouse events while the native wheel is open.** With the red
  panel under `Hud` at screen center, `onmouseover`/`onmouseout` fired as the wheel opened,
  as the cursor moved onto a sector (hover text changed in the same instant), and as the
  wheel closed. The native wheel provides the cursor; no extra capture is needed.
- `$.RegisterKeyBind("", "mouse_middle", fn)` is accepted and fires on a middle-mouse
  press (several firings per hold in one case). `mouse3`, `key_mouse3`, `mouse_3`, `mouse2`,
  `mwheel_click` never fired. A release signal was not seen.
- `say_chat_team` dispatch was not shown to keep the cursor free after `-chatwheel`.
- `onactivate` (click) was not seen in this run.
- Saved config after the session shows no quick-ping slot data in `user_convars` or
  `user_keys` (`user_keys_0_slot0.vcfg` is 406 bytes, no ping entries).

## Verified: `-chatwheel` and quick-ping storage (maintainer + saved files, 2026-12-06)

- `-chatwheel` dispatched while a sector is hovered **sends that sector's phrase**.
  It can close the wheel without sending only when nothing is hovered.
- `onactivate` (left click) fires on a mod panel while the native wheel is open.
- Quick-ping slots: Settings > Keybinds > Communication > Quick ping 1..12. Stored in the
  Steam-cloud file `userdata/<id>/1422450/remote/cfg/citadelkeys_personal.lst`, one block per
  `PingOptionN` with `Key`, `Key2` and `PingWheelOption` (the phrase ID). Example after the
  maintainer set slot 1 to Retreat on KEYPAD 5: `PingOption1 { Key KP_5, PingWheelOption 5 }`.
  There is no convar for it and `find` lists none.
- Pressing the bound key always sends that slot's configured phrase (maintainer). This is
  a real send path with voice/marker semantics. Whether `pingkeypress N` dispatched from
  Panorama does the same is untested (probe v7, F10).

## Verified by probe v7 (maintainer log, 2026-12-06)

- `pingkeypress 1` dispatched as a
  console command from Panorama **sends the slot-1 phrase (Retreat)** (maintainer-confirmed).
  This is a real ping send path.
- `$.DispatchEvent("CitadelRadialForceMousePosition", ctx)`, `(ctx, 0, 0)` and `(0, 0)` all
  **threw**. The earlier "F11 then F3 still sent" result therefore says nothing about the event.
  The registry holds the name only (`source: client.dll`, `xmlUsageCount: 0`, no signature).
- Wheel geometry at 1920x1080: `RadialPanel` is 1000x1000 at (460, 40), i.e. centered at
  (960, 540). The wheel panel is the full 1920x1080. Each of the 8 sector panels reports
  layout 1000x1000 at offset 0,0 (full-size rotated layers); no per-sector box is readable.

## Native nested options exist (from `scripts/ping_wheel_messages.vdata`, decompiled)

- 9 phrases have `m_vecSubnavMessageNames` (a child list); 36 entries have
  `m_bIsSubnavMessage = true`. All 9 are the "pick a lane" phrases: Defend Lane (7),
  Push Lane (24), Headed to Lane (42), Push Guardian (74), Defend Guardian (79),
  Push Walker (84), Defend Walker (89), Push Base Guardian (94), Defend Base Guardian (99).
  Each lists Yellow, Blue, Green and Purple children (IDs e.g. 25/27/26/28 for Push Lane).
  Purple is the removed lane and is not selectable in settings; so 3 usable children.
  Parents are `m_bCommsWheelBindable = true`; children are not.
- `native/panorama/styles/citadel_ui_radial_commswheel.css` styles a second ring:
  `radialDepth1`, `bHasChildSegments`, `bIsOnHoveredBranch`, `bIsRevealedSegment`.
  Ring geometry as fractions of the 1000px `RadialPanel`: dead zone radius 0.095
  (`cppRadialDeadzoneRadius_Inner`), main ring 0.095-0.165, depth-1 ring 0.17-0.225,
  fade to 0.30.
- This matches the maintainer's description of Fig. 1/Fig. 2 (labels like "Push this lane",
  "I'll defend this lane"; a hovered sector expanding to 3 options). The nested feature is
  therefore very likely native for lane phrases. Not yet confirmed in client.
- The nested content is data-driven from the phrase data file; no Panorama script builds it.

## Verified by probe v8 (maintainer log, 2026-12-06)

- `CitadelRadialForceMousePosition` rejected all 34 tried shapes (17 argument lists, sync and
  async dispatch). Dead end.
- Hover text becomes `""` while the cursor is in the center dead zone, and `-chatwheel` with
  an empty hover has not been shown to send anything (untested).

## Verified by maintainer in client (2026-12-06, screenshot)

- With `ping_wheel_phrase_0 24` (Push Lane), hovering the north sector expands a native second
  ring with three options, labelled York / Broadway / Greenwich with Y / B / G icons, and the
  center shows "Push!". Native nested options are confirmed for lane phrases.

## Verified in client: vdata override (maintainer, 2026-12-06)

- `scripts/ping_wheel_messages.vdata` overridden through an addon VPK is honored by the client.
  With Push Lane (24) listing `Go Rat` (63) in place of `Push Yellow` (25), the first nested
  option shows the label "Going to Rat" with the Push Lane icon and **sends "Going to Rat"**.
  The other two options were unaffected.
- Build chain works offline on Linux: decompiled vdata -> `tools/make_vdata.py` patch ->
  Reduced CSDK 13 `resourcecompiler.exe` under Wine -> `tools/pack_vpk.py`. A decompile-and-diff
  of the compiled file shows only the intended list change.

## Verified in client: new nested parent, hot swap (maintainer, 2026-12-06)

- `CW Group 200` (new option ID 200, clone of Push Lane, children Go Rat 63 / Split Push 64 /
  Go Farm 61) works. `ping_wheel_phrase_0 200` typed at runtime selects it on the next wheel
  open without a restart. The wheel shows a nested ring with the three children in list order.
- Releasing on the group's parent with no child hovered sent the vanilla "Push!" message
  (the cloned message token). No crash.
- Not verified: what a teammate or a vanilla server receives for ID 200. Child sends use real
  IDs; a parent release may transmit the unknown ID 200. Test with a second player before
  shipping.
- The group's label is the cloned token "#citadel_chatwheel_label_Push", so it reads "Push!".

## Maintainer: native settings and QOLLOCK structure (2026-12-06)

- The native settings dropdowns list `CW Group 200`, with the same label as vanilla Push Lane
  ("Push!" appears twice). A distinct label needs a different token.
- QOLLOCK's settings window is `SettingsWindow` (hud_escape_menu context). Tab content is
  rendered into `SettingsList` when a tab is chosen; the HUD tab has an animated-toggle section
  titled "Chat" (`createAnimatedToggle(list, "Chat", "ENABLE_CHAT", ...)`). QOLLOCK's builders
  (`CreateSectionTitle`, `CreateRow`, ...) are globals in its own context and are not callable
  from the wheel layout's context. Panels in different contexts share one tree and one set of
  panel methods. QOLLOCK's CSS classes (`SectionTitleRow`, `RowSeparator`, ...) come from
  `ql_settings.vcss_c`, which has no bare-tag rules.
- Probe v1 result (maintainer log): the probe runs and reaches the QOLLOCK window. It saw the tab
  rail (`TabButton_Support, Config, Customize, Presets, Console, Arcade, Crosshair, Healthbar, HUD,
  Overlay, Minimap, Shop, Audio`); the selected tab carries the class `Active`. `SettingsList`
  holds only `SettingsListCacheHost` and `SettingsListSearchHost`. The first probe looked for the
  "Chat" row among `SettingsList`'s direct children and found nothing, so it injected nothing.
- From QOLLOCK's `ui/window.js`: each tab's rows live in a cached panel
  `SettingsList > SettingsListCacheHost > SettingsListSig_<signature>`; QOLLOCK shows and hides
  these with the `Hidden` class and rebuilds them only on a forced rebuild. In the maintainer's
  screenshot the HUD tab continues past "Chat" (Damage Report follows it), so Chat is not last.
- Probe v2 result (maintainer log): the HUD tab's cached panel is
  `SettingsListSig_HUD_en_default` (the name carries locale and variant). Its 17 children are flat
  siblings: `0 SectionTitleRow "TOP BAR"`, `1 row`, `2 RowSeparator`, ... `12 SectionTitleRow "CHAT"`,
  `13 row "Images in Chat"`, `14 RowSeparator`, `15 SectionTitleRow "DAMAGE REPORT"`, `16 row`.
  Label text reads upper-case ("CHAT"); v2 compared against "Chat", so it never injected.
  Tab content for other tabs is cached the same way (`SettingsListSig_Overlay_...`, `_Shop_...`,
  `_Audio_...`), and each tab's panel keeps its rows after a switch. `TabButton_*` gets the class
  `Active` when selected.
- Probe v3 result (maintainer, screenshot, 2026-12-06): the injected "Chatwheel (probe)" section
  appears directly below Chat and above Damage Report, with QOLLOCK's section-title styling
  (`SectionTitleRow`, `SectionTitle` classes apply to panels created from the wheel layout context,
  because that layout includes `ql_settings.vcss_c`). It survives switching tabs and returning.
  An unstyled `Button`/`Label` renders as plain default text.
- Probe v4 result (maintainer, screenshot, 2026-12-06): a `CitadelSettingsToggle` created from script with
  `convar="citadel_use_contextual_ping_wheel_option"` works: it toggles the real convar and enables and
  disables the contextual slot. A `CitadelEnumDropDown` created from script with a `convar` property
  shows an empty dropdown that takes no selection. A script-created `CitadelSettingsEnumDropDown`
  did not render. The game's own settings dropdown works.
- Probe v5 result (maintainer log and screenshot, 2026-12-06): two `CitadelEnumDropDown` elements declared
  in the wheel layout XML and moved with `SetParent` into the injected rows were found and moved
  (`found CitadelEnumDropDown moved=true`), sized 320x24 with 1 child, and are still empty and take no
  selection. The native settings page's `ChatWheelPhraseDropDown0` is not in the panel tree until that page
  exists. The native layout has no script that fills these dropdowns, so the game's own code fills them,
  most likely by panel id inside its settings page. Native dropdown reuse is abandoned.
- Own dropdowns: QOLLOCK builds its dropdowns as `$.CreatePanel("DropDown", row, id)` with classes
  `SettingsDropDown QOLSettingsDropDown SettingControlRoot`, `Label` options (`QOLSettingsDropDownItem
  DropDownChild`) added with `AddOption`, `SetSelected(optionId)`, and `SetPanelEvent("oninputsubmit", fn)`;
  its CSS is keyed on `#SettingsWindow`, which our injected panels sit under. Rows use classes `SettingRow`
  and `RowTypeDropDown` with a `LabelContainer > Label.SettingLabel`.
- Probe v6 (built; installed only if the game was closed): eight own dropdowns (slots 1-8) filled from the
  82-entry phrase list (81 bindable phrases plus the group-200 test entry), writing `ping_wheel_phrase_N <id>`
  through `CitadelConCommand` on selection, and syncing the displayed value from the wheel's sector labels
  when the wheel opens (only where exactly one phrase's localized label matches). Plus the contextual toggle.
  Results pending.

## Built, not yet tested: pooled groups (arbitrary triples, hot-swappable)

- Constraint: nested child lists live in `ping_wheel_messages.vdata`, loaded once at launch, and Panorama
  cannot run the compiler or write a VPK. So the in-game settings cannot create a new child list.
- Design under test: bake a pool of N phrases and a parent for every ordered triple of distinct pool
  phrases (N*(N-1)*(N-2) parents). A script then picks any triple per slot by computing the parent's
  option ID, `base + a*N*N + b*N + c` (a, b, c = pool positions), and writing `ping_wheel_phrase_<slot> <id>`.
  Changing the pool itself needs a rebuild and restart.
- `config/pool.json`: N = 12, base 1000, `bindable: false`. Phrases (in position order):
  63 Go Rat, 64 Split Push, 61 Go Farm, 62 Steal Farm, 70 Mid Boss is Here, 71 Let's Take Mid Boss,
  5 Retreat, 3 Yes, 17 No, 4 Thanks, 18 Good Job, 45 Sorry. 1320 generated parents (`CW Pool <id>`).
  Each parent is a clone of Push Lane with the first child's label and message tokens. Decompile-and-diff
  of the compiled file against vanilla: 166 -> 1486 entries, 0 original lines changed, 72 KB -> 795 KB.
  Example: children (63, 64, 61) = positions (0, 1, 2) = ID 1014.
- Questions the test answers: does a non-bindable parent ID work in `ping_wheel_phrase_N` at all, does the
  wheel render it, do 1320 extra entries load without a slowdown or error, and do IDs above 255 survive.

## Verified in client: pooled parents (maintainer, 2026-12-06)

- Pool test (12 phrases, base 1000, 1320 generated parents) works. `ping_wheel_phrase_0 1014` and
  `... 1063` show the expected children in order, hover and release on a child send that child's phrase,
  and a non-bindable parent ID is accepted by `ping_wheel_phrase_N`. Game load and memory were
  not noticeably different from vanilla (maintainer's impression, not measured).
- Releasing on parent 1063 labelled "Going to Rat" sent "Push!". Cause: the parents were clones of Push Lane
  and kept its `m_ePingConcept = CITADEL_PING_PUSH_LANE`; copying only the label and message tokens did not
  change what is sent, so the sent text follows the concept. Fix built: each pooled parent now takes the
  first child's `m_ePingConcept`, `m_ePingMarkerInfo`, `m_ePingWheelSoundType`, `m_eRecipientsType` and
  label and message tokens (a key the child lacks is removed from the parent). Rebuilt `builds/cw_pool_test.vpk`
  (1486 entries); parent 1063 now has `CITADEL_PING_GOING_TO_RAT`. Not yet re-tested in client.
- The parent's option ID (e.g. 1063) is still what a release on the parent transmits. Not tested with a
  teammate or a vanilla server.

## Probe v7 results (maintainer log, 2026-12-06)

- Eight hidden `CitadelSettingsSlider` controls created with only `convar`, `min` and `max` all reported
  `value = 0`, `GetValue()` unavailable and no `value` attribute, two seconds after creation, while the
  convars held non-zero phrase IDs. A slider created that way does not expose an integer convar. Those
  sliders may have written 0 back to the convars; the maintainer should check `ping_wheel_phrase_N`.
- The native settings layout declares its sliders with `min`, `max`, `snap`, `percentage`, `textentry` and
  `displayprecision`, and the control is composite, so the value may be on an inner child. Probe v8 retries
  slot 0 with the native attribute set and dumps the control's subtree.
- QOLLOCK's own persistence uses a `CitadelHTMLPanel` pointed at a page hosted on GitHub Pages
  (`ql_storage_transport.js`); copying it would need a hosted page of our own and carries a credit
  requirement. Not adopted.
- The dropdowns in the injected section still read "(current)" because the wheel was not opened before the
  settings page, so the label sync did not run.

## Read test v8 attempt (maintainer, 2026-12-06)

- Console after the sliders were created: `ping_wheel_phrase_0 = 1`. It was not zeroed, so creating a
  convar-bound slider did not write 0 to the convar.
- Three runs of the v8 test (native slider attributes, subtree dump scheduled at load) produced no
  `read test` lines at all in the pasted console, although the injection lines were present. The earlier v7
  run only showed its 2-second line and none of its immediate lines, so log lines emitted shortly after the
  HUD loads appear to be dropped. v9 runs the test when the settings section is built and also writes the
  result into an on-screen label.

## Read test v9: native slider cannot read the convar (agent run, 2026-12-06)

- With the native attribute set, the slider's `value` (outer and inner `Slider`) stayed 0 while the convar held
  1, 1063 and 5 in turn, and the text entry stayed empty. Its `DefaultValueLabel` showed `1`, the convar's
  default, so it is bound but does not show the current value. Not usable for readback.
- Typing a bare convar name through `CitadelConCommand` prints nothing that reaches `console.log`.

## Verified by in-game self test: the wheel can be read from script (agent, with the maintainer's go-ahead)

Method: the game was started with `-condebug` (writes `game/citadel/console.log`; `$.Msg` lines appear in it),
and a build with `tools/selftest/cw_selftest.js` drove the settings page by script and logged PASS/FAIL.

- `$.DispatchEvent("CitadelConCommand", "+chatwheel")` opens the wheel and `-chatwheel` closes it, from script,
  including in the lobby. The wheel's content is filled by the next poll. A first attempt in the first ~4 s
  after load fails (the wheel is not ready); from about 8 s on it works.
- `RadialContentContainer` holds, in DOM order, one `RadialSegment radialDepth0` per sector followed by one
  `RadialSegment radialDepth1` per sub-option of that sector, in the order the child list gives. Each has a
  `PingDescription` label with the localized text. A sector with parent 1063 read as
  `Going to Rat | Going to Rat, Take the Rejuvenator, Let's steal their farm`, parent 1146 as
  `Split Push | Split Push, Going to Rat, Going to farm`, matching the generator's child order. `RadialBackgroundsContainer`
  mirrors the same structure.
- Writing a parent ID and re-reading the wheel returned the same triple (1063), and a single phrase returned
  that phrase, so the current assignment of every sector can be recovered without reading a convar.
- QOLLOCK's settings window lives in the escape menu (`CitadelHudEscapeMenu#EscapeMenu`). Its panels have no
  layout until the menu is open: dispatching the `CitadelToggleEscapeMenu` event and adding the class `Visible` to
  `SettingsWindow` gives it 832x764. A script-created overlay inside it is laid out within those bounds.
- `$.DispatchEvent("Activated", panel, "mouse")` triggers a button's `onactivate`, and `SetSelected` on a script-built
  `DropDown` fires its `oninputsubmit` handler.
- The engine `screenshot` command is not reachable through `CitadelConCommand` (no file was written); layout was
  checked from `actuallayout*` values instead.
- Self-test result: 31 checks passed, 0 failed (wheel read at start; Customize button opens the overlay; overlay, modal,
  right panel, fields and status inside their parents for three views; 8 chips inside the preview and not overlapping;
  triple and single written then read back through the wheel; chip click selects the slot; Three options / Single
  phrase buttons change the slot; picking a phrase another option uses swaps the two).

## Memory and frame time by pool size (agent runs, 2026-12-06)

Method: `tools/measure/` builds a VPK for a pool config and runs the game with `-condebug`; `cw_measure.js` waits
100 s in the hideout, enters `dl_midtown`, returns to the hideout at 215 s and quits at 270 s. Game memory is VmRSS
sampled every 10 s from `/proc`; FPS is the engine's performance report ("FPS: Avg, P1"), printed when a map is left.
The first design (4 phrases chosen in any order, parent distinct) generates N(N-1)(N-2)(N-3) parents.

| Phrases | Parents | Menu (MB) | Map (MB) | Peak (MB) | Hideout FPS avg |
| --- | ---: | ---: | ---: | ---: | ---: |
| none (2 runs) | 0 | 3802, 3764 | 4333, 4418 | 4934, 5617 | 755, 745 |
| 12 | 11,880 | 4008 | 4716 | 5005 | 742 |
| 16 | 43,680 | 3991 | 4654 | 5650 | 742 |
| 20 | 116,280 | 4183 | 4800 | 5843 | 740 |
| 24 | 255,024 | 4021 | 4967 | 7183 | 745 |
| 28 | 491,400 | 4623 | 5677 | 6513 | 747 |
| 32 | 863,040 | 5233 | 6468 | 7014 | 743 |
| 34 | 1,113,024 | 6004 | 7161 | 7754 | 736 |
| 36 | 1,413,720 | 6236 | 7698 | 9903 | 742 |

- Run-to-run noise is about 200 MB in the menu and 700 MB at peak (two no-mod runs). Frame time, the share of slow
  ticks and FPS show no trend with size; the map-session FPS reports (avg 520-570, P1 85-190) include the map-load
  hitch and are equally noisy without the mod. The 36-phrase run passed 8 GB and had one slower stretch (avg 408 FPS).
- Cost is about 1.7 KB per parent in the client and more with the local server's copy; compile memory 10.4 GB at 34
  phrases. The first ramp numbers for 20-32 phrases were invalid: the compiler refused those files (see below) and
  the game ran without the pool; they were redone after the fix.
- "All phrases" is not reachable with this encoding: 68 phrases are usable and would need
  about 19.5M parents.
- Chosen design (sorted sub-options, sector phrase free among 32 phrases, 143,840 parents): menu 4253 MB (+0.5 GB),
  map 4985 MB (+0.6 GB), peak 5670 MB, hideout FPS 738, built in 8 s into a 1.2 MB VPK.

## Resource compiler: entry names are hashed (agent run)

- `resourcecompiler` failed on generated files of 116,280 or more entries with `Found duplicate member '"CW 74886"'`
  although no name repeated. MurmurHash2 of the lower-cased name with seed 0x31415926 gives the same 32-bit value for
  "CW 67191" and "CW 74886", and that was the first colliding pair in the 863,040-entry file, so the compiler refuses
  names that hash alike. `make_vdata.py` now renames a colliding entry. Not a game limit, only the compiler's.

## Saving (agent run)

- The game keeps the slots in `~/.local/share/Steam/userdata/<id>/1422450/local/cfg/user_convars_0_slot0.vcfg`
  (mirrored to `remote/user_convars.vcfg`) and wrote it on clean exit. With a killed game the change was lost.
- With `host_writeconfig` dispatched 1.5 s after a change, the file changed with the game still running:
  slot 1 went 1 -> 60651 -> 1 in the file, and the file was rewritten within about 2 s each time.

## Self test with the chosen design (agent run)

34 checks passed, 0 failed: layout (three views), quad and single written and read back through the wheel, chip
click, Four options button, option 3 chosen keeps pool order, an option cannot repeat the sector phrase, choosing an
option as the sector phrase swaps them, Single phrase button, restore, and the save checks above.

## Four sub-options and the lower sectors (agent runs after the maintainer's report)

- Report from a real match: the sector phrase (a generated parent id) was not received by other players; the
  sub-options (native ids) probably were. Consistent with a server that knows only the game's own ids; not confirmed
  beyond the maintainer's observation.
- Test of whether the wheel handles four sub-options (parents with 3 and 4 children, wheel opened by script and the
  sub-option segments revealed): the DOM holds 4 sub-option segments and 4 backgrounds, and the engine spaces the
  icons evenly across the sector (343, 354, 6, 17 degrees for four; 345, 0, 15 for three; radius about 198 px).
  Labels: with four, the two left labels ("Going to Rat", "Split Push") overlapped by about 64 x 25 px; with three
  there was a 10 px gap. The native Push Lane (four names in the vdata) showed three: the game hides the fourth lane.
  Only layout numbers were read; nothing was looked at on screen.
- The wheel reports the sub-options of the lower sectors (slots 4, 5, 6) in reverse of the child list's order
  (found when a migrated slot 4 and slot 6 read back as unknown groups with labels in reverse order); slots 1, 2, 3,
  7, 8 report them in list order. Decoding reverses slots 4-6 (`REVERSED_SLOTS`).
- Self test with the four-option design: 43 checks passed, 0 failed (readback of four-option and single slots, button
  and dropdown behaviour, ordering, layout of all views, save checks).

## Sub-option ring size (agent runs; layout numbers, nothing seen on screen)

- `client.dll` contains the names `RingInner`, `RingOuter`, `RingFade`, `RadialPanelSize`, `RingIconRadiusGap`,
  `RingIconAngularGap`, `RingIconMinSize`, `TextAnchor...`, and `cppRadialDeadzoneRadius_Inner` / `_Outer`, so the
  game reads those `@define` values from the wheel's stylesheet. The sub-option ring uses the `_Depth1` variants.
- Measured with `tools/selftest/cw_wheelgeom.js` (sub-options revealed one sector at a time, seven four-option
  sectors, wheel centre 960,540), parent icons were 26 px at r = 130 in every run:

| Ring (inner-outer) / icon min / label font | Sub icon | Icon radius | Label height | Overlapping label pairs (area) | Labels off screen |
| --- | ---: | ---: | ---: | ---: | ---: |
| native 0.17-0.225 / 24 / default | 30 px | 197 | 35 | 6 (2898 px2) | 0 |
| 0.20-0.33 / 44 / 24 | 44 px | 265 | 43 | 6 (1651 px2) | 0 |
| 0.21-0.40 / 48 / 22 (installed) | 50 px | 305 | 40 | 0 (0 px2) | 0 |

- The icon radius is the middle of the ring (native (0.17+0.225)/2 = 197; installed (0.21+0.40)/2 = 305), so the game's
  placement follows the defines. Whether the area the game accepts for selecting a sub-option follows them too is not
  tested (selection needs the mouse). Neighbouring icons are 11 degrees apart; at r = 305 that is 60 px.
- Overlaps at the native size are in the diagonal sectors, where neighbouring icons are closer vertically than a
  label is tall.
- The first geometry runs read zero sizes because the mod's own start-up scan closes the wheel again; the script now
  waits for it. During those runs the saved slots were once reset to "Going In" (1); they were restored from the
  backup and could not be reproduced: later runs of the same script and a plain restart kept them.

## Not verified

- What the overlay looks like (colors, text sizes, dropdown popups): only geometry was checked.
- Real mouse interaction (the self test uses scripted events), and the contextual toggle's appearance.
- Whether `-chatwheel` closes without sending when the cursor is over a sector (the scan closes the wheel).
- Parent IDs received by a teammate or a vanilla server.
- Which sector is selected on release (see stale hover text above).
- Whether QOLLOCK's scripts and mine can share one Panorama context (see DESIGN).
