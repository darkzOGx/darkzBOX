const entities: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&nbsp;": " ",
};

/** Convert stored editor markup to plain text. Render the result as a text node. */
export function replyText(html: string) {
  return html
    .replace(/<\/?(?:br|p|div|li|h[1-6])\b[^<>]*>/gi, "\n")
    .replace(/<\/?[a-z][^<>]*>/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/&(?:amp|lt|gt|quot|apos|#39|nbsp);/gi, (value) => entities[value.toLowerCase()])
    .trim();
}
