// 排单账单图片：用 Canvas 2D 手写排版，不用截图库。
// 刻意不引第三方依赖（frontend/Dockerfile 跑 npm ci，加依赖就要服务器联网拉包），
// 也刻意不依赖 Vue——入参是已经格式化好的纯数据，_key / _transient / imageUrls 传不进来。
// 不画图片 ⇒ 全程同步、canvas 不会被污染，toBlob 不会抛 SecurityError。

export interface BillItem {
  index: number
  linkUrl: string
  note: string
  price: number
  done: boolean
}

export interface BillCategory {
  name: string
  items: BillItem[]
}

export interface BillData {
  orderId: number
  nickname: string
  email: string
  /** 已格式化，直接画 */
  createdAtText: string
  generatedAtText: string
  /** 已从 statusMap 映射成中文 */
  statusText: string
  categories: BillCategory[]
  total: number
  itemCount: number
}

// --- 尺寸与配色 ---

const BILL_WIDTH = 750 // 逻辑宽（≈375 手机宽的 2 倍）
const PAD = 40
const LINE_H = 30
const BADGE = 34
const HEADER_H = 180
const META_H = 110
const CAT_HEAD_H = 64
const TOTAL_H = 150
const FOOTER_H = 80
const BOTTOM_PAD = 40
const MIN_HEIGHT = 400 // 兜住 0 项订单：canvas.height = 0 会让画布不可渲染

// style.css 里 :root 令牌的手抄副本（读 CSS 变量要依赖样式表已解析，且缺失时静默返回空串）
const C = {
  primary: '#2563EB',
  primaryDark: '#1D4ED8',
  accent: '#059669',
  text: '#1E293B',
  textSecondary: '#64748B',
  textMuted: '#94A3B8',
  bg: '#F8FAFC',
  surface: '#FFFFFF',
  border: '#E4ECFC',
  borderLight: '#F1F5FD',
  indexBg: 'rgba(100,116,139,0.10)', // 序号圆徽底色：跟着序号一起褪成中性色，别和链接抢蓝
}

// 不 await 任何字体加载：@import 走 fonts.googleapis.com，国内经常不可达，把网络超时压到
// 点击路径上会卡住按钮。而且 document.fonts.ready 在 face 只被声明、从未使用时就已经 resolve，
// 等它等于没等。真正要保证的是「自洽」——量的时候和画的时候用同一个字体串，
// Noto 没到就两边一起回退到本地中文字体，折行依然正确。
const FONT_STACK = "'Noto Sans SC', system-ui, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif"
const MONO_STACK = "'SF Mono', 'Fira Code', Consolas, monospace"

type FontSpec = { size: number; weight?: number; mono?: boolean }

const F: Record<string, FontSpec> = {
  title: { size: 40, weight: 700 },
  orderNo: { size: 24 },
  nickname: { size: 24 },
  pill: { size: 22, weight: 500 },
  metaLabel: { size: 20 },
  metaValue: { size: 24, weight: 500 },
  catName: { size: 26, weight: 600 },
  catCount: { size: 22 },
  badge: { size: 22, weight: 600 },
  price: { size: 28, weight: 600, mono: true },
  done: { size: 20 },
  link: { size: 22 },
  note: { size: 22 },
  totalLabel: { size: 26 },
  totalValue: { size: 46, weight: 700, mono: true },
  totalCount: { size: 22 },
  footer: { size: 20 },
}

// --- 基础绘制 ---

function setFont(ctx: CanvasRenderingContext2D, f: FontSpec) {
  ctx.font = `${f.weight ?? 400} ${f.size}px ${f.mono ? MONO_STACK : FONT_STACK}`
}

// textBaseline 全程 'top'，所以 y 就是文字块顶部，不用碰 ascent/descent
function fillText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
  f: FontSpec,
  align: CanvasTextAlign = 'left',
) {
  setFont(ctx, f)
  ctx.fillStyle = color
  ctx.textAlign = align
  ctx.fillText(text, x, y)
}

// 手写圆角矩形：ctx.roundRect 在 Safari < 16.4 / Firefox < 112 上不存在
function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.arcTo(x + w, y, x + w, y + h, rr)
  ctx.arcTo(x + w, y + h, x, y + h, rr)
  ctx.arcTo(x, y + h, x, y, rr)
  ctx.arcTo(x, y, x + w, y, rr)
  ctx.closePath()
}

// 发丝线一律用 fillRect：没有半像素歧义，scale 2 下天然清晰
function hairline(ctx: CanvasRenderingContext2D, y: number, color: string, x = 0, w = BILL_WIDTH) {
  ctx.fillStyle = color
  ctx.fillRect(x, y, w, 1)
}

/**
 * 折行。逐码点增量累加，不要每次重新量整段前缀（链接常有 100~300 字符，O(n²) 会卡）。
 * 超过 maxLines 就截断并在末行补省略号。
 */
export function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = Infinity,
): string[] {
  const src = (text || '').replace(/\r\n?/g, '\n').trim()
  if (!src) return []
  const lines: string[] = []
  let line = ''
  let w = 0
  for (const ch of src) {
    // canvas 不认 \n，不显式断行的话整段会被当成一行量，直接溢出画布
    if (ch === '\n') {
      lines.push(line)
      line = ''
      w = 0
      continue
    }
    const cw = ctx.measureText(ch).width
    if (line && w + cw > maxWidth) {
      lines.push(line)
      line = ch
      w = cw
    } else {
      line += ch
      w += cw
    }
  }
  lines.push(line)

  if (lines.length <= maxLines) return lines
  const kept = lines.slice(0, maxLines)
  // 砍码点而不是 slice(0, -1)：昵称里的 emoji 被劈开会留个孤立代理项，渲染成豆腐块
  const cps = Array.from(kept[kept.length - 1])
  while (cps.length > 1 && ctx.measureText(cps.join('') + '…').width > maxWidth) cps.pop()
  kept[kept.length - 1] = cps.join('') + '…'
  return kept
}

function pill(
  ctx: CanvasRenderingContext2D,
  text: string,
  right: number,
  top: number,
  f: FontSpec,
  bg: string,
  color: string,
) {
  setFont(ctx, f)
  const h = 42
  const w = ctx.measureText(text).width + 40
  const x = right - w
  roundRectPath(ctx, x, top, w, h, h / 2)
  ctx.fillStyle = bg
  ctx.fill()
  fillText(ctx, text, x + w / 2, top + (h - f.size) / 2, color, f, 'center')
}

// --- 布局：先算出所有 y 和折行结果，再上色 ---

interface ItemLayout {
  y: number
  height: number
  index: number
  price: number
  done: boolean
  badgeTop: number
  linkLines: string[]
  linkTop: number
  noteLines: string[]
  noteTop: number
}

interface CategoryLayout {
  name: string
  y: number
  items: ItemLayout[]
}

interface BillLayout {
  height: number
  metaY: number
  cats: CategoryLayout[]
  totalY: number
  footerY: number
}

/**
 * 量出整张图的 y 坐标。ctx 可以是离屏的探针上下文——measureText 只吃 font，不吃别的状态，
 * 所以和真正上色的那个 ctx 量出来完全一致（前提：字体串统一走 setFont）。
 * 这里和 drawBill 之间不能有 await，否则字体在两次之间变化会对不上。
 */
function layoutBill(ctx: CanvasRenderingContext2D, data: BillData): BillLayout {
  const contentW = BILL_WIDTH - PAD * 2
  const textW = contentW - BADGE - 16

  let y = HEADER_H + META_H
  const cats: CategoryLayout[] = []

  for (const cat of data.categories) {
    if (!cat.items.length) continue
    const catTop = y
    y += CAT_HEAD_H
    const items: ItemLayout[] = []

    for (const it of cat.items) {
      setFont(ctx, F.link)
      const linkLines = wrapText(ctx, it.linkUrl, textW, 3)
      setFont(ctx, F.note)
      const noteLines = wrapText(ctx, it.note, textW, 2)

      const itemTop = y
      const badgeTop = itemTop + 24
      let cursor = badgeTop + BADGE
      let linkTop = 0
      let noteTop = 0
      // 第一段文字统一从链接该在的位置起——没有链接时备注就顶上去，不要空一行
      if (linkLines.length || noteLines.length) cursor += 12
      if (linkLines.length) {
        linkTop = cursor
        cursor += linkLines.length * LINE_H
      }
      if (noteLines.length) {
        noteTop = cursor
        cursor += noteLines.length * LINE_H
      }
      const height = cursor + 24 - itemTop

      items.push({ y: itemTop, height, index: it.index, price: it.price, done: it.done, badgeTop, linkLines, linkTop, noteLines, noteTop })
      y += height
    }

    cats.push({ name: cat.name, y: catTop, items })
  }

  const totalY = y
  const footerY = totalY + TOTAL_H
  return { height: footerY + FOOTER_H + BOTTOM_PAD, metaY: HEADER_H, cats, totalY, footerY }
}

function drawBill(ctx: CanvasRenderingContext2D, data: BillData, layout: BillLayout) {
  const contentW = BILL_WIDTH - PAD * 2
  ctx.textBaseline = 'top'

  // 先铺白底。不铺的话没上色的区域是透明的，PNG 发出去在深色聊天背景上直接露馅
  ctx.fillStyle = C.surface
  ctx.fillRect(0, 0, BILL_WIDTH, layout.height)

  // --- 头部色带 ---
  const grad = ctx.createLinearGradient(0, 0, BILL_WIDTH, HEADER_H)
  grad.addColorStop(0, C.primary)
  grad.addColorStop(1, C.primaryDark)
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, BILL_WIDTH, HEADER_H)

  fillText(ctx, '排单账单', PAD, 40, '#FFFFFF', F.title)
  fillText(ctx, `单号 #${data.orderId}`, BILL_WIDTH - PAD, 48, 'rgba(255,255,255,0.85)', F.orderNo, 'right')
  fillText(ctx, data.nickname || '未填写', PAD, 104, 'rgba(255,255,255,0.92)', F.nickname)
  // 蓝底上用色块表示状态对比度不够，状态只出文字
  pill(ctx, data.statusText || '—', BILL_WIDTH - PAD, 95, F.pill, 'rgba(255,255,255,0.18)', 'rgba(255,255,255,0.95)')

  // --- 信息条 ---
  ctx.fillStyle = C.surface
  ctx.fillRect(0, layout.metaY, BILL_WIDTH, META_H)
  const colX = [PAD, PAD + contentW / 2]
  const colW = contentW / 2 - 20
  const meta: [string, string][] = [
    ['下单时间', data.createdAtText || '—'],
    ['邮箱', data.email || '未填写'],
  ]
  meta.forEach(([label, value], i) => {
    fillText(ctx, label, colX[i], layout.metaY + 28, C.textMuted, F.metaLabel)
    // 邮箱可能很长，量一行截断，别让它压到右边那栏
    setFont(ctx, F.metaValue)
    const shown = wrapText(ctx, value, colW, 1)[0] ?? ''
    fillText(ctx, shown, colX[i], layout.metaY + 58, C.text, F.metaValue)
  })
  hairline(ctx, layout.metaY + META_H - 1, C.border)

  // --- 分类与单项 ---
  for (const cat of layout.cats) {
    ctx.fillStyle = C.bg
    ctx.fillRect(0, cat.y, BILL_WIDTH, CAT_HEAD_H)
    ctx.fillStyle = C.primary
    ctx.fillRect(0, cat.y, 4, CAT_HEAD_H)
    fillText(ctx, cat.name, PAD, cat.y + 19, C.text, F.catName)
    fillText(ctx, `${cat.items.length} 件`, BILL_WIDTH - PAD, cat.y + 21, C.textSecondary, F.catCount, 'right')

    cat.items.forEach((it, ii) => {
      // 序号圆徽：中性灰。用蓝色会和链接糊成一片，看不出哪个是序号哪个是内容
      ctx.fillStyle = C.indexBg
      ctx.beginPath()
      ctx.arc(PAD + BADGE / 2, it.badgeTop + BADGE / 2, BADGE / 2, 0, Math.PI * 2)
      ctx.fill()
      fillText(ctx, String(it.index), PAD + BADGE / 2, it.badgeTop + (BADGE - F.badge.size) / 2, C.textMuted, F.badge, 'center')

      // 价格（0 元画破折号，不画 ¥0.00 占位）
      const priceText = it.price ? `¥${it.price.toFixed(2)}` : '—'
      setFont(ctx, F.price)
      const priceW = ctx.measureText(priceText).width
      fillText(ctx, priceText, BILL_WIDTH - PAD, it.badgeTop + 3, it.price ? C.accent : C.textMuted, F.price, 'right')
      if (it.done) {
        fillText(ctx, '已完成', BILL_WIDTH - PAD - priceW - 12, it.badgeTop + 7, C.accent, F.done, 'right')
      }

      // 链接与备注（折行结果由 layoutBill 给，这里不重新量）
      const textX = PAD + BADGE + 16
      it.linkLines.forEach((ln, li) => fillText(ctx, ln, textX, it.linkTop + li * LINE_H, C.primary, F.link))
      it.noteLines.forEach((ln, li) => fillText(ctx, ln, textX, it.noteTop + li * LINE_H, C.textSecondary, F.note))

      if (ii < cat.items.length - 1) hairline(ctx, it.y + it.height - 1, C.borderLight, PAD, contentW)
    })
  }

  // --- 合计 ---
  ctx.fillStyle = C.bg
  ctx.fillRect(0, layout.totalY, BILL_WIDTH, TOTAL_H)
  hairline(ctx, layout.totalY, C.border)
  fillText(ctx, '合计', PAD, layout.totalY + 40, C.textSecondary, F.totalLabel)
  fillText(ctx, `¥${data.total.toFixed(2)}`, BILL_WIDTH - PAD, layout.totalY + 28, C.accent, F.totalValue, 'right')
  fillText(ctx, `共 ${data.itemCount} 件`, PAD, layout.totalY + 96, C.textMuted, F.totalCount)

  // --- 页脚 ---（不复用下单时间：账单反映的是未保存的本地改动和本地时钟，不是服务端事实）
  fillText(ctx, `本账单由系统自动生成 · ${data.generatedAtText}`, BILL_WIDTH / 2, layout.footerY + 30, C.textMuted, F.footer, 'center')
}

// --- 出图 ---

export function renderBillCanvas(data: BillData): HTMLCanvasElement {
  // 第一遍只量：离屏、不入 DOM、不上色
  const probe = document.createElement('canvas').getContext('2d')
  if (!probe) throw new Error('当前浏览器不支持 Canvas')
  const layout = layoutBill(probe, data)
  // 定下最终高度（drawBill 铺白底要用它，0 项时不能被 MIN_HEIGHT 截短）
  layout.height = Math.max(MIN_HEIGHT, Math.round(layout.height))

  const h = layout.height
  // 高度降级 + 上限：Chrome 单边上限 16384，超了会得到空白画布，toBlob 回调收到 null
  const scale = h > 6000 ? 1 : 2
  if (h * scale > 16000) throw new Error('排单项过多，无法生成账单图片')

  const canvas = document.createElement('canvas')
  canvas.width = Math.round(BILL_WIDTH * scale) // 定尺寸会重置整个上下文，所以必须先做
  canvas.height = Math.round(h * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('当前浏览器不支持 Canvas')
  ctx.setTransform(scale, 0, 0, scale, 0, 0) // 之后全部按逻辑单位画
  drawBill(ctx, data, layout)
  return canvas
}

/** 文件名：Windows 保留字符要剔掉，结尾的点和空格 Windows 会悄悄吃掉 */
export function buildBillFilename(orderId: number, nickname: string): string {
  const safe = Array.from((nickname || '').trim())
    .filter(ch => !/[\\/:*?"<>|\x00-\x1F]/.test(ch))
    .slice(0, 12)
    .join('')
    .replace(/[.\s]+$/, '')
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  // '排单_' 前缀顺便让 Windows 保留设备名（CON/PRN/NUL/COM1…）不可能出现
  return `排单_${orderId}${safe ? '_' + safe : ''}_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.png`
}

export async function downloadBillPng(data: BillData): Promise<void> {
  const canvas = renderBillCanvas(data)
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('账单图片生成失败')

  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = buildBillFilename(data.orderId, data.nickname)
  a.rel = 'noopener'
  document.body.appendChild(a) // 不挂到 DOM 上 Firefox 不触发下载
  a.click()
  a.remove()
  // 不能立刻 revoke：a.click() 只是「开始」下载，字节流由下载器在后续任务里读，
  // 同一个任务里 revoke 会把 blob 摘掉（Firefox 上稳定得到中断或 0 字节文件）
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
