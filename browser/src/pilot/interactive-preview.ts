export function createInteractivePreview(signal: AbortSignal, paint: (draft: boolean) => void, settleMs = 180) {
  let draft = false, held = false, dirty = false;
  let frame = 0, timer = 0;

  function cancelFrame() {
    cancelAnimationFrame(frame);
    frame = 0;
  }

  function end() {
    clearTimeout(timer);
    held = draft = false;
  }

  function queue() {
    if (frame || document.hidden || signal.aborted) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (!dirty || document.hidden || signal.aborted) return;
      dirty = false;
      paint(draft);
    });
  }

  function settle() {
    clearTimeout(timer);
    if (!draft || held || document.hidden) return;
    timer = window.setTimeout(() => {
      end();
      dirty = true;
      queue();
    }, settleMs);
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { if (dirty) queue(); return; }
    if (draft) dirty = true;
    end();
    cancelFrame();
  }, { signal });
  signal.addEventListener('abort', () => { end(); cancelFrame(); }, { once: true });

  return {
    interact(hold = false) {
      draft = true;
      held ||= hold;
      settle();
    },
    release() {
      held = false;
      settle();
    },
    finish() { end(); },
    draw() {
      if (signal.aborted) return;
      if (draft || document.hidden) {
        dirty = true;
        queue();
      } else {
        cancelFrame();
        dirty = false;
        paint(false);
      }
    },
  };
}
