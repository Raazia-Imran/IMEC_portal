import test from "node:test";
import assert from "node:assert/strict";
import {
  freshState,
  savePolicy,
  saveReviewerScore,
  importCSV,
  paperRanking,
  results,
} from "../lib/domain.js";
function fixture() {
  const d = freshState();
  d.papers = [{ id: "p", code: "P1", chairs: ["a", "b"] }];
  d.rubrics.paper = [{ name: "Presentation", max: 100 }];
  return d;
}
function present(d, id, score) {
  d.scores.push({ kind: "paper", item_id: "p", user_id: id, marks: [score] });
}
test("reviews on different scales are equally weighted and every assigned handler is required", () => {
  const d = fixture();
  savePolicy(d, { requiredReviews: "2" });
  const first = {
    paper_code: "P1",
    reviewer_id: "R1",
    reviewer_score: 8,
    reviewer_maximum: 10,
  };
  saveReviewerScore(d, first);
  assert.throws(
    () => saveReviewerScore(d, { ...first, reviewer_id: "r1" }),
    /already/,
  );
  assert.throws(
    () => saveReviewerScore(d, { ...first, reviewer_id: "" }),
    /required/,
  );
  assert.throws(() => savePolicy(d, { requiredReviews: 3 }), /locked/);
  assert.equal(paperRanking(d)[0].rank, null);
  const csv =
    "paper_code,reviewer_score,reviewer_maximum,reviewer_id\nP1,60,100,R2";
  assert.equal(importCSV(d, { type: "reviewer_scores", csv }).accepted, 1);
  assert.throws(
    () => saveReviewerScore(d, { ...first, reviewer_id: "R3" }),
    /All reviewer/,
  );
  present(d, "a", 100);
  assert.equal(paperRanking(d)[0].finalScore, null);
  present(d, "b", 80);
  const row = paperRanking(d)[0];
  assert.equal(row.presentationPct, 90);
  assert.equal(row.reviewerPct, 70);
  assert.equal(row.finalScore, 8);
});
test("half-up rounding uses unrounded components and ties share competition rank", () => {
  const d = fixture();
  d.papers = [
    { id: "p", code: "P1", chairs: ["a"] },
    { id: "q", code: "P2", chairs: ["a"] },
    { id: "r", code: "P3", chairs: ["a"] },
  ];
  for (const item of d.papers) {
    d.scores.push({ item_id: item.id, kind: "paper", marks: [80.05] });
    saveReviewerScore(d, {
      paper_code: item.code,
      reviewer_score: item.id === "r" ? 75 : 80.05,
    });
  }
  assert.deepEqual(
    paperRanking(d).map((r) => [r.rank, r.finalScore]),
    [
      [1, 8.01],
      [1, 8.01],
      [3, 7.75],
    ],
  );
  d.scores[0].marks = [80.04];
  assert.equal(paperRanking(d).find((r) => r.id === "p").finalScore, 8);
});
test("an incomplete poster is provisional and averages round half up", () => {
  const d = freshState();
  d.posters = [{ id: "z", code: "Z", evaluators: ["a", "b"] }];
  d.scores.push({ kind: "poster", item_id: "z", marks: [70.01] });
  assert.equal(results(d, "poster")[0].complete, false);
  assert.equal(results(d, "poster")[0].rank, null);
  d.scores.push({ kind: "poster", item_id: "z", marks: [70] });
  assert.equal(results(d, "poster")[0].average, 70.01);
});
