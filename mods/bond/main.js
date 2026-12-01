import { View, div } from "gpui-kit";
import { v_flex, h_flex, TextView } from "gpui-base";
import { exec, terminals, theme, run, checking, readTextFile, props as opened } from "herdr";

const machineOf = (address) => (address.includes("/") ? address.split("/")[0] : null);
const idOf = (address) => address.split("/").pop();

const ROLES = {
  lead: "Plans the round with you, then starts and directs the agents",
  coder: "Builds one task from its spec, in its own worktree",
  tester: "Writes one task's tests from the spec alone, never seeing the code",
  reviewer: "Reviews one task once its code and tests are merged together",
  researcher: "Answers one open question for the plan; nothing it writes is merged",
  polisher: "Fixes the round's review nits in one pass, once every task is merged",
};
const PROGRAM = "A terminal in this repo that is not a bond agent, such as a test run the lead started";

const STEPS = {
  Plan: "The lead interviews you, then writes the plan and a spec per task. Ticked once you approve it",
  Implement: "Tasks whose coder has committed the code",
  Test: "Tasks whose tester has committed the tests",
  Integrate: "Tasks whose code and tests are merged on the task's branch, where the tests run",
  Review: "Reviews passed, out of every review this round's tasks need",
  Merge: "Tasks merged into the round's branch",
  Polish: "One pass over the round's branch fixing the nits reviews left, once every task is merged",
};

// What a terminal is doing: its doing label, else the title its program sets, unless that is a path.
function activity(t) {
  const title = (t.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, "").trim();

  return t.labels?.doing || (/^[~/]/.test(title) ? "" : title);
}

function stage(task) {
  if (task.merged) return "Merged into the round's branch";
  if (task.reviews > 0 && task.passed === task.reviews) return "Every review passed; ready to merge";
  if (task.integrated) return `In review: ${task.passed} of ${task.reviews} passed`;
  if (task.code && task.test) return "Code and tests committed; waiting to be merged together and tested";
  if (task.code) return "Code committed; tests still being written";
  if (task.test) return "Tests committed; code still being built";
  return "Code and tests being written";
}

const short = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : `${n}`);

export default class Bond extends View {
  init(_props, cx) {
    this.progress = {};
    this.failed = {};
    this.tokens = {};
    this.open = {};

    // Opened with a file, the mod shows that file instead of the panel: a spec or a spike's findings.
    const props = opened();
    if (props?.file) {
      this.file = { path: props.file, text: null, error: null };
      cx.spawn(async (cx) => {
        try {
          this.file.text = await readTextFile(props.file, { on: props.on ?? undefined });
        } catch (e) {
          this.file.error = String(e);
        }

        cx.notify();
      });
      return;
    }

    if (checking()) return;

    cx.timer.every(5000, (cx) => this.refresh(cx));
    cx.timer.every(30000, (cx) => this.count(cx));
    this.refresh(cx);
    this.count(cx);
  }

  leads() {
    return terminals().filter((t) => t.state === "live" && t.labels?.role === "lead");
  }

  refresh(cx) {
    cx.spawn(async (cx) => {
      for (const lead of this.leads()) {
        try {
          // A login shell, so the scripts in ~/.local/bin are found.
          const r = await exec("bash", ["-lc", "bond-progress"],
            { cwd: lead.cwd, on: machineOf(lead.address), timeout: 60000 });
          const rows = r.stdout.trim().split("\n").map((line) => line.split(" "));

          this.progress[lead.address] = {
            plan: rows.some(([kind, done]) => kind === "plan" && done === "1"),
            tasks: rows.filter(([kind]) => kind === "task").map(([, id, ...n]) => {
              const [code, test, integrated, passed, reviews, merged] = n.map(Number);
              return { id, code, test, integrated, passed, reviews, merged };
            }),
            spikes: rows.filter(([kind]) => kind === "spike").map(([, id, done]) => ({ id, done: done === "1" })),
            polish: rows.filter(([kind]) => kind === "polish")
              .map(([, id, started, done]) => ({ id, started: started === "1", done: done === "1" }))[0],
          };
        } catch (e) {
          // The last good state stays on show, so one slow run does not blank the checklist.
          this.progress[lead.address] = { tasks: [], ...this.progress[lead.address], error: String(e) };
        }
      }

      cx.notify();
    });
  }

  // Kept per terminal and task rather than replaced, so a count missed once does not blink out.
  count(cx) {
    cx.spawn(async (cx) => {
      for (const lead of this.leads()) {
        const machine = machineOf(lead.address);

        try {
          const r = await exec("bash", ["-lc", "bond-tokens"], { cwd: lead.cwd, on: machine, timeout: 60000 });
          const tokens = (this.tokens[lead.address] ??= {});

          for (const [kind, id, ...n] of r.stdout.trim().split("\n").map((line) => line.split(" "))) {
            if (n.length < 3) continue;

            const key = kind === "agent" ? (machine ? `${machine}/${id}` : id) : `${kind} ${id}`;
            const [input, out, cached] = n.map(Number);
            tokens[key] = { in: input, out, cached };
          }
        } catch (e) {
          // The panel works without counts, such as where bond-tokens is not installed.
        }
      }

      cx.notify();
    });
  }

  used(lead, key) {
    const tokens = this.tokens[lead.address]?.[key];

    return tokens && tokens.in + tokens.out > 0 ? `${short(tokens.in + tokens.out)} · ` : "";
  }

  team(lead) {
    const machine = machineOf(lead.address);

    return terminals()
      .filter((t) => t.state === "live" && t.address !== lead.address && machineOf(t.address) === machine)
      .filter((t) => t.cwd === lead.cwd || t.cwd?.startsWith(lead.cwd + "/"));
  }

  // Pausing stops working turns; resuming tells them to carry on. Without a task: everyone.
  button(lead, task, paused) {
    const c = theme();
    const key = `${lead.address}:${task}`;
    const busy = this.acting === key;

    const whose = task ? `${task}'s agents` : "this lead and all its agents";
    const tip = paused
      ? `Tell ${whose} to carry on from where they stopped`
      : `Stop ${whose} mid-turn. Nothing is lost; Resume carries on`;

    return div().id(`bond-pause-${key}`).flex_none().px(6).rounded(4).border(1).border_color(c.border)
      .text_color(paused ? c.working : c.muted).hover((s) => s.bg(c.hover)).tooltip(tip)
      .on_click((_e, cx) => {
        cx.stop_propagation();
        if (this.acting) return;

        this.acting = key;
        delete this.failed[lead.address];
        cx.notify();
        cx.spawn(async (cx) => {
          try {
            await exec("bash", ["-lc", `bond-pause ${paused ? "resume" : "pause"} ${task}`],
              { cwd: lead.cwd, on: machineOf(lead.address), timeout: 120000 });
          } catch (e) {
            // Kept apart from progress, which every refresh replaces.
            this.failed[lead.address] = String(e);
          }

          this.acting = null;
          cx.notify();
        });
      })
      .child(busy ? "…" : paused ? "Resume" : "Pause");
  }

  // Shown on the row under the pointer: opens a file of the round in a tab of its own.
  opener(lead, id, label, path) {
    const c = theme();

    return div().id(`bond-file-${lead.address}-${id}`).flex_none().px(6).rounded(4).border(1)
      .border_color(c.border).text_color(c.muted).hover((s) => s.bg(c.hover))
      .tooltip(`Open ${path} in a new tab`)
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run("tab.new", {
          name: `${label.toLowerCase()} · ${id}`,
          mod: "bond",
          props: { file: `${lead.cwd}/${path}`, on: machineOf(lead.address) },
        });
      })
      .child(label);
  }

  // Remembers which header row the pointer is over, so its opener can show.
  hovering(key) {
    return (on, cx) => {
      if (on) this.hovered = key;
      else if (this.hovered === key) this.hovered = null;
      cx.notify();
    };
  }

  viewer() {
    const c = theme();
    const { path, text, error } = this.file;

    return v_flex().id("bond-file").size_full().bg(c.surface).p(16).gap(10).text_size(13)
      .overflow_y_scrollbar()
      .child(div().text_color(c.dim).text_size(11).child(path))
      .child(error ? div().text_color(c.blocked).child(error)
        : text === null ? div().text_color(c.dim).child("Loading…")
          : TextView.markdown("bond-file-text", text).selectable(true));
  }

  row(lead, t) {
    const c = theme();
    const role = [t.labels?.role ?? t.name ?? "program", t.labels?.lens].filter(Boolean).join(" ");
    const round = t.labels?.round ? ` · round ${t.labels.round}` : "";
    const what = t.labels?.lens ? `Runs the ${t.labels.lens} review on one task` : ROLES[t.labels?.role] ?? PROGRAM;
    const tip = [activity(t), what].filter(Boolean).join(" — ");

    return h_flex().id(`bond-${t.address}`).px(8).py(3).gap(8).items_center().rounded(4)
      .hover((s) => s.bg(c.hover)).tooltip(tip)
      .on_click(() => run("agent.focus", { terminal: t.address }))
      .child(div().w(8).h(8).rounded(4).flex_none().bg(c[t.status] ?? c.unknown))
      .child(div().flex_1().truncate().text_color(c.foreground).child(role + round))
      .child(div().flex_none().text_color(t.labels?.paused ? c.working : c.dim)
        .child(`${this.used(lead, t.address)}${t.labels?.paused ? "paused" : t.status ?? "running"}`
          + ` · ${idOf(t.address)}`));
  }

  step(lead, label, done, total, current, detail) {
    const c = theme();
    const complete = total > 0 && done === total;
    const edge = complete ? c.done : current ? c.working : c.border;

    return h_flex().id(`bond-step-${lead.address}-${label}`).px(8).gap(8).items_center()
      .tooltip(`${STEPS[label]}. ${detail}`)
      .child(h_flex().w(14).h(14).flex_none().items_center().justify_center().rounded(3)
        .border(1).border_color(edge).text_size(10).text_color(c.done).child(complete ? "✓" : ""))
      .child(div().flex_1().text_color(complete ? c.muted : current ? c.foreground : c.dim).child(label))
      .child(div().flex_none().text_color(current ? c.working : c.dim)
        .child(current && total <= 1 ? "now" : total > 1 ? `${done}/${total}` : ""));
  }

  // A lead busy again after its round is fully merged is interviewing for the next one.
  interviewing(lead) {
    const tasks = this.progress[lead.address]?.tasks ?? [];
    const busy = lead.status === "working" || lead.status === "blocked";

    const polished = this.progress[lead.address]?.polish?.done ?? true;

    return tasks.length === 0 || (busy && polished && tasks.every((t) => t.merged));
  }

  steps(lead) {
    const progress = this.progress[lead.address];
    const tasks = this.interviewing(lead) ? [] : progress.tasks;
    const sum = (key) => tasks.reduce((n, t) => n + t[key], 0);
    const list = (ids) => ids.join(", ") || "none";
    const split = (key) => `Done: ${list(tasks.filter((t) => t[key]).map((t) => t.id))}.`
      + ` Not yet: ${list(tasks.filter((t) => !t[key]).map((t) => t.id))}.`;
    const reviewing = tasks.filter((t) => t.passed < t.reviews).map((t) => `${t.id} ${t.passed}/${t.reviews}`);
    const approved = tasks.length > 0 && progress.plan;
    const polish = tasks.length > 0 ? progress.polish : undefined;

    const rows = [
      ["Plan", approved ? 1 : 0, 1,
        approved ? "Approved." : tasks.length > 0 ? "Waiting for your approval." : "Being planned with you."],
      ["Implement", sum("code"), tasks.length, split("code")],
      ["Test", sum("test"), tasks.length, split("test")],
      ["Integrate", sum("integrated"), tasks.length, split("integrated")],
      ["Review", sum("passed"), sum("reviews"), `Still to pass: ${list(reviewing)}.`],
      ["Merge", sum("merged"), tasks.length, split("merged")],
      ["Polish", polish?.done ? 1 : 0, 1,
        polish?.done ? "Done." : polish?.started ? "Fixing the round's nits." : "Starts once every task is merged."],
    ];
    const current = rows.findIndex(([, done, total]) => !(total > 0 && done === total));

    return rows.map(([label, done, total, detail], i) => this.step(lead, label, done, total, i === current, detail));
  }

  // The round's tasks, polish and open spikes, finished agents included, plus the live agents outside them.
  total(lead, tasks, spikes, polish, others) {
    const c = theme();
    const tokens = this.tokens[lead.address] ?? {};
    const keys = [...tasks.map((task) => `task ${task.id}`), ...spikes.map((spike) => `spike ${spike.id}`),
      ...(polish ? [`polish ${polish.id}`] : []), ...[lead, ...others].map((t) => t.address)];
    const parts = keys.map((key) => tokens[key]).filter(Boolean);
    const sum = (key) => parts.reduce((n, t) => n + t[key], 0);

    if (sum("in") + sum("out") === 0) return [];

    return [h_flex().id(`bond-tokens-${lead.address}`).px(8).gap(8)
      .tooltip("Tokens this round, finished agents included. in: input sent fresh. out: what the models "
        + "wrote. cached: input read back from the cache, the cheapest and most of the volume")
      .child(div().flex_1().text_color(c.dim).child("Tokens"))
      .child(div().flex_none().text_color(c.dim)
        .child(`${short(sum("in"))} in · ${short(sum("out"))} out · ${short(sum("cached"))} cached`))];
  }

  section(lead) {
    const c = theme();
    const team = this.team(lead);
    const progress = this.progress[lead.address];
    const tasks = this.interviewing(lead) ? [] : progress.tasks;
    const spikes = progress?.spikes ?? [];
    const polish = tasks.length > 0 && progress.polish?.started ? progress.polish : null;
    const polishers = polish ? team.filter((t) => t.labels?.polish === polish.id) : [];
    const others = team.filter((t) => !tasks.some((task) => task.id === t.labels?.task)
      && !spikes.some((spike) => spike.id === t.labels?.spike) && !polishers.includes(t));
    const waiting = team.filter((t) => t.status === "blocked");
    const mark = (done) => (done ? "✓" : "–");

    return v_flex().gap(6)
      .child(h_flex().id(`bond-lead-${lead.address}`).gap(8).items_center()
        .tooltip([activity(lead), ROLES.lead].filter(Boolean).join(" — "))
        .on_click(() => run("agent.focus", { terminal: lead.address }))
        .child(div().w(10).h(10).rounded(5).flex_none().bg(c[lead.status] ?? c.unknown))
        .child(div().flex_1().truncate().font_semibold().text_color(c.foreground)
          .child(lead.cwd.split("/").pop()))
        .child(div().flex_none().text_color(c.dim)
          .child(`${this.used(lead, lead.address)}lead ${lead.status ?? ""} · ${idOf(lead.address)}`))
        .child(this.button(lead, "", Boolean(lead.labels?.paused))))
      .when(Boolean(lead.labels?.doing), (el) =>
        el.child(div().text_color(c.muted).child(lead.labels.doing)))
      .when(lead.status === "blocked", (el) =>
        el.child(div().text_color(c.blocked)
          .child(`The lead needs you${lead.report?.msg ? `: ${lead.report.msg}` : "."}`)))
      .when(waiting.length > 0, (el) =>
        el.child(div().id(`bond-waiting-${lead.address}`).text_color(c.blocked)
          .tooltip("These agents are waiting for an answer. Open their tabs to reply")
          .child(`Needs you: ${waiting.map((t) => t.name ?? idOf(t.address)).join(", ")}`)))
      .children([progress?.error, this.failed[lead.address]].filter(Boolean).map((error) =>
        div().text_color(c.blocked).child(error)))
      .child(v_flex().gap(3).children(this.steps(lead)).children(this.total(lead, tasks, spikes, polish, others)))
      .children(spikes.map((spike) => {
        const researchers = team.filter((t) => t.labels?.spike === spike.id);
        const question = researchers.map((t) => t.labels?.question).find(Boolean);

        return v_flex().gap(1)
          .child(h_flex().id(`bond-spike-${lead.address}-${spike.id}`).px(8).pt(4).gap(8)
            .tooltip(spike.done
              ? `Findings written to .bond/spikes/${spike.id}.md, for the lead to fold into the plan`
              : `Researching${question ? `: ${question}` : " an open question for the plan"}`)
            .on_hover(this.hovering(`spike ${lead.address} ${spike.id}`))
            .child(div().flex_1().truncate().text_color(c.muted).font_semibold().child(`spike ${spike.id}`))
            .when(spike.done && this.hovered === `spike ${lead.address} ${spike.id}`, (el) =>
              el.child(this.opener(lead, spike.id, "Findings", `.bond/spikes/${spike.id}.md`)))
            .when(researchers.length > 0, (el) =>
              el.child(this.button(lead, spike.id, researchers.some((t) => t.labels?.paused))))
            .child(div().flex_none().text_color(c.dim)
              .child(`${this.used(lead, `spike ${spike.id}`)}findings ${mark(spike.done)}`)))
          .children(researchers.map((t) => this.row(lead, t)));
      }))
      .children(tasks.map((task) =>
        v_flex().gap(1)
          .child(h_flex().id(`bond-task-${lead.address}-${task.id}`).px(8).pt(4).gap(8)
            .tooltip(`${stage(task)}. Spec: .bond/specs/${task.id}.md`)
            .on_hover(this.hovering(`task ${lead.address} ${task.id}`))
            .child(div().flex_1().truncate().text_color(c.muted).font_semibold().child(task.id))
            .when(this.hovered === `task ${lead.address} ${task.id}`, (el) =>
              el.child(this.opener(lead, task.id, "Spec", `.bond/specs/${task.id}.md`)))
            .when(team.some((t) => t.labels?.task === task.id), (el) =>
              el.child(this.button(lead, task.id, team.some((t) => t.labels?.task === task.id && t.labels?.paused))))
            .child(div().flex_none().text_color(c.dim).child(
              `${this.used(lead, `task ${task.id}`)}code ${mark(task.code)} · tests ${mark(task.test)}`
              + ` · reviews ${task.passed}/${task.reviews} · merged ${mark(task.merged)}`)))
          .children(team.filter((t) => t.labels?.task === task.id).map((t) => this.row(lead, t)))))
      .when(Boolean(polish), (el) => el.child(v_flex().gap(1)
        .child(h_flex().id(`bond-polish-${lead.address}`).px(8).pt(4).gap(8)
          .tooltip(polish.done ? "The round's nits are fixed or set aside, each marked in the nits file"
            : "One pass over the round's branch fixing the nits reviews left")
          .on_hover(this.hovering(`polish ${lead.address}`))
          .child(div().flex_1().truncate().text_color(c.muted).font_semibold().child("polish"))
          .when(this.hovered === `polish ${lead.address}`, (el) =>
            el.child(this.opener(lead, polish.id, "Nits", `.bond/reviews/${polish.id}.md`)))
          .when(polishers.length > 0, (el) =>
            el.child(this.button(lead, polish.id, polishers.some((t) => t.labels?.paused))))
          .child(div().flex_none().text_color(c.dim)
            .child(`${this.used(lead, `polish ${polish.id}`)}nits ${polish.done ? "done ✓" : "being fixed"}`)))
        .children(polishers.map((t) => this.row(lead, t)))))
      .when(others.length > 0, (el) =>
        el.child(v_flex().gap(1)
          .child(div().id(`bond-other-${lead.address}`).px(8).pt(4).text_color(c.muted).font_semibold()
            .tooltip("Terminals in this repo that belong to no task or spike").child("other"))
          .children(others.map((t) => this.row(lead, t)))));
  }

  // A lead is shown in full while it or one of its agents is working or needs you.
  active(lead) {
    const busy = (t) => t.status === "working" || t.status === "blocked";

    return busy(lead) || this.team(lead).some(busy);
  }

  toggle(lead) {
    const c = theme();
    const open = Boolean(this.open[lead.address]);

    return div().id(`bond-open-${lead.address}`).flex_none().px(6).rounded(4).border(1).border_color(c.border)
      .text_color(c.muted).hover((s) => s.bg(c.hover))
      .tooltip(open ? "Fold this lead back to one line" : "Show this lead's round and agents")
      .on_click((_e, cx) => {
        cx.stop_propagation();
        this.open[lead.address] = !open;
        cx.notify();
      })
      .child(open ? "Hide" : "Show");
  }

  resting(lead) {
    const c = theme();

    if (this.open[lead.address]) {
      return v_flex().gap(6).child(h_flex().justify_end().child(this.toggle(lead))).child(this.section(lead));
    }

    return h_flex().id(`bond-lead-${lead.address}`).gap(8).items_center()
      .tooltip([activity(lead), "Nothing in its round is working now"].filter(Boolean).join(" — "))
      .on_click(() => run("agent.focus", { terminal: lead.address }))
      .child(div().w(10).h(10).rounded(5).flex_none().bg(c[lead.status] ?? c.unknown))
      .child(div().flex_1().truncate().text_color(c.muted).child(lead.cwd.split("/").pop()))
      .child(div().flex_none().text_color(c.dim)
        .child(`${this.used(lead, lead.address)}lead ${lead.status ?? ""} · ${idOf(lead.address)}`))
      .child(this.toggle(lead));
  }

  render() {
    if (this.file) return this.viewer();

    const c = theme();
    const leads = this.leads();
    const active = leads.filter((lead) => this.active(lead));
    const resting = leads.filter((lead) => !this.active(lead));

    return v_flex().id("bond-root").size_full().bg(c.surface).p(10).gap(14).text_size(12)
      .overflow_y_scrollbar()
      .child(div().text_color(c.muted).font_semibold().child("Agent Bond"))
      .when(leads.length === 0, (el) =>
        el.child(div().text_color(c.dim).child('No lead is running. Start one in a repo: bond "what to build"')))
      .children(active.map((lead) => this.section(lead)))
      .when(resting.length > 0, (el) =>
        el.child(v_flex().gap(8)
          .child(div().id("bond-idle").text_color(c.muted).font_semibold()
            .tooltip("Leads with nothing working and nothing waiting on you").child(`Idle · ${resting.length}`))
          .children(resting.map((lead) => this.resting(lead)))));
  }
}
