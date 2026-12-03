const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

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
    " GRACE_PERIOD, DAY_MS, TestCallDuration };";

const context = {
    console,
    document: { documentElement: { lang: "en-US" } },
    navigator: { language: "en-US" },
    module: {},
    exports: {},
    performance: { now: () => 2000 },
    Date,
    setInterval,
    clearInterval,
    setTimeout,
    clearTimeout,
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

const plugin = Object.create(api.TestCallDuration.prototype);
plugin.activeSincePerf = 1000;
plugin.lastPerf = 1000;
plugin.sessionAccumulatedMs = 1000;
plugin.todayDate = "2026-12-02";
plugin.todayMs = 1000;
plugin.addTodayTime = api.TestCallDuration.prototype.addTodayTime;

const before = Date.now;
try {
    Date.now = () => new Date(2026, 11, 2, 12, 0, 2, 0).getTime();
    plugin.advanceAccounting();
} finally {
    Date.now = before;
}

assert.equal(plugin.sessionAccumulatedMs, 2000);
assert.equal(plugin.lastPerf, 2000);
assert.equal(plugin.activeSincePerf, 2000);

plugin.todayDate = "2026-12-02";
plugin.todayMs = 0;
const wallStart = new Date(2026, 11, 2, 23, 59, 30).getTime();
const wallEnd = new Date(2026, 11, 3, 0, 0, 30).getTime();
plugin.addTodayTime(wallStart, wallEnd, 60000);
assert.equal(plugin.todayDate, "2026-12-03");
assert.equal(plugin.todayMs, 30000);

console.log("CallDuration independent tests passed.");
