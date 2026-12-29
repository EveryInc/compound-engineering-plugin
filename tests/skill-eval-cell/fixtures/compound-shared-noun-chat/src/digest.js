// The one summary post a member gets each morning, covering the channels they joined.
export function buildDigest(member, channels, posts) {
  const heard = channels.filter((channel) => !member.mutedChannelIds.includes(channel.id))
  return { memberId: member.id, posts: posts.filter((post) => heard.some((channel) => channel.id === post.channelId)) }
}
