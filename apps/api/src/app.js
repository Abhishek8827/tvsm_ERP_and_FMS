import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import {
  createErrorHandler,
  notFoundHandler,
} from "./middleware/errorHandler.js";
import { requestId } from "./middleware/requestId.js";
import { createAuthenticate } from "./middleware/authenticate.js";
import { IP_LIMIT_PER_MIN, withUserLimit } from "./middleware/userRateLimit.js";
import { GUARDED_PREFIXES, sessionGuard } from "./services/sessionLock.js";
import { AppError } from "./utils/errors.js";
import { adminDashboardRouter } from "./routes/adminDashboard.js";
import { admissionsRouter } from "./routes/admissions.js";
import { auditLogRouter } from "./routes/auditLog.js";
import { ownerRouter } from "./routes/owner.js";
import { backupRouter } from "./routes/backup.js";
import { settingsLockRouter } from "./routes/settingsLock.js";
import { accessRulesRouter } from "./routes/accessRules.js";
import { teacherRouter } from "./routes/teacher.js";
import { classTeachersRouter } from "./routes/classTeachers.js";
import { promotionRouter } from "./routes/promotion.js";
import { sessionRouter } from "./routes/session.js";
import { hardResetRouter } from "./routes/hardReset.js";
import { ownerHardResetRouter } from "./routes/ownerHardReset.js";
import { authRouter } from "./routes/auth.js";
import { cashbookRouter } from "./routes/cashbook.js";
import { classesRouter } from "./routes/classes.js";
import { certificatesRouter } from "./routes/certificates.js";
import { feeStructureRouter } from "./routes/feeStructure.js";
import { feesDatabaseRouter } from "./routes/feesDatabase.js";
import { oldFeeAdjustmentsRouter } from "./routes/oldFeeAdjustments.js";
import { healthRouter } from "./routes/health.js";
import { ledgerRouter } from "./routes/ledger.js";
import { moneyRouter } from "./routes/money.js";
import { oldDuesImportRouter } from "./routes/oldDuesImport.js";
import { receiptImportRouter } from "./routes/receiptImport.js";
import { rebatesRouter } from "./routes/rebates.js";
import { receiptsRouter } from "./routes/receipts.js";
import { reportsRouter } from "./routes/reports.js";
import { searchRouter } from "./routes/search.js";
import { schoolRouter } from "./routes/school.js";
import { studentImportRouter } from "./routes/studentImport.js";
import { employeesRouter } from "./routes/employees.js";
import { payrollRouter } from "./routes/payroll.js";
import { studentsRouter } from "./routes/students.js";
import { transportRouter } from "./routes/transport.js";
import { usersRouter } from "./routes/users.js";

/**
 * `auth` = { verifyToken, userStore, auditStore, ...stores }. When it is missing (Firebase not
 * configured) protected routes answer 503 AUTH_NOT_CONFIGURED instead of pretending to work.
 */
export function createApp(env, logger, auth) {
  const app = express();
  // Railway/Vercel sit behind a proxy; needed so rate limiting sees the real client IP.
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use(requestId);
  app.use(pinoHttp({ logger, genReqId: (req) => req.id }));
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, cb) => {
        // No Origin header = server-to-server or same-origin tooling; browsers always send one.
        if (!origin || env.CORS_ORIGIN.includes(origin)) return cb(null, true);
        cb(
          new AppError(
            "ORIGIN_NOT_ALLOWED",
            403,
            "This web address is not allowed to use the school system.",
          ),
        );
      },
      credentials: false,
      allowedHeaders: [
        "Authorization",
        "Content-Type",
        "Idempotency-Key",
        "X-Request-Id",
        "X-School-Id", // sent at sign-in; without it a browser on another address (Vercel to Railway) blocks login
      ],
    }),
  );
  // Request size limit (Rule 15).
  app.use(express.json({ limit: "100kb" }));
  // A flood guard per IP only. The real limit is per signed-in user (userRateLimit.js), because a whole
  // school sits behind one IP. Strict limiters for login and money routes live with those routes.
  app.use(
    "/api",
    rateLimit({
      windowMs: 60_000,
      limit: IP_LIMIT_PER_MIN,
      standardHeaders: "draft-7",
      legacyHeaders: false,
    }),
  );
  app.use("/api", healthRouter());

  if (auth) {
    const deps = { ...auth, logger, tenantId: env.DEFAULT_TENANT_ID };
    const authenticate = createAuthenticate(deps);
    // Closed sessions are read-only: financial writes to a closed year are refused before any
    // route runs (the model hooks are the second lock). Reads are never touched.
    const guard = sessionGuard({
      isClosed: (t, fy) => deps.sessionStore.isClosed(t, fy),
    });
    app.use(GUARDED_PREFIXES, (req, res, next) =>
      ["POST", "PUT", "PATCH", "DELETE"].includes(req.method)
        ? authenticate(req, res, (err) =>
            err ? next(err) : guard(req, res, next),
          )
        : next(),
    );
    const routers = [
      authRouter,
      ownerRouter,
      usersRouter,
      studentImportRouter, // before studentsRouter: /students/import-template must not match /students/:id
      employeesRouter,
      payrollRouter,
      studentsRouter,
      searchRouter,
      schoolRouter,
      feeStructureRouter,
      transportRouter,
      ledgerRouter,
      receiptsRouter,
      rebatesRouter,
      oldDuesImportRouter,
      receiptImportRouter,
      feesDatabaseRouter,
      oldFeeAdjustmentsRouter,
      certificatesRouter,
      cashbookRouter,
      classesRouter,
      adminDashboardRouter,
      moneyRouter,
      reportsRouter,
      auditLogRouter,
      backupRouter,
      settingsLockRouter,
      accessRulesRouter,
      teacherRouter,
      classTeachersRouter,
      sessionRouter,
      promotionRouter,
      hardResetRouter,
      ownerHardResetRouter,
      admissionsRouter,
    ];
    // Every route signs the user in through this, so the per-user limit covers all of them.
    const limitedAuthenticate = withUserLimit(authenticate);
    for (const make of routers)
      app.use("/api", make(deps, limitedAuthenticate));
  } else {
    // Sign-in is not configured: every /api area answers 503. This is a catch-all (health is mounted
    // above), so a new router can never be left out of a hand-typed list.
    app.use("/api", (req, res) => {
      res.status(503).json({
        error: {
          code: "AUTH_NOT_CONFIGURED",
          message: "Sign-in is not configured on the server yet.",
          requestId: req.id,
        },
      });
    });
  }
  app.use(notFoundHandler);
  app.use(createErrorHandler(logger, env.NODE_ENV === "production"));
  return app;
}
