import { expect, it } from "vitest";
import { orderLane, parseOrder } from "./board-order";
import { emptyMatchLabel } from "@/lib/intake/status";

it("restores filtered ordering without moving hidden rows, new cards or other stages", () => {
  const rows = ["a","b","c","d","e"].map(id => ({ id, stage: id === "b" ? "won" as const : "review" as const }));
  const ordered = orderLane(rows, "review", ["d", "a"]);
  const saved = JSON.stringify({review: ordered.filter(row => row.stage === "review").map(row => row.id)});
  const restored = orderLane([{id: "new", stage: "review" as const}, ...rows], "review", parseOrder(saved).review!);
  expect(restored.map(r => r.id)).toEqual(["new","d","b","c","a","e"]);
  expect(orderLane(rows, "review", ["missing","b","a","a"])).toEqual(rows);
  expect(parseOrder("{bad")).toEqual({});
  expect(parseOrder('{"won":"bad"}')).toEqual({});
});

it("explains empty match states independently of an actual zero fit", () => {
  expect(["manual","failed","partial","ok"].map(status => emptyMatchLabel(status as Parameters<typeof emptyMatchLabel>[0])))
    .toEqual(["Not analyzed","Fetch failed","Check source","No criteria"]);
});
