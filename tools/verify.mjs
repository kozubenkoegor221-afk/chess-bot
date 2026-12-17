import { Chess } from "chess.js";
import { PUZZLES } from "./src/puzzles.js";
let bad = 0;
const mv = (g, u) => g.move({ from: u.slice(0,2), to: u.slice(2,4), promotion: u[4] });
for (const [fen, first] of PUZZLES.m1) {
  const g = new Chess(fen); mv(g, first);
  if (!g.isCheckmate()) { bad++; console.log("m1 bad", fen); }
}
for (const [fen, first, reply] of PUZZLES.m2) {
  const g = new Chess(fen);
  // no mate in 1 at start
  for (const m of g.moves({verbose:true})) { g.move(m); if (g.isCheckmate()) { bad++; console.log("m2 has m1", fen); } g.undo(); }
  mv(g, first);
  // every reply allows mate
  for (const r of g.moves({verbose:true})) {
    g.move(r); let ok = false;
    for (const m of g.moves({verbose:true})) { g.move(m); if (g.isCheckmate()) ok = true; g.undo(); if (ok) break; }
    g.undo(); if (!ok) { bad++; console.log("m2 refuted", fen, r.san); break; }
  }
  mv(g, reply);
}
console.log("checked", PUZZLES.m1.length, PUZZLES.m2.length, "bad", bad);
