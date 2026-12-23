// What the vulnerabilities page means by "being exploited" and "has a fix".
// Shared by the page's tiles and the table so their numbers agree. Pure.

type CveSignals = {
  exploit_status?: number;
  cisa_info?: { is_cisa_kev?: boolean };
};
type Remediation = { title?: string; action?: string };

/**
 * Known to be used in attacks: on CISA's KEV list, or Falcon's exploit status
 * is 90 ("actively used"). The ExPRT rating doesn't count here: it predicts
 * exploitation, and it has its own filter.
 */
export function isBeingExploited(v: { cve?: CveSignals }): boolean {
  return v.cve?.cisa_info?.is_cisa_kev === true || (v.cve?.exploit_status ?? 0) >= 90;
}

/** The same meaning as a Falcon filter. Keep the two together. */
export const EXPLOITED_FILTER = "(cve.is_cisa_kev:true,cve.exploit_status:'90')";

/** Falcon also returns a remediation that says there is no fix. */
export function isRealFix(r: Remediation | undefined): boolean {
  return !!r && !/^\s*no (fix|vendor|remediation)\b/i.test(r.title ?? r.action ?? "");
}
