import { passwordProblem } from "@erp/shared";
/** Application error with a stable machine code and a human-readable message (rule 3). */
export class AppError extends Error {
  code;
  status;
  fields;
  constructor(code, status, message, fields) {
    super(message);
    this.code = code;
    this.status = status;
    this.fields = fields;
    this.name = "AppError";
  }
}
export const notFound = (what = "Resource") =>
  new AppError("NOT_FOUND", 404, `${what} not found.`);

/** Throws a normal "invalid field" error when the password is too short for the person's role. */
export function requireStrongPassword(role, password) {
  const problem = passwordProblem(role, password);
  if (problem)
    throw new AppError("VALIDATION_ERROR", 400, "Some fields are invalid.", {
      password: problem,
    });
}
