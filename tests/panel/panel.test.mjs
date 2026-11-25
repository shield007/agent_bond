import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";

import { herdr } from "./stubs/herdr.mjs";
import Bond from "../../mods/bond/main.js";

// --- Fixtures

const lead = (name, status = "working", address = name) => ({
  address, name, status, state: "live", cwd: `/w/${name}`, labels: { role: "lead" },
});

const agent = (address, cwd, labels, status = "working") => ({ address, cwd, labels, status, state: "live" });

// A context whose spawned work can be awaited.
function context() {
  const cx = {
    pending: [],
    timer: { every() {} },
    notify() {},
    stop_propagation() {},
    spawn(work) {
      cx.pending.push(work(cx));
    },
    async settle() {
      while (cx.pending.length) await cx.pending.shift();
    },
  };

  return cx;
}

// answers: { "bond-progress": { cwd: stdout }, "bond-tokens": { cwd: stdout } }
async function panel(answers = {}) {
  herdr.answer = (_command, [, script], { cwd }) => {
    const answer = answers[script.split(" ")[0]]?.[cwd];
    if (answer instanceof Error) throw answer;
    return { stdout: answer ?? (script === "bond-progress" ? "plan 0" : "") };
  };

  const bond = new Bond();
  const cx = context();
  bond.init({}, cx);
  bond.refresh(cx);
  bond.count(cx);
  await cx.settle();

  return { bond, cx };
}

// --- Reading what was rendered

const isElement = (node) => typeof node === "object" && node !== null;

function text(node) {
  if (!isElement(node)) return String(node ?? "");
  return node.el.kids.map(text).filter(Boolean).join(" ");
}

// Every row: the text of each h_flex, innermost rows included.
function rows(node, out = []) {
  if (!isElement(node)) return out;
  if (node.el.kind === "h_flex") out.push(text(node));
  node.el.kids.forEach((kid) => rows(kid, out));
  return out;
}

function byId(node, id) {
  if (!isElement(node)) return undefined;
  if (node.el.id === id) return node.el;
  for (const kid of node.el.kids) {
    const found = byId(kid, id);
    if (found) return found;
  }
  return undefined;
}

beforeEach(() => {
  herdr.terminals = [];
  herdr.runs = [];
  herdr.execs = [];
  herdr.files = {};
  herdr.reads = [];
  herdr.props = undefined;
});

// --- Tests

test("with no lead it says how to start one", async () => {
  const { bond } = await panel();

  assert.match(text(bond.render()), /No lead is running/);
});

test("progress lines are read into tasks, polish and spikes", async () => {
  herdr.terminals = [lead("app")];
  const { bond } = await panel({
    "bond-progress": { "/w/app": "plan 1\ntask login 1 0 0 0 2 0\npolish polish-feature-x 1 0\nspike cache 1" },
  });

  assert.deepEqual(bond.progress.app, {
    plan: true,
    tasks: [{ id: "login", code: 1, test: 0, integrated: 0, passed: 0, reviews: 2, merged: 0 }],
    spikes: [{ id: "cache", done: true }],
    polish: { id: "polish-feature-x", started: true, done: false },
  });
});

test("the checklist ticks finished steps and counts the current one", async () => {
  herdr.terminals = [lead("app")];
  const { bond } = await panel({
    "bond-progress": { "/w/app": "plan 1\ntask a 1 1 0 0 2 0\ntask b 1 0 0 0 2 0" },
  });

  const shown = rows(bond.render());
  assert.ok(shown.includes("✓ Plan"));
  assert.ok(shown.includes("✓ Implement 2/2"));
  assert.ok(shown.includes("Test 1/2"));
  assert.ok(shown.includes("Review 0/4"));
});

test("Plan is not ticked while the plan awaits approval", async () => {
  herdr.terminals = [lead("app")];
  const { bond } = await panel({ "bond-progress": { "/w/app": "plan 0\ntask a 0 0 0 0 2 0" } });

  const shown = rows(bond.render());
  assert.ok(shown.includes("Plan now"));
  assert.ok(!shown.includes("✓ Plan"));
});

test("a lead busy again after its round merged is planning the next one", async () => {
  herdr.terminals = [lead("app")];
  const { bond } = await panel({ "bond-progress": { "/w/app": "plan 1\ntask a 1 1 1 2 2 1" } });

  const shown = rows(bond.render());
  assert.ok(shown.includes("Plan now"));
  assert.ok(!shown.some((row) => row.startsWith("a ")));
});

test("each task lists its agents; the rest of the repo's terminals are other", async () => {
  herdr.terminals = [
    lead("app"),
    agent("t1", "/w/app/.bond/wt/a-code", { role: "coder", task: "a" }),
    agent("t2", "/w/app", {}, "idle"),
    agent("t3", "/w/other", { role: "coder", task: "a" }),
    agent("m2/t4", "/w/app", { role: "coder", task: "a" }),
  ];
  const { bond } = await panel({ "bond-progress": { "/w/app": "plan 1\ntask a 0 0 0 0 2 0" } });

  const shown = rows(bond.render());
  assert.ok(shown.includes("coder working · t1"));
  assert.ok(shown.includes("program idle · t2"));
  assert.ok(!shown.some((row) => row.includes("t3") || row.includes("t4")));
  assert.ok(text(bond.render()).includes("other"));
});

test("an open spike shows its researcher and whether its findings are written", async () => {
  herdr.terminals = [lead("app"), agent("t1", "/w/app/.bond/wt/cache-spike", { role: "researcher", spike: "cache" })];
  const { bond } = await panel({ "bond-progress": { "/w/app": "plan 0\nspike cache 0" } });

  const shown = rows(bond.render());
  assert.ok(shown.some((row) => row.startsWith("spike cache") && row.endsWith("findings –")));
  assert.ok(shown.includes("researcher working · t1"));
  assert.ok(!text(bond.render()).includes("other"));
});

test("tokens are shown per agent and task, and totalled without counting a task's agents twice", async () => {
  herdr.terminals = [lead("app"), agent("t1", "/w/app/.bond/wt/a-code", { role: "coder", task: "a" })];
  const { bond } = await panel({
    "bond-progress": { "/w/app": "plan 1\ntask a 1 0 0 0 2 0\nspike cache 1" },
    "bond-tokens": { "/w/app": "agent app 100 20 5\nagent t1 999 999 999\ntask a 1000 200 50\nspike cache 10 1 0" },
  });

  const shown = rows(bond.render());
  assert.ok(shown.includes("Tokens 1k in · 221 out · 55 cached"));
  assert.ok(shown.includes("coder 2k · working · t1"));
  assert.ok(shown.some((row) => row.startsWith("app 120 · lead working")));
});

test("an agent on another machine is matched to its tokens", async () => {
  herdr.terminals = [lead("app", "working", "pc/t0"), agent("pc/t1", "/w/app", { role: "coder", task: "a" })];
  const { bond } = await panel({
    "bond-progress": { "/w/app": "plan 1\ntask a 0 0 0 0 2 0" },
    "bond-tokens": { "/w/app": "agent t1 3000 0 0" },
  });

  assert.ok(rows(bond.render()).includes("coder 3k · working · t1"));
  assert.equal(herdr.execs[0].options.on, "pc");
});

test("idle leads fold to one line under Idle, and Show opens one", async () => {
  herdr.terminals = [lead("app"), lead("old", "idle")];
  const { bond, cx } = await panel({ "bond-progress": { "/w/old": "plan 1\ntask a 1 1 1 2 2 1" } });

  let view = bond.render();
  assert.match(text(view), /Idle · 1/);
  assert.ok(rows(view).includes("old lead idle · old Show"));

  byId(view, "bond-open-old").click({}, cx);
  view = bond.render();
  assert.ok(rows(view).some((row) => row.startsWith("old lead idle · old Pause")));
  assert.match(text(view), /Hide/);
});

test("a lead whose agent needs you stays open", async () => {
  herdr.terminals = [lead("app", "idle"), agent("t1", "/w/app", { role: "coder", task: "a" }, "blocked")];
  const { bond } = await panel({ "bond-progress": { "/w/app": "plan 1\ntask a 0 0 0 0 2 0" } });

  const view = bond.render();
  assert.doesNotMatch(text(view), /Idle ·/);
  assert.match(text(view), /Needs you: t1/);
});

test("a failed refresh shows its error", async () => {
  herdr.terminals = [lead("app")];
  const { bond } = await panel({ "bond-progress": { "/w/app": new Error("bond-progress: not found") } });

  assert.match(text(bond.render()), /bond-progress: not found/);
});

test("Pause runs bond-pause, and a failure stays on screen after the next refresh", async () => {
  herdr.terminals = [lead("app")];
  const { bond, cx } = await panel({ "bond-pause": { "/w/app": new Error("pause failed") } });

  byId(bond.render(), "bond-pause-app:").click({}, cx);
  await cx.settle();
  assert.deepEqual(herdr.execs.at(-1).args, ["-lc", "bond-pause pause "]);

  bond.refresh(cx);
  await cx.settle();
  assert.match(text(bond.render()), /pause failed/);
});

test("tooltips say what each agent is doing, and where each task and step stands", async () => {
  herdr.terminals = [
    { ...lead("app"), labels: { role: "lead", doing: "wave 1 building" } },
    agent("t1", "/w/app/.bond/wt/a-code", { role: "coder", task: "a", doing: "Writing the pool handler" }),
    { ...agent("t2", "/w/app/.bond/wt/b-test", { role: "tester", task: "b" }), title: "✳ Pool tests for b" },
    agent("t3", "/w/app/.bond/wt/a", { role: "reviewer", task: "a", lens: "security" }),
    { ...agent("t4", "/w/app", {}), title: "~/w/app" },
    agent("t5", "/w/app/.bond/wt/cache-spike", { role: "researcher", spike: "cache", question: "Which cache fits?" }),
  ];
  const { bond } = await panel({
    "bond-progress": { "/w/app": "plan 1\ntask a 1 1 1 1 3 0\ntask b 0 1 0 0 2 0\nspike cache 0" },
  });
  const view = bond.render();
  const tip = (id) => byId(view, id)?.tooltip ?? "";

  assert.match(tip("bond-lead-app"), /^wave 1 building — Plans the round/);
  assert.match(tip("bond-t1"), /^Writing the pool handler — Builds one task/);
  assert.match(tip("bond-t2"), /^Pool tests for b — Writes one task's tests/);
  assert.match(tip("bond-t3"), /^Runs the security review on one task$/);
  assert.match(tip("bond-t4"), /^A terminal in this repo that is not a bond agent/);

  assert.match(tip("bond-task-app-a"), /^In review: 1 of 3 passed\. Spec: \.bond\/specs\/a\.md/);
  assert.match(tip("bond-task-app-b"), /^Tests committed; code still being built/);
  assert.equal(tip("bond-spike-app-cache"), "Researching: Which cache fits?");

  assert.match(tip("bond-step-app-Plan"), /Approved\.$/);
  assert.match(tip("bond-step-app-Implement"), /Done: a\. Not yet: b\.$/);
  assert.match(tip("bond-step-app-Review"), /Still to pass: a 1\/3, b 0\/2\.$/);
  assert.match(tip("bond-pause-app:a"), /^Stop a's agents mid-turn/);
});

test("Plan says whether it is being planned or waiting for approval", async () => {
  herdr.terminals = [lead("app")];
  const { bond } = await panel({ "bond-progress": { "/w/app": "plan 0\ntask a 0 0 0 0 2 0" } });

  assert.match(byId(bond.render(), "bond-step-app-Plan").tooltip, /Waiting for your approval\.$/);
});

test("hovering a task shows Spec, which opens its spec in a tab", async () => {
  herdr.terminals = [lead("app", "working", "pc/t0")];
  const { bond, cx } = await panel({ "bond-progress": { "/w/app": "plan 1\ntask a 0 0 0 0 2 0" } });
  assert.equal(byId(bond.render(), "bond-file-pc/t0-a"), undefined);

  byId(bond.render(), "bond-task-pc/t0-a").hover(true, cx);
  byId(bond.render(), "bond-file-pc/t0-a").click({ stop_propagation() {} }, cx);
  assert.deepEqual(herdr.runs, [["tab.new", {
    name: "spec · a", mod: "bond", props: { file: "/w/app/.bond/specs/a.md", on: "pc" },
  }]]);

  byId(bond.render(), "bond-task-pc/t0-a").hover(false, cx);
  assert.equal(byId(bond.render(), "bond-file-pc/t0-a"), undefined);
});

test("a spike offers its findings only once they are written", async () => {
  herdr.terminals = [lead("app")];
  const { bond, cx } = await panel({ "bond-progress": { "/w/app": "plan 0\nspike cache 0\nspike auth 1" } });

  byId(bond.render(), "bond-spike-app-cache").hover(true, cx);
  assert.equal(byId(bond.render(), "bond-file-app-cache"), undefined);

  byId(bond.render(), "bond-spike-app-auth").hover(true, cx);
  assert.match(byId(bond.render(), "bond-file-app-auth").tooltip, /\.bond\/spikes\/auth\.md/);
});

test("opened with a file, the mod shows it as Markdown", async () => {
  herdr.files["/w/app/.bond/specs/a.md"] = "# Login\n\n1. It logs in.";
  const bond = new Bond();
  const cx = context();
  herdr.props = { file: "/w/app/.bond/specs/a.md", on: "pc" };
  bond.init(undefined, cx);
  assert.match(text(bond.render()), /Loading/);

  await cx.settle();
  assert.equal(byId(bond.render(), "bond-file-text").kids[0], "# Login\n\n1. It logs in.");
  assert.deepEqual(herdr.reads, [{ path: "/w/app/.bond/specs/a.md", options: { on: "pc" } }]);
});

test("a file that cannot be read shows why", async () => {
  const bond = new Bond();
  const cx = context();
  herdr.props = { file: "/w/app/.bond/specs/gone.md" };
  bond.init(undefined, cx);
  await cx.settle();

  assert.match(text(bond.render()), /No such file/);
});

test("after every task merges, Polish is the step in progress and shows its polisher", async () => {
  herdr.terminals = [
    lead("app"),
    agent("t1", "/w/app/.bond/wt/polish-feature-x", { role: "polisher", polish: "polish-feature-x" }),
  ];
  const { bond, cx } = await panel({
    "bond-progress": { "/w/app": "plan 1\ntask a 1 1 1 2 2 1\npolish polish-feature-x 1 0" },
    "bond-tokens": { "/w/app": "polish polish-feature-x 4000 0 0" },
  });

  const shown = rows(bond.render());
  assert.ok(shown.includes("✓ Merge"));
  assert.ok(shown.includes("Polish now"));
  assert.ok(shown.some((row) => row.startsWith("polish") && row.endsWith("4k · nits being fixed")));
  assert.ok(shown.includes("polisher working · t1"));
  assert.ok(!text(bond.render()).includes("other"));

  byId(bond.render(), "bond-polish-app").hover(true, cx);
  assert.match(byId(bond.render(), "bond-file-app-polish-feature-x").tooltip, /polish-feature-x\.md/);
});

test("a round is over only once its polish is done", async () => {
  herdr.terminals = [lead("app")];
  const { bond } = await panel({ "bond-progress": { "/w/app": "plan 1\ntask a 1 1 1 2 2 1\npolish polish-feature-x 1 1" } });

  assert.ok(rows(bond.render()).includes("Plan now"));
});

test("clicking a row goes to that agent", async () => {
  herdr.terminals = [lead("app"), agent("t1", "/w/app", { role: "coder", task: "a" })];
  const { bond } = await panel({ "bond-progress": { "/w/app": "plan 1\ntask a 0 0 0 0 2 0" } });

  byId(bond.render(), "bond-t1").click();
  assert.deepEqual(herdr.runs, [["agent.focus", { terminal: "t1" }]]);
});
