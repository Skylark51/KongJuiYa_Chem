import { isCourtServantMode, playCourtServantPour, resetCourtServantPour } from "./court-servant-effect.js";

const EVENT_TARGET = globalThis;
const TRANSIENT_FEEDBACK_STATES = new Set(["correct", "wrong", "timeout"]);
export const SCENE_FEEDBACK_DURATION_MS = Object.freeze({
  correct: 1400,
  wrong: 680,
  timeout: 820
});
// Frame numbers refer to complete poses, never independently rotated limbs.
// Each track holds the pouring pose until the final drop leaves the bowl.
const TRACKS = {
  underlayer: {
    rest: 0, glance: 1, wrong: 14, timeout: 1, cheer: 15,
    poses: [[0,0],[135,8],[285,9],[445,10],[1080,11],[1340,0]],
    pour: 460, settle: 1070
  },
  "classic-red": {
    rest: 29, glance: 24, wrong: 25, timeout: 29, cheer: 1,
    poses: [[0,29],[155,23],[305,18],[470,0],[720,2],[1050,1],[1240,18],[1410,26]],
    pour: 500, settle: 1090
  },
  "blue-scholar": {
    rest: 0, glance: 2, wrong: 1, timeout: 0, cheer: 8,
    poses: [[0,0],[165,3],[335,6],[520,9],[755,10],[1080,8],[1250,5],[1420,2]],
    pour: 550, settle: 1100
  },
  "field-work": {
    rest: 0, glance: 1, wrong: 7, timeout: 1, cheer: 4,
    poses: [[0,0],[165,2],[340,3],[525,4],[1070,3],[1250,2],[1430,6]],
    pour: 540, settle: 1080
  },
  "night-court": {
    rest: 0, glance: 1, wrong: 7, timeout: 1, cheer: 4,
    poses: [[0,0],[190,2],[375,3],[570,4],[1100,3],[1280,2],[1440,6]],
    pour: 590, settle: 1120
  },
  ragged: {
    rest: 0, glance: 1, wrong: 7, timeout: 7, cheer: 4,
    poses: [[0,0],[160,2],[310,4],[460,5],[1080,4],[1260,3],[1430,6]],
    pour: 470, settle: 1060
  }
};
// Whole-pose beats start only after the stream and splash have settled.
// Underlayer 16 mirrors the one-legged cheer, changing the supporting foot.
const POUR_END_MS = 1590;
const DANCES = {
  underlayer: {
    short: [[0,17],[.17,15],[.36,18],[.55,19],[.69,17],[.82,20]],
    long: [[0,17],[.12,15],[.25,18],[.39,19],[.5,6],[.61,16],[.75,17],[.86,20]]
  },
  "field-work": {
    short: [[0,5],[.17,7],[.36,2],[.54,3],[.7,4],[.86,6]],
    long: [[0,5],[.12,7],[.26,1],[.38,2],[.5,3],[.63,4],[.76,6],[.88,7]]
  },
  "blue-scholar": {
    short: [[0,1],[.16,4],[.31,7],[.46,10],[.67,6],[.84,3]],
    long: [[0,2],[.12,6],[.25,9],[.39,7],[.51,3],[.63,7],[.76,10],[.89,4]]
  },
  "classic-red": {
    short: [[0,27],[.17,23],[.34,18],[.56,21],[.72,26],[.87,29]],
    long: [[0,27],[.11,22],[.23,18],[.38,22],[.5,28],[.63,22],[.75,18],[.9,25]]
  },
  ragged: {
    short: [[0,2],[.18,4],[.4,6],[.55,0],[.7,5],[.87,6]],
    long: [[0,2],[.12,3],[.25,5],[.39,6],[.52,1],[.64,3],[.75,5],[.89,6]]
  }
};

const LEAK_FRAMES = [0, 1, 2, 3, 4, 5, 6, 7];

const EVENT_TO_STATE = Object.freeze({
  "game:start": "idle",
  "question:changed": "question",
  "answer:correct": "correct",
  "answer:wrong": "wrong",
  "answer:timeout": "timeout",
  "water:warning": "warning",
  "water:critical": "critical",
  "fever:start": "fever",
  "game:clear": "clear",
  "game:over": "over",
  "game:pause": "pause",
  "game:resume": "resume"
});

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, Number(value) || 0));
}

function reducedMotionRequested() {
  return Boolean(
    document.documentElement.classList.contains("reduce-motion") ||
    globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches
  );
}

export class LayeredSceneStateController {
  constructor(renderer, manifest) {
    this.renderer = renderer;
    this.manifest = manifest;
    this.state = "idle";
    this.wrongStreak = 0;
    this.disposed = false;
    this.animationToken = 0;
    this.timers = new Set();
    this.removers = [];
    this.bindEvents();
    this.apply("idle");
  }

  bindEvents() {
    for (const [eventName, state] of Object.entries(EVENT_TO_STATE)) {
      const handler = event => {
        const detail = event?.detail || {};
        if ((eventName === "question:changed" && TRANSIENT_FEEDBACK_STATES.has(this.state)) || (eventName === "fever:start" && this.state === "correct")) {
          this.syncWater(detail);
          return;
        }
        this.apply(state, detail);
      };
      EVENT_TARGET.addEventListener(eventName, handler);
      this.removers.push(() => EVENT_TARGET.removeEventListener(eventName, handler));
    }

    for (const eventName of ["water:changed", "water:change", "game:tick"]) {
      const handler = event => this.syncWater(event?.detail || {});
      EVENT_TARGET.addEventListener(eventName, handler);
      this.removers.push(() => EVENT_TARGET.removeEventListener(eventName, handler));
    }
  }

  syncWater(detail = {}) {
    const value =
      detail.water ??
      detail.waterLevel ??
      detail.state?.water ??
      detail.gameState?.water;
    if (Number.isFinite(Number(value))) this.renderer.setWaterLevel(clamp(value, 0, 100));
  }

  clearTimers() {
    for (const timer of this.timers) globalThis.clearTimeout(timer);
    this.timers.clear();
    this.animationToken += 1;
  }

  schedule(callback, delay) {
    const timer = globalThis.setTimeout(() => {
      this.timers.delete(timer);
      if (!this.disposed) callback();
    }, Math.max(0, delay));
    this.timers.add(timer);
    return timer;
  }

  playSequence(layerName, frames, duration, { loop = false, hold = false, delay = 0 } = {}) {
    if (!Array.isArray(frames) || !frames.length) return;
    const reduced = reducedMotionRequested();
    if (reduced || frames.length === 1) {
      this.schedule(() => this.renderer.setFrame(layerName, frames.at(-1)), delay);
      return;
    }

    const token = this.animationToken;
    const interval = Math.max(32, duration / frames.length);
    frames.forEach((frame, index) => {
      this.schedule(() => {
        if (token !== this.animationToken) return;
        this.renderer.setFrame(layerName, frame);
      }, delay + index * interval);
    });

    if (loop) {
      this.schedule(() => {
        if (token !== this.animationToken) return;
        this.playSequence(layerName, frames, duration, { loop: true, hold, delay: 0 });
      }, delay + duration);
    } else if (!hold) {
      this.schedule(() => {
        if (token !== this.animationToken) return;
        this.renderer.setFrame(layerName, 0);
      }, delay + duration + 16);
    }
  }

  startLeakLoop({ energetic = false } = {}) {
    const sequence = this.manifest.frames?.sequences?.leak || LEAK_FRAMES;
    this.playSequence("waterLeak", sequence, energetic ? 760 : 1120, { loop: true, hold: true });
  }

  track() {
    return TRACKS[this.renderer.getKongjwiOutfit?.()] || TRACKS.underlayer;
  }

  pose(frame) {
    this.renderer.setFrame("kongjwi", frame);
  }

  celebrate(extended, hold) {
    const outfit = this.renderer.getKongjwiOutfit?.() || "underlayer";
    const dance = DANCES[outfit] || DANCES["field-work"];
    const duration = extended ? 3400 : 2200;
    const beats = extended ? dance.long : dance.short;
    this.renderer.playDance?.(duration);
    for (const [phase, frame] of beats) {
      this.schedule(() => this.pose(frame), Math.round(phase * duration));
    }
    if (hold) {
      this.schedule(() => this.pose(this.track().cheer), duration);
    } else {
      // Only the illustration lingers. The next answer can interrupt immediately.
      this.schedule(() => this.apply("question"), duration);
    }
  }

  playCorrectFeedback(detail = {}, { hold = false } = {}) {
    const plan = this.track();
    const reduced = reducedMotionRequested();
    const win = hold || Number(detail.combo || detail.streak || 0) >= 3;
    resetCourtServantPour();
    if (reduced) {
      this.pose(plan.rest);
      this.renderer.setFlowPhase("settle");
      this.schedule(() => this.renderer.setFlowPhase("idle"), 500);
      if (!hold) this.schedule(() => this.apply("question"), SCENE_FEEDBACK_DURATION_MS.correct);
      return;
    }
    if (isCourtServantMode()) playCourtServantPour();
    this.renderer.setFlowPhase("prepare");
    this.renderer.playFootwork?.(win);
    for (const [ms, frame] of plan.poses) {
      this.schedule(() => this.pose(frame), ms);
    }
    this.schedule(() => this.renderer.setFlowPhase("pour"), plan.pour);
    this.schedule(() => this.renderer.setFlowPhase("settle"), plan.settle);
    this.schedule(() => this.renderer.setFlowPhase("idle"), 1370);
    this.schedule(() => this.celebrate(win, hold), POUR_END_MS);
    this.startLeakLoop({ energetic: true });
  }

  apply(nextState, detail = {}) {
    if (this.disposed) return;
    this.clearTimers();
    this.renderer.stopFootwork?.();
    this.state = nextState;
    this.renderer.setState(nextState);
    this.renderer.setFlowPhase("idle");
    this.syncWater(detail);

    const plan = this.track();
    const reduced = reducedMotionRequested();
    this.pose(plan.rest);
    switch (nextState) {
      case "idle":
      case "resume":
        resetCourtServantPour();
        this.wrongStreak = 0;
        this.renderer.setExpression("default");
        if (!reduced) this.playSequence("kongjwi", [plan.rest, plan.rest, plan.glance, plan.rest], 3600, { loop:true, hold:true });
        this.startLeakLoop();
        break;

      case "question":
        resetCourtServantPour();
        this.renderer.setExpression("idle-blink");
        this.startLeakLoop();
        this.schedule(() => this.renderer.setExpression("default"), 680);
        break;

      case "correct": {
        this.wrongStreak = 0;
        const combo = Number(detail.combo || detail.streak || 0);
        this.renderer.setExpression(combo >= 3 ? "combo" : "correct");
        this.playCorrectFeedback(detail);
        break;
      }

      case "wrong":
        resetCourtServantPour();
        this.wrongStreak += 1;
        this.renderer.setExpression(
          this.wrongStreak >= 3 ? "rage" : this.wrongStreak === 2 ? "angry" : "wrong"
        );
        if (!reduced) this.pose(nextState === "timeout" ? plan.timeout : plan.wrong);
        this.startLeakLoop({ energetic: true });
        this.schedule(() => this.apply("question"), SCENE_FEEDBACK_DURATION_MS.wrong);
        break;

      case "timeout":
        resetCourtServantPour();
        this.wrongStreak += 1;
        this.renderer.setExpression("timeout");
        if (!reduced) this.pose(nextState === "timeout" ? plan.timeout : plan.wrong);
        this.startLeakLoop({ energetic: true });
        this.schedule(() => this.apply("question"), SCENE_FEEDBACK_DURATION_MS.timeout);
        break;

      case "warning":
        this.renderer.setExpression("confused");
        this.startLeakLoop({ energetic: true });
        break;

      case "critical":
        this.renderer.setExpression(this.wrongStreak >= 2 ? "rage" : "angry");
        this.startLeakLoop({ energetic: true });
        break;

      case "fever":
        this.wrongStreak = 0;
        this.renderer.setExpression("combo");
        if (!reduced) this.playSequence("kongjwi",[plan.cheer,plan.cheer,plan.rest],960,{hold:true});
        this.startLeakLoop({ energetic: true });
        break;

      case "clear": {
        this.wrongStreak = 0;
        this.renderer.setWaterLevel(100);
        this.renderer.setExpression(Number(detail.combo || 0) >= 3 ? "combo" : "correct");
        this.playCorrectFeedback(detail, { hold: true });
        break;
      }

      case "over":
        resetCourtServantPour();
        this.renderer.setExpression(detail.reason === "timeout" ? "timeout" : "wrong");
        if (!reduced) this.pose(nextState === "timeout" ? plan.timeout : plan.wrong);
        this.startLeakLoop({ energetic: true });
        break;

      case "pause":
        resetCourtServantPour();
        this.renderer.setFlowPhase("paused");
        this.renderer.setExpression("idle-blink");
        this.pose(plan.rest);
        break;

      default:
        resetCourtServantPour();
        this.renderer.setExpression("default");
        this.startLeakLoop();
        break;
    }
  }

  destroy() {
    if (this.disposed) return;
    this.renderer.stopFootwork?.();
    this.disposed = true;
    resetCourtServantPour();
    this.clearTimers();
    this.removers.splice(0).forEach(remove => remove());
  }
}

export function createSceneStateController(renderer, manifest) {
  return new LayeredSceneStateController(renderer, manifest);
}
