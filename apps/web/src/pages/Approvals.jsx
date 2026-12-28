import { PageHeader } from "../components/ui";
import { PendingCertificates } from "./CertificateApprovals";

/** Admin: everything that needs a decision, in one place (the Principal is read-only). */
export function Approvals() {
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Approvals" />
      <PendingCertificates />
    </div>
  );
}
