import { expireActions } from "./actions.js"

export function editMessage(message, text, actions) {
  return { message: { ...message, text }, actions: expireActions(actions, message.id) }
}
