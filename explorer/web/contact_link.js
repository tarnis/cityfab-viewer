// Contact row in the ☰ CityFab menu, only when config.js names one (the public demo: Matthew, "I also need a way to
// reach me… It should be under the hamburger menu"; then "Google form works" — a contact form instead of his
// address). config.js: contact: {form: <https URL>, label?} → "Contact  send a message ↗", the form in a new tab.
// No contact in config.js → nothing shown.

/** Append the contact row to the panel; returns the link or null. */
export function contactLink(contact, panel = document.getElementById("panel")) {
  if (!panel || !/^https:\/\//.test(contact?.form ?? "")) return null;
  const row = document.createElement("label");
  row.className = "contact";
  const a = Object.assign(document.createElement("a"), { href: contact.form, target: "_blank", rel: "noopener",
                                                         textContent: "send a message ↗", title: "Opens a contact form" });
  row.append(contact.label || "Contact", " ", a);
  panel.append(row);
  return a;
}

/** Smoke test (selftest.html): a link only for an https form URL; opens in a new tab. */
export function selfTest() {
  const el = document.createElement("div");
  if (contactLink({ form: "javascript:alert(1)" }, el) !== null) throw new Error("contact: non-https accepted");
  const a = contactLink({ form: "https://forms.gle/example" }, el);
  if (a.href !== "https://forms.gle/example" || a.target !== "_blank" || !a.rel.includes("noopener")
      || !el.querySelector("label.contact")?.textContent.startsWith("Contact")) throw new Error("contact: form link");
  return "OK contact link";
}
