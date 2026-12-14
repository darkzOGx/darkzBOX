import { getEmailAccounts } from "@/actions";
import { getSenderConfig } from "@/actions/sender";
import { EmailAccountForm } from "@/components/EmailAccountForm";
import { SenderConfigForm } from "@/components/SenderConfigForm";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const [accounts, config] = await Promise.all([getEmailAccounts(), getSenderConfig()]);
  const googleEnabled =
    !!process.env.GOOGLE_CLIENT_ID &&
    !!process.env.GOOGLE_CLIENT_SECRET &&
    !process.env.GOOGLE_CLIENT_ID.startsWith("INSERT_");
  return (
    <div className="page space-y-6">
      <header className="page-head">
        <div>
          <h1>Settings</h1>
          <p>Manage the mailboxes and sending services in your workspace.</p>
        </div>
      </header>
      <EmailAccountForm
        googleEnabled={googleEnabled}
        accounts={accounts.map(({ id, email, name, provider, dailyLimit }) => ({
          id,
          email,
          name,
          provider,
          dailyLimit,
        }))}
      />
      <SenderConfigForm initial={config} />
    </div>
  );
}
