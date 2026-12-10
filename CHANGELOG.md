# Changelog

## 1.0.3 - 2026-12-11

### Fixed
- Moved the timer outside the Discord voice-channel link by rendering a separate React Portal host.
- Added a visible-marker and host-placement reconciliation so the timer remains next to the voice panel across Discord re-renders.
- Preserved voice-panel route, children, and React props while adding the timer marker.
- Expanded timer event blocking to cover click, auxiliary click, and context-menu events.
- Added duplicate Portal protection and cleanup for Portal hosts on plugin shutdown.

## 1.0.2 - 2026-12-03

### Fixed
- Prevented persisted statistics from being overwritten when stored data uses an unsupported schema or cannot be read.
- Aligned the live Today counter with accounting across local midnight and system-clock jumps, assigning ambiguous intervals to their ending local date.

## 1.0.1 - 2026-12-03

### Changed
- Updated the plugin source URL to point to the latest stable GitHub Release.

## 1.0.0 - 2026-12-03

### Stable Release
- First stable release of CallDuration, bringing together voice-session duration and daily activity tracking with persistence, disconnect recovery, channel-switching handling, and a responsive timer display.

## 0.4.8 - 2026-12-02

### Fixed
- Restored a duplicate-insertion guard for the timer key `CallDurationTimer`, preventing the timer from being added more than once if the voice panel rerenders.

### Changed
- Updated README.md to document the implemented channel-switching, daily statistics, disconnect recovery, responsive layout, and troubleshooting behavior.
- Added dependency-free unit tests for duration formatting, local date helpers, midnight rollover, and elapsed-time accounting.

## 0.4.7 - 2026-12-02

### Changed
- Updated plugin metadata for prerelease distribution: the source metadata now points to `prerelease/CallDuration.plugin.js`.
- Removed the update URL metadata while retaining the plugin source metadata.

## 0.4.6 - 2026-12-02

### Fixed
- Added a dedicated timeout for the next local midnight so the Today value resets independently of the 500 ms UI ticker and React re-renders.
- Re-runs day rollover accounting from the timer view itself, ensuring the displayed value is refreshed even if a render is the first operation after a date change.

### Changed
- Consolidated daily rollover and elapsed-time advancement behind `refreshDay()`.
- The dedicated midnight timeout reschedules itself after rollover and is cleared with the other plugin timers during shutdown.

## 0.4.5 - 2026-12-02

### Changed
- Migrated the timer UI from a class-based React timer to a mounted function component built with hooks (`useRef`, `useEffect`, `useReducer`, and `useState`).
- Replaced the timer registry used by the class component with a mounted callback registry, which forces only active timer views to re-render.
- Reworked the plugin lifecycle around a `BdApi(meta.name)` instance and explicit `reset()` / `resetStatistics()` state initialization.
- Updated the accounting intervals: the UI ticker now runs every 500 ms and persistent statistics are saved every 15 seconds.
- Updated localization detection to read the Discord document language first, then `navigator.language`, with English as the fallback.
- Updated plugin metadata to target the `main` branch for source and update distribution.

### Fixed
- Limited persistent saving to a loaded plugin state with an active session.
- Moved layout measurement to mounted timer nodes so `ResizeObserver` and text measurement are active only when real timer DOM is present.
- Added a validated persisted-data schema (`SCHEMA_VERSION = 1`) and a maximum daily value guard of 24 hours.

## 0.3.18 - 2026-12-01

### Fixed
- Prevented a mounted timer interval from continuing to update after plugin shutdown.
- Limited throttled statistics saving to an active session, avoiding save attempts during an inactive lifecycle state.

## 0.3.17 - 2026-11-30

### Fixed
- Fixed the timer not returning from two lines to one after the sidebar was widened.
- Fixed layout measurement by temporarily removing the wrap class and measuring the timer in its single-line state.
- Restored the wrap class synchronously after measurement, before the next paint.

### Changed
- Replaced measurement on every periodic tick with `ResizeObserver` and `requestAnimationFrame`.
- Observed the timer and its ancestor elements to detect sidebar and available-width changes.
- Scheduled layout measurements only once per animation frame and canceled pending frames during unmount.
- Replaced Russian localization literals with Unicode escape sequences.

## 0.3.14 - 2026-11-30

### Fixed
- Synchronized the In Voice and Today counters so their displayed seconds advance consistently.
- Corrected elapsed-time accounting so `In Voice` uses the latest accounting checkpoint instead of an earlier session start after checkpoints are advanced.
- Corrected Today rollover handling when a session crosses midnight before the next periodic accounting tick.

### Changed
- Added responsive timer layout switching between single-line and two-line modes.
- Added `ResizeObserver` measurement for the timer and its parent, with a 1 px wrap threshold.
- Added an explicit `CallDuration-wrap` class: wrapped layout stacks the two counters vertically and hides the separator.
- Expanded timer event blocking to capture and bubble event handlers, preventing timer interactions from activating or interfering with the surrounding voice panel.
- Removed text-decoration and forced pointer behavior from the timer styling.

## 0.3.6 - 2026-11-30

### Changed
- Removed the implementation that wrapped the original voice panel component and inserted timer DOM inside it.
- Inserted the timer as a separate sibling element at index 2 of the voice panel children instead.
- Added a duplicate-insertion guard for the timer key `CallDurationTimer`.
- Added responsive CSS for narrow voice panels, wrapping the In Voice and Today text into separate rows.
- Hid the separator while the timer uses its vertical layout.
- Refined timer styling and event propagation handling for Discord's voice panel interactions.

## 0.3.1 - 2026-11-30

### Added
- Added daily voice activity tracking with two counters: In Voice for the current session and Today for the local calendar day.
- Added persistent storage for `todayDate`, `todayMs`, the current session channel, accumulated session time, and disconnect deadlines.
- Added English and Russian localization for the counter labels.
- Added local-day accounting: time crossing midnight is split between the previous and next local dates.
- Added a dedicated next-midnight timeout and local-date rollover logic.
- Added a 60-second disconnect recovery period, replacing the shorter grace period used in 0.2.0.
- Added support for restoring a recent active session or a session already inside its disconnect grace period after plugin restart.

### Fixed
- Fixed double counting in In Voice by advancing `lastPerf` and `activeSincePerf` after every elapsed-time update.
- Improved Today counter updates so both counters use a shared session elapsed value when aligning displayed second transitions.
- Replaced the literal bullet separator with the Unicode escape `\u2022` for the persisted source string.
- Added safeguards against negative elapsed values and invalid persisted values.

### Changed
- Reduced the UI update interval from 1000 ms to 250 ms.
- Added a 5000 ms throttled persistence interval for active sessions.
- Preserved session recovery, channel switching, and RTC store listener behavior from the 0.2.0 implementation.
- Used `performance.now()` for active-session checkpoints and `Date.now()` for wall-clock, persistence, and midnight calculations.

## 0.2.0 - 2026-11-30

### Changed
- Reworked voice-session tracking around Discord's `RTCConnectionStore` instead of `SelectedChannelStore`.
- Replaced periodic polling of voice state with `RTCConnectionStore.addChangeListener()` change notifications.
- Added validation for required RTC methods: `isConnected()`, `getChannelId()`, `addChangeListener()`, and `removeChangeListener()`.
- Added separate handling for entering, leaving, reconnecting to the same channel, and switching to another voice channel.
- Preserved the accumulated session when switching directly between voice channels; switching starts a new session for the destination channel.
- Introduced a disconnect grace timeout so a transient disconnect does not immediately end or reset the active session.
- Changed the disconnect grace period to 2 seconds in this version.
- Reworked timer lifecycle management so timer intervals are started and stopped with the session instead of remaining independent of connection state.
- Added cleanup for RTC listeners, patchers, injected styles, and timer/disconnect timeouts.
- Updated plugin metadata, including the prerelease source/update URLs and the plugin description.
- Updated the timer styling to use Discord's `--text-muted` color and tabular numerals.

## 0.0.1 - 2026-11-30

### Added
- Added the initial BetterDiscord timer implementation for the voice channel panel.
- Added voice-state polling through `SelectedChannelStore.getVoiceChannelId()` every 500 ms.
- Added a one-second React timer interval that displayed elapsed time in `HH:MM:SS`, with optional days.
- Added a 1.5-second disconnect grace period before resetting the session.
- Added the initial patch for Discord's forward-ref voice panel component.
- Added initial timer CSS and plugin lifecycle cleanup.
