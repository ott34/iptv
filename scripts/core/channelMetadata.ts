type ChannelRecord = {
  id: string
  country: string
  broadcast_area?: string[]
  languages?: string[]
  [key: string]: unknown
}

type FeedRecord = {
  channel: string
  is_main?: boolean
  broadcast_area?: string[]
  languages?: string[]
}

// Current API responses store broadcast areas and languages on channel feeds.
export function enrichChannels(channels: ChannelRecord[], feeds: FeedRecord[]): ChannelRecord[] {
  const mainFeeds = new Map<string, FeedRecord>()
  for (const feed of feeds) {
    if (!mainFeeds.has(feed.channel) || feed.is_main) mainFeeds.set(feed.channel, feed)
  }
  return channels.map(channel => {
    const feed = mainFeeds.get(channel.id)
    return {
      ...channel,
      broadcast_area: channel.broadcast_area || feed?.broadcast_area || [`c/${channel.country}`],
      languages: channel.languages || feed?.languages || []
    }
  })
}
