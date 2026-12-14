type Recipient = {
  firstName: string | null;
  lastName: string | null;
  company: string | null;
  email: string;
};

const entities: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Substitute only the four fields advertised by the editor. Imported text is never markup. */
export function personalize(template: string, lead: Recipient, html = false) {
  return template.replace(/\{\{(firstName|lastName|company|email)\}\}/g, (_, key: keyof Recipient) => {
    const value = lead[key] ?? "";
    return html ? value.replace(/[&<>"']/g, (character) => entities[character]) : value;
  });
}
