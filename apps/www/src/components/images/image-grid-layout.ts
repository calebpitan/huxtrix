export const IMAGE_GRID_GAP = 4
export const IMAGE_GRID_MIN_CELL = 72

export interface ImageGridLayout {
  columns: number
  rows: number
  cell: number
  scroll: boolean
}

function squareSize(width: number, height: number, columns: number, rows: number, gap: number) {
  const cellWidth = (width - gap * (columns - 1)) / columns
  const cellHeight = (height - gap * (rows - 1)) / rows
  return Math.floor(Math.min(cellWidth, cellHeight))
}

export function imageGridLayout(
  width: number,
  height: number,
  count: number,
  gap = IMAGE_GRID_GAP,
  minCell = IMAGE_GRID_MIN_CELL,
): ImageGridLayout {
  if (count <= 0 || width <= 0 || height <= 0) {
    return { columns: 1, rows: Math.max(count, 1), cell: 0, scroll: false }
  }

  const floor = Math.min(minCell, Math.floor(width))
  let best: ImageGridLayout | null = null

  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns)
    const cell = squareSize(width, height, columns, rows, gap)
    if (cell < floor) continue

    const empty = columns * rows - count
    const candidate: ImageGridLayout = { columns, rows, cell, scroll: false }
    if (!best || cell > best.cell) {
      best = candidate
      continue
    }
    if (cell === best.cell && empty < best.columns * best.rows - count) {
      best = candidate
    }
  }

  if (best) return best

  const columns = Math.max(1, Math.floor((width + gap) / (floor + gap)))
  return {
    columns,
    rows: Math.ceil(count / columns),
    cell: floor,
    scroll: true,
  }
}
