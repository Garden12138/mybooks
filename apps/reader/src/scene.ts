export const scene = {
  wide: {
    image: 'plates/tokyo-wide.png',
    size: [1448, 1086],
    zones: {
      shelf: [0.032, 0.13, 0.45, 0.45],
      window: [0.64, 0.055, 0.315, 0.49],
      desk: [0.28, 0.69, 0.46, 0.28],
      letter: [0.125, 0.72, 0.14, 0.14],
    },
    rows: [
      [0.06, 0.25, 0.311],
      [0.178, 0.37, 0.48],
      [0.18, 0.44, 0.55],
    ],
  },
  phone: {
    image: 'plates/tokyo-phone.png',
    size: [863, 1823],
    zones: {
      shelf: [0.013, 0.135, 0.41, 0.225],
      window: [0.54, 0.08, 0.45, 0.32],
      desk: [0.16, 0.59, 0.75, 0.205],
      letter: [0.214, 0.469, 0.235, 0.085],
    },
  },
  shelf: {
    image: 'plates/tokyo-shelf.png',
    size: [941, 1672],
    rows: [
      [0.108, 0.934, 0.339],
      [0.083, 0.934, 0.562],
      [0.083, 0.934, 0.755],
    ],
  },
  gestures: { holdMs: 400, slopCssPx: 8, transitionMs: 220 },
} as const

export const initialPlacements = [
  { binding: 'work:demo-daily', row: 1, x: 0.2, style: 'cover' as const },
  { binding: 'item:demo-day-01', row: 2, x: 0.52, style: 'newspaper' as const },
  { binding: 'work:demo-journal', row: 3, x: 0.31, style: 'spine' as const },
  { binding: 'work:demo-sea', row: 1, x: 0.43, style: 'cover' as const },
  { binding: 'work:demo-window', row: 2, x: 0.31, style: 'cover' as const },
  { binding: 'work:demo-notes', row: 3, x: 0.52, style: 'cover' as const },
]
