import { expect, it } from 'vitest'
import { fitCrop, moveCrop, resizeCrop } from './cropGeometry'

it('fits a wide crop in the original image and centers it', () => {
  expect(fitCrop({ width: 4000, height: 3000 }, 2)).toEqual({ x: 0, y: 500, width: 4000, height: 2000 })
  expect(fitCrop({ width: 6000, height: 2000 }, 1)).toEqual({ x: 2000, y: 0, width: 2000, height: 2000 })
})

it('clamps movement and resizes around the opposite corner', () => {
  const bounds = { width: 4000, height: 3000 }
  expect(moveCrop({ x: 1000, y: 750, width: 1000, height: 500 }, bounds, 10000, -5000))
    .toEqual({ x: 3000, y: 0, width: 1000, height: 500 })
  expect(resizeCrop({ x: 1000, y: 500, width: 1000, height: 500 }, bounds, 'nw', 400, 200))
    .toEqual({ x: 1400, y: 700, width: 600, height: 300 })
})
