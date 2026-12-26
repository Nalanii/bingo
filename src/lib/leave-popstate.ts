/**
 * Lets the page see a browser back or forward before Next.js does. Next.js acts
 * on `popstate` synchronously, unmounting the page being left, and browsers run
 * window's popstate listeners in the order they were added, capture or not. So
 * the listener has to be added before Next.js adds its own at startup, long
 * before the component that cares has mounted.
 */
type PopStateHandler = (event: PopStateEvent) => void;

const handlers = new Set<PopStateHandler>();

function dispatch(event: PopStateEvent) {
  for (const handler of handlers) handler(event);
}

/** Called from `instrumentation-client.ts`, which runs before Next.js starts. */
export function installEarlyPopState(): () => void {
  window.addEventListener("popstate", dispatch, { capture: true });
  return () => window.removeEventListener("popstate", dispatch, { capture: true });
}

/** Runs `handler` ahead of Next.js, which `stopImmediatePropagation` holds back. */
export function onEarlyPopState(handler: PopStateHandler): () => void {
  handlers.add(handler);
  return () => {
    handlers.delete(handler);
  };
}
