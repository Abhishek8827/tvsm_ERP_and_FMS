/**
 * Which class a Teacher may see. It comes from the server, never from the browser:
 * login -> staff record (User.employeeId) -> class teacher of one section.
 * Returns { classKey, section } (section is "" for a class with no sections), or null when the
 * Teacher has no staff link, the staff member has left, or is not class teacher of anything.
 * A null scope means the Teacher sees nothing (empty lists, 404 on one student).
 */
export async function resolveTeacherScope(deps, user) {
  if (user.role !== "teacher" || !user.employeeId) return null;
  const emp = await deps.employeeStore.findById(user.tenantId, user.employeeId);
  if (!emp || emp.status !== "active") return null;
  const ct = await deps.classTeacherStore.forEmployee(
    user.tenantId,
    user.employeeId,
  );
  return ct ? { classKey: ct.classKey, section: ct.section ?? "" } : null;
}
