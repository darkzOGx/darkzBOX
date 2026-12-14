import { Blocks, Orbit, Gem, Hexagon, Layers, Zap, Rocket, Compass } from "lucide-react";

const marks = [Blocks, Orbit, Gem, Hexagon, Layers, Zap, Rocket, Compass];
const colors = ["#b49bff", "#72b8ff", "#54d7b1", "#ffb66a", "#ff90af", "#7cdae9", "#b19cfa", "#cad676"];

export function CampaignIcon({ name }: { name: string }) {
  const i = [...name].reduce((total, c) => (total + c.charCodeAt(0)) % marks.length, name.length % marks.length);
  const Mark = marks[i];
  return (
    <span
      className="inline-grid place-items-center h-8 w-8 shrink-0 rounded-lg"
      style={{ color: colors[i], background: colors[i] + "19", border: "1px solid " + colors[i] + "18" }}
    >
      <Mark size={16} aria-hidden />
    </span>
  );
}
