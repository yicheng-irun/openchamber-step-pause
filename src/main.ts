import { connectHost } from "@openchamber/sdk";
import { applyHostReady, mountBanner, mountButton, mountSwitch } from "@openchamber/sdk/ui";

const host = connectHost();

const DIR = "~/.config/opencode/step-pause";
const flagPath = (id: string) => `${DIR}/${id}.json`;
const statePath = (id: string) => `${DIR}/${id}.state.json`;

let mounted = false;
let sessionId: string | null = null;
let sessionBusy = false;
let stepMode = false;
let flag: { mode?: string } | null = null;
let state: { state?: string; step?: number } | null = null;

let banner: any;
let pauseBtn: any;
let cancelBtn: any;

async function readJson(path: string): Promise<any> {
  try {
    const { content } = await host.readFile(path);
    return JSON.parse(content);
  } catch {
    return null;
  }
}

async function refresh() {
  if (!sessionId) {
    flag = null;
    state = null;
  } else {
    flag = await readJson(flagPath(sessionId));
    state = await readJson(statePath(sessionId));
  }
  paint();
}

function paint() {
  if (!mounted) return;
  const armed = !!flag && (flag.mode === "once" || flag.mode === "steps");
  const paused = !!state && state.state === "paused";
  const step = state && typeof state.step === "number" ? state.step : null;

  let tone = "info";
  let title = "未暂停";
  let body = "会话运行中点「暂停」，会在下一次模型请求前无损挂起；恢复后同一轮直接继续。";

  if (!sessionId) {
    title = "没有打开的会话";
    body = "打开一个会话后这里就能用了。";
  } else if (paused) {
    tone = "warning";
    title = "已暂停";
    body = `已在第 ${step ?? "?"} 次请求后无损挂起。在聊天里的批准框点「允许一次」，本轮从第 ${
      (step ?? 0) + 1
    } 次请求原地继续；点「拒绝」则结束本轮。`;
  } else if (armed) {
    tone = "info";
    title = flag?.mode === "steps" ? "单步模式已挂起" : "暂停已挂起";
    body = `将在下一个请求边界暂停（本回合已进行 ${step ?? 0} 次请求，此前的结果都已保存）。点「取消」可撤销。`;
  } else if (sessionBusy && step !== null) {
    body = `运行中，本回合已进行 ${step} 次请求。点「暂停」会在下一次模型请求前无损挂起。`;
  } else if (sessionBusy) {
    body = "会话运行中。点「暂停」会在下一次模型请求前无损挂起。";
  }

  banner.update({ tone, title, body });
  pauseBtn.update({
    label: paused ? "已暂停" : armed ? "已挂起" : stepMode ? "开始单步" : "暂停",
    disabled: !sessionId || paused || armed,
    loading: false,
  });
  cancelBtn.update({ disabled: !armed || paused, loading: false });
  void host.setBadge(paused ? 1 : null);
}

host.onReady((ctx) => {
  applyHostReady(ctx, document.documentElement);
  sessionId = ctx.session ? ctx.session.id : null;
  sessionBusy = !!ctx.session && ctx.session.busy;

  if (mounted) {
    void refresh();
    return;
  }
  mounted = true;

  const root = document.querySelector("#root")!;

  const bannerRoot = root.appendChild(document.createElement("div"));
  banner = mountBanner(bannerRoot, { tone: "info", title: "未暂停", body: "加载中…" });

  const switchRoot = root.appendChild(document.createElement("div"));
  mountSwitch(switchRoot, {
    label: "单步模式",
    description: "暂停后每次请求前都挂起，直到取消",
    checked: stepMode,
    onChange: (next: boolean) => {
      stepMode = next;
      paint();
    },
  });

  const row = root.appendChild(document.createElement("div"));
  row.className = "row";

  pauseBtn = mountButton(row, {
    label: "暂停",
    variant: "default",
    onClick: async () => {
      if (!sessionId) return;
      pauseBtn.update({ loading: true });
      await host.writeFile(flagPath(sessionId), JSON.stringify({ mode: stepMode ? "steps" : "once", at: Date.now() }));
      void host.toast({ kind: "success", message: "将在下一个请求边界暂停" });
      await refresh();
    },
  });

  cancelBtn = mountButton(row, {
    label: "取消",
    variant: "secondary",
    onClick: async () => {
      if (!sessionId) return;
      cancelBtn.update({ loading: true });
      await host.writeFile(flagPath(sessionId), JSON.stringify({ mode: "off", at: Date.now() }));
      await refresh();
    },
  });

  const hint = root.appendChild(document.createElement("div"));
  hint.className = "hint";
  hint.textContent = "聊天里也可用 /pause（参数 step = 单步）与 /resume。恢复走聊天里原生的权限批准框：允许一次 = 原地继续。";

  void refresh();
});

host.onSession((session) => {
  sessionId = session ? session.id : null;
  sessionBusy = !!session && session.busy;
  void refresh();
});

setInterval(() => void refresh(), 1000);
