/**
 * Canonical segment-type order for filter dropdowns (urticaria / CSU dashboard).
 * "By Region" is only meaningful when "Global" geography is selected.
 */
export const SEGMENT_TYPE_DISPLAY_ORDER = [
  'By Drug Class',
  'By Type',
  'By Form',
  'By Route of Administration',
  'By Age',
  'By Distribution Channel',
] as const

export function getOrderedSegmentTypesForFilters(
  segmentKeys: string[],
  selectedGeographies: string[]
): string[] {
  const includeByRegion = selectedGeographies.includes('Global')
  let keys = segmentKeys.filter(k => k !== 'By Region' || includeByRegion)

  const withRegionSlot: string[] = []
  for (const t of SEGMENT_TYPE_DISPLAY_ORDER) {
    withRegionSlot.push(t)
    if (t === 'By Distribution Channel' && includeByRegion) {
      withRegionSlot.push('By Region')
    }
  }
  if (includeByRegion && !withRegionSlot.includes('By Region')) {
    withRegionSlot.push('By Region')
  }

  const ordered: string[] = []
  const set = new Set(keys)
  for (const t of withRegionSlot) {
    if (set.has(t) && !ordered.includes(t)) ordered.push(t)
  }
  for (const t of keys) {
    if (!ordered.includes(t)) ordered.push(t)
  }
  return ordered
}
