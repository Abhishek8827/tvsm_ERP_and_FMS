import { useMutation } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { Button, Dialog, Input, useToast } from "../components/ui";
import { errorText } from "../lib/rupees";

const SIZE = 256; // the photo is shrunk to a 256 x 256 square (about 15 KB) before it is sent

/** Reads a chosen image file, crops it to the centre square and returns a small JPEG data URL. */
async function shrink(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type))
    throw new Error("Choose a JPG, PNG or WebP photo.");
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  canvas
    .getContext("2d")
    .drawImage(
      bitmap,
      (bitmap.width - side) / 2,
      (bitmap.height - side) / 2,
      side,
      side,
      0,
      0,
      SIZE,
      SIZE,
    );
  return canvas.toDataURL("image/jpeg", 0.82);
}

/** Edit your own name and photo. Role and email are changed only by the Admin (Users & Permissions). */
export function EditProfileDialog({ onClose }) {
  const { user, setProfile } = useAuth();
  const { notify } = useToast();
  const input = useRef(null);
  const [name, setName] = useState(user.name ?? "");
  const [photo, setPhoto] = useState(user.photo ?? null);
  const [error, setError] = useState("");
  const changed = name.trim() !== user.name || photo !== (user.photo ?? null);
  const save = useMutation({
    mutationFn: () =>
      api("/api/auth/profile", {
        method: "PATCH",
        body: {
          ...(name.trim() !== user.name ? { name: name.trim() } : {}),
          ...(photo !== (user.photo ?? null) ? { photo } : {}),
        },
      }),
    onSuccess: ({ user: me }) => {
      setProfile((u) => ({ ...u, ...me }));
      notify("Profile saved.", "success");
      onClose();
    },
    onError: (e) => setError(e.fields?.name ?? errorText(e)),
  });
  const pick = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setPhoto(await shrink(file));
      setError("");
    } catch (err) {
      setError(err.message || "This photo could not be read.");
    }
    e.target.value = "";
  };
  return (
    <Dialog
      open
      title="Edit profile"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            disabled={!changed || name.trim().length < 2}
            onClick={() => save.mutate()}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-4">
          {photo ? (
            <img
              src={photo}
              alt="Your photo"
              className="h-20 w-20 rounded-full object-cover ring-2 ring-line"
            />
          ) : (
            <span
              aria-hidden="true"
              className="flex h-20 w-20 items-center justify-center rounded-full bg-brand-soft text-3xl font-semibold text-brand-dark"
            >
              {(name.trim().charAt(0) || "?").toUpperCase()}
            </span>
          )}
          <div className="flex flex-col gap-2">
            <input
              ref={input}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              aria-label="Upload photo file"
              className="hidden"
              onChange={pick}
            />
            <Button variant="secondary" onClick={() => input.current?.click()}>
              Upload photo
            </Button>
            {photo && (
              <Button variant="secondary" onClick={() => setPhoto(null)}>
                Remove photo
              </Button>
            )}
          </div>
        </div>
        <Input
          label="Your name"
          value={name}
          error={error}
          onChange={(e) => setName(e.target.value)}
        />
        <p className="text-xs text-ink-muted">
          Your role ({user.role}) and email are changed only by the Admin.
        </p>
      </div>
    </Dialog>
  );
}
