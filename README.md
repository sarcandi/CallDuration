# CallDuration

A lightweight [BetterDiscord](https://betterdiscord.app/) plugin that tracks the duration of your current voice session and your daily voice activity.

CallDuration is designed around reliability, minimalism, and maintainability.

<img width="423" height="299" alt="image" src="https://github.com/user-attachments/assets/b18d4a98-adec-4f7f-8d96-adb50763f160" />

## Features

- **Live session duration** — displays `In Voice` as `HH:MM:SS`.
- **Daily voice activity** — displays `Today` for the current local calendar day.
- **Channel switching** — switching directly to another voice channel starts a new session counter for the destination channel.
- **Disconnect recovery** — restores an active or recently disconnected session within a 60-second grace period.
- **Persistent statistics** — saves the current-day total and resumable session state for plugin or Discord restarts.
- **Local-day rollover** — resets `Today` at local midnight and splits time crossing midnight between adjacent days.
- **English and Russian labels** — uses English or Russian according to the Discord document language and browser locale.
- **Responsive layout** — switches to a stacked layout when the voice panel is too narrow.
- **Lifecycle cleanup** — clears listeners, intervals, timeouts, patches, and injected styles when disabled.
- **No external runtime dependencies**.

## Requirements

- Discord desktop client
- [BetterDiscord](https://betterdiscord.app/)
- BetterDiscord's data storage API for saving statistics

## Installation

1. Download `CallDuration.plugin.js` from the [latest release](https://github.com/sarcandi/CallDuration/releases/latest).
2. Open Discord.
3. Navigate to **User Settings → BetterDiscord → Plugins**.
4. Open the plugins folder.
5. Place `CallDuration.plugin.js` inside the folder.
6. Enable CallDuration.

## How it works

The plugin reads Discord's RTC connection state and monitors changes in the active voice channel.

- Entering a voice channel starts the timer.
- Switching directly between voice channels ends the previous session and starts a new session for the destination channel.
- Leaving voice channels stops the timer after a short transition grace period.
- The `Today` counter includes time spent in voice during the current local day.

If the plugin is enabled while already connected to a voice channel, timing starts when the plugin is enabled. Discord does not expose the original connection timestamp through the interface used by this plugin.

### Statistics and recovery

The plugin stores an active session only for recovery purposes. A recent session can be restored after a restart when:

- the plugin is restarted within 60 seconds of the saved active session state, or
- the session is already within an existing 60-second disconnect grace period.

Switching to another channel starts a new session; CallDuration does not keep per-channel statistics. The `Today` total remains cumulative across voice sessions for the current local day.

Statistics are stored through the BetterDiscord data API. Corrupt or unsupported saved data is validated and ignored until a new valid value can be saved.

## Configuration

CallDuration does not require additional configuration.

## Updates

To publish a release, push a tag in the exact `vX.Y.Z` format (for example, `v1.0.0`). The workflow validates the tag, runs the repository's CI checks, and publishes only after validation succeeds. Each GitHub Release includes the ready-to-install `CallDuration.plugin.js` file.

Download the latest version from the [Releases page](https://github.com/sarcandi/CallDuration/releases/latest).
Replace `CallDuration.plugin.js` in the BetterDiscord plugins folder, then reload or re-enable the plugin.

## Troubleshooting

- If the timer is not shown, confirm that the plugin is enabled and that you are connected to a voice channel.
- Open the Discord developer console for `CallDuration` startup or module lookup errors.
- Removing or changing plugin data through BetterDiscord settings may reset the saved session and daily statistics.

## Compatibility

Discord regularly changes its internal implementation. Compatibility with future Discord updates cannot be guaranteed.

The plugin validates required Discord modules during startup and reports errors through the BetterDiscord logger. Discord voice panel behavior has not been verified across every Discord release.

## Development

The plugin is written in JavaScript and uses the BetterDiscord API.

There are no external runtime dependencies.

## Source and history

- [Source code](https://github.com/sarcandi/CallDuration/blob/main/CallDuration.plugin.js)
- [Changelog](CHANGELOG.md)
- [Releases](https://github.com/sarcandi/CallDuration/releases)

## Feedback

Use the GitHub issue templates to report a bug or request a feature:

- [Bug report](https://github.com/sarcandi/CallDuration/issues/new?template=bug_report.yml)
- [Feature request](https://github.com/sarcandi/CallDuration/issues/new?template=feature_request.yml)

## License

Distributed under the [GNU General Public License v3.0](LICENSE).

## Author

**SARCANDI**
