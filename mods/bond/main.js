import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, terminals, theme, run, checking } from "herdr";

const VERDICTS = 'for f in .bond/reviews/*.md .bond/wt/*/.bond/reviews/*.md; do '
  + '[ -f "$f" ] && echo "$(basename "$f" .md) $(head -n 1 "$f")"; done | sort -u';

const machineOf = (address) => (address.includes("/") ? address.split("/")[0] : null);
const idOf = (address) => address.split("/").pop();

export default class Bond extends View {
  init(_props, cx) {
    this.verdicts = {};

    if (checking()) return;

    cx.timer.every(5000, (cx) => this.refresh(cx));
    this.refresh(cx);
  }

  leads() {
    return terminals().filter((t) => t.state === "live" && t.labels?.role === "lead");
  }

  refresh(cx) {
    cx.spawn(async (cx) => {
      for (const lead of this.leads()) {
        try {
          const r = await exec("sh", ["-c", VERDICTS], { cwd: lead.cwd, on: machineOf(lead.address) });

          this.verdicts[lead.address] = r.stdout.trim().split("\n").filter(Boolean).map((line) => {
            const [name, verdict] = line.split(" ");
            return { name, verdict };
          });
        } catch (e) {
          this.verdicts[lead.address] = [{ name: String(e), verdict: "ERROR" }];
        }
      }

      cx.notify();
    });
  }

  team(lead) {
    const machine = machineOf(lead.address);

    return terminals()
      .filter((t) => t.state === "live" && t.address !== lead.address && machineOf(t.address) === machine)
      .filter((t) => t.cwd === lead.cwd || t.cwd?.startsWith(lead.cwd + "/"));
  }

  row(t) {
    const c = theme();
    const role = [t.labels?.role ?? "program", t.labels?.lens].filter(Boolean).join(" ");
    const round = t.labels?.round ? ` · round ${t.labels.round}` : "";

    return h_flex().id(`bond-${t.address}`).px(8).py(3).gap(8).items_center().rounded(4)
      .hover((s) => s.bg(c.hover))
      .on_click(() => run("agent.focus", { terminal: t.address }))
      .child(div().w(8).h(8).rounded(4).flex_none().bg(c[t.status] ?? c.unknown))
      .child(div().flex_1().truncate().text_color(c.foreground).child(role + round))
      .child(div().flex_none().text_color(c.dim).child(`${t.status ?? "running"} · ${idOf(t.address)}`));
  }

  section(lead) {
    const c = theme();
    const team = this.team(lead);
    const tasks = [...new Set(team.map((t) => t.labels?.task).filter(Boolean))].sort();
    const others = team.filter((t) => !t.labels?.task);
    const verdicts = this.verdicts[lead.address] ?? [];
    const open = verdicts.filter((v) => v.verdict !== "PASS");
    const waiting = team.filter((t) => t.status === "blocked");

    return v_flex().gap(6)
      .child(h_flex().id(`bond-lead-${lead.address}`).gap(8).items_center()
        .on_click(() => run("agent.focus", { terminal: lead.address }))
        .child(div().w(10).h(10).rounded(5).flex_none().bg(c[lead.status] ?? c.unknown))
        .child(div().flex_1().truncate().font_semibold().text_color(c.foreground)
          .child(lead.cwd.split("/").pop()))
        .child(div().flex_none().text_color(c.dim).child(`lead ${lead.status ?? ""} · ${idOf(lead.address)}`)))
      .when(Boolean(lead.labels?.doing), (el) =>
        el.child(div().text_color(c.muted).child(lead.labels.doing)))
      .when(lead.status === "blocked", (el) =>
        el.child(div().text_color(c.blocked).child("The lead needs you.")))
      .when(waiting.length > 0, (el) =>
        el.child(div().text_color(c.blocked)
          .child(`Needs you: ${waiting.map((t) => t.name ?? idOf(t.address)).join(", ")}`)))
      .children(tasks.map((task) =>
        v_flex().gap(1)
          .child(div().px(8).pt(4).text_color(c.muted).font_semibold().child(task))
          .children(team.filter((t) => t.labels?.task === task).map((t) => this.row(t)))))
      .when(others.length > 0, (el) =>
        el.child(v_flex().gap(1)
          .child(div().px(8).pt(4).text_color(c.muted).font_semibold().child("programs"))
          .children(others.map((t) => this.row(t)))))
      .when(verdicts.length > 0, (el) =>
        el.child(div().px(8).pt(4).text_color(open.length ? c.blocked : c.dim)
          .child(`Reviews: ${verdicts.length - open.length} of ${verdicts.length} pass`
            + (open.length ? ` · open: ${open.map((v) => v.name).join(", ")}` : ""))));
  }

  render() {
    const c = theme();
    const leads = this.leads();

    return v_flex().id("bond-root").size_full().bg(c.surface).p(10).gap(14).text_size(12)
      .overflow_y_scrollbar()
      .child(div().text_color(c.muted).font_semibold().child("Agent Bond"))
      .when(leads.length === 0, (el) =>
        el.child(div().text_color(c.dim).child('No lead is running. Start one in a repo: bond "what to build"')))
      .children(leads.map((lead) => this.section(lead)));
  }
}
