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
    " getChannelIdFromRoute, findVoicePanelTarget, containsPortalElement," +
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
    plugin.portals = new Map();
    plugin.Timer = null;
    plugin.TimerPortal = null;
    plugin.disconnectTimeout = null;
    plugin.midnightTimeout = null;
    plugin.ticker = null;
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

assert.equal(
    api.getChannelIdFromRoute("/channels/@me/123"),
    "123",
    "string routes expose the channel ID"
);
assert.equal(
    api.getChannelIdFromRoute({ pathname: "/channels/456/789" }),
    "789",
    "location-like routes expose the channel ID"
);
assert.equal(
    api.getChannelIdFromRoute({ path: "/channels/@me/321" }),
    "321",
    "path fields are accepted"
);
assert.equal(
    api.getChannelIdFromRoute({ href: "/channels/@me/999" }),
    null,
    "href-only route objects are not trusted"
);

const isValidElement = value =>
    value !== null &&
    typeof value === "object" &&
    value.props &&
    typeof value.props === "object";

const singleLink = {
    $$typeof: "test.element",
    props: {
        children: { $$typeof: "test.element", props: { children: "Channel" } }
    }
};
const singleTarget = api.findVoicePanelTarget(
    { to: "/channels/@me/123", children: singleLink },
    isValidElement
);
assert.equal(
    singleTarget?.child,
    singleLink,
    "a single Link-like child is selected for the known A→E structure"
);

const unrelated = {
    $$typeof: "test.element",
    props: { children: { $$typeof: "test.element", props: { children: "Unrelated" } } }
};
const routeLink = {
    $$typeof: "test.element",
    props: {
        to: "/channels/@me/123",
        children: { $$typeof: "test.element", props: { children: "Channel" } }
    }
};
const arrayTarget = api.findVoicePanelTarget(
    { to: "/channels/@me/123", children: [unrelated, routeLink] },
    isValidElement
);
assert.equal(
    arrayTarget?.child,
    routeLink,
    "array children are matched by route instead of array position"
);

const ambiguousLinkA = {
    $$typeof: "test.element",
    props: { children: { $$typeof: "test.element", props: { children: "A" } } }
};
const ambiguousLinkB = {
    $$typeof: "test.element",
    props: { children: { $$typeof: "test.element", props: { children: "B" } } }
};
assert.equal(
    api.findVoicePanelTarget(
        { to: "/channels/@me/123", children: [ambiguousLinkA, ambiguousLinkB] },
        isValidElement
    ),
    null,
    "ambiguous arrays fail closed"
);

assert.equal(
    api.findVoicePanelTarget(
        { to: null, children: singleLink },
        isValidElement
    ),
    null,
    "an unknown route fails closed"
);

const missingPortal = createPlugin(null);
missingPortal.plugin.bd.Webpack = {
    getStore() {
        return {
            isConnected: () => false,
            getChannelId: () => null,
            addChangeListener() {},
            removeChangeListener() {}
        };
    },
    getModule() {
        return [
            {
                $$typeof: Symbol.for("react.forward_ref"),
                render: function render() {}
            }
        ];
    }
};
missingPortal.plugin.bd.ReactDOM = {};
assert.throws(
    () => missingPortal.plugin.findModules(),
    /ReactDOM\.createPortal/,
    "missing Portal API fails startup before patching"
);

const portalKey = {
    $$typeof: "test.element",
    key: "CallDurationTimer",
    props: {}
};
assert.equal(
    api.containsPortalElement(portalKey, isValidElement),
    true,
    "the duplicate-Portal guard detects an existing timer"
);

function createElement(type, props, ...children) {
    const elementProps = { ...(props || {}) };
    if (children.length === 1) elementProps.children = children[0];
    if (children.length > 1) elementProps.children = children;
    if (children.length === 0 && !Object.prototype.hasOwnProperty.call(elementProps, "children")) {
        elementProps.children = undefined;
    }

    return {
        $$typeof: "test.element",
        type,
        key: props?.key ?? null,
        props: elementProps
    };
}

function cloneElement(original, props, ...children) {
    const elementProps = { ...original.props, ...(props || {}) };
    if (children.length === 1) elementProps.children = children[0];
    if (children.length > 1) elementProps.children = children;

    return {
        ...original,
        props: elementProps
    };
}

function createPortalPatchPlugin() {
    const { plugin } = createPlugin(null);
    let patchCallback = null;

    plugin.started = true;
    plugin.loggedPatchError = false;
    plugin.panelComponent = {};
    plugin.rtcStore = {
        isConnected: () => true,
        getChannelId: () => "123",
        addChangeListener() {},
        removeChangeListener() {}
    };
    plugin.bd.React = {
        createElement,
        cloneElement,
        isValidElement,
        Fragment: "test.fragment",
        useEffect: () => {},
        useLayoutEffect: () => {},
        useReducer: () => [null, () => {}],
        useRef: () => ({ current: null }),
        useState: value => [
            typeof value === "function" ? value() : value,
            () => {}
        ]
    };
    plugin.bd.ReactDOM = {
        createPortal: (child, host) => ({ portal: true, child, host })
    };
    plugin.bd.Patcher.before = (component, method, callback) => {
        assert.equal(component, plugin.panelComponent);
        assert.equal(method, "render");
        patchCallback = callback;
    };

    plugin.patchVoicePanel();
    assert.equal(typeof patchCallback, "function", "patchVoicePanel registers a render callback");

    return { plugin, patchCallback };
}

const { patchCallback } = createPortalPatchPlugin();
const nestedE = createElement("E", null, "Channel");
const originalRouteLink = createElement("A", {
    to: "/channels/@me/123",
    "data-link-prop": "preserved"
}, nestedE);
const integrationUnrelated = createElement("X", { "data-unrelated": "preserved" }, "Other");
const originalProps = {
    to: "/channels/@me/123",
    onContextMenu() {},
    "data-panel-prop": "preserved",
    children: [integrationUnrelated, originalRouteLink]
};
const patchArgs = [originalProps];
patchCallback({}, patchArgs);

const patchedProps = patchArgs[0];
assert.equal(patchedProps.to, originalProps.to, "panel route props are preserved");
assert.equal(patchedProps["data-panel-prop"], "preserved", "other panel props are preserved");
assert.equal(Array.isArray(patchedProps.children), true, "array children remain an array");
assert.equal(patchedProps.children[0], integrationUnrelated, "unrelated children are not replaced");

const patchedRouteLink = patchedProps.children[1];
assert.equal(patchedRouteLink.type, "A", "the route-bearing A element is replaced");
assert.equal(patchedRouteLink.props.to, "/channels/@me/123", "A route is preserved");
assert.equal(patchedRouteLink.props["data-link-prop"], "preserved", "A props are preserved");
assert.equal(patchedRouteLink.props.children.length, 2, "A retains E and adds TimerPortal");
assert.equal(patchedRouteLink.props.children[0], nestedE, "original nested E is preserved");
assert.equal(patchedRouteLink.props.children[1].key, "CallDurationTimer", "TimerPortal uses the duplicate guard key");
assert.equal(
    patchedRouteLink.props.children.filter(
        child => child?.key === "CallDurationTimer"
    ).length,
    1,
    "exactly one TimerPortal is present after the first patch"
);

const secondPatchArgs = [patchedProps];
patchCallback({}, secondPatchArgs);
assert.equal(
    secondPatchArgs[0],
    patchedProps,
    "a repeated patch leaves the same props object unchanged"
);
assert.equal(
    secondPatchArgs[0].children[1].props.children.filter(
        child => child?.key === "CallDurationTimer"
    ).length,
    1,
    "a repeated patch does not add a duplicate TimerPortal"
);

const { patchCallback: scalarPatchCallback } = createPortalPatchPlugin();
const scalarNestedE = createElement("E", null, "Channel");
const scalarRouteLink = createElement("A", {
    to: "/channels/@me/123",
    "data-link-prop": "scalar-preserved",
    title: "Voice channel"
}, scalarNestedE);
const scalarPanelProps = {
    to: "/channels/@me/123",
    onContextMenu() {},
    "data-panel-prop": "scalar-preserved",
    children: scalarRouteLink
};
const scalarPatchArgs = [scalarPanelProps];
scalarPatchCallback({}, scalarPatchArgs);

const scalarPatchedProps = scalarPatchArgs[0];
assert.equal(
    Array.isArray(scalarPatchedProps.children),
    false,
    "scalar children remain a single React element after patching"
);
assert.equal(scalarPatchedProps.children.type, "A", "the scalar A element remains the root child");
assert.equal(
    scalarPatchedProps.children.props["data-link-prop"],
    "scalar-preserved",
    "scalar A props are preserved"
);
assert.equal(
    scalarPatchedProps.children.props.title,
    "Voice channel",
    "additional scalar A props are preserved"
);
assert.equal(
    scalarPatchedProps.children.props.children[0],
    scalarNestedE,
    "the original scalar E child is preserved"
);
assert.equal(
    scalarPatchedProps.children.props.children.filter(
        child => child?.key === "CallDurationTimer"
    ).length,
    1,
    "the scalar A contains exactly one TimerPortal"
);

const scalarSecondPatchArgs = [scalarPatchedProps];
scalarPatchCallback({}, scalarSecondPatchArgs);
assert.equal(
    scalarSecondPatchArgs[0],
    scalarPatchedProps,
    "a repeated scalar patch leaves the existing props unchanged"
);
assert.equal(
    scalarSecondPatchArgs[0].children.props.children.filter(
        child => child?.key === "CallDurationTimer"
    ).length,
    1,
    "repeated scalar patching does not duplicate TimerPortal"
);

const { patchCallback: ambiguousPatchCallback } = createPortalPatchPlugin();
const ambiguousProps = {
    to: "/channels/@me/123",
    onContextMenu() {},
    children: [
        createElement("X", null, "A"),
        createElement("Y", null, "B")
    ]
};
const ambiguousArgs = [ambiguousProps];
ambiguousPatchCallback({}, ambiguousArgs);
assert.equal(
    ambiguousArgs[0],
    ambiguousProps,
    "ambiguous panel structures are not modified"
);

const emptyLifecycle = createPlugin(null);
emptyLifecycle.plugin.started = true;
emptyLifecycle.plugin.bd.ReactDOM = {};
emptyLifecycle.plugin.stop();
assert.equal(pendingTimers.size, 0, "stop succeeds with no portal hosts");

let hostRemoved = 0;
const portalLifecycle = createPlugin(null);
portalLifecycle.plugin.started = true;
portalLifecycle.plugin.bd.ReactDOM = {};
let refreshed = 0;
portalLifecycle.plugin.portals.set(() => { refreshed += 1; }, {
    remove() {
        hostRemoved += 1;
    }
});
portalLifecycle.plugin.stop();
assert.equal(hostRemoved, 1, "stop removes a registered portal host");
assert.equal(refreshed, 1, "stop notifies registered portal wrappers");
portalLifecycle.plugin.stop();
assert.equal(
    hostRemoved,
    2,
    "repeated stop remains safe and removes the registered host again"
);

console.log("CallDuration independent tests passed.");
