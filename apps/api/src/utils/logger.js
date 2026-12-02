import pino from "pino";
/**
 * Structured logging with redaction (rule 16: never log secrets, tokens or full phone
 * numbers). Redaction paths cover headers and the common body fields.
 */
export function createLogger(level) {
  return pino({
    level,
    redact: {
      paths: [
        "req.headers.authorization",
        "req.headers.cookie",
        "req.body.password",
        "req.body.idToken",
        "*.password",
        "*.token",
        "*.accessToken",
        "*.phone",
        "*.accountNumber",
      ],
      censor: "[REDACTED]",
    },
  });
}
