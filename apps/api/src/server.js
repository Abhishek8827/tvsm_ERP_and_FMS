import { makePayrollStore } from "./services/payrollStore.js";
import { makeEmployeeStore } from "./services/employeeStore.js";
import { createApp } from "./app.js";
import { configureFieldCrypto } from "./utils/fieldCrypto.js";
import { loadEnv } from "./config/env.js";
import { initFirebaseAuth } from "./auth/firebase.js";
import { createTokenVerifier } from "./auth/tokenVerifier.js";
import { connectDb, disconnectDb, ensureModels } from "./db.js";
import {
  makeAuditStore,
  makeAdvanceStore,
  makeChargeStore,
  makeFeeStore,
  makeReceiptStore,
  makeStudentStore,
  makeUserStore,
} from "./services/stores.js";
import { makeOldFeeStore } from "./services/oldFeeStore.js";
import {
  makeRebateHeadStore,
  makeRebateStore,
} from "./services/rebateStore.js";
import { makeAdmissionStore } from "./services/admissionStore.js";
import { startAuditRetentionJob } from "./services/auditRetention.js";
import { startMonthlyPlanJob } from "./services/monthlyPlan.js";
import { makeCashbookStore } from "./services/cashbookStore.js";
import { makeClassSetupStore } from "./services/classSetupStore.js";
import { makePromotionStore } from "./services/promotionStore.js";
import { makeSessionStore } from "./services/sessionStore.js";
import { makeSettingsLockStore } from "./services/settingsLock.js";
import { makeAccessStore } from "./services/accessStore.js";
import { makeClassTeacherStore } from "./services/classTeacherStore.js";
import { makeReportsStore } from "./services/reportsStore.js";
import { makeCertificateStore } from "./services/certificateStore.js";
import { makeSchoolStore } from "./services/schoolStore.js";
import { makePlatformStore } from "./services/platformStore.js";
import { SCHOOL } from "@erp/shared";
import { makeMoneyStore } from "./services/moneyStore.js";
import { createLogger } from "./utils/logger.js";
async function main() {
  const env = loadEnv(); // throws with a readable list if config is bad
  const logger = createLogger(env.LOG_LEVEL);
  configureFieldCrypto(env); // Aadhaar, PAN and bank numbers are encrypted from here on
  await connectDb(env.MONGODB_URI, env.MONGODB_DB_NAME);
  await ensureModels();
  logger.info("MongoDB connected");
  const firebaseAuth = initFirebaseAuth(env);
  if (!firebaseAuth) {
    logger.warn(
      "Firebase is not configured: sign-in endpoints answer 503 until it is.",
    );
  }
  const studentStore = makeStudentStore();
  const employeeStore = makeEmployeeStore();
  const payrollStore = makePayrollStore();
  const receiptStore = makeReceiptStore();
  const certificateStore = makeCertificateStore();
  const schoolStore = makeSchoolStore();
  const platformStore = makePlatformStore();
  // The school this server was first built for always has a record in the Owner's list.
  await platformStore.ensureSchool({
    tenantId: env.DEFAULT_TENANT_ID,
    schoolId: SCHOOL.affiliationNo,
    name: SCHOOL.name,
  });
  const auth = firebaseAuth
    ? {
        verifyToken: createTokenVerifier(firebaseAuth),
        firebaseAuth, // used by the Admin Users screen to create accounts and reset passwords
        userStore: makeUserStore(),
        studentStore,
        employeeStore,
        payrollStore,
        feeStore: makeFeeStore(),
        chargeStore: makeChargeStore(),
        advanceStore: makeAdvanceStore(),
        receiptStore,
        moneyStore: makeMoneyStore(),
        rebateStore: makeRebateStore(),
        rebateHeadStore: makeRebateHeadStore(),
        oldFeeStore: makeOldFeeStore(),
        cashbookStore: makeCashbookStore(),
        classSetupStore: makeClassSetupStore(),
        settingsLockStore: makeSettingsLockStore(),
        accessStore: makeAccessStore(),
        classTeacherStore: makeClassTeacherStore(),
        sessionStore: makeSessionStore(),
        promotionStore: makePromotionStore(),
        reportsStore: makeReportsStore(),
        certificateStore,
        schoolStore,
        platformStore,
        auditStore: makeAuditStore(),
        admissionStore: makeAdmissionStore(),
        hardReset: {
          enabled: env.HARD_RESET_ENABLED === "yes",
          key: env.HARD_RESET_KEY,
          question: env.HARD_RESET_QUESTION,
          answer: env.HARD_RESET_ANSWER,
          webApiKey: env.FIREBASE_WEB_API_KEY,
        },
      }
    : undefined;

  const app = createApp(env, logger, auth);
  const server = app.listen(env.PORT, () =>
    logger.info(`API listening on port ${env.PORT}`),
  );
  // Fees are posted month by month: this posts the current month for everyone, automatically.
  const stopMonthlyJob = auth
    ? startMonthlyPlanJob({
        deps: auth,
        tenantIds: () => platformStore.activeTenantIds(),
        logger,
      })
    : () => {};
  const stopAuditJob = auth
    ? startAuditRetentionJob({
        tenantIds: () => platformStore.activeTenantIds(),
        logger,
      })
    : () => {};
  const shutdown = (signal) => {
    stopMonthlyJob();
    stopAuditJob();
    logger.info(`${signal} received, shutting down`);
    server.close(() => {
      void disconnectDb().finally(() => process.exit(0));
    });
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}
main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
