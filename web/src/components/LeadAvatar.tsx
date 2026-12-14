const palettes = [
  "bg-violet-400/15 text-violet-300",
  "bg-teal-400/15 text-teal-300",
  "bg-sky-400/15 text-sky-300",
  "bg-pink-400/15 text-pink-300",
  "bg-amber-400/15 text-amber-300",
  "bg-indigo-400/15 text-indigo-300",
];

export function LeadAvatar({ name, email }: { name: string; email: string }) {
  const label = name.trim() || email;
  const initials = label
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
  const hash = Array.from(email).reduce((total, char) => total + char.charCodeAt(0), 0);
  return (
    <span
      aria-hidden
      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${palettes[hash % palettes.length]}`}
    >
      {initials}
    </span>
  );
}
