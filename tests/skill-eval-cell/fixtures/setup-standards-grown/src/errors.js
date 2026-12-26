export function orderFailed(order, reason, log) {
  log({ orderId: order.id, reason })
  return { error: "order_failed" }
}
