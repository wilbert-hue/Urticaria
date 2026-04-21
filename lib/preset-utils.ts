/**
 * Utility functions for Filter Presets
 * Handles dynamic calculation of top regions and segments
 */

import type { ComparisonData, DataRecord, FilterState } from './types'
import { getOrderedSegmentTypesForFilters } from './segment-type-order'
import { DEFAULT_REGION_TO_COUNTRIES } from './data-processor'

/** Use one segment taxonomy for ranking so presets do not sum across segment types (double-count). */
const PRESET_RANKING_SEGMENT_TYPE = 'By Drug Class'

/**
 * Regions vs countries from loaded dimensions (fallback: DEFAULT_REGION_TO_COUNTRIES).
 * Presets must not mix a region with its countries — charts map children to parents and collapse series.
 */
function getRegionCountrySets(data: ComparisonData): {
  regions: Set<string>
  countries: Set<string>
} {
  const regions = new Set<string>(data.dimensions.geographies.regions || [])
  const countries = new Set<string>()
  const cmap = data.dimensions.geographies.countries || {}
  for (const arr of Object.values(cmap)) {
    for (const c of arr) countries.add(c)
  }
  if (regions.size === 0 || countries.size === 0) {
    for (const [r, cs] of Object.entries(DEFAULT_REGION_TO_COUNTRIES)) {
      regions.add(r)
      for (const c of cs) countries.add(c)
    }
  }
  return { regions, countries }
}

/**
 * Records suitable for geography ranking: leaf rows only under the primary segment type
 * (excludes aggregated parents that duplicate their children).
 */
function recordsForGeographyRanking(records: DataRecord[]): DataRecord[] {
  const primary = records.filter(
    r =>
      r.segment_type === PRESET_RANKING_SEGMENT_TYPE &&
      r.is_aggregated === false &&
      r.geography !== 'Global'
  )
  if (primary.length > 0) return primary
  return records.filter(r => r.geography !== 'Global' && r.is_aggregated === false)
}

/**
 * Calculate top regions based on market value for a specific year
 * @param data - The comparison data
 * @param year - The year to evaluate (default 2024)
 * @param topN - Number of top regions to return (default 3)
 * @returns Array of top region names
 */
export function getTopRegionsByMarketValue(
  data: ComparisonData | null,
  year: number = 2023,
  topN: number = 3
): string[] {
  if (!data) return []

  const { regions } = getRegionCountrySets(data)
  const records = recordsForGeographyRanking(data.data.value.geography_segment_matrix)

  const geographyTotals = new Map<string, number>()

  records.forEach((record: DataRecord) => {
    const geography = record.geography
    const value = record.time_series[year] || 0

    const currentTotal = geographyTotals.get(geography) || 0
    geographyTotals.set(geography, currentTotal + value)
  })

  // Top Markets = regions only (not countries), by market size in the chosen year
  const sortedGeographies = Array.from(geographyTotals.entries())
    .filter(([g]) => regions.has(g))
    .sort((a, b) => b[1] - a[1])
    .slice(0, topN)
    .map(([geography]) => geography)

  return sortedGeographies
}

/**
 * Get all first-level segments for a given segment type
 * @param data - The comparison data
 * @param segmentType - The segment type to get segments for
 * @returns Array of first-level segment names
 */
export function getFirstLevelSegments(
  data: ComparisonData | null,
  segmentType: string
): string[] {
  if (!data) return []

  const segmentDimension = data.dimensions.segments[segmentType]
  if (!segmentDimension) return []

  const hierarchy = segmentDimension.hierarchy || {}
  const allSegments = segmentDimension.items || []

  // Find root segments (those that are parents but not children of any other segment)
  const allChildren = new Set(Object.values(hierarchy).flat())
  const firstLevelSegments: string[] = []

  // Add all segments that have children but are not children themselves
  Object.keys(hierarchy).forEach(parent => {
    if (!allChildren.has(parent) && hierarchy[parent].length > 0) {
      firstLevelSegments.push(parent)
    }
  })

  // Also add standalone segments that are neither parents nor children
  allSegments.forEach(segment => {
    if (!allChildren.has(segment) && !hierarchy[segment]) {
      firstLevelSegments.push(segment)
    }
  })

  return firstLevelSegments.sort()
}

/**
 * Get the first available segment type from the data
 * @param data - The comparison data
 * @returns The first segment type name or null
 */
export function getFirstSegmentType(data: ComparisonData | null): string | null {
  if (!data || !data.dimensions.segments) return null

  const keys = Object.keys(data.dimensions.segments)
  const ordered = getOrderedSegmentTypesForFilters(keys, [])
  if (ordered.length > 0) return ordered[0]
  return keys[0] ?? null
}

/**
 * Calculate top regions based on CAGR (Compound Annual Growth Rate)
 * @param data - The comparison data
 * @param topN - Number of top regions to return (default 2)
 * @returns Array of top region names sorted by CAGR
 */
export function getTopRegionsByCAGR(
  data: ComparisonData | null,
  topN: number = 2
): string[] {
  if (!data) return []

  const { regions } = getRegionCountrySets(data)
  const records = recordsForGeographyRanking(data.data.value.geography_segment_matrix)

  const geographyCAGRs = new Map<string, number[]>()

  records.forEach((record: DataRecord) => {
    const geography = record.geography

    if (record.cagr !== undefined && record.cagr !== null) {
      const cagrs = geographyCAGRs.get(geography) || []
      cagrs.push(record.cagr)
      geographyCAGRs.set(geography, cagrs)
    }
  })

  const avgCAGRs = Array.from(geographyCAGRs.entries()).map(([geography, cagrs]) => ({
    geography,
    avgCAGR: cagrs.reduce((a, b) => a + b, 0) / cagrs.length
  }))

  // Growth Leaders = regions only (highest average CAGR across By Drug Class leaves)
  const sortedGeographies = avgCAGRs
    .filter(item => regions.has(item.geography))
    .sort((a, b) => b.avgCAGR - a.avgCAGR)
    .slice(0, topN)
    .map(item => item.geography)

  return sortedGeographies
}

/**
 * Calculate top countries based on CAGR (Compound Annual Growth Rate)
 * @param data - The comparison data
 * @param topN - Number of top countries to return (default 5)
 * @returns Array of top country names sorted by CAGR
 */
export function getTopCountriesByCAGR(
  data: ComparisonData | null,
  topN: number = 5
): string[] {
  if (!data) return []

  const { countries } = getRegionCountrySets(data)
  const records = recordsForGeographyRanking(data.data.value.geography_segment_matrix)

  const geographyCAGRs = new Map<string, number[]>()

  records.forEach((record: DataRecord) => {
    const geography = record.geography

    if (record.cagr !== undefined && record.cagr !== null) {
      const cagrs = geographyCAGRs.get(geography) || []
      cagrs.push(record.cagr)
      geographyCAGRs.set(geography, cagrs)
    }
  })

  const avgCAGRs = Array.from(geographyCAGRs.entries()).map(([geography, cagrs]) => ({
    geography,
    avgCAGR: cagrs.reduce((a, b) => a + b, 0) / cagrs.length
  }))

  // Emerging Markets = countries only (never regions — avoids collapsing with parent in charts)
  const sortedGeographies = avgCAGRs
    .filter(item => countries.has(item.geography))
    .sort((a, b) => b.avgCAGR - a.avgCAGR)
    .slice(0, topN)
    .map(item => item.geography)

  return sortedGeographies
}

/**
 * Create dynamic filter configuration for Top Market preset
 * @param data - The comparison data
 * @returns Partial FilterState with dynamic values
 */
export function createTopMarketFilters(data: ComparisonData | null): Partial<FilterState> {
  const topRegions = getTopRegionsByMarketValue(data, 2023, 3)
  const firstSegmentType = getFirstSegmentType(data)
  const firstLevelSegments = firstSegmentType
    ? getFirstLevelSegments(data, firstSegmentType)
    : []

  return {
    viewMode: 'geography-mode', // Geography on X-axis, segments as series
    geographies: topRegions,
    segments: firstLevelSegments,
    segmentType: firstSegmentType || 'By Drug Class',
    yearRange: [2023, 2027],
    dataType: 'value'
  }
}

/**
 * Create dynamic filter configuration for Growth Leaders preset
 * Identifies top 2 regions with highest CAGR and uses first segment type with all first-level segments
 */
export function createGrowthLeadersFilters(data: ComparisonData | null): Partial<FilterState> {
  if (!data) return {
    viewMode: 'geography-mode',
    yearRange: [2025, 2031],
    dataType: 'value'
  }

  // Get top 2 regions with highest CAGR
  const topRegions = getTopRegionsByCAGR(data, 2)
  const firstSegmentType = getFirstSegmentType(data)
  const firstLevelSegments = firstSegmentType
    ? getFirstLevelSegments(data, firstSegmentType)
    : []

  return {
    viewMode: 'geography-mode', // Geography on X-axis, segments as series
    geographies: topRegions,
    segments: firstLevelSegments,
    segmentType: firstSegmentType || 'By Drug Class',
    yearRange: [2025, 2031],
    dataType: 'value'
  }
}

/**
 * Create dynamic filter configuration for Emerging Markets preset
 * Identifies top 5 countries with highest CAGR and uses first segment type with all first-level segments
 */
export function createEmergingMarketsFilters(data: ComparisonData | null): Partial<FilterState> {
  if (!data) return {
    viewMode: 'geography-mode',
    yearRange: [2025, 2031],
    dataType: 'value'
  }

  // Get top 5 countries with highest CAGR
  const topCountries = getTopCountriesByCAGR(data, 5)
  const firstSegmentType = getFirstSegmentType(data)
  const firstLevelSegments = firstSegmentType
    ? getFirstLevelSegments(data, firstSegmentType)
    : []

  return {
    viewMode: 'geography-mode', // Geography on X-axis, segments as series
    geographies: topCountries,
    segments: firstLevelSegments,
    segmentType: firstSegmentType || 'By Drug Class',
    yearRange: [2025, 2031],
    dataType: 'value'
  }
}
