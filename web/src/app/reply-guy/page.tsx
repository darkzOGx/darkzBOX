import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { demo } from "@/lib/demo";
import { ReplyGuyForm } from "./ReplyGuyForm";

export const dynamic = "force-dynamic";

async function updateConfig(form: FormData) {
  "use server";

  const workspace = await prisma.workspace.findFirst({ select: { id: true } });
  if (!workspace) throw new Error("Missing workspace");

  const enabled = !demo && form.get("enabled") === "on";
  const replacement = demo ? "" : String(form.get("apiKey") || "").trim();
  const removeKey = !demo && form.get("removeKey") === "on";
  if ((removeKey && enabled) || /\s/.test(replacement)) throw new Error("Invalid API key setting");
  if (enabled && !replacement) {
    const current = await prisma.replyGuyConfig.findUnique({
      where: { workspaceId: workspace.id },
      select: { anthropicApiKey: true },
    });
    if (!current?.anthropicApiKey?.trim()) throw new Error("Missing API key");
  }

  const data = {
    enabled,
    businessContext: String(form.get("businessContext") || ""),
    customPrompt: String(form.get("customPrompt") || ""),
    anthropicApiKey: removeKey ? null : replacement || undefined,
  };
  await prisma.replyGuyConfig.upsert({
    where: { workspaceId: workspace.id },
    create: { workspaceId: workspace.id, ...data },
    update: data,
  });
  revalidatePath("/reply-guy");
}

export default async function ReplyGuyPage() {
  const workspace = await prisma.workspace.findFirst({ include: { replyGuyConfig: true } });
  if (!workspace) return <div className="page">Initialize a workspace to configure automatic replies.</div>;
  const config = workspace.replyGuyConfig;
  return (
    <div className="page space-y-6">
      <header className="page-head">
        <div>
          <h1>Reply Guy</h1>
          <p>Choose how Claude responds to incoming campaign replies.</p>
        </div>
      </header>
      <ReplyGuyForm
        enabled={!!config?.enabled}
        workersEnabled={process.env.WORKERS_ENABLED === "true"}
        hasKey={!!config?.anthropicApiKey?.trim()}
        context={config?.businessContext ?? ""}
        instructions={config?.customPrompt ?? "You are a helpful and professional assistant."}
        onSave={updateConfig}
      />
    </div>
  );
}
