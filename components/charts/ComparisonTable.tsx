'use client'

import { useMemo, useState } from 'react'
import { useDashboardStore } from '@/lib/store'
import { filterData } from '@/lib/data-processor'
import { ArrowUp, ArrowDown, Download } from 'lucide-react'

interface ComparisonTableProps {
  title?: string
  height?: number
}

/** CAGR horizon end (fixed forecast terminal in this dashboard). */
const TABLE_CAGR_END_YEAR = 2033
/** Default CAGR base year when segment has a positive value. */
const TABLE_CAGR_START_PRIMARY = 2026
/** Late-entry segments (e.g. Phase 3): no 2026 base — use 2028–2033. */
const TABLE_CAGR_START_LATE = 2028

function seriesValue(timeSeries: Record<number, number>, year: number): number {
  let v = (timeSeries as Record<number, number | undefined>)[year]
  if (v === undefined || v === null) {
    v = (timeSeries as Record<string, number | undefined>)[String(year)]
  }
  const n = typeof v === 'number' ? v : parseFloat(String(v))
  return Number.isFinite(n) ? n : 0
}

function computeCagrPercent(startVal: number, endVal: number, startYear: number, endYear: number): number {
  if (startVal <= 0 || endVal <= 0 || endYear <= startYear) return 0
  const periods = endYear - startYear
  return (Math.pow(endVal / startVal, 1 / periods) - 1) * 100
}

function getComparisonTableMetrics(timeSeries: Record<number, number>) {
  const endYear = TABLE_CAGR_END_YEAR
  const endVal = seriesValue(timeSeries, endYear)

  let startYear = TABLE_CAGR_START_PRIMARY
  let startVal = seriesValue(timeSeries, startYear)
  if (startVal <= 0) {
    startYear = TABLE_CAGR_START_LATE
    startVal = seriesValue(timeSeries, startYear)
  }

  const cagr = computeCagrPercent(startVal, endVal, startYear, endYear)
  const growth = startVal > 0 ? ((endVal - startVal) / startVal) * 100 : 0

  const sparkline: number[] = []
  for (let y = startYear; y <= endYear; y++) {
    sparkline.push(seriesValue(timeSeries, y))
  }

  return {
    /** Value column: CAGR base year only (2026 or 2028), not terminal year. */
    displayValue: startVal,
    valueYear: startYear,
    terminalValue: endVal,
    cagrWindowStart: startYear,
    cagrWindowEnd: endYear,
    cagr,
    growth,
    sparkline,
  }
}

export function ComparisonTable({ title, height = 600 }: ComparisonTableProps) {
  const { data, filters } = useDashboardStore()
  const [sortField, setSortField] = useState<string>('geography')
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc')

  const tableData = useMemo(() => {
    if (!data) return []

    // Get the appropriate dataset
    const dataset = filters.dataType === 'value'
      ? data.data.value.geography_segment_matrix
      : data.data.volume.geography_segment_matrix

    // Filter data
    const filtered = filterData(dataset, filters)

    const rows = filtered.map(record => {
      const m = getComparisonTableMetrics(record.time_series)
      return {
        geography: record.geography,
        segment: record.segment,
        segmentType: record.segment_type,
        currentValue: m.displayValue,
        valueYear: m.valueYear,
        terminalValue: m.terminalValue,
        cagrWindowStart: m.cagrWindowStart,
        cagrWindowEnd: m.cagrWindowEnd,
        growth: m.growth,
        cagr: m.cagr,
        marketShare: 0,
        sparkline: m.sparkline,
      }
    })

    const totalTerminal = rows.reduce((s, r) => s + r.terminalValue, 0)
    return rows.map(r => ({
      ...r,
      marketShare: totalTerminal > 0 ? (r.terminalValue / totalTerminal) * 100 : 0,
    }))
  }, [data, filters])

  const sortedData = useMemo(() => {
    const sorted = [...tableData].sort((a, b) => {
      const aValue = a[sortField as keyof typeof a]
      const bValue = b[sortField as keyof typeof b]
      
      if (typeof aValue === 'string' && typeof bValue === 'string') {
        return sortDirection === 'asc' 
          ? aValue.localeCompare(bValue)
          : bValue.localeCompare(aValue)
      }
      
      if (typeof aValue === 'number' && typeof bValue === 'number') {
        return sortDirection === 'asc' ? aValue - bValue : bValue - aValue
      }
      
      return 0
    })
    return sorted
  }, [tableData, sortField, sortDirection])

  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc')
    } else {
      setSortField(field)
      setSortDirection('asc')
    }
  }

  const exportToCSV = () => {
    const headers = [
      'Geography',
      'Segment',
      'Type',
      'Value base year',
      `Value (${TABLE_CAGR_START_PRIMARY} or ${TABLE_CAGR_START_LATE})`,
      'Growth %',
      'CAGR %',
      `Share % (${TABLE_CAGR_END_YEAR})`,
    ]
    const rows = sortedData.map(row => [
      row.geography,
      row.segment,
      row.segmentType,
      String(row.valueYear),
      row.currentValue.toFixed(2),
      row.growth.toFixed(2),
      typeof row.cagr === 'number' ? row.cagr.toFixed(2) : '0.00',
      row.marketShare.toFixed(2),
    ])
    
    const csv = [headers, ...rows].map(row => row.join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = window.URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `comparison-data-${new Date().toISOString().split('T')[0]}.csv`
    a.click()
  }

  const renderSparkline = (values: number[]) => {
    if (values.length === 0) return null
    const max = Math.max(...values)
    const min = Math.min(...values)
    const range = max - min || 1
    
    return (
      <div className="flex items-end h-8 gap-0.5">
        {values.map((value, i) => (
          <div
            key={i}
            className="flex-1 bg-blue-400 min-w-[3px] rounded-t"
            style={{
              height: `${((value - min) / range) * 100}%`,
              minHeight: '2px'
            }}
          />
        ))}
      </div>
    )
  }

  if (!data || tableData.length === 0) {
    return (
      <div className="flex items-center justify-center h-96 bg-gray-50 rounded-lg">
        <div className="text-center">
          <p className="text-black">No data to display</p>
          <p className="text-sm text-black mt-1">
            Select filters to view the comparison table
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="w-full min-w-0 overflow-hidden">
      <div className="mb-4 flex justify-between items-center">
        <div>
          <h3 className="text-lg font-semibold text-black">
            {title || 'Data Comparison Table'}
          </h3>
        </div>
        <button
          onClick={exportToCSV}
          className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors"
        >
          <Download className="h-4 w-4" />
          Export CSV
        </button>
      </div>

      <div className="overflow-auto border rounded-lg" style={{ maxHeight: height }}>
        <table className="min-w-full divide-y divide-gray-200">
          <thead className="bg-gray-50 sticky top-0">
            <tr>
              <th 
                className="px-4 py-3 text-left text-xs font-medium text-black uppercase tracking-wider cursor-pointer hover:bg-gray-100"
                onClick={() => handleSort('geography')}
              >
                <div className="flex items-center gap-1">
                  Geography
                  {sortField === 'geography' && (
                    sortDirection === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                  )}
                </div>
              </th>
              <th 
                className="px-4 py-3 text-left text-xs font-medium text-black uppercase tracking-wider cursor-pointer hover:bg-gray-100"
                onClick={() => handleSort('segment')}
              >
                <div className="flex items-center gap-1">
                  Segment
                  {sortField === 'segment' && (
                    sortDirection === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                  )}
                </div>
              </th>
              <th className="px-4 py-3 text-left text-xs font-medium text-black uppercase tracking-wider">
                Type
              </th>
              <th className="px-4 py-3 text-left text-xs font-medium text-black uppercase tracking-wider">
                Value year
              </th>
              <th 
                className="px-4 py-3 text-right text-xs font-medium text-black uppercase tracking-wider cursor-pointer hover:bg-gray-100"
                onClick={() => handleSort('currentValue')}
              >
                <div className="flex items-center justify-end gap-1">
                  Value
                  {sortField === 'currentValue' && (
                    sortDirection === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                  )}
                </div>
              </th>
              <th className="px-4 py-3 text-center text-xs font-medium text-black uppercase tracking-wider">
                Trend
              </th>
              <th 
                className="px-4 py-3 text-right text-xs font-medium text-black uppercase tracking-wider cursor-pointer hover:bg-gray-100"
                onClick={() => handleSort('growth')}
              >
                <div className="flex items-center justify-end gap-1">
                  Growth %
                  {sortField === 'growth' && (
                    sortDirection === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                  )}
                </div>
              </th>
              <th 
                className="px-4 py-3 text-right text-xs font-medium text-black uppercase tracking-wider cursor-pointer hover:bg-gray-100"
                onClick={() => handleSort('cagr')}
              >
                <div className="flex items-center justify-end gap-1">
                  CAGR %
                  {sortField === 'cagr' && (
                    sortDirection === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                  )}
                </div>
              </th>
              <th 
                className="px-4 py-3 text-right text-xs font-medium text-black uppercase tracking-wider cursor-pointer hover:bg-gray-100"
                onClick={() => handleSort('marketShare')}
              >
                <div className="flex items-center justify-end gap-1">
                  Share % ({TABLE_CAGR_END_YEAR})
                  {sortField === 'marketShare' && (
                    sortDirection === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                  )}
                </div>
              </th>
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-gray-200">
            {sortedData.map((row, index) => (
              <tr key={index} className="hover:bg-gray-50">
                <td className="px-4 py-3 text-sm font-medium text-black">
                  {row.geography}
                </td>
                <td className="px-4 py-3 text-sm text-black">
                  {row.segment}
                </td>
                <td className="px-4 py-3 text-sm text-black">
                  {row.segmentType}
                </td>
                <td className="px-4 py-3 text-sm text-black tabular-nums">
                  {row.valueYear}
                </td>
                <td className="px-4 py-3 text-sm text-right font-medium text-black">
                  {row.currentValue.toFixed(2)}
                </td>
                <td className="px-4 py-3 w-24">
                  {renderSparkline(row.sparkline)}
                </td>
                <td className={`px-4 py-3 text-sm text-right font-medium ${
                  row.growth > 0 ? 'text-green-600' : row.growth < 0 ? 'text-red-600' : 'text-black'
                }`}>
                  {row.growth > 0 && '+'}{row.growth.toFixed(1)}%
                </td>
                <td className="px-4 py-3 text-sm text-right text-black">
                  {typeof row.cagr === 'number' ? row.cagr.toFixed(1) : '0.0'}%
                </td>
                <td className="px-4 py-3 text-sm text-right text-black">
                  {typeof row.marketShare === 'number' ? row.marketShare.toFixed(1) : '0.0'}%
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-4 text-center text-sm text-black">
        Showing {sortedData.length} records | {filters.yearRange[0]} - {filters.yearRange[1]}
      </div>
    </div>
  )
}
