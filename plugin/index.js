// Step Pause — OpenCode plugin shipped inside the OpenChamber extension.
//
// Loaded by OpenCode with a bare import() from this folder, so it imports
// nothing except node built-ins and default-exports { id, setup }.
//
// How it works:
//   The OpenChamber panel writes ~/.config/opencode/step-pause/<sessionID>.json
//   with { mode: "once" | "steps" }. The `context` hook runs before every model
//   request of the agent loop (including tool-driven continuations), so when it
//   sees the flag it blocks on a permission request. The client (OpenChamber)
//   shows that request in the chat: Allow resumes the same turn in place at the
//   next request, Reject ends the turn. Nothing is lost: all history up to the
//   pause point is already persisted.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DIR = path.join(os.homedir(), ".config", "opencode", "step-pause");

const flagPath = (id) => path.join(DIR, `${id}.json`);
const statePath = (id) => path.join(DIR, `${id}.state.json`);

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function writeJson(file, value) {
  try {
    fs.mkdirSync(DIR, { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(value));
    fs.renameSync(tmp, file);
  } catch {
    // best effort: a failed write just means no pause / no status
  }
}

function activeMode(id) {
  const flag = readJson(flagPath(id));
  if (!flag) return null;
  if (flag.mode === "once" || flag.mode === "steps") return flag.mode;
  return null;
}

export default {
  id: "step-pause",
  async setup(ctx) {
    try {
      fs.mkdirSync(DIR, { recursive: true });
      // Prune leftovers from deleted sessions.
      const cutoff = Date.now() - 7 * 86400000;
      for (const name of fs.readdirSync(DIR)) {
        const file = path.join(DIR, name);
        try {
          if (fs.statSync(file).mtimeMs < cutoff) fs.unlinkSync(file);
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore
    }

    // The default policy allows everything, so escalate our synthetic
    // pause permission to ask. Then every client shows a real prompt, and
    // the message carries the human-readable explanation (action and
    // resource strings are chosen so the card reads naturally).
    await ctx.permission.hook("evaluate", (event) => {
      if (event.action !== "暂停") return;
      event.effect = "ask";
      const step = event.metadata && typeof event.metadata.step === "number" ? event.metadata.step : null;
      event.message =
        step === null
          ? "Step Pause 已暂停本会话。点「允许一次」从下一个请求原地继续；点「拒绝」结束本轮。"
          : `Step Pause：已在第 ${step} 次请求后无损暂停。点「允许一次」从第 ${step + 1} 次请求原地继续；点「拒绝」结束本轮。`;
    });

    // Count agent-loop model requests per session, reset when a new user
    // prompt starts a fresh turn (slash commands keep the count).
    const steps = new Map();
    await ctx.session.hook("prompt", (event) => {
      if (!event.prompt.text.trim().startsWith("/")) steps.set(event.sessionID, 0);
    });

    await ctx.session.hook("context", async (event) => {
      const id = event.sessionID;
      const n = (steps.get(id) ?? 0) + 1;
      steps.set(id, n);
      const done = n - 1; // requests already completed when we sit at this boundary

      const mode = activeMode(id);
      if (!mode) {
        writeJson(statePath(id), { state: "running", step: done, at: Date.now() });
        return;
      }

      // About to issue request #n; hold here. Requests 1..done are stored.
      writeJson(statePath(id), { state: "paused", step: done, mode, at: Date.now() });
      try {
        await ctx.permission.assert({
          sessionID: id,
          agent: event.agent,
          action: "暂停",
          resources: ["等待恢复"],
          save: [],
          metadata: { step: done },
        });
      } finally {
        if (mode === "once") writeJson(flagPath(id), { mode: "off", at: Date.now() });
        writeJson(statePath(id), { state: "running", step: done, at: Date.now() });
      }
    });

    // Keyboard fallback: /pause [step] and /resume work in the chat box too.
    await ctx.command.transform((editor) => {
      editor.add({
        name: "pause",
        description: "Pause this session before the next model request (arg: step = pause every step)",
        execute: async ({ sessionID, prompt }) => {
          const mode = prompt.text.trim() === "step" ? "steps" : "once";
          writeJson(flagPath(sessionID), { mode, at: Date.now() });
        },
      });
      editor.add({
        name: "resume",
        description: "Cancel a pending Step Pause for this session",
        execute: async ({ sessionID }) => {
          writeJson(flagPath(sessionID), { mode: "off", at: Date.now() });
        },
      });
    });
  },
};
