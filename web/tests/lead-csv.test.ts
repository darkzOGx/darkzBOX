import test from "node:test";
import assert from "node:assert/strict";
import { parseLeadCsv, validEmail } from "../src/components/lead-csv";

test("matches columns by header when the scraper's email column is not first", () => {
  const csv =
    '\uFEFFusername,email_source,first_name,email,company\r\n@sam,bio,Sam, SAM@example.org ,"Paper, Inc."\r\n';
  const { entries, invalid, duplicates } = parseLeadCsv(csv);
  assert.deepEqual(entries, [
    { email: "sam@example.org", firstName: "Sam", lastName: undefined, companyName: "Paper, Inc." },
  ]);
  assert.equal(invalid + duplicates, 0);
});

test("headerless CSV keeps a first row containing the word email", () => {
  const { entries, invalid, duplicates } = parseLeadCsv(
    "firstemail@example.net,Alex,Lee\n\nFIRSTEMAIL@example.net\ninvalid\nhello@example.com",
  );
  assert.deepEqual(
    entries.map((e) => e.email),
    ["firstemail@example.net", "hello@example.com"],
  );
  assert.equal(invalid, 1);
  assert.equal(duplicates, 1);
});

test("parses quoted newlines and escaped quotes without splitting rows", () => {
  const { entries } = parseLeadCsv('email,companyName\r\npat@example.com,"Test ""One""\r\nCo."');
  assert.equal(entries[0].companyName, 'Test "One"\r\nCo.');
});

test("rejects empty or malformed input and addresses with whitespace", () => {
  assert.throws(() => parseLeadCsv("  \n  "));
  assert.throws(() => parseLeadCsv("email,firstName"));
  assert.throws(() => parseLeadCsv('a@example.com,"unterminated'));
  assert.equal(validEmail("name @example.org"), false);
  assert.equal(validEmail("name@example.org\nother@example.org"), false);
  assert.equal(validEmail("name@example..org"), false);
  assert.equal(validEmail("name@-example.org"), false);
  assert.equal(validEmail("name+test@sub.example.org"), true);
});
