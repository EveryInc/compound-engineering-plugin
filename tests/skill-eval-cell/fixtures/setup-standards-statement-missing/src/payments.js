const MAX_CHARGE_ATTEMPTS = 3

export async function charge(provider, order) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await provider.charge(order.customerId, order.totalCents, { idempotencyKey: `order-${order.id}` })
    } catch (error) {
      if (attempt === MAX_CHARGE_ATTEMPTS) throw error
    }
  }
}
