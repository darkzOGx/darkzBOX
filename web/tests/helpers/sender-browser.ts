import assert from "node:assert/strict";
import { simpleParser } from "mailparser";
import type { Page } from "puppeteer";
import type { localMailbox } from "./mailbox";

/** Run after admin login with a new Sender workspace and only the loopback SMTP fixture. */
export async function checkSender(
  page: Page,
  origin: string,
  mail: Awaited<ReturnType<typeof localMailbox>>,
) {
  const { account, delivered } = mail;
  assert.equal(new URL(origin).hostname, "127.0.0.1");
  assert.equal(account.smtpHost, "127.0.0.1");
  const before = delivered.length;
  const see = (text: string) => page.waitForFunction((t) => document.body.innerText.includes(t), {}, text);
  const click = (label: string) =>
    page.waitForFunction(
      (text) => {
        const button = Array.from(document.querySelectorAll("button")).find(
          (b) => b.innerText.trim() === text && !b.disabled && b.getClientRects().length,
        );
        if (!button) return false;
        button.click();
        return true;
      },
      {},
      label,
    );

  await page.goto(origin + "/settings", { waitUntil: "networkidle2" });
  await page.locator('#sender [name="fromEmail"]').fill(account.email);
  await page.locator('#sender [name="smtpHost"]').fill(account.smtpHost);
  await page.locator('#sender [name="smtpPort"]').fill(String(account.smtpPort));
  await page.locator('#sender [name="smtpUser"]').fill(account.smtpUser);
  await page.locator('#sender input[type="password"]').fill(account.smtpPass);
  await page.click('#sender [name="useTls"]');
  await page.click('#sender button[value="test"]');
  await see("SMTP connection verified");
  await page.click('#sender button[value="save"]');
  await see("Sender settings saved");

  await page.goto(origin + "/sender", { waitUntil: "networkidle2" });
  await click("New template");
  await page.locator('dialog input[placeholder="Event invitation"]').fill("One-time invitation");
  await page.locator('dialog input[placeholder^="A seat"]').fill("Invitation for {{firstName}}");
  await page.locator('dialog [contenteditable="true"]').click();
  await page.keyboard.type("Hello {{firstName}} at {{company}}");
  await click("Save template");
  await see("One-time invitation");

  await page.click('nav[aria-label="Sender"] button:nth-child(2)');
  await click("New group");
  await page.locator('dialog input[name="name"]').fill("Conference guests");
  await click("Create group");
  await page.waitForSelector('input[type="file"]');
  await page.$eval('input[type="file"]', (input) => {
    const transfer = new DataTransfer();
    transfer.items.add(
      new File(["email,firstName,company\nguest@example.org,Sam,Orbit\n"], "guests.csv", {
        type: "text/csv",
      }),
    );
    (input as HTMLInputElement).files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await click("Import leads");
  await see("Added 1");

  await page.click('nav[aria-label="Sender"] button:nth-child(3)');
  await click("New campaign");
  await page.locator('dialog input[name="name"]').fill("One-time invite run");
  for (const name of ["templateId", "groupId"]) {
    const selector = 'dialog select[name="' + name + '"]';
    const value = await page.$eval(selector, (element) => (element as HTMLSelectElement).options[1].value);
    await page.select(selector, value);
  }
  await click("Create campaign");
  await see("One-time invite run");
  await click("Start");
  await click("Start sending");
  await see("1 of 1 processed");
  assert.equal(delivered.length, before + 1);
  const message = await simpleParser(delivered[before]);
  assert.equal(message.subject, "Invitation for Sam");
  assert.equal(message.to && !Array.isArray(message.to) && message.to.value[0].address, "guest@example.org");
  assert.ok(message.html && message.html.includes("Hello Sam at Orbit"));
  console.log("Passed Sender SMTP setup, template, CSV upload, single delivery and progress.");
}
