import assert from "node:assert/strict";
import {
  curatedTagIds,
  selectedStorefrontTag,
  visibleCuratedTags,
} from "./storefront-tags";

assert.deepEqual(curatedTagIds("2, 1,2,x,0,-3"), [2, 1]);
assert.equal(selectedStorefrontTag("2", [1, 2]), 2);
assert.equal(selectedStorefrontTag("02", [2]), null);
assert.equal(selectedStorefrontTag("3", [1, 2]), null);
assert.equal(selectedStorefrontTag(null, [1, 2]), null);
assert.deepEqual(
  visibleCuratedTags([{ id: 1 }, { id: 2 }, { id: 3 }], [3, 1]).map((tag) => tag.id),
  [1, 3],
);
assert.deepEqual(visibleCuratedTags([{ id: 1 }], []), []);

console.log("storefront tag checks passed");
