# Feedback clips from the app
`./pull.sh` downloads clips + labels from Dropbox (worker admin endpoint, secret in `/workspace/.secrets/newrun-feedback-admin`)
into `/workspace/repcam-feedback-clips/<install>/` (`FB_DIR`), verifies size + Dropbox content_hash, then deletes each verified file from Dropbox (`--keep` to skip) and writes `manifest.json` (eval manifest entries; git-ignored, private).
Label → gt: `corrected`/`confirmed` = user-edited values, `implicit` = untouched (weak label), `notASet` (undo/delete) → gt 0 negative,
`missed` (⚑ button) → gt null + `needsCount` (count reps by hand). `FB_URL=http://localhost:8797 ./pull.sh` for a local worker.
Meta per clip: predicted exercise/reps/kg, repTimes (s from clip start), 10 Hz pose landmarks `[t, (x,y,vis)×33]`, viewHint, facing, device, app version.

v8.9: `eval/real/manifest.json` also has `realKg` (what was on the bar), `label*` (what the user confirmed), `regress` (clips the engine must
keep getting right) and `must` (the v8.8 clips, also checked at 30 Hz). Negatives (setup/rest clips) have `exercise: null, gt: 0`.

## v8.53 Læremodus (teach)
Since v8.53 the app records clips ONLY in teach mode. Each teach clip's label has `teach: true`, Rune's own `exercise`, `angle`
(side / front / front45 / rear45 / rear), `kg` and `reps` (typed after the set, no prefill), `confirmed`, and the app's hidden shadow
count beside it (`appReps`, `appExercise`, `appKg`, `shadow.sets[]` with rep times). `to-manifest.js` turns a confirmed teach label
into fasit automatically (`gt` = reps, `view`/`angle` = chosen angle, `fasit: true`; «Ikke et sett» → gt 0 negative) and writes
`teach-fasit.json` beside `manifest.json` (both git-ignored, private). Unanswered teach clips → `gt: null, needsCount`.

**Whole-session film (v8.53).** In teach mode the camera films the whole workout as gap-free pieces (`TEACH_CFG`: 1 Mbit/s,
a cut every `chunkMs` = 2.5 min in a pause, `maxChunkMs` = 4 min inside a set, never a piece under `minChunkMs`). Every piece has
`meta.teach` = `{session, idx, t0Ms, t1Ms, intervals[], sets[], events[], shadowSets[]}` (same session id, running number). The
flow is: choose exercise/angle/kg/reps → «Start sett» → «Ferdig med settet» → confirm reps. The film is cut at Start and at Ferdig,
so a label kind is `teachSet` (only the set), `teachPause` (only pause: gt 0, not a set) or `teachChunk` (mixed). A set interval
has `containsSet: true`, `marginS` (3 s) and the raw `buttonStart`/`buttonEnd`: the set lies INSIDE [Start, Ferdig], the first rep is
not at Start, and the edges of a set interval are never used as not-rep data (`negativeOk: false` in the manifest). Pause intervals
(`negativeOk: true`) are the not-a-set data.
