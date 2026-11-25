import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, terminals, theme, run, checking } from "herdr";

const machineOf = (address) => (address.includes("/") ? address.split("/")[0] : null);
const idOf = (address) => address.split("/").pop();

const short = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : `${n}`);

export default class Bond extends View {
  init(_props, cx) {
    this.progress = {};
    this.failed = {};
    this.tokens = {};
    this.open = {};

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
          const r = await exec("bash", ["-lc", "bond-progress"], { cwd: lead.cwd, on: machineOf(lead.address) });
          const rows = r.stdout.trim().split("\n").map((line) => line.split(" "));

          this.progress[lead.address] = {
            plan: rows.some(([kind, done]) => kind === "plan" && done === "1"),
            tasks: rows.filter(([kind]) => kind === "task").map(([, id, ...n]) => {
              const [code, test, integrated, passed, reviews, merged] = n.map(Number);
              return { id, code, test, integrated, passed, reviews, merged };
            }),
            spikes: rows.filter(([kind]) => kind === "spike").map(([, id, done]) => ({ id, done: done === "1" })),
          };
        } catch (e) {
          this.progress[lead.address] = { error: String(e), tasks: [] };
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

    return div().id(`bond-pause-${key}`).flex_none().px(6).rounded(4).border(1).border_color(c.border)
      .text_color(paused ? c.working : c.muted).hover((s) => s.bg(c.hover))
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

  row(lead, t) {
    const c = theme();
    const role = [t.labels?.role ?? t.name ?? "program", t.labels?.lens].filter(Boolean).join(" ");
    const round = t.labels?.round ? ` · round ${t.labels.round}` : "";

    return h_flex().id(`bond-${t.address}`).px(8).py(3).gap(8).items_center().rounded(4)
      .hover((s) => s.bg(c.hover))
      .on_click(() => run("agent.focus", { terminal: t.address }))
      .child(div().w(8).h(8).rounded(4).flex_none().bg(c[t.status] ?? c.unknown))
      .child(div().flex_1().truncate().text_color(c.foreground).child(role + round))
      .child(div().flex_none().text_color(t.labels?.paused ? c.working : c.dim)
        .child(`${this.used(lead, t.address)}${t.labels?.paused ? "paused" : t.status ?? "running"}`
          + ` · ${idOf(t.address)}`));
  }

  step(label, done, total, current) {
    const c = theme();
    const complete = total > 0 && done === total;
    const edge = complete ? c.done : current ? c.working : c.border;

    return h_flex().px(8).gap(8).items_center()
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

    return tasks.length === 0 || (busy && tasks.every((t) => t.merged));
  }

  steps(lead) {
    const progress = this.progress[lead.address];
    const tasks = this.interviewing(lead) ? [] : progress.tasks;
    const sum = (key) => tasks.reduce((n, t) => n + t[key], 0);

    const rows = [
      ["Plan", tasks.length > 0 && progress.plan ? 1 : 0, 1],
      ["Implement", sum("code"), tasks.length],
      ["Test", sum("test"), tasks.length],
      ["Integrate", sum("integrated"), tasks.length],
      ["Review", sum("passed"), sum("reviews")],
      ["Merge", sum("merged"), tasks.length],
    ];
    const current = rows.findIndex(([, done, total]) => !(total > 0 && done === total));

    return rows.map(([label, done, total], i) => this.step(label, done, total, i === current));
  }

  // The round's tasks and open spikes, finished agents included, plus the live agents outside them.
  total(lead, tasks, spikes, others) {
    const c = theme();
    const tokens = this.tokens[lead.address] ?? {};
    const keys = [...tasks.map((task) => `task ${task.id}`), ...spikes.map((spike) => `spike ${spike.id}`),
      ...[lead, ...others].map((t) => t.address)];
    const parts = keys.map((key) => tokens[key]).filter(Boolean);
    const sum = (key) => parts.reduce((n, t) => n + t[key], 0);

    if (sum("in") + sum("out") === 0) return [];

    return [h_flex().px(8).gap(8)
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
    const others = team.filter((t) => !tasks.some((task) => task.id === t.labels?.task)
      && !spikes.some((spike) => spike.id === t.labels?.spike));
    const waiting = team.filter((t) => t.status === "blocked");
    const mark = (done) => (done ? "✓" : "–");

    return v_flex().gap(6)
      .child(h_flex().id(`bond-lead-${lead.address}`).gap(8).items_center()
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
        el.child(div().text_color(c.blocked)
          .child(`Needs you: ${waiting.map((t) => t.name ?? idOf(t.address)).join(", ")}`)))
      .children([progress?.error, this.failed[lead.address]].filter(Boolean).map((error) =>
        div().text_color(c.blocked).child(error)))
      .child(v_flex().gap(3).children(this.steps(lead)).children(this.total(lead, tasks, spikes, others)))
      .children(spikes.map((spike) => {
        const researchers = team.filter((t) => t.labels?.spike === spike.id);

        return v_flex().gap(1)
          .child(h_flex().px(8).pt(4).gap(8)
            .child(div().flex_1().truncate().text_color(c.muted).font_semibold().child(`spike ${spike.id}`))
            .when(researchers.length > 0, (el) =>
              el.child(this.button(lead, spike.id, researchers.some((t) => t.labels?.paused))))
            .child(div().flex_none().text_color(c.dim)
              .child(`${this.used(lead, `spike ${spike.id}`)}findings ${mark(spike.done)}`)))
          .children(researchers.map((t) => this.row(lead, t)));
      }))
      .children(tasks.map((task) =>
        v_flex().gap(1)
          .child(h_flex().px(8).pt(4).gap(8)
            .child(div().flex_1().truncate().text_color(c.muted).font_semibold().child(task.id))
            .when(team.some((t) => t.labels?.task === task.id), (el) =>
              el.child(this.button(lead, task.id, team.some((t) => t.labels?.task === task.id && t.labels?.paused))))
            .child(div().flex_none().text_color(c.dim).child(
              `${this.used(lead, `task ${task.id}`)}code ${mark(task.code)} · tests ${mark(task.test)}`
              + ` · reviews ${task.passed}/${task.reviews} · merged ${mark(task.merged)}`)))
          .children(team.filter((t) => t.labels?.task === task.id).map((t) => this.row(lead, t)))))
      .when(others.length > 0, (el) =>
        el.child(v_flex().gap(1)
          .child(div().px(8).pt(4).text_color(c.muted).font_semibold().child("other"))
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
      .on_click(() => run("agent.focus", { terminal: lead.address }))
      .child(div().w(10).h(10).rounded(5).flex_none().bg(c[lead.status] ?? c.unknown))
      .child(div().flex_1().truncate().text_color(c.muted).child(lead.cwd.split("/").pop()))
      .child(div().flex_none().text_color(c.dim)
        .child(`${this.used(lead, lead.address)}lead ${lead.status ?? ""} · ${idOf(lead.address)}`))
      .child(this.toggle(lead));
  }

  render() {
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
          .child(div().text_color(c.muted).font_semibold().child(`Idle · ${resting.length}`))
          .children(resting.map((lead) => this.resting(lead)))));
  }
}
