import { useMutation, useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { api } from "../../api/client";
import {
  Button,
  ErrorState,
  Input,
  Spinner,
  useToast,
} from "../../components/ui";
import { useSchool } from "../../lib/school";
import { errorText } from "../../lib/rupees";

const LOGO_MAX = 500 * 1024;
const SIGN_MAX = 300 * 1024;

/**
 * Admin: the school's own details (name, address, contact, affiliation, Principal) and its two
 * pictures. What is saved here is what every screen and printout shows.
 */
export function SchoolProfileSettings() {
  const q = useQuery({
    queryKey: ["school"],
    queryFn: () => api("/api/school"),
  });
  if (q.isPending) return <Spinner label="Loading school profile" />;
  if (q.isError)
    return (
      <ErrorState
        message={errorText(q.error)}
        onRetry={() => void q.refetch()}
      />
    );
  return <ProfileForm data={q.data} />;
}

function ProfileForm({ data }) {
  const { notify } = useToast();
  const [f, setF] = useState({
    name: data.name,
    shortName: data.shortName,
    addressLine: data.addressLine,
    streetLine: data.streetLine,
    societyLine: data.societyLine,
    registrationNo: data.registrationNo,
    affiliationNo: data.affiliationNo,
    schoolCode: data.schoolCode,
    email: data.email,
    mobiles: (data.mobiles ?? []).join(", "),
    principalName: data.principalName,
  });
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));
  const save = useMutation({
    mutationFn: () =>
      api("/api/school", {
        method: "PUT",
        body: {
          ...f,
          mobiles: f.mobiles
            .split(/[,;/]/)
            .map((m) => m.trim())
            .filter(Boolean),
        },
      }),
    onSuccess: () => notify("School profile saved.", "success"),
    onError: (e) => notify(errorText(e), "error"),
  });
  const valid = f.name.trim().length >= 2 && f.shortName.trim().length >= 1;
  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <PictureBox
          kind="logo"
          title="School logo"
          hint="PNG or JPG, square, up to 500 KB"
          max={LOGO_MAX}
        />
        <PictureBox
          kind="signature"
          title="Principal's signature"
          hint="PNG or JPG, up to 300 KB. Kept on file; not printed on certificates."
          max={SIGN_MAX}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="School name" value={f.name} onChange={set("name")} />
        <Input
          label="Short name (menu, WhatsApp)"
          value={f.shortName}
          onChange={set("shortName")}
          maxLength={12}
        />
        <Input
          label="Address line (receipt)"
          value={f.addressLine}
          onChange={set("addressLine")}
        />
        <Input
          label="Address line (letterhead)"
          value={f.streetLine}
          onChange={set("streetLine")}
        />
        <Input
          label="Society / trust line"
          value={f.societyLine}
          onChange={set("societyLine")}
        />
        <Input
          label="Registration No."
          value={f.registrationNo}
          onChange={set("registrationNo")}
        />
        <Input
          label="Affiliation No."
          value={f.affiliationNo}
          onChange={set("affiliationNo")}
        />
        <Input
          label="School code / UDISE"
          value={f.schoolCode}
          onChange={set("schoolCode")}
        />
        <Input
          label="E-mail"
          type="email"
          value={f.email}
          onChange={set("email")}
        />
        <Input
          label="Phone numbers (comma separated)"
          value={f.mobiles}
          onChange={set("mobiles")}
        />
        <Input
          label="Principal's name"
          value={f.principalName}
          onChange={set("principalName")}
        />
      </div>
      <div>
        <Button
          onClick={() => save.mutate()}
          disabled={!valid || save.isPending}
        >
          {save.isPending ? "Saving…" : "Save school profile"}
        </Button>
      </div>
    </div>
  );
}

function PictureBox({ kind, title, hint, max }) {
  const { notify } = useToast();
  const school = useSchool();
  const input = useRef(null);
  const [problem, setProblem] = useState("");
  const src = kind === "logo" ? school.logoSrc : school.signatureSrc;
  const up = useMutation({
    mutationFn: (file) =>
      api(`/api/school/image/${kind}`, { method: "POST", file }),
    onSuccess: () => notify(`${title} saved.`, "success"),
    onError: (e) => notify(errorText(e), "error"),
  });
  const del = useMutation({
    mutationFn: () => api(`/api/school/image/${kind}`, { method: "DELETE" }),
    onSuccess: () => notify(`${title} removed.`, "success"),
    onError: (e) => notify(errorText(e), "error"),
  });
  const pick = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!["image/png", "image/jpeg"].includes(file.type))
      return setProblem("Choose a PNG or JPG picture.");
    if (file.size > max)
      return setProblem(
        `The picture is too big. Keep it under ${Math.round(max / 1024)} KB.`,
      );
    setProblem("");
    up.mutate(file);
  };
  const busy = up.isPending || del.isPending;
  return (
    <div className="flex items-center gap-3 rounded-lg border border-line p-3">
      <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-surface ring-1 ring-line">
        {src ? (
          <img
            src={src}
            alt={title}
            className="max-h-full max-w-full object-contain"
          />
        ) : (
          <span className="px-1 text-center text-xs text-ink-muted">None</span>
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-1.5">
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-xs text-ink-muted">{hint}</p>
        {problem && (
          <p role="alert" className="text-xs text-danger">
            {problem}
          </p>
        )}
        <div className="flex gap-2">
          <input
            ref={input}
            type="file"
            accept="image/png,image/jpeg"
            className="hidden"
            aria-label={`${title} file`}
            onChange={pick}
          />
          <Button
            variant="secondary"
            onClick={() => input.current?.click()}
            disabled={busy}
          >
            {up.isPending
              ? "Uploading…"
              : src && (kind === "signature" || school.logoSrc !== "/logo.jpg")
                ? "Change"
                : "Upload"}
          </Button>
          {kind === "signature" && src && (
            <Button
              variant="secondary"
              onClick={() => del.mutate()}
              disabled={busy}
            >
              Remove
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
