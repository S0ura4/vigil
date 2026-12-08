import { headers } from "next/headers";
import { listRecipients } from "@/lib/queries";
import { currentUser } from "@/lib/auth";
import { RecipientsEditor } from "@/components/RecipientsEditor";

export const dynamic = "force-dynamic";

export default async function RecipientsPage() {
  const me = await currentUser(await headers());
  if (!me) return null;
  const rows = await listRecipients(me);
  return (
    <>
      <div className="head">
        <div>
          <h1>Recipients</h1>
          <p>Your list: when one of <b>your</b> sites goes down or recovers, every active person here gets an email. Other users keep their own lists.</p>
        </div>
      </div>
      <RecipientsEditor initial={rows.map((r) => ({ id: r.id, name: r.name, email: r.email, active: r.active }))} />
    </>
  );
}
