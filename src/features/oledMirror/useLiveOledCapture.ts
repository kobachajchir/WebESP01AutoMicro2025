import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { readOledFrame, type OledFrame } from "./oledMirror";
import { nextOledDelay, sameOledInputTarget, type OledRefreshMode, type OledTarget } from "./liveOledState";

type Capture = { frame: OledFrame; target: OledTarget | null; time: number };
type CaptureState = {
  capture: Capture | null;
  status: "waiting" | "reading" | "ready" | "private" | "error";
};
const empty: CaptureState = { capture: null, status: "waiting" };
type ReadPart = (part: number, generation: number) => Promise<unknown>;

export function useLiveOledCapture(enabled: boolean, mode: OledRefreshMode, target: OledTarget | null, readPart: ReadPart) {
  const [state, setState] = useState<CaptureState>(empty);
  const settings = useRef({ mode, target });
  const wake = useRef<(() => void) | null>(null);
  // A new view or session can supersede a read that is already in the UART queue.
  const wire = useRef<Promise<unknown>>(Promise.resolve());

  useLayoutEffect(() => { settings.current = { mode, target }; }, [mode, target]);
  const refresh = useCallback(() => wake.current?.(), []);

  useEffect(() => {
    if (!enabled) { setState(empty); return; }
    let active = true;
    let running = false;
    let requested = false;
    let retry = 0;
    let timer: number | undefined;
    let capture: Capture | null = null;

    const schedule = (delay: number) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(run, delay);
    };

    const run = async () => {
      if (running) { requested = true; return; }
      running = true;
      const observed = settings.current.target;
      let result: Exclude<CaptureState["status"], "reading"> = "waiting";
      setState({ capture, status: "reading" });
      try {
        const onWire = wire.current.then(() => readOledFrame((part, generation) => {
          if (!active) return Promise.reject(new Error("Captura cancelada"));
          return readPart(part, generation);
        }, capture?.frame));
        wire.current = onWire.catch(() => undefined);
        const reading = await onWire;
        if (!active) return;
        const current = settings.current.target;
        if (reading.state === "private") {
          result = "private";
          capture = null;
        } else if (reading.state === "ready" &&
                   (!current || reading.frame.screenCode === current.screenCode) &&
                   (!observed || sameOledInputTarget(observed, current))) {
          result = "ready";
          capture = { frame: reading.frame, target: observed ?? current, time: Date.now() };
        }
      } catch {
        if (!active) return;
        result = "error";
      } finally {
        if (active) {
          running = false;
          setState({ capture, status: result });
          if (requested) {
            requested = false;
            schedule(0);
          } else {
            const delay = nextOledDelay(settings.current.mode, result, retry);
            retry = result === "waiting" ? retry + 1 : 0;
            if (delay !== null) schedule(delay);
          }
        }
      }
    };
    wake.current = () => { retry = 0; if (running) requested = true; else schedule(0); };
    setState(empty);
    schedule(0);
    return () => {
      active = false;
      wake.current = null;
      window.clearTimeout(timer);
    };
  }, [enabled, readPart]);

  useEffect(() => { refresh(); }, [refresh, mode, target?.view]);
  return { ...(enabled ? state : empty), refresh };
}
