export function chargeFailed(account, reason, log) {
  log({ accountId: account.id, reason })
  return { error: "charge_failed" }
}
