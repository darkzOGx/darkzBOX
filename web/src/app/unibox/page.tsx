import { Unibox } from "@/components/Unibox";
import { getTemplates, getUniboxThreads } from "@/actions";

export const dynamic = "force-dynamic";

export default async function UniboxPage() {
  const [threads, templates] = await Promise.all([getUniboxThreads(), getTemplates()]);
  return <Unibox initialThreads={threads} templates={templates} />;
}
