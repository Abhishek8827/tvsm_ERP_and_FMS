import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { BonafideForm, BonafideIssued } from "./certificates/Bonafide";
import { RequestsPanel } from "./certificates/Requests";
import { TcIssued, TcRequestForm } from "./certificates/Tc";

/** One certificate kind: the Requests (Admin asks, Principal decides) and the Issued list. */
function CertTab({ kind, isAdmin }) {
  const [sub, setSub] = useState("requests");
  const [student, setStudent] = useState(null);
  const [issuedQ, setIssuedQ] = useState("");
  const waiting = useQuery({
    queryKey: ["cert-requests", "waiting", kind],
    queryFn: () =>
      api(`/api/certificate-requests?kind=${kind}&status=pending&pageSize=1`),
    refetchInterval: (query) =>
      query.state.status === "error" ? false : 30_000,
  });
  if (student) {
    const back = () => setStudent(null);
    return kind === "tc" ? (
      <TcRequestForm student={student} onBack={back} onSent={back} />
    ) : (
      <BonafideForm student={student} onBack={back} onSent={back} />
    );
  }
  const n = waiting.data?.total ?? 0;
  const subs = [
    ["requests", `Requests${n > 0 ? ` (${n} waiting)` : ""}`],
    ["issued", "Issued"],
  ];
  return (
    <div className="flex flex-col gap-4">
      <div
        role="tablist"
        aria-label="Requests or issued"
        className="flex gap-2"
      >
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
      {sub === "requests" && (
        <RequestsPanel
          kind={kind}
          isAdmin={isAdmin}
          onPick={setStudent}
          onGoIssued={(admissionNo) => {
            setIssuedQ(admissionNo);
            setSub("issued");
          }}
        />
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

export function TcBonafide() {
  const { role } = useAuth();
  const isAdmin = role === "admin";
  // /tc-bonafide?tab=bonafide opens the Bonafide tab (the Approvals inbox links here).
  const [params] = useSearchParams();
  const [tab, setTab] = useState(
    params.get("tab") === "bonafide" ? "bonafide" : "tc",
  );
  const tabs = [
    ["tc", "Transfer Certificates"],
    ["bonafide", "Bonafide"],
  ];
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold text-ink">TC & Bonafide</h1>
      </div>
      <div role="tablist" className="flex flex-wrap gap-2 border-b border-line">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === key ? "border-brand text-brand" : "border-transparent text-ink-muted hover:text-ink"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "tc" && <CertTab kind="tc" isAdmin={isAdmin} />}
      {tab === "bonafide" && <CertTab kind="bonafide" isAdmin={isAdmin} />}
    </div>
  );
}
