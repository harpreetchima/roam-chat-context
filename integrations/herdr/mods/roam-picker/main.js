import { View, div } from "gpui-kit";
import { h_flex, v_flex, Input, InputState, ScrollHandle } from "gpui-base";
import {
  checking,
  closeOverlay,
  exec,
  focused,
  notify,
  props,
  spaces,
  theme,
} from "herdr";
import {
  commandError,
  parseResponse,
  preview,
  queryParts,
  resolveArgs,
  searchArgs,
} from "./lib.js";

const DEBOUNCE_MS = 180;
const COMMAND_TIMEOUT_MS = 10000;

function projectLabel(root) {
  const value = typeof root === "string" ? root.replace(/[\\/]+$/u, "") : "";
  return value.split(/[\\/]/u).at(-1) || value || "current project";
}
function currentLocation() {
  const focus = focused();
  const available = spaces();
  const space =
    (focus?.space && available.find((item) => item.id === focus.space)) ||
    available.find((item) => item.active);
  const folder = focus?.cwd || space?.folder;
  if (!folder) throw new Error("Focus a terminal inside a Git project first.");
  return { folder, machine: space?.machine ?? null };
}

export default class RoamPicker extends View {
  init(_props, cx) {
    this.kind = "block";
    this.query = "";
    this.hits = [];
    this.selected = 0;
    this.loading = false;
    this.error = "";
    this.projectRoot = "";
    this.projectName = "current project";
    this.requestId = 0;
    this.searchTimer = null;
    this.activeTask = null;
    this.closed = false;
    this.scroll = ScrollHandle.new();
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "Search Roam, or type (( / [[ …" });
    this.input.on("change", (_event, inputCx) => {
      const typed = queryParts(this.input.value(), this.kind);
      if (typed.prefix) this.kind = typed.kind;
      this.query = typed.fragment;
      this.selected = 0;
      this.error = "";
      this.scheduleSearch(inputCx);
      inputCx.notify();
    });
    this.input.on("submit", (_event, inputCx) => this.copySelected(inputCx));
    this.input.on("focus", (_event, inputCx) => {
      this.inputFocused = true;
      inputCx.notify();
    });
    this.input.on("blur", (_event, inputCx) => {
      this.inputFocused = false;
      inputCx.notify();
    });
    this.inputFocused = true;
    this.input.focus();
    if (!checking()) cx.timer.after(600, () => this.input.focus());
  }

  close() {
    this.closed = true;
    this.requestId++;
    this.searchTimer?.cancel();
    const overlay = props()?.overlay;
    if (overlay) closeOverlay(overlay);
  }

  scheduleSearch(cx) {
    this.searchTimer?.cancel();
    this.activeTask?.cancel();
    this.requestId++;
    const fragment = this.query.trim();
    this.hits = [];
    this.loading = false;
    if (fragment.length < 2) return;
    if (fragment.length > 160) {
      this.error = "Search is limited to 160 characters.";
      return;
    }
    this.loading = true;
    const requestId = this.requestId;
    this.searchTimer = cx.timer.after(DEBOUNCE_MS, (timerCx) => {
      this.searchTimer = null;
      this.activeTask = timerCx.spawn(async (taskCx) => {
        try {
          const { root, machine } = await this.project();
          const result = await exec(
            "roam-picker",
            searchArgs(this.kind, fragment),
            { cwd: root, on: machine, timeout: COMMAND_TIMEOUT_MS },
          );
          if (requestId !== this.requestId) return;
          if (result.code !== 0) throw new Error(commandError(result, "Search failed"));
          const parsed = parseResponse(result.stdout);
          this.projectRoot = root;
          this.projectMachine = machine;
          this.projectName = projectLabel(root);
          this.hits = parsed.hits;
          this.selected = 0;
          this.error = "";
        } catch (error) {
          if (requestId !== this.requestId) return;
          this.hits = [];
          this.error = this.message(error);
        } finally {
          if (requestId === this.requestId && !this.closed) {
            this.loading = false;
            taskCx.notify();
          }
        }
      });
    });
  }

  async project() {
    const location = currentLocation();
    const result = await exec(
      "git",
      ["rev-parse", "--path-format=absolute", "--show-toplevel"],
      { cwd: location.folder, on: location.machine, timeout: 5000 },
    );
    if (result.code !== 0) throw new Error("Focus a terminal inside a Git project first.");
    const root = result.stdout.trim();
    if (!root) throw new Error("Git did not report a project root.");
    return { root, machine: location.machine };
  }

  message(error) {
    if (error instanceof Error && error.message) {
      if (/not found|no such file|cannot find/iu.test(error.message)) {
        return "roam-picker is not on PATH. Install the helper CLI, then try again.";
      }
      return error.message;
    }
    return "Roam picker is unavailable.";
  }

  setKind(kind, cx) {
    if (kind === this.kind) return;
    this.kind = kind;
    this.selected = 0;
    this.error = "";
    this.scheduleSearch(cx);
    this.input.focus();
    cx.notify();
  }

  moveSelection(delta, cx) {
    if (!this.hits.length) return;
    this.selected = (this.selected + delta + this.hits.length) % this.hits.length;
    this.scroll.scroll_to_item(this.selected);
    cx.notify();
  }

  copySelected(cx) {
    const hit = this.hits[this.selected];
    if (!hit || this.loading) return;
    this.activeTask?.cancel();
    const requestId = ++this.requestId;
    this.loading = true;
    this.error = "";
    cx.notify();
    this.activeTask = cx.spawn(async (taskCx) => {
      try {
        const { root, machine } = await this.project();
        if (requestId !== this.requestId) return;
        if (root !== this.projectRoot || machine !== this.projectMachine)
          throw new Error("Project changed. Search again before copying.");
        const result = await exec(
          "roam-picker",
          resolveArgs(hit),
          { cwd: root, on: machine, timeout: COMMAND_TIMEOUT_MS },
        );
        if (requestId !== this.requestId) return;
        if (result.code !== 0) throw new Error(commandError(result, "Resolve failed"));
        const parsed = parseResponse(result.stdout, { resolve: true });
        const [resolved] = parsed.hits;
        if (parsed.hits.length !== 1 || resolved.graph !== hit.graph ||
            resolved.uid !== hit.uid || resolved.kind !== hit.kind)
          throw new Error("The reference changed. Search again.");
        taskCx.write_to_clipboard(parsed.copy);
        notify({
          title: "Copied from Roam",
          body: `${hit.kind === "page" ? "Page" : "Block"} · ${hit.title}`,
          level: "success",
        });
        this.close();
      } catch (error) {
        if (requestId !== this.requestId) return;
        this.error = this.message(error);
      } finally {
        if (requestId === this.requestId && !this.closed) {
          this.loading = false;
          taskCx.notify();
        }
      }
    });
  }

  render() {
    const t = theme();
    const button = (id, label, active, action) =>
      h_flex()
        .id(id)
        .h(30)
        .px(11)
        .items_center()
        .rounded(7)
        .border_1()
        .border_color(active ? t.accent : t.input)
        .bg(active ? t.selected : t.raised)
        .text_size(12)
        .text_color(active ? t.foreground : t.muted)
        .cursor_pointer()
        .hover((style) => style.bg(t.hover).text_color(t.foreground))
        .on_click((_event, buttonCx) => action(buttonCx))
        .child(label);
    const row = (hit, index) => {
      const active = index === this.selected;
      return v_flex()
        .id(`roam-hit-${index}`)
        .mx(2)
        .px(11)
        .py(9)
        .gap(5)
        .rounded(8)
        .border_1()
        .border_color(active ? t.accent : t.border)
        .bg(active ? t.selected : t.surface)
        .cursor_pointer()
        .hover((style) => style.bg(t.hover))
        .on_click((_event, rowCx) => {
          this.selected = index;
          this.copySelected(rowCx);
        })
        .child(
          h_flex()
            .gap(8)
            .items_center()
            .child(
              div()
                .px(6)
                .py(2)
                .rounded(4)
                .bg(t.chrome)
                .text_size(10)
                .font_medium()
                .text_color(t.dim)
                .child(hit.kind === "page" ? "PAGE" : "BLOCK"),
            )
            .child(div().flex_1().min_w(0).truncate().font_medium().text_color(t.foreground).child(hit.title))
            .child(div().max_w(180).truncate().text_size(10.5).text_color(t.dim).child(hit.graph)),
        )
        .child(
          div()
            .text_size(11.5)
            .text_color(t.muted)
            .child(preview(hit.text) || (hit.kind === "page" ? "Page title" : "Empty block")),
        );
    };
    const help = this.hits.length
      ? "↑↓ choose · Enter copy · Esc close"
      : "Type (( for blocks or [[ for pages · Esc close";

    return v_flex()
      .id("roam-picker")
      .track_focus(this.handle)
      .w_full()
      .h_full()
      .min_h(0)
      .p(18)
      .gap(11)
      .bg(t.popover)
      .text_color(t.foreground)
      .on_key_down((event, keyCx) => {
        if (event.key === "escape") {
          this.close();
          keyCx.stop_propagation();
        } else if (event.key === "down") {
          this.moveSelection(1, keyCx);
          keyCx.stop_propagation();
        } else if (event.key === "up") {
          this.moveSelection(-1, keyCx);
          keyCx.stop_propagation();
        }
      })
      .child(
        h_flex()
          .items_center()
          .child(div().flex_1().text_size(16).font_semibold().child("Roam picker"))
          .child(div().text_size(11).text_color(t.dim).child("Copy to clipboard; nothing is sent")),
      )
      .child(
        h_flex()
          .gap(7)
          .items_center()
          .child(button("roam-kind-block", "Blocks", this.kind === "block", (buttonCx) => this.setKind("block", buttonCx)))
          .child(button("roam-kind-page", "Pages", this.kind === "page", (buttonCx) => this.setKind("page", buttonCx)))
          .child(
            Input.new(this.input)
              .id("roam-query")
              .h(36)
              .flex_1()
              .min_w(0)
              .px(10)
              .rounded(9)
              .border_1()
              .border_color(this.inputFocused ? t.accent : t.input)
              .bg(t.background)
              .text_size(12.8),
          ),
      )
      .child(
        h_flex()
          .items_center()
          .gap(8)
          .text_size(11)
          .text_color(t.dim)
          .child(div().flex_1().truncate().child(`Project: ${this.projectName}`))
          .when(this.loading, (element) => element.child(div().text_color(t.accent).child("Searching…")))
          .when(this.hits.length > 0 && !this.loading, (element) => element.child(div().child(`${this.hits.length} result${this.hits.length === 1 ? "" : "s"}`))),
      )
      .when(Boolean(this.error), (element) =>
        element
          .px(10)
          .py(8)
          .rounded(7)
          .bg(t.background)
          .text_size(11.5)
          .text_color(t.warning)
          .child(this.error),
      )
      .child(
        v_flex()
          .id("roam-results")
          .flex_1()
          .min_h(0)
          .gap(6)
          .overflow_y_scrollbar()
          .track_scroll(this.scroll)
          .children(
            this.hits.length
              ? this.hits.map(row)
              : [
                  div()
                    .id("roam-empty")
                    .flex_1()
                    .min_h(100)
                    .items_center()
                    .justify_center()
                    .text_size(12)
                    .text_color(t.dim)
                    .child(this.error ? "Check the helper and try again." : this.loading ? "Searching Roam…" : "Search granted Roam graphs from this project."),
                ],
          ),
      )
      .child(
        h_flex()
          .items_center()
          .pt(2)
          .text_size(10.5)
          .text_color(t.dim)
          .child(div().flex_1().truncate().child(help))
          .child(div().truncate().max_w(300).child("Run `roam-picker allow GRAPH` from the project root to grant a graph")),
      );
  }
}
