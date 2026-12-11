import { test } from "node:test";
import assert from "node:assert/strict";
import { placeSites } from "@vigil/db/hosting";

const servers = [{ id: "A", hosts: ["a.com", "both.com"] }, { id: "B", hosts: ["b.com", "both.com"] }];
const at = (url: string, links: Array<[string, string]> = []) => placeSites([{ id: "m", url }], servers, new Map(links)).get("m");

test("an unlinked site goes to the one server that lists its domain", () => {
  assert.equal(at("https://a.com/"), "A");
  assert.equal(at("https://www.B.com:8443/x"), "B");
});
test("a link wins over what nginx says", () => {
  assert.equal(at("https://a.com/", [["m", "B"]]), "B");
  assert.equal(at("https://both.com/", [["m", "A"]]), "A");
});
test("never guesses", () => {
  assert.equal(at("https://both.com/"), undefined);
  assert.equal(at("https://sub.a.com/"), undefined);
  assert.equal(at("not a url"), undefined);
  assert.equal(at("https://x.com/", [["m", "gone"]]), undefined);
});
