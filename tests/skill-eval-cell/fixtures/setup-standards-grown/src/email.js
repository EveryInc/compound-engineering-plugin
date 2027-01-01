const MAX_SEND_ATTEMPTS = 4

export async function sendReceipt(mailer, order) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await mailer.send({ to: order.email, template: "receipt", orderId: order.id })
    } catch (error) {
      if (attempt === MAX_SEND_ATTEMPTS) return null
    }
  }
}
