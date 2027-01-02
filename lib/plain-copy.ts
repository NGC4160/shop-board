/** Plain wording shared across the apps. */

export const TEST_SIGN_IN_NOTE = "Test sign-in (turned off on the live app)";

const ROLES: Record<string, string> = { admin: "Admin", tech: "Tech", service_manager: "Service manager", office: "Office" };

export function roleName(role: string): string {
  return ROLES[role] ?? role.replace(/_/g, " ");
}
