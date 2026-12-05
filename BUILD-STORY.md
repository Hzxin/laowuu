# How Laowuu was built in about an hour

A build log for anyone who wants to do something like this. It covers the method
(one orchestrator chat + parallel worker chats), the prompts that mattered, the
assets you need, and what to check before sharing it publicly.

Built during a WorkBuddy workshop, 5 December 2026. Everything below actually
happened — the timings are from the session transcripts.

---

## 1. The shape of the work

The whole thing was **one main chat that owned the architecture** plus **five
worker chats that each owned one feature**. The main chat never waited: while it
was wiring up the pet window and voice pipeline, the workers were clipping audio,
cutting sprites, and fighting Google OAuth in parallel.

| Chat | Started | Model | Owned |
|------|---------|-------|-------|
| **Main** — "Build Mac desktop pet laowuu" | 14:51 | Hy4 flash → **minimax-m4** (switched 15:02) | Electron app, pet window, panel, voice → WorkBuddy, task-completion watcher |
| Worker A — audio | 14:55 | Hy4 flash | Clipped 11 cat sound clips from two Bilibili videos |
| Worker B — animation | 15:03 | Hy4 flash → **minimax-m4** (15:16) | Walk / scratch / tail animation from a single flat PNG |
| Worker C — Gmail | 15:13 | Hy4 flash → **minimax-m4** (15:40) | Google OAuth, unread inbox |
| Worker D — Calendar | 15:34 | **minimax-m4** | Real month/agenda calendar view |
| Worker E — Jobsheet + GitHub | 15:42 | **minimax-m4** | Daily CSV jobsheet, GitHub commits/PRs panel |

Timeline: first prompt **14:51**, voice confirmed working end-to-end **15:57**
(about 1h05m), last feature landed **17:07**.

### Which models ran

Two models did the work, and the split is worth knowing if you're planning a
similar build:

| Model | Where it ran | What it was good at |
|-------|--------------|---------------------|
| **Hy4 flash** (`hy4-flash-free`) | The first ~10 minutes of the main chat, and the first stretch of the audio, animation and Gmail workers | Fast, cheap — good for reading the existing chat, collecting assets, and the first pass at a feature |
| **minimax-m4** | Everything after 15:02, and all of Calendar + Jobsheet/GitHub from the start | The heavy lifting — the voice pipeline, the multi-round debugging, the calendar view, the CSV and GitHub work |

The pattern: **the build started on the fast model and moved to the stronger one
once the work turned into debugging.** The main chat switched at 15:02, about
eleven minutes in. The two workers that started after that point (Calendar,
Jobsheet + GitHub) ran on minimax-m4 for their whole life.

This matters for cost and for speed. The genuinely hard parts — the voice
stop-signal bug, the task-completion watcher — were all minimax-m4. The asset
clipping and the initial scaffolding were not.


---

## 2. The rule that makes parallel chats work

> **Every worker chat starts by reading the main chat, then claims one file
> territory and stays inside it.**

Each worker opened with the same two beats:

```
can you read chat 'Build Mac desktop pet laowuu'?
```

then its own assignment. That first line is the important one — it gives the
worker the architecture, the file layout, and the conventions, so it does not
invent a competing structure. Without it you get five cats and five panel
designs.

What kept it from colliding:

- **One owner per directory.** Animation owned `src/assets/parts/` and
  `scripts/build-parts.sh`. Audio owned `assets/sounds/`. Gmail owned
  `src/services/auth.js` + `gmail.js`. Nobody else touched those.
- **The main chat owned `main.js`** — the shared integration surface. Workers
  added a service module and said what IPC channel they needed; the main chat
  wired it. This is the only file that genuinely needs a single owner.
- **Workers reported back, they didn't merge.** Each one said "here's the file,
  here's the IPC call I need." The main chat did the integration.

### The opening prompt (main chat)

```
@image#1:"Screenshot 2026-12-05 at 2.47.57 PM.png"
i wanna build a mac desktop pet with this mascot cat named 'laowuu'
I want the cat to be able to read my gmail - able to have a custom or connected
calendar and able to send command to my codex / claude code
```

Note what it does: **attaches the mascot image**, names the thing, and lists
capabilities as outcomes rather than implementation. It does not say "use
Electron." The image is doing most of the work — the entire animation system
later derived from that one PNG.

### The pivot prompt (worth copying the pattern)

Fourteen minutes in, the original plan was scrapped:

```
i think scrap the codex/claude option - a simple way to get laowuu connected to
workbuddy itself will be better - also i want a audio with laowuu where on hold
it picks up what i say - and directly send to workbuddy at the background to
kickstart a task
```

Cutting scope early is the highest-leverage move in the whole session. The
Codex/Claude integration would have been a second app's worth of auth and
process management. Replacing it with "talk to the app we're already inside"
removed all of that.

### The hotkey prompt

```
Can i make laowu then connect to workbuddy? where use this sound-to-text or text
prompts - it help me automatically create a task.
And can the voice key be a short cut key on my mac? for e.g. my f5 key - when
hold - laowu try to listen to what i say - when unhold - sound compile and go
from sound-to-text and send to work buddy automatically - without having me to
open work buddy again
```

This is the prompt that turned a toy into a tool. The last clause — *"without
having me to open work buddy again"* — is the actual requirement. Everything else
is suggestion.

### Worker prompts (the shape to copy)

```
are you able to read chat 'Build Mac desktop pet laowuu'?
ok while the chat is working on UI and implementation u will help me collect
materials.
https://www.bilibili.com/en/video/BV1WNJy6jEG2/
at the beginning of video - there's a cat making '那个那个那个' cat sound - please
help extract as a mp4. i think it's between 0:04 to 0.08 or to 0.07 help verify..
https://www.bilibili.com/en/video/BV1iXN8emEMr/
can you clip a few 'a wu' or 'lao wu' from this cat - and add sound effect when
cats meet, cat received or cat noti also store as mp4 for later audio material
```

```
can you read 'Build Mac desktop pet laowuu'
So it has a mascot made with just @image#1 but it lacks animation - for e.g. a
cat walking animation - cat scratching.
```

```
Build Mac desktop pet laowuu
can you read this chat - it's working on a mac desktop app - the chat is working
on some chat feature and reminder/audio feature - you will work on gmail linking
- right now i still have to manually link it - too tedious, help me link it -
just let me know if you need any permission or action require my action
```

That last phrase — **"just let me know if you need any permission or action
require my action"** — is the single most useful sentence for a worker chat. It
tells the agent to do everything it can and stop only at a genuine human gate.

### The bug reports that actually fixed things

These are worth showing because they're what real debugging looks like. Each one
is short, and each one is a *symptom*, not a guess at a cause:

```
i said 'test' a few times to laowuu it doesn't seem to work?
```

```
i press the cat and say test mic - nth happens
```

```
i think the issue is when i un-press laowuu - it did not get a finish signal
```

The third one was **the user's own diagnosis, and it was correct.** The helper
process never received the stop command, so it sat there holding the microphone
open and never emitted a transcript. That one sentence saved a long search.

The pattern: **don't describe what you think is broken. Describe what you
observed and when.** The agent has logs and can read the code; you have the
timeline.

### The feature prompts (later, one at a time)

```
@image#1 send task should have its own panel - for a quick task send - instead
of in voice.
And when laowuu receive my voice and send task to workbuddy i hope there's a
sound effect
```

```
can laowu detect workbuddy task finished and give me a noti?
```

Both are one sentence, both attach a screenshot where the UI is involved. The
second one has no obvious answer — it required reading WorkBuddy's own session
transcripts to find a completion signal. Asking "can it do X" rather than "do X"
leaves room for the agent to tell you it's a bad idea.

---

## 3. Assets you need

That's the entire asset list. There is no art pipeline and no design system.

**One mascot PNG** — `src/assets/laowuu.png`, 227×170, transparent background.
This single flat image is the source for *all* animation. `scripts/build-parts.sh`
uses ImageMagick to slice it at the belly line into a body layer plus four leg
sprites, with a feathered top edge so legs blend back in. It then recomposes
them and pixel-diffs against the original to prove nothing was lost.

> The animation approach is worth stealing: **cut the layers programmatically
> and verify the recomposition is pixel-identical.** No redrawing, no artist, and
> the idle pose is guaranteed to match the source image exactly.

**Eleven sound clips** — `assets/sounds/`, all clipped from two public Bilibili
videos:

| File | Used for |
|------|----------|
| `v1_nagege_tight_04.0-07.0.mp4` | Notifications — the "那个那个那个" call |
| `v1_nagege_safe_03.8-07.2.mp4` | Same, with lead-in/out |
| `v2_awu_05_38.0-38.8.mp4`, `_06_`, `_03_` | Default "Laowuu heard you" — the gentle set |
| `v2_awu_01_`, `_02_`, `_04_` | Loud variants, kept as `commandLoud` |
| `sfx_cat_received.mp4` | "Task delivered" confirmation |
| `sfx_cat_meet.mp4`, `sfx_cat_notification.mp4` | Spare |

The gentle/loud split came from *measuring* every clip (peak + RMS via
`afconvert` and Python `wave`) rather than judging by ear. `v2_awu_01` turned
out to be the aggressive one at RMS −12.3 dB; it got demoted.

> These clips live in the local working copy only. The public repo ships no
> audio — see section 4. The app runs fine without them.

**Toolchain:** Node + Electron 33, `swiftc` (for the macOS Speech helper),
ImageMagick (for the sprite slicing). Nothing else.

---

## 4. Before you share this publicly

A scan of the repo for secrets and personal data came back **clean**:

- No API keys, tokens, or credentials in any tracked file. Google and GitHub
  credentials are entered by the user at runtime and stored in
  `~/.laowuu/config.json` (mode `0600`), outside the repo.
- No absolute home paths (`/Users/...`) in the code — everything resolves
  relative to the project or via `os.homedir()`.
- No email addresses or account names in the source.

Three things were flagged, and all three were handled before publishing:

1. **`.gitignore`** — `node_modules/` is 368 MB and must never be committed.
   The published repo ignores `node_modules/`, `Laowuu.app/` (it embeds a local
   path), the compiled speech binary, `.DS_Store`, logs, and `.env`/`*.pem`.

2. **`package.json` author** — the local working copy had a machine username;
   the published one uses the real GitHub handle, plus `repository`, `bugs`,
   `homepage` and `keywords`.

3. **The sound clips are cut from someone else's videos.** This was the one real
   judgement call. The published repo **ships no audio at all** — only
   `assets/sounds/README.md`, which lists the filenames and triggers so you can
   drop in your own. Every trigger silently does nothing when its clip is
   missing, so the app is fully functional without sound. That is the safe
   default for a public repo.

Also excluded from the public copy: the prebuilt `Laowuu.app` bundle and the
compiled speech helper, both of which are regenerated locally with
`npm run build:app` and `npm run build:voice`.

**Not in this doc, deliberately:** the Gmail address and GitHub handle used
during the session. They appear in chat history, not in the repo, and there's no
reason to publish them here.

> **Worth copying:** the local working copy and the published repo are *not* the
> same thing. The public version is a deliberate, sanitised subset — no audio, no
> binaries, no local paths. If you're publishing your own project, treat
> "what's in the repo" and "what's on my machine" as two separate questions.


---

## 5. What to copy for your own project

1. **Start with one image and one sentence.** The mascot PNG did more for this
   build than any prompt.
2. **Give every worker chat the same first line** — "read chat X" — then one
   territory. Parallelism without shared context is just five people guessing.
3. **Keep `main.js` (or whatever your integration surface is) single-owner.**
   Everything else can be parallel.
4. **Cut scope out loud.** The Codex/Claude removal at minute 14 saved hours.
5. **Report symptoms, not theories.** "I press and say test, nothing happens"
   beats "I think the IPC handler is broken." But if you *do* have a theory, say
   it — the user's "it did not get a finish signal" was exactly right.
6. **Ask "can it do X?"** when you're unsure. Sometimes the answer requires
   reading the host app's internals, and the agent will go find out.
7. **Let the agent verify its own work.** Several fixes here only worked because
   the agent was pushed to *prove* it: pixel-diffing the sprites, replaying
   detection against real finished sessions, checking the helper process
   actually exited. "Did you verify that?" is a cheap prompt with a high hit
   rate.

---

*Related: `README.md` covers how to run and configure Laowuu. This file is only
about how it was built.*
