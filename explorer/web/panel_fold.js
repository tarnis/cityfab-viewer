// Fold a panel by clicking its heading, remembered per browser (explorer/ui_layout_design.md). The folded look is CSS:
// `.folded` on the box (left panel: heading + frame-rate line only), or the body hidden (right panel).
/** box, head: the panel and its heading; body: element hidden when folded (null = CSS .folded only); key: localStorage
 *  key; open0: open when nothing is remembered. Returns isOpen(). */
export function fold(box, head, body, key, open0) {
  const set = (open) => {
    box.classList.toggle("folded", !open);
    if (body) body.hidden = !open;
    head.dataset.open = open ? "1" : "0";
    localStorage.setItem(key, open ? "1" : "0");
  };
  const saved = localStorage.getItem(key);
  set(saved === null ? open0 : saved === "1");
  head.addEventListener("click", () => set(box.classList.contains("folded")));
  return () => !box.classList.contains("folded");
}
