# Laowuu — desktop pet

> **A WorkBuddy @ Singapore workshop project.**
> Built start to finish in about **one hour**, using one main chat plus five
> parallel worker chats. The exact prompts, the model used in each session, the
> assets, and the method are all written up in
> **[BUILD-STORY.md](BUILD-STORY.md)** — start there if you want to build
> something like this yourself.

A grumpy orange tabby that lives on your Windows or macOS desktop. It watches your inbox
and calendar, keeps a daily work log, shows your recent GitHub activity, and
hands tasks to [WorkBuddy](https://www.workbuddy.ai).

![LaoWu and the seal-point Siamese facing each other](src/assets/companions.png)

## What it does

- **Always-on-top cat** you can drag anywhere. It breathes, walks, scratches,
  naps, and talks back in a speech bubble.
- **Right-click menu** listing everything it can do.
- **Inbox** — unread Gmail, announced when something new arrives.
- **Calendar** — a real month grid merging Google Calendar with a local JSON
  file you control.
- **Jobsheet** — a daily CSV work log (job + hours) with inline editing and
  backups.
- **GitHub** — your recent commits and pull requests, grouped by day.
- **Hold to talk (macOS)** — press and hold the cat (or a hotkey), speak, release.
  Laowuu transcribes with macOS Speech and sends the task to WorkBuddy.
- **Notifications** — new mail, an event starting within 15 minutes, or your
  own reminders make the cat call out.
- **Feed the cat** — drop files on it and they go to the Recycle Bin on
  Windows or the Trash on macOS.
- **Tray icon** for quick access and quit.

Everything is opt-in. With no accounts connected it is just a cat that walks
around your screen.

## Requirements

| Need | For |
|------|-----|
| Windows 10 or 11 (x64) | desktop pet and typed WorkBuddy drafts |
| macOS 11 or newer | desktop pet, hold-to-talk and automatic task submission |
| Node.js 18+ and npm | running the app |
| Xcode Command Line Tools (`swiftc`) | building the speech helper |
| ImageMagick (`brew install imagemagick`) | only to regenerate the sprite parts |

## Quick start

```bash
git clone https://github.com/Hzxin/laowuu.git
cd laowuu
npm ci
npm start
```

The cat appears near the bottom-right of your screen.

### Windows portable build

[Download the Windows x64 preview](https://github.com/Hzxin/laowuu/releases/tag/v0.1.0-windows-preview).
Extract the ZIP and open `Laowuu.exe`.

To build from source:

```powershell
npm run build:windows
```

Open `dist/Laowuu-win32-x64/Laowuu.exe`. To move Laowuu to another PC,
copy the whole folder. This build is unsigned.

With WorkBuddy for Windows installed, open **Tasks**, type a prompt and select
**Open in WorkBuddy**. Review and submit the draft in WorkBuddy. If the link
cannot open or the prompt is too long, copy the text into WorkBuddy directly.
Hold-to-talk and its global hotkey are disabled on Windows.

### macOS launch options

If `npm start` gives you a blank window or a module error, use the wrapper — it
clears `NODE_OPTIONS` and `ELECTRON_RUN_AS_NODE`, which some agent runtimes
inject and which force Electron into Node-only mode:

```bash
./launch.sh
```

#### Optional macOS `.app` bundle

`Laowuu.app` is a thin launcher around this folder, so it has to know where the
project lives — generate it locally:

```bash
npm run build:app     # writes ./Laowuu.app
open Laowuu.app
```

## Talking to the cat

| Action | What happens |
|--------|--------------|
| **Click** | opens the control panel |
| **Right-click** | opens the menu of everything Laowuu can do |
| **Double-click** | scratch |
| **Press and hold (macOS)** | start listening, then release to send |
| **Drag** | move the cat |
| **Drop files on it** | moves them to the Recycle Bin or Trash |

The same actions are in the right-click menu and the menu bar tray icon. The
cat also wanders off on its own: a short walk every 18–36 seconds, a scratch
every minute or two.

## The panel

![WorkBuddy panel showing sample inbox messages and the Cat menu](assets/previews/workbench-panel.png)

| Section | Actions |
|---------|---------|
| **Inbox** | Read unread Gmail and open a message. |
| **Calendar** | Browse the month or agenda and add local events. |
| **Work log** | Edit the daily jobsheet or switch to GitHub activity. |
| **Tasks** | Open a draft in WorkBuddy on Windows, or send a typed or dictated task on macOS. See recent commands on either platform. |
| **Settings** | Manage connections, preferences, voice, hotkeys, and sounds. |

Drag **Cat size** in the panel header for a live adjustment from 50% to 220%. The cat remembers this size after you switch coats or relaunch. Choose English or Chinese for mail, calendar, and task dialogue under **Settings → Preferences → Cat dialogue**.

Right-click the floating cat or choose **Cat menu** in the panel to switch cats, change direction, play, or quit. Right-click a text field for editing commands.

Open the panel straight onto a tab from a terminal:

```bash
./launch.sh --tab=jobsheet
```

Valid values: `inbox`, `calendar`, `jobsheet`, `github`, `send`, `voice`,
`settings`. When launching from `Laowuu.app`, LaunchServices does not forward
arguments — set `startupTab` in `~/.laowuu/config.json` instead. It is one-shot:
Laowuu opens on that tab once, then clears the key.

## Google setup (Gmail + Calendar)

1. Open <https://console.cloud.google.com/apis/credentials>.
2. Create a project, or use an existing one.
3. Enable the **Gmail API** and the **Google Calendar API** under
   *APIs & Services → Library*.
4. Create an **OAuth client ID** of type **Desktop app**.
5. Paste the Client ID and Client secret into Laowuu's *Settings* tab.
6. Click **Save**, then **Connect Google**, and allow access in the browser.

Requested scopes are read-only: `gmail.readonly`, `calendar.readonly` and
`userinfo.email`. Tokens are stored in `~/.laowuu/config.json` with `0600`
permissions.

### Your own calendar file

Laowuu merges Google Calendar with `~/.laowuu/calendar.json`:

```json
[
  {
    "title": "Standup",
    "date": "2026-12-06",
    "time": "10:00",
    "endTime": "10:15",
    "location": "Zoom",
    "notes": "Bring the silly cat"
  }
]
```

These appear alongside Google events, tagged `local`. The *Calendar* tab has an
**Open file** button.

## GitHub

The *GitHub* tab shows commits you authored and pull requests you opened or
reviewed, grouped by day. Laowuu calls the GitHub API directly with a token you
provide.

1. Create a classic token with the `repo` and `read:user` scopes (the tab links
   straight to the right page).
2. Paste it in and press **Save & connect**.

The token is stored in `~/.laowuu/config.json` with `0600` permissions.
**Disconnect** clears it. Commit search covers the default branch only, so work
on other branches shows up once it lands there.

## Hold to talk → WorkBuddy (macOS)

Press and hold the cat for about a third of a second, speak, then release — or
hold the hotkey (F5 by default) from anywhere. Laowuu:

1. records from the microphone and transcribes with the macOS Speech framework,
2. opens a WorkBuddy task with your words already in the input box,
3. presses Return to send it,
4. hands focus back to whatever app you were in.

The deep link only prefills the input; the Return keypress is why Accessibility
is required.

### Build the speech helper first

The recorder is a small Swift binary that is not committed:

```bash
npm run build:voice
```

Until you build it, Laowuu says the helper is missing and everything else keeps
working.

### Permissions (one-time)

Enable these in **System Settings → Privacy & Security**:

| Permission | Why |
|------------|-----|
| Microphone | record while you hold |
| Speech Recognition | transcribe what you said |
| Accessibility | watch the hotkey and press Return |

The *Voice* tab shows the live status of all three and has buttons that jump to
each settings pane.

### About the hotkey

F5 on a MacBook is a media key, so the watcher listens for both regular key
events and media-key events. It only listens — it never swallows the key — so
your keyboard brightness still changes while you talk. To stop that, turn on
**Use F1, F2, etc. as standard function keys** in *System Settings → Keyboard*.
Change the key, or switch the hotkey off, in the *Voice* tab; a restart applies
a new key.

## Sounds

Laowuu ships with six original synthesized cat calls. Preview a command, new mail, reminder, task completion or face-off in **Voice → Sounds**. A completed task earns a two-note chirp and a raised paw. Mute and volume apply to every cue. Optional personal clips take priority over the bundled sound for their trigger. [Sound filenames](assets/sounds/README.md)

## Notifications

The desktop cat checks these sources while it is running.

- **Gmail** — unread messages it has not seen before.
- **Calendar** — an event starting within the next 15 minutes.
- **Reminders** — `~/.laowuu/reminders.json`:

```json
[
  { "text": "Call the vet", "at": "2026-12-06T09:30" }
]
```

The first check records a baseline. The cat announces an upcoming calendar event once, before it starts. Personal reminders are checked locally every 30 seconds and expire one minute after their scheduled time.
**Check mail & calendar now** in the *Voice* tab (or the right-click menu)
forces a check.

## Jobsheet (CSV)

WorkBuddy opens the jobsheet on request. It does not schedule daily prompts to fill it.

One CSV per day at `~/.laowuu/jobsheet/<YYYY-MM-DD>.csv`, always with this
header:

```csv
job,hours
Fix login redirect bug on staging,1.5
Review PR #214 - payment webhook retry,0.75
Write weekly status update,0.5
```

The tab gives you day navigation, inline editing, a running total, **Back up**
(copies the day into `~/.laowuu/backups/`) and **Show in Finder**. Writes are
atomic, and the parser handles quoted fields, embedded commas and CRLF — so you
can safely edit the same file in Excel, Numbers or a text editor. Hours are
plain decimals: `1.5`, not `1h30m`.

## Animations

The orange tabby and the blue-eyed seal-point Siamese each have six illustrated poses. Laowuu blinks, scratches an ear, arches his back and naps. The prowl animates alternating feet within 64 points of the spot where you placed him. Right-click **Switch to Siamese** or **Switch to LaoWu** for a face-off. The visitor approaches from the opposite side and becomes your desktop cat. Choose **Face right** or **Face left** in the right-click menu to set the resting direction for both cats. The choice persists across launches. Reduce Motion switches immediately.

Open [the animation preview](src/animation-preview.html) in a browser to try the poses using the same renderer as the app.

## Privacy

- Nothing is sent anywhere until you connect an account.
- Google and GitHub calls go straight from your machine to their APIs with
  credentials you provide.
- Speech recognition runs on-device by default; tick **Use Apple's cloud
  recognizer** in the *Voice* tab if you want Apple's servers instead.
- All local state lives in `~/.laowuu/` (`0600` on `config.json`): Google and
  GitHub tokens, pet position, jobsheets, backups, reminders and voice history.

## Project layout

| Path | Purpose |
|------|---------|
| `main.js` | Electron main process: windows, tray, right-click menu, IPC |
| `preload.js` | secure renderer bridge |
| `src/pet.*` | cat window, pose rendering, dragging, hold-to-talk |
| `src/panel.*` | control panel UI |
| `src/bubble.*` | speech bubble window |
| `src/animation-preview.html` | browser preview of the animations |
| `src/assets/poses/` | tabby and Siamese character poses |
| `src/services/auth.js` | Google OAuth with a local callback server |
| `src/services/gmail.js` | unread Gmail reader |
| `src/services/calendar.js` | Google + local calendar merger |
| `src/services/github.js` | GitHub REST: token check, commits and PRs |
| `src/services/jobsheet.js` | daily CSV read/write, atomic save, backups |
| `src/services/voice.js` | spawns the speech helper, parses transcripts |
| `src/services/workbuddy.js` | deep link + Accessibility send |
| `src/services/taskwatch.js` | watches WorkBuddy transcripts for task completion |
| `src/services/notify.js` | Gmail / calendar / reminder polling |
| `src/services/sound.js` | clip sets per trigger, `afplay` playback |
| `src/services/swallow.js` | moves dropped files to the Trash |
| `src/services/config.js` | `~/.laowuu/config.json` persistence |
| `native/laowuu-listen.swift` | macOS Speech recorder and transcriber |
| `scripts/make-cues.py` | regenerates the original audio cues |
| `scripts/make-app.sh` | generates `Laowuu.app` for this machine |

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| Blank window or module error on `npm start` | use `./launch.sh` |
| "Speech helper is missing" | run `npm run build:voice` |
| Voice does nothing | check the three permissions in the *Voice* tab |
| "Laowuu needs Accessibility permission" | enable Laowuu (and Electron, if listed) in *Privacy & Security → Accessibility* |
| Panel opens on the wrong tab | `startupTab` is one-shot — set it again, or use `./launch.sh --tab=…` |
| Jobsheet looks stale after editing elsewhere | press **Refresh** in the tab |

Run `npm run dev` to open DevTools for the pet and panel.

## License

MIT — see [LICENSE](LICENSE).
