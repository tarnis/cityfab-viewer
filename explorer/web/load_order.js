// Load order: the globe pages in first, then the city. The city tileset is not updated
// (so requests nothing) until the globe has nothing left to download or decode for the
// current view — or MAX_WAIT_S has passed, so a slow globe never holds the city back.
// After that first load both stream together.
const MAX_WAIT_S = 20;
const SETTLE_FRAMES = 10;      // the globe must stay idle this long (it queues children in waves)

export class GlobeFirst {
  constructor(globe) {
    this.globe = globe;
    this.t0 = performance.now();
    this.idle = 0;
    this.open = !globe;
  }

  /** True once the city may load (call once per frame, after globe.update()). */
  cityMayLoad() {
    if (this.open) return true;
    const s = this.globe.stats;
    const busy = s.queued + s.downloading + s.parsing > 0 || this.globe.visibleTiles.size === 0;
    this.idle = busy ? 0 : this.idle + 1;
    this.open = this.idle >= SETTLE_FRAMES || (performance.now() - this.t0) / 1000 > MAX_WAIT_S;
    return this.open;
  }
}
