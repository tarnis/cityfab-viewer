// When the page runs inside the CityFab GUI (an iframe), it talks to it by postMessage:
//   → parent  {source: "explorer", type: "ready"}            once the city is set up
//   → parent  {source: "explorer", type: "pick", bid}        a building was clicked
//   ← parent  {target: "explorer", type: "select", bid}      jump to a building
// Messages from other windows than the parent are ignored. Standalone: does nothing.
export function guiLink(picker) {
  const embedded = window.parent !== window;
  const send = (msg) => embedded && window.parent.postMessage({ source: "explorer", ...msg }, location.origin);
  window.addEventListener("message", (e) => {
    if (e.source !== window.parent || e.origin !== location.origin || e.data?.target !== "explorer") return;
    if (e.data.type === "select") picker.select(String(e.data.bid));
  });
  return { embedded, pick: (bid) => send({ type: "pick", bid }), ready: () => send({ type: "ready" }) };
}
