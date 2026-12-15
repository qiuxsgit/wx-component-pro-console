// Composition artwork is rendered locally and never starts a billable image job.
export function breakLines(text: string, width: number, measure: (value: string) => number) {
  const lines: string[] = []
  let line = ''
  const segmenter = new Intl.Segmenter('zh', { granularity: 'word' })
  const words: string[] = []
  for (const { segment } of segmenter.segment(text)) {
    if (words.length && /^[，。、：！？；）》」”\s]/.test(segment)) words[words.length - 1] += segment
    else words.push(segment)
  }
  const phrases = text.split(/(?<=[，。？！、；：])/u).filter(Boolean)
  const units = phrases.every(phrase => measure(phrase) <= width) ? phrases : words
  for (const word of units) {
    if (line && measure(line + word) > width) {
      lines.push(line)
      line = ''
    }
    for (const char of word) {
      if (line && measure(line + char) > width) {
        lines.push(line)
        line = ''
      }
      line += char
    }
  }
  if (line) lines.push(line)
  if (lines.length > 1 && Array.from(line).length <= 2) {
    const previous = lines[lines.length - 2]
    const parts = Array.from(segmenter.segment(previous))
    for (const { index } of parts) {
      if (index < 2 || measure(previous.slice(index) + line) > width) continue
      if (/^[，。、：！？；）》」”]/.test(previous.slice(index))) continue
      lines.splice(-2, 2, previous.slice(0, index), previous.slice(index) + line)
      break
    }
  }
  return lines
}

export function cardText(paragraphs: string[], fallback: string) {
  return [fallback, ...paragraphs.slice(1), ...paragraphs.slice(0, 1)].flatMap(text => text.split(/(?<=[。？！])/u)).map(line => line.trim())
    .find(line => line.length >= 10 && line.length <= 42) || fallback
}

async function readImage(file: File) {
  const bitmap = await createImageBitmap(file)
  if (bitmap.width * bitmap.height > 40_000_000) {
    bitmap.close()
    throw new Error('图片分辨率过高，请压缩后上传。')
  }
  return bitmap
}

export async function thumbnail(file: File) {
  const image = await readImage(file)
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 1024 / Math.max(image.width, image.height))
  canvas.width = Math.max(1, Math.round(image.width * scale))
  canvas.height = Math.max(1, Math.round(image.height * scale))
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  for (const quality of [0.85, 0.64, 0.4]) {
    const jpeg = canvas.toDataURL('image/jpeg', quality)
    if (jpeg.length <= 400000) return jpeg
  }
  throw new Error('图片预览过大，请换一张图或关闭识图。')
}

export async function articleArt(text: string, purpose: 'cover' | 'body', background?: File) {
  const cover = purpose === 'cover'
  const canvas = document.createElement('canvas')
  const w = canvas.width = cover ? 1410 : 1080
  const h = canvas.height = 600
  const ctx = canvas.getContext('2d')!
  const sky = ctx.createLinearGradient(0, 0, w, h)
  sky.addColorStop(0, cover ? '#092749' : '#fff7e5')
  sky.addColorStop(1, cover ? '#14645e' : '#f3dec0')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, w, h)
  if (background) {
    const image = await readImage(background)
    const scale = Math.max(w / image.width, h / image.height)
    ctx.drawImage(image, (w - image.width * scale) / 2, (h - image.height * scale) / 2, image.width * scale, image.height * scale)
    image.close()
    ctx.fillStyle = 'rgba(4, 19, 39, .60)'
    ctx.fillRect(0, 0, w, h)
  } else {
    ctx.fillStyle = cover ? '#ffd69b' : '#dc7045'
    ctx.beginPath()
    ctx.arc(w * .89, h * .23, cover ? 72 : 44, 0, Math.PI * 2)
    ctx.fill()
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = cover ? ['#32898a','#1c6b75','#0a435a'][i] : ['#ebc297','#dd9865','#bb6540'][i]
      ctx.beginPath()
      ctx.moveTo(0, 270 + i * 90)
      ctx.bezierCurveTo(w * .26, 490 + i * 54, w * .56, 690, w, 252 + i * 95)
      ctx.lineTo(w, h)
      ctx.lineTo(0, h)
      ctx.fill()
    }
  }
  const width = cover ? 556 : 704
  let size = cover ? 86 : 65
  let lines: string[]
  do {
    ctx.font = '700 ' + size + 'px "PingFang SC", "Microsoft YaHei", sans-serif'
    lines = breakLines(text, width, line => ctx.measureText(line).width)
    if (lines.length * size * 1.3 <= (cover ? 448 : 356)) break
    size -= 2
  } while (size >= 28)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = cover ? '#fff' : '#4c291b'
  const y = cover ? h / 2 : h * .45
  lines.forEach((line, i) => ctx.fillText(line, w / 2, y + (i - (lines.length - 1) / 2) * size * 1.3))
  return new Promise<File>((resolve, reject) => canvas.toBlob(blob => {
    if (blob) resolve(new File([blob], purpose + '.png', { type: blob.type }))
    else reject(new Error('无法制作图片，请手动上传。'))
  }, 'image/png'))
}
