/**
 * @name CallDuration
 * @author SARCANDI
 * @version 1.0.2
 * @description Tracks voice channel session time and daily voice activity.
 * @authorId 722797455111880726
 * @authorLink https://sarcandi.com
 * @source https://github.com/sarcandi/CallDuration
 */

const TIMER_CLASS = "CallDuration-timer";
const WRAP_CLASS = "CallDuration-wrap";
const TIMER_KEY = "CallDurationTimer";
const DATA_KEY = "statistics";
const SCHEMA_VERSION = 1;

const GRACE_PERIOD = 60 * 1000;
const UPDATE_INTERVAL = 500;
const SAVE_INTERVAL = 15 * 1000;
const WALL_CLOCK_TOLERANCE_MS = 100;

const SEPARATOR = "\u2022";

const LOCALES = {
    en: {
        inVoice: "In Voice",
        today: "Today"
    },
    ru: {
        inVoice: "\u0412 \u043a\u0430\u043d\u0430\u043b\u0435",
        today: "\u0421\u0435\u0433\u043e\u0434\u043d\u044f"
    }
};

const CSS = `
.${TIMER_CLASS} {
    display: block;
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
    margin-top: 4px;
    color: var(--text-muted);
    font-size: 12px;
    line-height: 16px;
    font-variant-numeric: tabular-nums;
    user-select: none;
    text-decoration: none;
}

.CallDuration-line {
    display: flex;
    flex-direction: row;
    flex-wrap: nowrap;
    align-items: center;
    gap: 0 6px;
    width: max-content;
    white-space: nowrap;
}

.CallDuration-line > span {
    flex: 0 0 auto;
}

.${TIMER_CLASS}.${WRAP_CLASS} .CallDuration-line {
    flex-direction: column;
    align-items: flex-start;
    gap: 0;
    width: auto;
    white-space: normal;
}

.${TIMER_CLASS}.${WRAP_CLASS} .CallDuration-line > .CallDuration-separator {
    display: none;
}`;

function formatDuration(milliseconds) {
    const totalSeconds = Math.floor(Math.max(0, milliseconds) / 1000);

    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    return [hours, minutes, seconds]
        .map(value => String(value).padStart(2, "0"))
        .join(":");
}

function getLocalDateKey(timestamp = Date.now()) {
    const date = new Date(timestamp);

    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
}

function getNextLocalMidnight(timestamp) {
    const date = new Date(timestamp);
    date.setHours(24, 0, 0, 0);
    return date.getTime();
}

function getLanguage() {
    const locale = document.documentElement?.lang || navigator.language || "en";
    const code = String(locale).toLowerCase().split("-")[0];

    return Object.prototype.hasOwnProperty.call(LOCALES, code) ? code : "en";
}

function blockEvent(event) {
    event.preventDefault();
    event.stopPropagation();
}

/**
 * Builds the timer components once per plugin instance.
 * TimerView is mounted only while there is something to show, so its
 * ResizeObserver and measurement hooks always have a real DOM node.
 */
function createTimer(plugin) {
    const { createElement, useEffect, useReducer, useRef, useState } = plugin.bd.React;

    function TimerView({ currentText, todayText }) {
        const [wrap, setWrap] = useState(false);

        const rootRef = useRef(null);
        const lineRef = useRef(null);
        const frameRef = useRef(null);
        const scheduleRef = useRef(null);

        useEffect(() => {
            const measure = () => {
                const root = rootRef.current;
                const line = lineRef.current;

                if (!root || !line || !root.isConnected) return;

                // The available width depends on the layout state (the parent can
                // shrink around wrapped content), so always measure the single-line
                // layout. The class is restored synchronously, before any paint.
                const wasWrapped = root.classList.contains(WRAP_CLASS);
                let available = 0;
                let required = 0;

                try {
                    if (wasWrapped) root.classList.remove(WRAP_CLASS);

                    available = root.getBoundingClientRect().width;
                    required = line.getBoundingClientRect().width;
                } finally {
                    if (wasWrapped) root.classList.add(WRAP_CLASS);
                }

                if (available <= 0 || required <= 0) return;

                setWrap(required > available + 1);
            };

            const schedule = () => {
                if (frameRef.current !== null) return;

                frameRef.current = requestAnimationFrame(() => {
                    frameRef.current = null;
                    measure();
                });
            };

            scheduleRef.current = schedule;

            let observer = null;
            const root = rootRef.current;

            if (typeof ResizeObserver !== "undefined" && root) {
                observer = new ResizeObserver(schedule);
                observer.observe(root);

                if (root.parentElement) observer.observe(root.parentElement);
            }

            schedule();

            return () => {
                scheduleRef.current = null;

                if (frameRef.current !== null) {
                    cancelAnimationFrame(frameRef.current);
                    frameRef.current = null;
                }

                if (observer !== null) observer.disconnect();
            };
        }, []);

        // Re-measure after every render (throttled by requestAnimationFrame),
        // so wrapping converges even if no observed node reports a resize.
        useEffect(() => {
            if (scheduleRef.current) scheduleRef.current();
        });

        const renderParts = () => [
            createElement("span", null, currentText),
            createElement("span", { className: "CallDuration-separator" }, SEPARATOR),
            createElement("span", null, todayText)
        ];

        return createElement(
            "div",
            {
                ref: rootRef,
                className: wrap ? `${TIMER_CLASS} ${WRAP_CLASS}` : TIMER_CLASS,
                onClick: blockEvent,
                onAuxClick: blockEvent
            },
            createElement(
                "div",
                { ref: lineRef, className: "CallDuration-line" },
                ...renderParts()
            )
        );
    }

    return function CallDurationTimer() {
        const [, forceUpdate] = useReducer(value => value + 1, 0);

        useEffect(() => {
            plugin.mounted.add(forceUpdate);

            return () => {
                plugin.mounted.delete(forceUpdate);
            };
        }, []);

        if (!plugin.started || plugin.activeSincePerf === null) return null;

        // Roll the day over here too, so the value never depends on the ticker.
        plugin.refreshDay();

        const strings = LOCALES[plugin.language] ?? LOCALES.en;
        const now = performance.now();

        return createElement(TimerView, {
            currentText: `${strings.inVoice}: ${formatDuration(plugin.getSessionElapsed(now))}`,
            todayText: `${strings.today}: ${formatDuration(plugin.getTodayElapsed(now))}`
        });
    };
}

module.exports = class CallDuration {
    constructor(meta) {
        this.meta = meta;
        this.bd = new BdApi(meta.name);

        // Registry of live Timer instances (forceUpdate callbacks).
        // Maintained by mount/unmount, so it is not part of reset().
        this.mounted = new Set();
        this.Timer = null;

        this.reset();
    }

    reset() {
        this.started = false;
        this.dataLoadState = "unloaded";

        this.rtcStore = null;
        this.panelComponent = null;
        this.storeListener = null;

        this.ticker = null;
        this.disconnectTimeout = null;
        this.midnightTimeout = null;

        this.language = "en";

        // false = not observed yet; string | null = last seen voice channel.
        this.lastChannelId = false;
        this.lastSavePerf = null;

        this.loggedReadError = false;
        this.loggedPatchError = false;

        this.resetStatistics();
    }

    resetStatistics() {
        // Current session.
        this.sessionChannelId = null;
        this.sessionAccumulatedMs = 0;
        this.activeSincePerf = null;

        // Last accounting checkpoint.
        this.lastPerf = null;
        this.lastAccountingWall = null;

        // Disconnect grace period.
        this.disconnectDeadline = null;

        // Daily statistics.
        this.todayDate = getLocalDateKey();
        this.todayMs = 0;
    }

    findModules() {
        const { Webpack } = this.bd;

        this.rtcStore = Webpack.getStore("RTCConnectionStore");

        if (!this.rtcStore) {
            throw new Error("RTCConnectionStore was not found.");
        }

        for (const method of [
            "isConnected",
            "getChannelId",
            "addChangeListener",
            "removeChangeListener"
        ]) {
            if (typeof this.rtcStore[method] !== "function") {
                throw new Error(`RTCConnectionStore.${method}() is unavailable.`);
            }
        }

        const matches = Webpack.getModule(
            module => {
                if (module?.$$typeof?.toString() !== "Symbol(react.forward_ref)") return false;
                if (typeof module.render !== "function") return false;

                return module.render.toString().includes("createHref");
            },
            { first: false, searchExports: true }
        );

        if (!Array.isArray(matches) || matches.length === 0) {
            throw new Error("Voice panel component was not found.");
        }

        if (matches.length > 1) {
            // This signature is not unique; confirm the target in Discord before
            // adding a stronger discriminator based on internal component props.
            this.bd.Logger.warn(
                `Voice panel filter matched ${matches.length} components, using the first one.`,
                matches.map(match => String(match.render).slice(0, 120))
            );
        }

        this.panelComponent = matches[0];
    }

    getVoiceChannelId() {
        try {
            return this.rtcStore.isConnected()
                ? this.rtcStore.getChannelId() || null
                : null;
        } catch (error) {
            if (!this.loggedReadError) {
                this.bd.Logger.error("Could not read RTC connection state.", error);
                this.loggedReadError = true;
            }

            return undefined;
        }
    }

    loadData() {
        this.dataLoadState = "unloaded";
        this.resetStatistics();

        let data;

        try {
            data = this.bd.Data.load(DATA_KEY);
        } catch (error) {
            this.dataLoadState = "error";
            this.bd.Logger.error("Could not load saved data.", error);
            return;
        }

        if (data === null || data === undefined) {
            this.dataLoadState = "empty";
            return;
        }

        if (typeof data !== "object" || Array.isArray(data)) {
            this.dataLoadState = "incompatible";
            this.bd.Logger.warn("Saved data has an unsupported structure; preserving it.");
            return;
        }

        // Older versions stored the schema number under "version".
        const schemaVersion = data.schemaVersion ?? data.version;

        if (schemaVersion !== SCHEMA_VERSION) {
            this.dataLoadState = "incompatible";
            this.bd.Logger.warn(
                `Saved data schema ${schemaVersion ?? "unknown"} is not supported; preserving it.`
            );
            return;
        }

        this.dataLoadState = "loaded";
        const currentDate = getLocalDateKey();
        const currentMidnight = new Date().setHours(0, 0, 0, 0);
        const currentDayDuration =
            getNextLocalMidnight(currentMidnight) - currentMidnight;

        if (
            data.todayDate === currentDate &&
            Number.isFinite(data.todayMs) &&
            data.todayMs >= 0 &&
            data.todayMs <= currentDayDuration
        ) {
            this.todayMs = data.todayMs;
        }

        this.todayDate = currentDate;

        if (
            typeof data.sessionChannelId !== "string" ||
            !Number.isFinite(data.sessionAccumulatedMs) ||
            data.sessionAccumulatedMs < 0 ||
            !Number.isFinite(data.sessionSavedAt)
        ) {
            return;
        }

        const now = Date.now();
        const savedAt = data.sessionSavedAt;
        const age = now - savedAt;

        if (age < 0 || age >= GRACE_PERIOD) return;

        if (data.sessionWasActive === true) {
            this.disconnectDeadline = savedAt + GRACE_PERIOD;
        } else if (
            Number.isFinite(data.disconnectDeadline) &&
            data.disconnectDeadline > now
        ) {
            this.disconnectDeadline = data.disconnectDeadline;
        } else {
            return;
        }

        this.sessionChannelId = data.sessionChannelId;
        this.sessionAccumulatedMs = data.sessionAccumulatedMs;
    }

    saveData() {
        if (this.dataLoadState !== "empty" && this.dataLoadState !== "loaded") {
            return;
        }

        const data = {
            schemaVersion: SCHEMA_VERSION,

            todayDate: this.todayDate,
            todayMs: this.todayMs,

            sessionChannelId: this.sessionChannelId,
            sessionAccumulatedMs: this.sessionAccumulatedMs,

            sessionWasActive: this.activeSincePerf !== null,
            sessionSavedAt: Date.now(),

            disconnectDeadline: this.disconnectDeadline
        };

        try {
            this.bd.Data.save(DATA_KEY, data);
            this.lastSavePerf = performance.now();
        } catch (error) {
            this.bd.Logger.error("Could not save statistics.", error);
        }
    }

    getSessionElapsed(now = performance.now()) {
        if (this.activeSincePerf === null || this.lastPerf === null) {
            return Math.max(0, this.sessionAccumulatedMs);
        }

        const elapsed = Number.isFinite(now) && Number.isFinite(this.lastPerf)
            ? Math.max(0, now - this.lastPerf)
            : 0;

        return Math.max(0, this.sessionAccumulatedMs) + elapsed;
    }

    getTodayElapsed(now = performance.now()) {
        if (this.activeSincePerf === null || this.lastPerf === null) {
            return Number.isFinite(this.todayMs) ? Math.max(0, this.todayMs) : 0;
        }

        const nowWall = Date.now();
        const currentDate = getLocalDateKey(nowWall);
        const todayDateMatches = this.todayDate === currentDate;
        const accountingDateMatches =
            !Number.isFinite(this.lastAccountingWall) ||
            getLocalDateKey(this.lastAccountingWall) === currentDate;
        const sessionElapsed = this.getSessionElapsed(now);
        const monotonicInterval =
            Number.isFinite(now) && Number.isFinite(this.lastPerf)
                ? now - this.lastPerf
                : NaN;
        const wallInterval = nowWall - this.lastAccountingWall;
        const wallClockMatches =
            Number.isFinite(wallInterval) &&
            Number.isFinite(monotonicInterval) &&
            wallInterval > 0 &&
            monotonicInterval > 0 &&
            Math.abs(wallInterval - monotonicInterval) <= WALL_CLOCK_TOLERANCE_MS;
        let elapsed = Number.isFinite(monotonicInterval)
            ? Math.max(0, monotonicInterval)
            : 0;

        if (
            wallClockMatches &&
            (!todayDateMatches || !accountingDateMatches)
        ) {
            const dayStart = new Date(nowWall);
            dayStart.setHours(0, 0, 0, 0);
            elapsed = Math.min(
                elapsed,
                Math.max(0, nowWall - dayStart.getTime())
            );
        }

        const todayElapsed =
            (todayDateMatches && Number.isFinite(this.todayMs)
                ? Math.max(0, this.todayMs)
                : 0) +
            elapsed;

        // Align the second transitions of "Today" with "In Voice":
        // whole seconds come from the Today value, the fraction from the session.
        const fraction = sessionElapsed % 1000;

        return Math.max(
            0,
            Math.floor((todayElapsed - fraction) / 1000) * 1000 + fraction
        );
    }

    advanceAccounting() {
        if (this.activeSincePerf === null || this.lastPerf === null) {
            return;
        }

        const nowPerf = performance.now();
        const nowWall = Date.now();
        const delta = nowPerf - this.lastPerf;

        if (!Number.isFinite(delta) || delta <= 0) {
            if (delta === 0 && Number.isFinite(nowWall)) {
                this.lastAccountingWall = nowWall;
            }

            return;
        }

        const wallStart = Number.isFinite(this.lastAccountingWall)
            ? this.lastAccountingWall
            : nowWall - delta;

        this.sessionAccumulatedMs = Math.max(0, this.sessionAccumulatedMs) + delta;
        this.addTodayTime(wallStart, nowWall, delta);

        // Move both checkpoints forward, otherwise
        // getSessionElapsed() would count accounted time twice.
        this.activeSincePerf = nowPerf;
        this.lastPerf = nowPerf;
        this.lastAccountingWall = Number.isFinite(nowWall) ? nowWall : null;
    }

    addTodayTime(wallStart, wallEnd, duration) {
        if (!Number.isFinite(duration) || duration <= 0) return;

        const wallSpan = wallEnd - wallStart;
        const endDate = Number.isFinite(wallEnd)
            ? getLocalDateKey(wallEnd)
            : getLocalDateKey();

        if (
            !Number.isFinite(wallSpan) ||
            wallSpan <= 0 ||
            Math.abs(wallSpan - duration) > WALL_CLOCK_TOLERANCE_MS
        ) {
            // A wall-clock jump has no recoverable boundary timing; assign the
            // monotonic interval to its end date instead of inventing a split.
            if (endDate !== this.todayDate) {
                this.todayDate = endDate;
                this.todayMs = 0;
            }

            this.todayMs =
                (Number.isFinite(this.todayMs) ? Math.max(0, this.todayMs) : 0) +
                duration;
            return;
        }

        if (!Number.isFinite(this.todayMs) || this.todayMs < 0) {
            this.todayMs = 0;
        }

        let cursor = wallStart;
        let remainingDuration = duration;

        while (cursor < wallEnd && remainingDuration > 0) {
            const nextMidnight = getNextLocalMidnight(cursor);
            const segmentEnd = Math.min(wallEnd, nextMidnight);

            if (segmentEnd <= cursor) break;

            const segmentWallDuration = segmentEnd - cursor;
            const segmentDuration = Math.min(
                remainingDuration,
                duration * (segmentWallDuration / wallSpan)
            );

            const segmentDate = getLocalDateKey(cursor);

            if (segmentDate !== this.todayDate) {
                this.todayDate = segmentDate;
                this.todayMs = 0;
            }

            this.todayMs += segmentDuration;

            remainingDuration -= segmentDuration;
            cursor = segmentEnd;
        }

        if (remainingDuration > 0) {
            if (endDate !== this.todayDate) {
                this.todayDate = endDate;
                this.todayMs = 0;
            }

            this.todayMs += remainingDuration;
        }
    }

    syncTodayDate() {
        const currentDate = getLocalDateKey();

        if (currentDate !== this.todayDate) {
            this.todayDate = currentDate;
            this.todayMs = 0;
            this.saveData();
        }
    }

    // Brings accounting up to date and rolls "Today" over if the date changed.
    refreshDay() {
        this.advanceAccounting();
        this.syncTodayDate();
    }

    // Dedicated timer for the next local midnight: "Today" resets exactly
    // then, regardless of the 500 ms ticker or of UI re-renders.
    scheduleMidnight() {
        if (this.midnightTimeout !== null) return;

        const now = Date.now();
        const delay = Math.max(1000, getNextLocalMidnight(now) - now + 50);

        this.midnightTimeout = setTimeout(() => {
            this.midnightTimeout = null;

            if (!this.started) return;

            this.refreshDay();
            this.notifyMounted();
            this.scheduleMidnight();
        }, delay);
    }

    clearMidnightTimeout() {
        if (this.midnightTimeout !== null) {
            clearTimeout(this.midnightTimeout);
            this.midnightTimeout = null;
        }
    }

    notifyMounted() {
        for (const update of this.mounted) update();
    }

    // Single timer: accounting, throttled saving and UI refresh.
    // Runs only while a session is active.
    startTicker() {
        if (this.ticker !== null) return;

        this.ticker = setInterval(() => this.tick(), UPDATE_INTERVAL);
    }

    stopTicker() {
        if (this.ticker === null) return;

        clearInterval(this.ticker);
        this.ticker = null;
    }

    tick() {
        if (!this.started) return;

        this.refreshDay();

        if (this.activeSincePerf !== null) {
            const now = performance.now();

            if (this.lastSavePerf === null || now - this.lastSavePerf >= SAVE_INTERVAL) {
                this.saveData();
            }
        }

        this.notifyMounted();
    }

    clearDisconnectTimeout() {
        if (this.disconnectTimeout !== null) {
            clearTimeout(this.disconnectTimeout);
            this.disconnectTimeout = null;
        }
    }

    startNewSession(channelId) {
        this.clearDisconnectTimeout();

        this.sessionChannelId = channelId;
        this.sessionAccumulatedMs = 0;
        this.disconnectDeadline = null;

        this.activeSincePerf = performance.now();
        this.lastPerf = this.activeSincePerf;
        this.lastAccountingWall = Date.now();

        this.saveData();
        this.startTicker();
        this.notifyMounted();
    }

    resumeSession() {
        this.clearDisconnectTimeout();

        this.disconnectDeadline = null;
        this.activeSincePerf = performance.now();
        this.lastPerf = this.activeSincePerf;
        this.lastAccountingWall = Date.now();

        this.saveData();
        this.startTicker();
        this.notifyMounted();
    }

    pauseSession() {
        if (this.activeSincePerf === null) return;

        this.advanceAccounting();
        this.stopTicker();

        this.activeSincePerf = null;
        this.lastPerf = null;
        this.lastAccountingWall = null;

        this.disconnectDeadline = Date.now() + GRACE_PERIOD;

        this.saveData();
        this.scheduleEnd(this.disconnectDeadline);
        this.notifyMounted();
    }

    endSession() {
        this.clearDisconnectTimeout();
        this.stopTicker();

        this.sessionChannelId = null;
        this.sessionAccumulatedMs = 0;

        this.activeSincePerf = null;
        this.lastPerf = null;
        this.lastAccountingWall = null;

        this.disconnectDeadline = null;

        this.saveData();
        this.notifyMounted();
    }

    scheduleEnd(deadline = null) {
        if (this.sessionChannelId === null || this.disconnectTimeout !== null) {
            return;
        }

        if (deadline !== null) {
            this.disconnectDeadline = deadline;
        }

        if (this.disconnectDeadline === null) {
            this.disconnectDeadline = Date.now() + GRACE_PERIOD;
        }

        const remaining = Math.max(0, this.disconnectDeadline - Date.now());

        this.disconnectTimeout = setTimeout(() => {
            this.disconnectTimeout = null;

            if (!this.started) return;

            const channelId = this.getVoiceChannelId();

            if (channelId === undefined) {
                this.scheduleEnd(Date.now() + 1000);
                return;
            }

            this.lastChannelId = channelId;

            if (channelId === this.sessionChannelId) {
                this.resumeSession();
                return;
            }

            if (channelId) {
                this.startNewSession(channelId);
                return;
            }

            this.endSession();
        }, remaining);
    }

    // Called on every RTC store change: compares with the previous
    // channel and exits early when nothing relevant has changed.
    syncVoiceState() {
        if (!this.started) return;

        const channelId = this.getVoiceChannelId();

        if (channelId === undefined || channelId === this.lastChannelId) return;

        this.lastChannelId = channelId;

        this.advanceAccounting();
        this.syncTodayDate();

        if (channelId === null) {
            if (this.activeSincePerf !== null) {
                this.pauseSession();
            } else if (
                this.sessionChannelId !== null &&
                this.disconnectTimeout === null
            ) {
                this.scheduleEnd(this.disconnectDeadline);
            }

            return;
        }

        if (this.sessionChannelId === null) {
            this.startNewSession(channelId);
            return;
        }

        if (channelId !== this.sessionChannelId) {
            // Switching to another channel always starts a new session.
            this.startNewSession(channelId);
            return;
        }

        if (this.activeSincePerf === null) {
            // Reconnection to the same channel resumes the previous session.
            this.resumeSession();
        }
    }

    patchVoicePanel() {
        const { createElement, isValidElement } = this.bd.React;

        this.Timer ??= createTimer(this);

        this.bd.Patcher.before(
            this.panelComponent,
            "render",
            (_this, args) => {
                try {
                    const props = args[0];

                    if (
                        typeof props?.onContextMenu !== "function" ||
                        !Array.isArray(props.children) ||
                        props.children.length < 2 ||
                        !isValidElement(props.children[1])
                    ) {
                        return;
                    }

                    if (
                        props.children.some(
                            child => isValidElement(child) && child.key === TIMER_KEY
                        )
                    ) {
                        return;
                    }

                    // Only the panel of the voice channel we are connected to.
                    const channelId = this.getVoiceChannelId();

                    if (!channelId) return;

                    if (
                        typeof props.href === "string" &&
                        !props.href.includes(channelId)
                    ) {
                        return;
                    }

                    const children = [...props.children];

                    children.splice(
                        2,
                        0,
                        createElement(this.Timer, { key: TIMER_KEY })
                    );

                    args[0] = { ...props, children };
                } catch (error) {
                    if (!this.loggedPatchError) {
                        this.bd.Logger.error("Voice panel patch failed.", error);
                        this.loggedPatchError = true;
                    }
                }
            }
        );
    }

    start() {
        if (this.started) return;

        this.started = true;

        try {
            this.language = getLanguage();

            this.loadData();
            this.findModules();

            this.storeListener = () => this.syncVoiceState();
            this.rtcStore.addChangeListener(this.storeListener);

            this.bd.DOM.addStyle(CSS);

            this.patchVoicePanel();

            this.scheduleMidnight();
            this.syncVoiceState();

            this.bd.Logger.info(`Started. Language: ${this.language}`);
        } catch (error) {
            this.bd.Logger.error("Failed to start.", error);
            this.bd.UI.showToast(`${this.meta.name}: failed to start`, { type: "error" });
            this.stop();
        }
    }

    stop() {
        if (this.activeSincePerf !== null) {
            this.advanceAccounting();
        }

        this.stopTicker();
        this.clearDisconnectTimeout();
        this.clearMidnightTimeout();

        if (this.rtcStore && this.storeListener) {
            try {
                this.rtcStore.removeChangeListener(this.storeListener);
            } catch (error) {
                this.bd.Logger.error("Failed to remove RTC listener.", error);
            }
        }

        this.bd.Patcher.unpatchAll();
        this.bd.DOM.removeStyle();

        // No-op unless storage was empty or loaded with a supported schema.
        this.saveData();

        // Mounted timers re-render to null immediately.
        this.started = false;
        this.notifyMounted();

        this.reset();
    }
};