import { enrichChannels } from '../../scripts/core/channelMetadata'

it('uses main-feed metadata and supplies a country fallback for current API channels', () => {
  expect(enrichChannels([{ id: 'TV.us', country: 'US' }, { id: 'Other.ca', country: 'CA' }], [
    { channel: 'TV.us', languages: ['spa'], broadcast_area: ['c/MX'] },
    { channel: 'TV.us', is_main: true, languages: ['eng'], broadcast_area: ['c/US'] }
  ])).toEqual([
    { id: 'TV.us', country: 'US', languages: ['eng'], broadcast_area: ['c/US'] },
    { id: 'Other.ca', country: 'CA', languages: [], broadcast_area: ['c/CA'] }
  ])
})

it('preserves metadata provided in the legacy channel response', () => {
  const channel = { id: 'TV.us', country: 'US', languages: ['fra'], broadcast_area: ['r/INT'] }
  expect(enrichChannels([channel], [
    { channel: 'TV.us', is_main: true, languages: ['eng'], broadcast_area: ['c/US'] }
  ])).toEqual([channel])
})
