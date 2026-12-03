const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

process.env.TZ = "America/New_York";

let wallNow = new Date(2026, 11, 2, 12, 0, 0, 0).getTime();
let perfNow = 2000;

class ControlledDate extends Date {
    constructor(...args) {
        super(...(args.length === 0 ? [wallNow] : args));
    }

    static now() {
        return wallNow;
    }
}

let nextTimerId = 0;
const pendingTimers = new Map();

function scheduleFakeTimer(callback, delay, type) {
    const id = ++nextTimerId;
    pendingTimers.set(id, { callback, delay, type });
    return id;
}

function clearFakeTimer(id) {
    pendingTimers.delete(id);
}

const source = fs.readFileSync("CallDuration.plugin.js", "utf8");
const changelog = fs.readFileSync("CHANGELOG.md", "utf8");
const readme = fs.readFileSync("README.md", "utf8");

const metadataVersion = source.match(/^\s*\*\s*@version\s+(\S+)\s*$/m)?.[1];
assert.ok(metadataVersion, "plugin @version metadata is required");
assert.match(changelog, new RegExp(`^## ${metadataVersion.replace(/\./g, "\\.")} \\- `, "m"));

for (const localLink of ["CHANGELOG.md", "LICENSE"]) {
    assert.ok(fs.existsSync(localLink), `README/local file link target exists: ${localLink}`);
}

assert.doesNotMatch(
    readme,
    /\/workspaces\/|\/home\/[^ )]+|[A-Za-z]:\\[^\s]+|(?:ghp_[A-Za-z0-9]+|github_pat_[A-Za-z0-9_]+)/,
    "README must not contain local paths or GitHub tokens"
);
const executable = source
    .replace(
        "module.exports = class CallDuration {",
        "globalThis.TestCallDuration = class CallDuration {"
    ) +
    "\nglobalThis.CallDurationTestApi = {" +
    " formatDuration, getLocalDateKey, getNextLocalMidnight," +
    " GRACE_PERIOD, TestCallDuration };";

const context = {
    console,
    document: { documentElement: { lang: "en-US" } },
    navigator: { language: "en-US" },
    module: {},
    exports: {},
    performance: { now: () => perfNow },
    Date: ControlledDate,
    setInterval: (callback, delay) =>
        scheduleFakeTimer(callback, delay, "interval"),
    clearInterval: clearFakeTimer,
    setTimeout: (callback, delay) =>
        scheduleFakeTimer(callback, delay, "timeout"),
    clearTimeout: clearFakeTimer,
    requestAnimationFrame: callback => callback(),
    cancelAnimationFrame: () => {},
    ResizeObserver: class {
        observe() {}
        disconnect() {}
    }
};

vm.createContext(context);
vm.runInContext(executable, context, {
    filename: "CallDuration.plugin.js"
});

const api = context.CallDurationTestApi;

function createPlugin(data, { readError = false } = {}) {
    const writes = [];
    const logs = [];
    const plugin = Object.create(api.TestCallDuration.prototype);

    plugin.bd = {
        Data: {
            load() {
                if (readError) throw new Error("simulated storage read failure");
                return data;
            },
            save(_key, value) {
                writes.push(value);
            }
        },
        Logger: {
            error(...args) {
                logs.push(["error", ...args]);
            },
            warn(...args) {
                logs.push(["warn", ...args]);
            }
        },
        Patcher: {
            unpatchAll() {}
        },
        DOM: {
            removeStyle() {}
        }
    };
    plugin.mounted = new Set();
    plugin.reset();

    return { plugin, writes, logs };
}

function createActivePlugin({ wallStart, todayMs = 0, sessionMs = 0 }) {
    wallNow = wallStart;
    perfNow = 2000;

    const { plugin } = createPlugin(null);
    plugin.loadData();
    plugin.todayDate = api.getLocalDateKey(wallStart);
    plugin.todayMs = todayMs;
    plugin.sessionAccumulatedMs = sessionMs;
    plugin.activeSincePerf = perfNow;
    plugin.lastPerf = perfNow;
    plugin.lastAccountingWall = wallStart;

    return plugin;
}

function runNextTimeout() {
    const entry = [...pendingTimers.entries()].find(
        ([, timer]) => timer.type === "timeout"
    );
    assert.ok(entry, "a scheduled timeout should exist");

    const [id, timer] = entry;
    pendingTimers.delete(id);
    timer.callback();
}

assert.equal(api.formatDuration(0), "00:00:00");
assert.equal(api.formatDuration(3661000), "01:01:01");
assert.equal(api.formatDuration(-500), "00:00:00");

const noon = new Date(2026, 11, 2, 12, 0, 0, 0).getTime();
assert.equal(api.getLocalDateKey(noon), "2026-12-02");
const midnight = api.getNextLocalMidnight(noon);
assert.equal(
    new Date(midnight).getHours(),
    0,
    "next local midnight must be at midnight"
);

const midnightReset = createPlugin(undefined);
midnightReset.plugin.loadData();
midnightReset.plugin.todayDate = "2026-12-02";
midnightReset.plugin.todayMs = 1200;
wallNow = new Date(2026, 11, 3, 0, 0, 0, 0).getTime();
midnightReset.plugin.syncTodayDate();
assert.equal(midnightReset.plugin.todayDate, "2026-12-03");
assert.equal(midnightReset.plugin.todayMs, 0, "daily stats reset at local midnight");

const emptyStorage = createPlugin(undefined);
emptyStorage.plugin.loadData();
assert.equal(emptyStorage.plugin.dataLoadState, "empty");
emptyStorage.plugin.saveData();
assert.equal(emptyStorage.writes.length, 1, "empty storage can be initialized");

const currentSchema = createPlugin({
    schemaVersion: 1,
    todayDate: api.getLocalDateKey(wallNow),
    todayMs: 1200
});
currentSchema.plugin.loadData();
assert.equal(currentSchema.plugin.dataLoadState, "loaded");
assert.equal(currentSchema.plugin.todayMs, 1200);

const legacySchema = createPlugin({
    version: 1,
    todayDate: api.getLocalDateKey(wallNow),
    todayMs: 2300
});
legacySchema.plugin.loadData();
assert.equal(legacySchema.plugin.dataLoadState, "loaded");
assert.equal(legacySchema.plugin.todayMs, 2300);

for (const schemaVersion of [0, 99]) {
    const incompatibleData = { schemaVersion, todayDate: "2026-12-02", todayMs: 9000 };
    const incompatible = createPlugin(incompatibleData);
    incompatible.plugin.loadData();
    incompatible.plugin.saveData();
    assert.equal(incompatible.plugin.dataLoadState, "incompatible");
    assert.equal(incompatible.writes.length, 0, `schema ${schemaVersion} must not be overwritten`);
    assert.equal(incompatible.logs[0]?.[0], "warn");
}

const readFailure = createPlugin(null, { readError: true });
readFailure.plugin.loadData();
readFailure.plugin.saveData();
assert.equal(readFailure.plugin.dataLoadState, "error");
assert.equal(readFailure.writes.length, 0, "read errors protect existing data");
assert.equal(readFailure.logs[0]?.[0], "error");

const delayedAccountingStart = new Date(2026, 11, 2, 23, 59, 59, 0).getTime();
const delayedAccounting = createActivePlugin({
    wallStart: delayedAccountingStart,
    todayMs: 12000
});
wallNow = new Date(2026, 11, 3, 0, 0, 1, 500).getTime();
perfNow += 2500;
delayedAccounting.syncTodayDate();
assert.equal(delayedAccounting.todayDate, "2026-12-03");
assert.equal(delayedAccounting.todayMs, 0);
assert.equal(
    delayedAccounting.getTodayElapsed(perfNow),
    1500,
    "Today display excludes pre-midnight time after an early date sync"
);
delayedAccounting.advanceAccounting();
assert.equal(delayedAccounting.sessionAccumulatedMs, 2500);
assert.equal(delayedAccounting.todayMs, 1500);
assert.equal(
    delayedAccounting.getTodayElapsed(perfNow),
    1500,
    "accounting after display does not double-count the interval"
);

const clockJumpStart = new Date(2026, 11, 2, 23, 59, 59, 0).getTime();
const clockJumpEnd = new Date(2026, 11, 6, 0, 0, 0, 100).getTime();
const clockJump = createActivePlugin({
    wallStart: clockJumpStart,
    todayMs: 7000
});
wallNow = clockJumpEnd;
perfNow += 500;
assert.equal(
    clockJump.getTodayElapsed(perfNow),
    500,
    "a wall-clock jump assigns the full monotonic interval to its end date"
);
clockJump.advanceAccounting();
assert.equal(clockJump.todayDate, "2026-12-06");
assert.equal(clockJump.todayMs, 500);
assert.equal(
    clockJump.getTodayElapsed(perfNow),
    500,
    "accounting after a clock jump does not double-count the interval"
);

const wallStart = new Date(2026, 11, 2, 23, 59, 30, 0).getTime();
const wallEnd = new Date(2026, 11, 3, 0, 0, 30, 0).getTime();
const midnightPlugin = createActivePlugin({ wallStart, todayMs: 5000, sessionMs: 1000 });
wallNow = wallEnd;
perfNow += wallEnd - wallStart;
midnightPlugin.advanceAccounting();
assert.equal(midnightPlugin.sessionAccumulatedMs, 61000);
assert.equal(midnightPlugin.todayDate, "2026-12-03");
assert.equal(midnightPlugin.todayMs, 30000);
assert.equal(midnightPlugin.lastAccountingWall, wallEnd);

wallNow += 1000;
perfNow += 1000;
midnightPlugin.advanceAccounting();
assert.equal(midnightPlugin.sessionAccumulatedMs, 62000);
assert.equal(midnightPlugin.todayMs, 31000, "a later tick does not recount accounted time");
assert.equal(midnightPlugin.getTodayElapsed(perfNow), 31000);

const backwardStart = new Date(2026, 11, 3, 12, 0, 0, 0).getTime();
const backwardPlugin = createActivePlugin({
    wallStart: backwardStart,
    todayMs: 4000,
    sessionMs: 8000
});
wallNow = backwardStart - 10 * 60 * 1000;
perfNow += 500;
backwardPlugin.advanceAccounting();
assert.equal(backwardPlugin.todayDate, "2026-12-03");
assert.equal(backwardPlugin.todayMs, 4500);
assert.equal(backwardPlugin.sessionAccumulatedMs, 8500);
assert.ok(backwardPlugin.todayMs >= 0);
assert.equal(
    backwardPlugin.getTodayElapsed(perfNow + 500),
    5000,
    "displayed Today duration advances with monotonic time"
);

const forwardStart = new Date(2026, 11, 2, 23, 59, 59, 0).getTime();
const forwardPlugin = createActivePlugin({
    wallStart: forwardStart,
    todayMs: 900,
    sessionMs: 2000
});
wallNow = new Date(2026, 11, 5, 10, 0, 0, 0).getTime();
perfNow += 500;
forwardPlugin.advanceAccounting();
assert.equal(forwardPlugin.todayDate, "2026-12-05");
assert.equal(forwardPlugin.todayMs, 500, "a forward clock jump is assigned to its end date");
assert.equal(forwardPlugin.sessionAccumulatedMs, 2500);

const shortJumpStart = new Date(2026, 11, 2, 23, 59, 59, 750).getTime();
const shortJumpPlugin = createActivePlugin({
    wallStart: shortJumpStart,
    todayMs: 900
});
wallNow = shortJumpStart + 750;
perfNow += 250;
shortJumpPlugin.advanceAccounting();
assert.equal(shortJumpPlugin.todayDate, "2026-12-03");
assert.equal(shortJumpPlugin.todayMs, 250, "subsecond wall-clock jumps are not proportionally split");

const invalidWallPlugin = createActivePlugin({
    wallStart: wallNow,
    todayMs: 10,
    sessionMs: 5
});
invalidWallPlugin.addTodayTime(wallNow, wallNow - 1000, 500);
assert.equal(invalidWallPlugin.todayDate, api.getLocalDateKey(wallNow - 1000));
assert.equal(invalidWallPlugin.todayMs, 500);
invalidWallPlugin.addTodayTime(wallNow, wallNow, -100);
assert.ok(invalidWallPlugin.todayMs >= 0);

for (const [month, day, expectedHours] of [
    [2, 8, 23],
    [10, 1, 25]
]) {
    const dayStart = new Date(2026, month, day, 0, 0, 0, 0).getTime();
    const nextMidnight = api.getNextLocalMidnight(dayStart);
    assert.equal(
        nextMidnight - dayStart,
        expectedHours * 60 * 60 * 1000,
        "local day length accounts for daylight-saving transitions"
    );

    const dstPlugin = createActivePlugin({ wallStart: dayStart });
    wallNow = nextMidnight + 1000;
    perfNow += nextMidnight - dayStart + 1000;
    dstPlugin.advanceAccounting();
    assert.equal(dstPlugin.todayDate, api.getLocalDateKey(nextMidnight));
    assert.equal(dstPlugin.todayMs, 1000);

    if (expectedHours === 25) {
        wallNow = dayStart + 24.5 * 60 * 60 * 1000;
        const longDayStorage = createPlugin({
            schemaVersion: 1,
            todayDate: api.getLocalDateKey(wallNow),
            todayMs: 24.5 * 60 * 60 * 1000
        });
        longDayStorage.plugin.loadData();
        assert.equal(
            longDayStorage.plugin.todayMs,
            24.5 * 60 * 60 * 1000,
            "valid statistics beyond 24 hours survive a 25-hour local day"
        );
    }
}

const savedAt = wallNow - 10_000;
const recovery = createPlugin({
    schemaVersion: 1,
    todayDate: api.getLocalDateKey(wallNow),
    todayMs: 1500,
    sessionChannelId: "voice-1",
    sessionAccumulatedMs: 12_000,
    sessionWasActive: true,
    sessionSavedAt: savedAt,
    disconnectDeadline: null
});
recovery.plugin.loadData();
assert.equal(recovery.plugin.sessionChannelId, "voice-1");
assert.equal(recovery.plugin.sessionAccumulatedMs, 12_000);
assert.equal(recovery.plugin.disconnectDeadline, savedAt + api.GRACE_PERIOD);

recovery.plugin.started = true;
recovery.plugin.storeListener = () => {};
let connectedChannel = null;
recovery.plugin.rtcStore = {
    isConnected: () => connectedChannel !== null,
    getChannelId: () => connectedChannel,
    removeChangeListener() {}
};
recovery.plugin.syncVoiceState();
assert.ok(pendingTimers.size > 0, "disconnect grace period schedules an end check");
connectedChannel = "voice-1";
runNextTimeout();
assert.equal(recovery.plugin.activeSincePerf, perfNow);
assert.equal(recovery.plugin.sessionChannelId, "voice-1");

perfNow += 5000;
wallNow += 5000;
recovery.plugin.stop();
const stoppedSession = recovery.writes.at(-1);
assert.equal(stoppedSession.sessionChannelId, "voice-1");
assert.equal(stoppedSession.sessionAccumulatedMs, 17_000);
assert.equal(stoppedSession.sessionWasActive, true, "stop preserves recovery state");
assert.equal(pendingTimers.size, 0, "tests leave no active fake timers");

console.log("CallDuration independent tests passed.");
