// Air row Follow / Next / Stop (Matthew 2026-12-30: "not sure how to spot a plane"; 2026-12-31: "I can't stop
// following a plane not even with the home button"). Follow rides with the nearest aircraft aloft, Next moves to
// the following one, Stop (and the ⌂ home button, through the returned stop()) lets the camera go.

/** Wires #air-follow + a Stop button after it; returns stop() for others (home) to call. */
export function followButton(air, camera, controls) {
  const btn = document.getElementById("air-follow");
  if (!btn) return () => {};
  const stopBtn = Object.assign(document.createElement("button"), { type: "button", id: "air-stop", textContent: "Stop", title: "Stop following" });
  stopBtn.hidden = true;
  btn.after(stopBtn);
  const show = (who) => {
    btn.classList.toggle("on", !!who);
    btn.textContent = who ? "Next" : "Follow";
    btn.title = who ? `Riding with ${who} — click for the next aircraft` : "Ride along with an aircraft in the air";
    stopBtn.hidden = !who;
  };
  const stop = () => { air.stopFollow(); show(null); };
  air.onChaseEnd = () => show(null);
  btn.addEventListener("click", (e) => {
    e.preventDefault();                               // inside a <label>: don't toggle the Air checkbox
    const who = air.follow(camera, controls);
    show(who);
    if (!who) btn.title = "No aircraft in the air right now";
  });
  stopBtn.addEventListener("click", (e) => { e.preventDefault(); stop(); });
  return stop;
}

if (typeof window === "undefined") {                  // smoke test: node air/follow_button.js
  console.log("followButton is browser-only; no DOM here — OK");
}
