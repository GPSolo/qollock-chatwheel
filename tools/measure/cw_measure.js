// Measurement helper, included only by tools/measure/build.sh. Logs [CW-MEASURE] lines, enters the sandbox map
// from the hideout after a fixed time, and quits after a fixed time in the map, so that memory and frame time can
// be sampled from outside (see run.sh). Changes no convar.
(() => {
    "use strict";
    const TAG = "[CW-MEASURE] ";
    const log = message => $.Msg(TAG + message);
    const safe = (fn, fallback) => { try { return fn(); } catch (_) { return fallback; } };
    const dispatch = command => $.DispatchEvent("CitadelConCommand", command);
    let root = $.GetContextPanel();
    for (let up = safe(() => root.GetParent(), null); up; up = safe(() => root.GetParent(), null)) root = up;
    const MENU_SECONDS = 100;
    const BACK_SECONDS = 215;
    const QUIT_SECONDS = 270;
    // The marker lives on the top-level panel; if a map load recreates the HUD (and this script) it stops a second
    // `map` command. Both timers count from this script's load.
    log("loaded t=" + new Date().toISOString() + " entered=" + safe(() => root.GetAttributeString("cwm_entered", ""), "?"));
    $.Schedule(MENU_SECONDS, () => {
        if (safe(() => root.GetAttributeString("cwm_entered", ""), "") === "1") { log("already entered the map"); return; }
        safe(() => root.SetAttributeString("cwm_entered", "1"));
        log("entering map dl_midtown");
        dispatch("map dl_midtown");
    });
    // Leaving a map makes the engine print its performance report (FPS, per-system times) for that map, so the map
    // session is reported by going back to the hideout before quitting.
    $.Schedule(BACK_SECONDS, () => { log("back to the hideout"); dispatch("map dl_hideout"); });
    $.Schedule(QUIT_SECONDS, () => { log("quitting"); dispatch("quit"); });
})();
