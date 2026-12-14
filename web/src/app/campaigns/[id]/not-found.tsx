import Link from "next/link";

export default function CampaignNotFound() {
  return (
    <div className="page">
      <section className="panel p-10 text-center">
        <h1 className="text-xl font-semibold">Campaign not found</h1>
        <Link href="/campaigns" className="btn mt-5">
          Back to campaigns
        </Link>
      </section>
    </div>
  );
}
