import { listRecipients } from "@/lib/queries";
import { RecipientsEditor } from "@/components/RecipientsEditor";

export const dynamic = "force-dynamic";

export default async function RecipientsPage() {
  const rows = await listRecipients();
  return (
    <>
      <div className="head">
        <div>
          <h1>Recipients</h1>
          <p>Every active recipient gets alerts (sent BCC from your Outlook alerts mailbox). Per-monitor groups come next.</p>
        </div>
      </div>
      <RecipientsEditor initial={rows.map((r) => ({ id: r.id, name: r.name, email: r.email, active: r.active }))} />
    </>
  );
}
