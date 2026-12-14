import Papa from "papaparse";

export type LeadEntry = {
  email: string;
  firstName?: string;
  lastName?: string;
  companyName?: string;
};

export function validEmail(email: string) {
  if (email.length > 254 || email.includes("..")) return false;
  const [local, domain, extra] = email.split("@");
  if (
    !local ||
    !domain ||
    extra !== undefined ||
    local.length > 64 ||
    local.startsWith(".") ||
    local.endsWith(".")
  )
    return false;
  if (!/^[a-z\d.!#$%&'*+/=?^_`{|}~-]+$/i.test(local)) return false;
  return (
    domain.includes(".") && domain.split(".").every((part) => /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i.test(part))
  );
}

/** Accept either the documented column order or an email header in any position. */
export function parseLeadCsv(text: string) {
  const { data, errors } = Papa.parse<string[]>(text, { delimiter: ",", skipEmptyLines: "greedy" });
  if (errors.length) throw new Error("Check for missing or misplaced quotes in the CSV.");
  if (!data.length) throw new Error("Choose a CSV with at least one email address.");

  const headers = data[0].map((cell) => cell.toLowerCase().replace(/[\s_-]/g, ""));
  const emailColumn = headers.findIndex((name) => name === "email" || name === "emailaddress");
  const hasHeader = emailColumn !== -1 && !validEmail(data[0][0].trim());
  const first = hasHeader ? headers.indexOf("firstname") : 1;
  const last = hasHeader ? headers.indexOf("lastname") : 2;
  const company = hasHeader ? headers.findIndex((name) => name === "company" || name === "companyname") : 3;
  if (hasHeader) data.shift();
  if (!data.length) throw new Error("The CSV contains column names only. Add at least one row.");

  const seen = new Set<string>();
  const entries: LeadEntry[] = [];
  let invalid = 0;
  let duplicates = 0;
  for (const row of data) {
    const email = row[hasHeader ? emailColumn : 0]?.trim().toLowerCase() ?? "";
    if (!validEmail(email)) {
      invalid++;
      continue;
    }
    if (seen.has(email)) {
      duplicates++;
      continue;
    }
    seen.add(email);
    entries.push({
      email,
      firstName: row[first]?.trim() || undefined,
      lastName: row[last]?.trim() || undefined,
      companyName: row[company]?.trim() || undefined,
    });
  }
  return { entries, invalid, duplicates };
}

export function downloadCsv(filename: string, rows: Record<string, string | null>[]) {
  const csv = Papa.unparse(rows, { escapeFormulae: true });
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.download = filename;
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadLeadTemplate(blocklist = false) {
  const example = { email: "avery@example.com", firstName: "Avery", lastName: "Miller" };
  downloadCsv(blocklist ? "blocklist-template.csv" : "leads-template.csv", [
    blocklist ? example : { ...example, company: "Example" },
  ]);
}
