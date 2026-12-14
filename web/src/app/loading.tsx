import { LoaderCircle } from "lucide-react";

export default function Loading() {
  return (
    <div role="status" className="flex items-center justify-center gap-2 py-24 muted">
      <LoaderCircle size={16} className="animate-spin" />
      Loading…
    </div>
  );
}
