import { Router } from "express";
import { z } from "zod";
import {
  CLASS_KEYS,
  STREAMS,
  checkClassSetup,
  checkStreamSetup,
  resolveClassSetup,
  resolveStreamSetup,
} from "@erp/shared";
import { requirePermission } from "../middleware/requirePermission.js";
import { recordAudit } from "../services/audit.js";
import { AppError } from "../utils/errors.js";

const body = z.object({
  classes: z
    .array(
      z.object({
        key: z.enum(CLASS_KEYS),
        label: z.string().max(40).optional(),
        enabled: z.boolean().optional(),
        sections: z.array(z.string().max(10)).max(30).optional(),
      }),
    )
    .max(CLASS_KEYS.length),
  // Left out = keep the streams as they are.
  streams: z
    .array(
      z.object({
        key: z.enum(STREAMS),
        label: z.string().max(40).optional(),
        enabled: z.boolean().optional(),
      }),
    )
    .max(STREAMS.length)
    .optional(),
});

// `students` = active students in the class (the screen shows why a class cannot be switched off).
const shape = (doc, usage = []) =>
  resolveClassSetup(doc).map((c) => ({
    key: c.key,
    label: c.label,
    standardLabel: c.standardLabel,
    enabled: c.enabled,
    sections: c.sections,
    students: usage
      .filter((u) => u.classKey === c.key)
      .reduce((n, u) => n + u.count, 0),
  }));

const shapeStreams = (doc, usage = []) =>
  resolveStreamSetup(doc).map((s) => ({
    key: s.key,
    label: s.label,
    standardLabel: s.standardLabel,
    enabled: s.enabled,
    students: usage
      .filter((u) => u.stream === s.key)
      .reduce((n, u) => n + u.count, 0),
  }));

/**
 * Class setup. Everyone signed in reads it (screens need the class list); only the Admin changes
 * it. A class that has active students cannot be switched off, and a section that has active
 * students cannot be taken off the list: the server checks, not only the screen.
 */
export function classesRouter(deps, authenticate) {
  const router = Router();
  const wrap = (fn) => async (req, res, next) => {
    try {
      await fn(req, res);
    } catch (err) {
      next(err);
    }
  };

  router.get(
    "/classes",
    authenticate,
    requirePermission("class.view"),
    wrap(async (req, res) => {
      const [doc, usage] = await Promise.all([
        deps.classSetupStore.get(req.user.tenantId),
        deps.classSetupStore.usage(req.user.tenantId),
      ]);
      res.json({
        classes: shape(doc, usage),
        streams: shapeStreams(doc, usage),
      });
    }),
  );

  router.put(
    "/classes",
    authenticate,
    requirePermission("class.manage"),
    wrap(async (req, res) => {
      const tenantId = req.user.tenantId;
      const input = body.parse(req.body);
      let tidy;
      try {
        tidy = checkClassSetup(input.classes);
      } catch (err) {
        throw new AppError("VALIDATION_ERROR", 400, err.message);
      }
      const before = await deps.classSetupStore.get(tenantId);
      let tidyStreams;
      try {
        tidyStreams = input.streams
          ? checkStreamSetup(input.streams)
          : (before?.streams ?? []);
      } catch (err) {
        throw new AppError("VALIDATION_ERROR", 400, err.message);
      }
      const usage = await deps.classSetupStore.usage(tenantId);
      for (const s of resolveStreamSetup({ streams: tidyStreams })) {
        const n = usage
          .filter((u) => u.stream === s.key)
          .reduce((sum, u) => sum + u.count, 0);
        if (!s.enabled && n > 0)
          throw new AppError(
            "STREAM_IN_USE",
            409,
            `${s.label} has ${n} active student${n === 1 ? "" : "s"}, so it cannot be switched off. Move them first.`,
          );
      }
      for (const c of tidy) {
        const here = usage.filter((u) => u.classKey === c.key);
        const students = here.reduce((n, u) => n + u.count, 0);
        const name =
          c.label ?? resolveClassSetup(null).find((m) => m.key === c.key).label;
        if (!c.enabled && students > 0)
          throw new AppError(
            "CLASS_IN_USE",
            409,
            `${name} has ${students} active student${students === 1 ? "" : "s"}, so it cannot be switched off. Move or promote them first.`,
          );
        // A section list is a promise: every active student's section must be on it.
        if (c.sections.length > 0) {
          const stray = here.find(
            (u) => u.section && !c.sections.includes(u.section),
          );
          if (stray)
            throw new AppError(
              "SECTION_IN_USE",
              409,
              `Section ${stray.section} of ${name} has ${stray.count} active student${stray.count === 1 ? "" : "s"}, so it cannot be removed from the list.`,
            );
        }
      }
      const saved = await deps.classSetupStore.save(
        tenantId,
        tidy,
        tidyStreams,
        req.user.name,
      );
      await recordAudit(deps, req, {
        action: before ? "update" : "create",
        entity: "class_setup",
        entityId: "classes",
        oldValue: before ? shape(before, usage) : undefined,
        newValue: shape(saved, usage),
      });
      res.json({
        classes: shape(saved, usage),
        streams: shapeStreams(saved, usage),
      });
    }),
  );

  return router;
}
