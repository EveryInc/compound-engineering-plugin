// The buttons under a message, such as "Approve" and "Snooze".
export function createAction(messageId, label) {
  return { messageId, label, expired: false }
}

export function expireActions(actions, messageId) {
  return actions.map((action) => (action.messageId === messageId ? { ...action, expired: true } : action))
}
