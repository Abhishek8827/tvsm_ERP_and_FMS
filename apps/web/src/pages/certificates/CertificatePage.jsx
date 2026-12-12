import { useState } from "react";
import { useAuth } from "../../auth/AuthContext";
import { Card } from "../../components/ui";
import { BonafideForm, BonafideIssued } from "./Bonafide";
import { StudentPicker } from "./shared";
import { TcIssued, TcIssueForm } from "./Tc";

/** One certificate kind: the Admin issues a new one, and everyone can see the Issued list. */
export function CertificatePage({ kind, title }) {
  const { role } = useAuth();
  const isAdmin = role === "admin";
  const [sub, setSub] = useState(isAdmin ? "new" : "issued");
  const [student, setStudent] = useState(null);
  const [issuedQ, setIssuedQ] = useState("");
  const label = kind === "tc" ? "Transfer Certificate" : "Bonafide";
  if (student) {
    const back = () => setStudent(null);
    const sent = () => {
      setIssuedQ(student.admissionNo ?? "");
      setStudent(null);
      setSub("issued");
    };
    return kind === "tc" ? (
      <TcIssueForm student={student} onBack={back} onSent={sent} />
    ) : (
      <BonafideForm student={student} onBack={back} onSent={sent} />
    );
  }
  const subs = [
    ...(isAdmin ? [["new", `Issue ${label}`]] : []),
    ["issued", "Issued"],
  ];
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold text-ink">{title}</h1>
      <div role="tablist" aria-label="New or issued" className="flex gap-2">
        {subs.map(([key, text]) => (
          <button
            key={key}
            role="tab"
            aria-selected={sub === key}
            onClick={() => setSub(key)}
            className={`rounded-full border px-4 py-1.5 text-sm font-medium ${sub === key ? "border-brand bg-brand/10 text-brand" : "border-line text-ink-muted hover:text-ink"}`}
          >
            {text}
          </button>
        ))}
      </div>
      {sub === "new" && isAdmin && (
        <Card title={`Choose the student for the ${label}`}>
          <StudentPicker onPick={setStudent} onlyActive={kind === "bonafide"} />
        </Card>
      )}
      {sub === "issued" &&
        (kind === "tc" ? (
          <TcIssued isAdmin={isAdmin} initialQ={issuedQ} />
        ) : (
          <BonafideIssued isAdmin={isAdmin} initialQ={issuedQ} />
        ))}
    </div>
  );
}
