# Sound clips (optional)

No audio ships with this repository. Laowuu works fine without any — every
trigger silently does nothing when a clip is missing.

If you want sound, drop your own files in this folder using the names below.
Only add clips you have the rights to use.

| File | Trigger |
|------|---------|
| `v2_awu_01_23.2-24.6.mp4` | command received (loud set) |
| `v2_awu_02_29.3-31.3.mp4` | command received (loud set) |
| `v2_awu_03_32.3-33.3.mp4` | command received (default set) |
| `v2_awu_04_35.6-36.8.mp4` | command received (loud set) |
| `v2_awu_05_38.0-38.8.mp4` | command received (default set) |
| `v2_awu_06_40.4-41.3.mp4` | command received (default set) |
| `v1_nagege_tight_04.0-07.0.mp4` | notification |
| `v1_nagege_safe_03.8-07.2.mp4` | spare |
| `sfx_cat_received.mp4` | task came back |
| `sfx_cat_meet.mp4` | spare |
| `sfx_cat_notification.mp4` | spare |

Playback uses macOS `afplay`, so any format it handles works — the `.mp4`
extension is just what the original clips used. To change which file belongs to
which trigger, edit the `SETS` map in `src/services/sound.js`.

Mute everything, change the volume, or test a clip from the **Voice** tab.
