/** Hushållets inloggning får aldrig ge personliga styrelsebehörigheter. */
export const APARTMENT_ACCOUNT_DOMAIN = "konto.invalid";
export const ACCESS_CODE_VALID_DAYS = 14;

export function isApartmentAccountEmail(email: string): boolean {
  return email.trim().toLowerCase().endsWith(`@${APARTMENT_ACCOUNT_DOMAIN}`);
}

export function effectiveRole<T extends "admin" | "member">(
  email: string,
  role: T,
): "admin" | "member" {
  return isApartmentAccountEmail(email) ? "member" : role;
}
