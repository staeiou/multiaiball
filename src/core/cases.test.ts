import { describe, expect, it } from 'vitest'

import * as XLSX from 'xlsx'

import { cartesianRows, parseJsonRows, parseSheetBytes, parseSweepValues, sweepCaseCount } from './cases'

describe('parseSheetBytes', () => {
  it('reads CSV with the first row as columns and keeps numbers', () => {
    const csv = 'text,score\nhello,3\nworld,\n'
    const sheet = parseSheetBytes(new TextEncoder().encode(csv).buffer as ArrayBuffer, 'cases.csv')
    expect(sheet.columns).toEqual(['text', 'score'])
    expect(sheet.rows).toEqual([{ text: 'hello', score: 3 }, { text: 'world', score: '' }])
  })
  it('keeps an Excel date column as the date the sheet shows, not a serial number', () => {
    const worksheet = XLSX.utils.aoa_to_sheet([
      ['id', 'published', 'seen_at'],
      [1, new Date(2026, 2, 4), new Date(2026, 2, 4, 13, 45, 5)],
    ])
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, worksheet, 'Sheet1')
    const bytes = XLSX.write(book, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer
    const sheet = parseSheetBytes(bytes, 'dated.xlsx')
    expect(sheet.rows[0]!.published).toBe('2026-03-04T00:00:00')
    expect(sheet.rows[0]!.seen_at).toBe('2026-03-04T13:45:05')
    expect(typeof sheet.rows[0]!.published).toBe('string')
  })
  it('keeps a time-only Excel cell as a time, not an 1899 date', () => {
    const worksheet = XLSX.utils.aoa_to_sheet([['at'], [0.573]])
    worksheet.A2.z = 'hh:mm:ss'
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, worksheet, 'Sheet1')
    const bytes = XLSX.write(book, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer
    const sheet = parseSheetBytes(bytes, 'times.xlsx')
    expect(sheet.rows[0]!.at).toBe('13:45:07')
  })
  it('reads JSONL and JSON arrays, flattening nested values to JSON text', () => {
    const jsonl = parseJsonRows('{"a":1,"b":{"c":2}}\n{"a":2}', 'x.jsonl')
    expect(jsonl.columns).toEqual(['a', 'b'])
    expect(jsonl.rows[0]!.b).toBe('{"c":2}')
    expect(parseJsonRows('[{"a":1}]', 'x.json').rows).toEqual([{ a: 1 }])
  })
})

describe('sweep', () => {
  it('builds the Cartesian product, first variable slowest', () => {
    const rows = cartesianRows([{ name: 'name', values: ['Ann', 'Bob'] }, { name: 'city', values: parseSweepValues('Oslo\n\nRome\n') }])
    expect(rows).toEqual([{ name: 'Ann', city: 'Oslo' }, { name: 'Ann', city: 'Rome' }, { name: 'Bob', city: 'Oslo' }, { name: 'Bob', city: 'Rome' }])
    expect(sweepCaseCount([{ name: 'a', values: ['1', '2'] }, { name: 'b', values: ['x', 'y', 'z'] }])).toBe(6)
    expect(cartesianRows([])).toEqual([])
  })
})
