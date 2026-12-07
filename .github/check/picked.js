const f = require("../../data/feed.json");
for (const [k, s] of Object.entries(f.sections)) {
  const c = {};
  s.items.forEach((i) => (c[i.source] = (c[i.source] || 0) + 1));
  console.log("PICKED", k, s.items.length, "img=" + s.items.filter((i) => i.image).length, JSON.stringify(c));
}
