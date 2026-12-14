import test from "node:test";
import assert from "node:assert/strict";
import { replyText } from "../src/components/reply-text";

test("text previews preserve paragraphs, links' labels and literal comparisons", () => {
  const html = '<p>Hi &amp; hello!</p><p>2 &lt; 3<br><a href="https://example.org">Agenda</a></p>';
  assert.equal(replyText(html), "Hi & hello!\n\n2 < 3\nAgenda");
  assert.equal(replyText("2 < 3 and 4 > 3"), "2 < 3 and 4 > 3");
});

test("an empty editor or an image alone is not sendable text", () => {
  assert.equal(replyText("<p>&nbsp;<br></p>"), "");
  assert.equal(replyText('<img src="https://example.org/open" />'), "");
});
