// database/lib/print.js
// Small, dependency-free console formatting helpers used by every database
// demonstration script so the evidence is printed in a consistent, readable
// format (sections, steps, tables, key/value summaries).

const MAX_CELL_LENGTH = 80

function formatCell(value) {
  if (value === null || value === undefined) {
    return '-'
  }

  if (value instanceof Date) {
    return value.toISOString().slice(0, 10)
  }

  if (typeof value === 'object') {
    return JSON.stringify(value)
  }

  return String(value)
}

function truncate(text, width) {
  if (text.length <= width) {
    return text
  }
  return `${text.slice(0, width - 3)}...`
}

function printSection(title) {
  const line = '='.repeat(72)
  console.log(`\n${line}\n${title}\n${line}`)
}

function printStep(step, message) {
  console.log(`\n[${step}] ${message}`)
}

function printTable(rows, columns) {
  if (!rows || rows.length === 0) {
    console.log('(no rows)')
    return
  }

  const names = columns || Object.keys(rows[0])
  const cells = rows.map((row) =>
    names.map((name) => truncate(formatCell(row[name]), MAX_CELL_LENGTH))
  )
  const widths = names.map((name, index) =>
    Math.max(name.length, ...cells.map((row) => row[index].length))
  )

  const renderRow = (values) =>
    values.map((value, index) => value.padEnd(widths[index])).join('  ')

  console.log(renderRow(names.map((name) => name.toUpperCase())))
  console.log(renderRow(widths.map((width) => '-'.repeat(width))))
  for (const row of cells) {
    console.log(renderRow(row))
  }
}

function printKeyValues(pairs) {
  const entries = Object.entries(pairs)
  const labelWidth = Math.max(...entries.map(([label]) => label.length))

  for (const [label, value] of entries) {
    console.log(`${label.padEnd(labelWidth)} : ${formatCell(value)}`)
  }
}

module.exports = {
  printSection,
  printStep,
  printTable,
  printKeyValues,
}
