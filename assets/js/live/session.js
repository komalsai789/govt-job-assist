/* ============================================================================
   The live session: one WebSocket to the runner, and everything the Live
   Working page draws from it.

   Ported from the React build's `use-runner-session` hook. The shape is the
   same — status, steps, log, the current question, the last frame, the fill
   preview, the learned details — because the protocol it speaks is the same
   file the runner compiles against.

   Nothing typed on the portal passes through here twice: `text` and `key` go
   straight out and are never kept, which is the path an OTP takes.
   ========================================================================== */

import { runner, accountHeaders } from "../core/api.js";

const REMEMBERED_KEY = "niyukti.live.session";

/** The session survives a navigation to another page and back. */
export function rememberSession(session) {
  try {
    if (session) sessionStorage.setItem(REMEMBERED_KEY, JSON.stringify(session));
    else sessionStorage.removeItem(REMEMBERED_KEY);
  } catch {
    /* a private window simply will not remember it */
  }
}

export function recallSession() {
  try {
    const raw = sessionStorage.getItem(REMEMBERED_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

const INITIAL = {
  sessionId: null,
  status: "idle",
  reason: null,
  paused: false,
  steps: [],
  log: [],
  question: null,
  frame: null,
  fills: null,
  learned: [],
  downloads: [],
  mode: "assist",
};

export function createSession({ onState, onFrame }) {
  let socket = null;
  let state = { ...INITIAL };
  let logId = 0;

  const publish = () => onState({ ...state });

  const set = (changes) => {
    state = { ...state, ...changes };
    publish();
  };

  function send(message) {
    if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  }

  function receive(event) {
    const message = JSON.parse(event.data);
    switch (message.type) {
      case "status":
        set({
          status: message.status,
          reason: message.reason ?? state.reason,
          paused: message.paused ?? state.paused,
          // The runner is the authority on the mode. A tab that reattaches
          // mid-run has no other way to know, and used to show "You drive"
          // over an autopilot that was pressing buttons.
          mode: message.mode ?? state.mode,
        });
        break;

      case "step": {
        const steps = [...state.steps];
        const index = steps.findIndex((step) => step.id === message.step.id);
        if (index === -1) steps.push(message.step);
        else steps[index] = message.step;
        set({ steps });
        break;
      }

      case "log":
        set({
          log: [
            ...state.log.slice(-199),
            { id: `l${logId++}`, level: message.level, message: message.message, at: message.at },
          ],
        });
        break;

      case "question":
        set({ question: message.question });
        break;

      case "question-resolved":
        if (state.question?.id === message.questionId) set({ question: null });
        break;

      case "frame":
        // The frame is handed straight to the surface rather than kept in
        // state: at eight a second, re-rendering the whole page for each one
        // is work nobody sees.
        state.frame = message;
        onFrame(message);
        break;

      case "filled":
        set({ fills: message });
        break;

      case "learned": {
        const byKey = new Map(state.learned.map((item) => [item.key, item]));
        for (const item of message.items) byKey.set(item.key, item);
        set({ learned: [...byKey.values()] });
        break;
      }

      case "download":
        set({ downloads: [...state.downloads, message] });
        break;
    }
  }

  function attach(session) {
    socket?.close();
    /*
     * Same origin, through nginx, rather than the address the runner names
     * itself by. The runner answers on 127.0.0.1:8766 and says so, which is
     * true for it and useless to the page: served over https that URL is
     * blocked as mixed content, and on any machine but the runner's own it
     * points at the visitor's computer. `streamUrl` is ws:// or wss:// to
     * match the page, and reaches the runner the way every other call does.
     */
    socket = new WebSocket(runner.streamUrl(session.id));
    socket.addEventListener("message", receive);
    socket.addEventListener("close", () => {
      // A closed socket after the run is over is the normal ending; before it,
      // it means the runner went away and the page should say so.
      if (!["finished", "stopped", "failed"].includes(state.status)) {
        set({ status: "failed", reason: "The connection to the runner closed." });
      }
    });
    socket.addEventListener("error", () => {
      set({ status: "failed", reason: "The runner could not be reached." });
    });
    set({ sessionId: session.id, status: "starting" });
  }

  return {
    get state() {
      return state;
    },

    /** Open a portal for this person. Resolves once the runner has accepted. */
    async start(request) {
      state = { ...INITIAL, status: "connecting", mode: request.mode ?? "assist" };
      publish();
      const token = (await accountHeaders())["X-Niyukti-Account"] ?? null;
      const session = await runner.start({ ...request, accountToken: token });
      rememberSession({
        id: session.id,
        websocketUrl: session.websocketUrl,
        portal: typeof request.portal === "string" ? request.portal : request.portal.key,
        personName: request.person.fullName,
        jobTitle: request.job?.title ?? null,
        organization: request.job?.organization ?? null,
      });
      attach(session);
      return session;
    },

    /** Pick up a session this tab (or another page) already started. */
    async resume(sessionId) {
      const info = await runner.session(sessionId);
      state = { ...INITIAL, status: "connecting" };
      publish();
      // Remembered here too, not only on start: a run picked up from
      // "Previous runs" used to be lost again the moment the person opened
      // another page and came back.
      rememberSession({
        id: info.id,
        websocketUrl: info.websocketUrl,
        portal: info.portal,
        personName: info.personName,
        jobTitle: info.job?.title ?? null,
        organization: info.job?.organization ?? info.portalName,
      });
      attach({ id: info.id, websocketUrl: info.websocketUrl });
      return info;
    },

    answer: (questionId, value) => send({ type: "answer", questionId, value }),
    pause: () => send({ type: "pause" }),
    resumeWork: () => send({ type: "resume" }),
    fillNow: () => send({ type: "fill-now" }),
    pointer: (message) => send(message),
    key: (action, key) => send({ type: "key", action, key }),
    text: (text) => text && send({ type: "text", text }),

    setMode(mode) {
      send({ type: "mode", mode });
      set({ mode });
    },

    stop() {
      send({ type: "stop" });
      rememberSession(null);
    },

    close() {
      socket?.close();
      socket = null;
    },

    reset() {
      rememberSession(null);
      socket?.close();
      socket = null;
      state = { ...INITIAL };
      publish();
    },
  };
}

/** True once a run can no longer change. */
export const isOver = (status) => ["finished", "stopped", "failed"].includes(status);
