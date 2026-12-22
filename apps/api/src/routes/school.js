import express, { Router } from "express";
import { z } from "zod";
import { SCHOOL } from "@erp/shared";
import { requirePermission } from "../middleware/requirePermission.js";
import { recordAudit } from "../services/audit.js";
import { AppError } from "../utils/errors.js";
import { imageInfo } from "../utils/imageInfo.js";

const LIMITS = {
  logo: { maxBytes: 500 * 1024, square: true, label: "logo" },
  signature: { maxBytes: 300 * 1024, square: false, label: "signature" },
};
const MIME = { png: "image/png", jpeg: "image/jpeg" };

const text = (max) => z.string().trim().max(max);
const body = z.object({
  name: text(120).min(2, "Write the school name"),
  shortName: text(12).min(1, "Write a short name for the menu"),
  addressLine: text(160),
  streetLine: text(160),
  societyLine: text(160),
  registrationNo: text(60),
  affiliationNo: text(40),
  schoolCode: text(40),
  email: z.union([
    z.literal(""),
    z.string().trim().email("Not a valid e-mail").max(120),
  ]),
  mobiles: z
    .array(
      z
        .string()
        .trim()
        .regex(/^[0-9+\- ]{6,15}$/, "Mobile numbers have digits only"),
    )
    .max(4),
  principalName: text(80),
});
const FIELDS = Object.keys(body.shape);

/** A school that is not the first one starts blank: it must never show TVSM's name, address or contacts. */
const BLANK = {
  name: "",
  shortName: "",
  addressLine: "",
  streetLine: "",
  societyLine: "",
  registrationNo: "",
  affiliationNo: "",
  schoolCode: "",
  email: "",
  mobiles: [],
  principalName: "",
};
/** What the first school (TVSM) shows with no saved profile: the built-in details (so nothing changes until saved). */
const defaults = () => ({
  name: SCHOOL.name,
  shortName: "TVSM",
  addressLine: SCHOOL.addressLine,
  streetLine: SCHOOL.streetLine,
  societyLine: SCHOOL.societyLine,
  registrationNo: SCHOOL.registrationNo,
  affiliationNo: SCHOOL.affiliationNo,
  schoolCode: SCHOOL.schoolCode,
  email: SCHOOL.email,
  mobiles: [...SCHOOL.mobiles],
  principalName: "",
});

/**
 * The school's identity, shown on every receipt, certificate and report.
 *  GET  /api/school              any signed-in role (text fields + whether the pictures exist)
 *  GET  /api/school/image/:kind  any signed-in role: { dataUrl } or 404 when none is set
 *  PUT  /api/school              Admin: the text fields
 *  POST /api/school/image/:kind  Admin: logo (square PNG/JPG up to 500 KB) or signature (PNG/JPG up to 300 KB)
 *  DELETE /api/school/image/:kind Admin: remove it (the built-in picture is used again)
 */
export function schoolRouter(deps, authenticate) {
  const router = Router();
  const anyRole = [authenticate, requirePermission("school.view")];
  const admin = [authenticate, requirePermission("school.manage")];
  const wrap = (fn) => async (req, res, next) => {
    try {
      await fn(req, res);
    } catch (err) {
      next(err);
    }
  };
  // Only the school this server was first built for (deps.tenantId) has built-in details and logo.
  const isFirst = (tenantId) => tenantId === deps.tenantId;
  const shape = (doc, tenantId) => {
    const base = isFirst(tenantId) ? defaults() : { ...BLANK };
    const out = { ...base };
    for (const k of FIELDS)
      if (doc?.[k] !== undefined && doc?.[k] !== null) out[k] = doc[k];
    return {
      ...out,
      // The pictures are fetched separately (they are big); this says whether they exist and when they last changed.
      hasLogo: Boolean(doc?.logo),
      hasSignature: Boolean(doc?.signature),
      imagesVersion: doc?.updatedAt ? new Date(doc.updatedAt).getTime() : 0,
      saved: Boolean(doc),
      builtInLogo: isFirst(tenantId), // false: with no logo of its own the school shows a letter badge, never TVSM's picture
      updatedAt: doc?.updatedAt ?? null,
      updatedByName: doc?.updatedByName ?? null,
    };
  };

  router.get(
    "/school",
    ...anyRole,
    wrap(async (req, res) =>
      res.json(
        shape(await deps.schoolStore.get(req.user.tenantId), req.user.tenantId),
      ),
    ),
  );

  router.get(
    "/school/image/:kind",
    ...anyRole,
    wrap(async (req, res) => {
      if (!LIMITS[req.params.kind])
        throw new AppError("NOT_FOUND", 404, "Unknown picture.");
      const doc = await deps.schoolStore.get(req.user.tenantId);
      const dataUrl = doc?.[req.params.kind];
      if (!dataUrl)
        throw new AppError("NOT_FOUND", 404, "No picture has been added.");
      res.json({ dataUrl });
    }),
  );

  router.put(
    "/school",
    ...admin,
    wrap(async (req, res) => {
      const fields = body.parse(req.body);
      const tenantId = req.user.tenantId;
      const before = shape(await deps.schoolStore.get(tenantId), tenantId);
      const saved = await deps.schoolStore.save({
        tenantId,
        fields,
        user: req.user,
      });
      const pick = (o) => Object.fromEntries(FIELDS.map((k) => [k, o[k]]));
      await recordAudit(deps, req, {
        action: "update",
        entity: "school_profile",
        oldValue: pick(before),
        newValue: pick(fields),
      });
      res.json(shape(saved, req.user.tenantId));
    }),
  );

  router.post(
    "/school/image/:kind",
    ...admin,
    express.raw({ type: "application/octet-stream", limit: "600kb" }),
    wrap(async (req, res) => {
      const rule = LIMITS[req.params.kind];
      if (!rule) throw new AppError("NOT_FOUND", 404, "Unknown picture.");
      const buf = req.body;
      if (!Buffer.isBuffer(buf) || buf.length === 0)
        throw new AppError(
          "NO_FILE",
          400,
          `Please choose a ${rule.label} picture.`,
        );
      if (buf.length > rule.maxBytes)
        throw new AppError(
          "IMAGE_TOO_BIG",
          422,
          `The ${rule.label} is ${Math.ceil(buf.length / 1024)} KB. It must be ${Math.round(rule.maxBytes / 1024)} KB or less.`,
        );
      const info = imageInfo(buf);
      if (!info)
        throw new AppError("IMAGE_TYPE", 422, "Use a PNG or JPG picture.");
      if (
        rule.square &&
        Math.abs(info.width - info.height) / Math.max(info.width, info.height) >
          0.03
      )
        throw new AppError(
          "IMAGE_NOT_SQUARE",
          422,
          `The logo must be square. This one is ${info.width} x ${info.height}.`,
        );
      const dataUrl = `data:${MIME[info.type]};base64,${buf.toString("base64")}`;
      const tenantId = req.user.tenantId;
      const saved = await deps.schoolStore.setImage({
        tenantId,
        kind: req.params.kind,
        dataUrl,
        user: req.user,
      });
      await recordAudit(deps, req, {
        action: "update",
        entity: "school_profile",
        newValue: {
          [req.params.kind]:
            `changed (${info.type}, ${info.width}x${info.height}, ${Math.ceil(buf.length / 1024)} KB)`,
        },
      });
      res.json(shape(saved, req.user.tenantId));
    }),
  );

  router.delete(
    "/school/image/:kind",
    ...admin,
    wrap(async (req, res) => {
      if (!LIMITS[req.params.kind])
        throw new AppError("NOT_FOUND", 404, "Unknown picture.");
      const saved = await deps.schoolStore.clearImage({
        tenantId: req.user.tenantId,
        kind: req.params.kind,
        user: req.user,
      });
      await recordAudit(deps, req, {
        action: "update",
        entity: "school_profile",
        newValue: { [req.params.kind]: "removed" },
      });
      res.json(shape(saved, req.user.tenantId));
    }),
  );

  return router;
}
