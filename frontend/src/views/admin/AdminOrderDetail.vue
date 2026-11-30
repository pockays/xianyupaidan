<template>
  <div class="order-detail">
    <div class="detail-header">
      <button class="btn-back" @click="$router.push('/admin/orders')">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 18 9 12 15 6"/></svg>
      </button>
      <div class="header-info">
        <h2>排单 #{{ order?.id }}</h2>
        <span v-if="order" class="status-badge" :class="'s-' + order.status.toLowerCase()">{{ statusMap[order.status]?.text }}</span>
      </div>
      <div class="total-price" v-if="order">
        <span class="price-label">总价</span>
        <span class="price-value">¥{{ computedTotal }}</span>
      </div>
      <!-- 不加 @mousedown.prevent：这里正需要当前输入框失焦，价格才会 commit -->
      <button class="btn-export" :disabled="!order || generating" @click="handleGenerateBill">
        <span v-if="generating" class="spinner-dark"></span>
        <span v-else>导出账单</span>
      </button>
    </div>

    <div v-if="order" class="detail-body">
      <div class="meta-card">
        <div class="meta-item"><span class="meta-label">用户</span><span class="meta-value">{{ order.nickname }}</span></div>
        <div class="meta-item"><span class="meta-label">邮箱</span><span class="meta-value">{{ order.email || '未填写' }}</span></div>
        <div class="meta-item"><span class="meta-label">时间</span><span class="meta-value">{{ formatTime(order.createdAt) }}</span></div>
      </div>

      <!-- Existing categories -->
      <div v-for="(cat, catIdx) in existingCategories" :key="cat.id || cat._key" class="category-card">
        <div class="category-head">
          <span>{{ cat.categoryName }}</span>
          <button class="btn-icon-delete" @click="removeExistingCategory(catIdx)">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
          </button>
        </div>
        <div class="category-body" @click="handleBodyClick(cat)">
          <div v-for="(item, itemIdx) in cat.items" :key="item._key || item.id" class="item-row" @focusin="handleRowFocusin(cat.items, item)" @focusout="handleRowFocusout($event, cat.items, item)">
            <button class="item-check" :class="{ done: item.status === 'COMPLETED' }" @mousedown.prevent @click="handleItemStatus(item)">
              <svg v-if="item.status === 'COMPLETED'" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
            </button>
            <span class="item-index">{{ itemIdx + 1 }}</span>
            <div class="item-content">
              <textarea v-model="item.linkUrl" placeholder="输入链接" class="form-textarea form-textarea-link" rows="1" :ref="(el: any) => bindItemFocus(el, item._key)" @input="autoResize($event)" />
              <textarea v-model="item.note" placeholder="备注" class="form-textarea" rows="1" @input="autoResize($event)" />
              <ImageUpload :model-value="parseImages(item)" @update:model-value="(v: any) => updateItemImages(item, v)" @preview="(idx: any) => previewImages(parseImages(item), idx)" />
            </div>
            <div class="item-price-wrap">
              <span class="price-symbol">¥</span>
              <input type="number" class="price-input" :value="item.price" min="0" step="1" @change="handlePriceChange(item, ($event.target as HTMLInputElement).value)" @focus="($event.target as HTMLInputElement).select()" />
            </div>
            <button class="btn-icon-remove" @mousedown.prevent @click="removeExistingItem(catIdx, itemIdx)" :disabled="cat.items.length <= 1 && itemIdx === 0 && isItemBlank(item)">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
        </div>
      </div>

      <!-- Tag area -->
      <div class="tag-field">
        <span class="tag-label">添加分类</span>
        <div class="tag-list">
          <button v-for="tag in presetTags" :key="tag.id" class="tag-chip" :class="{ active: isTagAdded(tag.name) }" @click="addNewCategory(tag.name)">{{ tag.name }}</button>
          <div class="custom-tag-wrap">
            <input v-model="customTag" class="tag-input" placeholder="自定义" size="10" @keyup.enter="addCustomTag" />
          </div>
        </div>
      </div>

      <!-- New categories -->
      <transition-group name="cat-list" tag="div" class="categories-wrap">
        <div v-for="(cat, catIdx) in newCategories" :key="cat._key" class="category-card card-new">
          <div class="category-head">
            <span>{{ cat.categoryName }}</span>
            <button class="btn-icon-delete" @click="removeNewCategory(catIdx)">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
          <div class="category-body" @click="handleBodyClick(cat)">
            <div v-for="(item, itemIdx) in cat.items" :key="item._key || itemIdx" class="item-row" @focusin="handleRowFocusin(cat.items, item)" @focusout="handleRowFocusout($event, cat.items, item)">
              <span class="item-index">{{ itemIdx + 1 }}</span>
              <textarea v-model="item.linkUrl" placeholder="输入链接" class="form-textarea" rows="1" :ref="(el: any) => bindItemFocus(el, item._key)" @input="autoResize($event)" />
              <textarea v-model="item.note" placeholder="备注" class="form-textarea" rows="1" @input="autoResize($event)" />
              <button class="btn-icon-remove" @mousedown.prevent @click="removeNewItem(catIdx, itemIdx)" :disabled="cat.items.length <= 1 && itemIdx === 0 && isItemBlank(item)">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
          </div>
        </div>
      </transition-group>

      <div class="editor-footer">
        <button class="btn-primary" :disabled="saving" @click="handleSave">
          <span v-if="saving" class="spinner"></span>
          <span v-else>保存</span>
        </button>
      </div>
    </div>
    <ImageLightbox v-model="lightboxVisible" :images="lightboxImages" :current="lightboxIndex" />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'
import { getAdminOrderDetail, fullSyncOrder } from '../../api/admin'
import type { OrderDetail, CategoryDetail } from '../../api/user'
import request from '../../api/request'
import type { PresetTag } from '../../api/admin'
import { statusMap } from '../../utils'
import { downloadBillPng } from '../../utils/billImage'
import type { BillCategory, BillData } from '../../utils/billImage'
import ImageLightbox from '../../components/common/ImageLightbox.vue'
import ImageUpload from '../../components/common/ImageUpload.vue'

type CatWithKey = CategoryDetail & { _key?: string; items: ItemWithKey[] }
type ItemWithKey = CategoryDetail['items'][number] & { _key?: string }
type NewCat = { _key: string; categoryName: string; items: { _key?: string; linkUrl: string; note: string }[] }

const route = useRoute()
const orderId = Number(route.params.id)
const order = ref<OrderDetail | null>(null)
const existingCategories = ref<CatWithKey[]>([])
const newCategories = ref<NewCat[]>([])
const presetTags = ref<PresetTag[]>([])
const customTag = ref('')
const saving = ref(false)
const generating = ref(false)
const lightboxVisible = ref(false)
const lightboxImages = ref<string[]>([])
const lightboxIndex = ref(0)
function parseImages(item: any): string[] { if (!item.imageUrls) return []; if (Array.isArray(item.imageUrls)) return item.imageUrls; try { return JSON.parse(item.imageUrls) } catch { return [] } }
function previewImages(imgs: string[], idx: number) { lightboxImages.value = imgs; lightboxIndex.value = idx; lightboxVisible.value = true }

const computedTotal = computed(() => {
  let t = 0
  existingCategories.value.forEach(c => c.items.forEach((i: any) => t += i.price || 0))
  newCategories.value.forEach(c => c.items.forEach((i: any) => t += i.price || 0))
  return t.toFixed(2)
})

onMounted(async () => {
  const d = await getAdminOrderDetail(orderId)
  order.value = d
  existingCategories.value = (d.categories || []).map(c => ({ ...c, _key: 'cat_'+c.id, items: c.items.map(i => ({ ...i, _key: 'item_'+i.id })) as ItemWithKey[] }))
  const tid = localStorage.getItem('tenantId') || 'default'
  try { presetTags.value = await request.get('/public/tags', { params: { tenantId: tid } }) as any }
  catch { presetTags.value = [{ id:1,name:'衣服',sortOrder:1},{ id:2,name:'头发',sortOrder:2},{ id:3,name:'插件',sortOrder:3},{ id:4,name:'饰品',sortOrder:4},{ id:5,name:'妆容',sortOrder:5},{ id:6,name:'表情动作',sortOrder:6}] }
})

// --- Tag / Category logic ---
function isTagAdded(name: string) { return newCategories.value.some(c => c.categoryName === name) }
function addNewCategory(name: string) {
  if (isTagAdded(name)) return
  newCategories.value.push({ _key: 'new_'+Date.now()+Math.random(), categoryName: name, items: [blankItem()] })
}
function addCustomTag() { const n = customTag.value.trim(); if (n) { addNewCategory(n); customTag.value = '' } }

// --- Remove (local only, no API call) ---
function removeNewCategory(idx: number) { newCategories.value.splice(idx, 1) }
function removeNewItem(catIdx: number, itemIdx: number) { newCategories.value[catIdx].items.splice(itemIdx, 1) }
function removeExistingCategory(idx: number) { existingCategories.value.splice(idx, 1) }
function removeExistingItem(catIdx: number, itemIdx: number) { existingCategories.value[catIdx].items.splice(itemIdx, 1) }

// --- Blank row: auto-append on focus in, auto-recycle when abandoned ---
const pendingFocusKey = ref<string | null>(null)
// recyclable=true 的是"聚焦最后一行时临时追加的空位"，一旦被放弃就回收；
// 分类自带的初始行不是这种，所以每个分类至少会留一行
function blankItem(recyclable = false): any {
  return { _key: 'item_new_' + Date.now() + Math.random(), _transient: recyclable, linkUrl: '', note: '', price: 0, status: 'PENDING', imageUrls: '' }
}
// 「空」的判定：链接、备注、图片、价格全空。回收空行、删除按钮禁用、保存过滤三处共用
function isItemBlank(it: any) {
  return !it.linkUrl && !it.note && !parseImages(it).length && !it.price
}
// 两个 handler 都按元素身份在数组里现找下标，不用模板传进来的 itemIdx。
// 因为 focusout 可能在别的行已被删除后才补发（浏览器移除聚焦元素时会补一次 blur/focusout），
// 那时下标已经过期，照着删会连带删掉相邻的一行。
// 聚焦本行：若本行是最后一项且非空，下方追加一个临时空位。
// 注意这里不能设 pendingFocusKey——用户此刻正聚焦在自己点的这一行上，抢焦点会把光标弹走
function handleRowFocusin(items: any[], item: any) {
  const idx = items.indexOf(item)
  if (idx === -1 || idx !== items.length - 1 || isItemBlank(item)) return
  items.push(blankItem(true))
}
// 焦点离开某一行：回收末尾那个临时空位（前提是它还空着）。
// 两个例外：焦点仍在本行内（比如从链接框点到备注框）；焦点正移进那个空位本身
// （否则用户根本点不进去——点它的那一刻就被回收了）
function handleRowFocusout(e: FocusEvent, items: any[], item: any) {
  const next = e.relatedTarget as Node | null
  const rowEl = e.currentTarget as HTMLElement
  if (next && rowEl.contains(next)) return                              // 焦点仍在本行内
  if (items.indexOf(item) === -1) return                               // 本行已被删除
  const last = items[items.length - 1]
  if (!last || !last._transient || !isItemBlank(last)) return
  // 末尾空位的 DOM 就是本行父容器（.category-body）的最后一个 .item-row
  const lastRow = rowEl.parentElement?.lastElementChild as HTMLElement | null
  if (next && lastRow && lastRow.contains(next)) return
  items.splice(items.length - 1, 1)
}
// 空分类：点击内容区补一个空白项并聚焦上去
function handleBodyClick(cat: any) {
  if (!cat || cat.items.length) return
  const it = blankItem(); pendingFocusKey.value = it._key; cat.items.push(it)
}
function bindItemFocus(el: any, key: string | undefined) {
  if (el && pendingFocusKey.value === key) { (el as HTMLTextAreaElement).focus(); pendingFocusKey.value = null }
}
function autoResize(e: Event) {
  const el = e.target as HTMLTextAreaElement; el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px'
}

// --- Local edits only, no API ---
function handleItemStatus(item: any) { item.status = item.status === 'COMPLETED' ? 'PENDING' : 'COMPLETED' }
function handlePriceChange(item: any, val: string) { item.price = parseFloat(val) || 0 }
function updateItemImages(item: any, urls: string[]) { item.imageUrls = urls }

// --- Reload ---
async function reloadOrder() {
  const d = await getAdminOrderDetail(orderId)
  order.value = d
  existingCategories.value = (d.categories || []).map(c => ({ ...c, _key: 'cat_'+c.id, items: c.items.map(i => ({ ...i, _key: 'item_'+i.id })) as ItemWithKey[] }))
  newCategories.value = []
}

async function handleSave() {
  saving.value = true
  try {
    // 把当前本地状态打包成 categories 数组
    const cats = [
      ...existingCategories.value
        .filter(c => c.items.some((i: any) => !isItemBlank(i)))
        .map(c => ({
          categoryName: c.categoryName,
          items: c.items.filter((i: any) => !isItemBlank(i)).map((i: any) => ({ linkUrl: i.linkUrl, note: i.note, price: i.price || 0, imageUrls: parseImages(i).length ? JSON.stringify(parseImages(i)) : '', status: i.status || 'PENDING' })),
        })),
      ...newCategories.value
        .filter(c => c.items.some(i => !isItemBlank(i)))
        .map(c => ({
          categoryName: c.categoryName,
          items: c.items.filter(i => !isItemBlank(i)).map(i => ({ linkUrl: i.linkUrl, note: i.note })),
        })),
    ]
    if (cats.length) await fullSyncOrder(orderId, { email: order.value?.email || '', categories: cats })
    await reloadOrder()
    ElMessage.success('保存成功')
  } catch { ElMessage.error('保存失败') }
  finally { saving.value = false }
}

// --- 导出账单图片 ---
function formatTime(s?: string) { return s ? s.substring(0, 16).replace('T', ' ') : '' }
function nowText() {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

function toBillData(): BillData {
  const categories: BillCategory[] = []
  let total = 0
  let itemCount = 0

  // 过滤口径必须和 handleSave 完全一致（分类看有没有非空项、单项用 isItemBlank），
  // 否则账单上有的项点保存就没了，或者反过来
  const push = (name: string, rows: any[]) => {
    const items = rows.filter(r => !isItemBlank(r)).map((r, i) => ({
      index: i + 1, // 过滤后重新编号，删过空行的分类才不会出现 1、3、4 这种断号
      linkUrl: (r.linkUrl || '').trim(),
      note: (r.note || '').trim(),
      price: r.price || 0, // newCategories 的项没有 price/status 字段，要兜默认值
      done: r.status === 'COMPLETED',
    }))
    if (!items.length) return
    categories.push({ name, items })
    itemCount += items.length
    items.forEach(it => { total += it.price })
  }

  existingCategories.value.forEach(c => push(c.categoryName, c.items))
  newCategories.value.forEach(c => push(c.categoryName, c.items))

  return {
    orderId: order.value?.id ?? orderId,
    nickname: order.value?.nickname || '',
    email: order.value?.email || '',
    createdAtText: formatTime(order.value?.createdAt),
    generatedAtText: nowText(),
    statusText: statusMap[order.value?.status || '']?.text || order.value?.status || '',
    categories,
    total,
    itemCount,
  }
}

async function handleGenerateBill() {
  // 价格输入框是 :value + @change，change 只在失焦/回车时触发。正常点击顺序碰巧能救回来，
  // 这行把它明确掉：否则改完价格直接点导出，账单里会是旧值
  ;(document.activeElement as HTMLElement | null)?.blur()
  if (!order.value) return
  generating.value = true
  try {
    await downloadBillPng(toBillData())
    ElMessage.success('账单已生成')
  } catch (e: any) {
    ElMessage.error(e?.message || '生成账单失败')
  } finally { generating.value = false }
}
</script>

<style scoped>
.order-detail { max-width: 800px; margin: 0 auto; }
.detail-header { display: flex; align-items: center; gap: var(--space-4); margin-bottom: var(--space-6); flex-wrap: wrap; }
.btn-back { display: flex; align-items: center; justify-content: center; width: 36px; height: 36px; border-radius: var(--radius-md); border: 1px solid var(--color-border); background: var(--color-surface); color: var(--color-text-secondary); cursor: pointer; transition: all var(--transition-fast); }
.btn-back:hover { background: var(--color-bg); color: var(--color-text); }
.header-info { display: flex; align-items: center; gap: var(--space-3); }
.header-info h2 { font-size: var(--font-size-xl); font-weight: var(--font-weight-semibold); color: var(--color-foreground); }
.status-badge { font-size: var(--font-size-xs); font-weight: var(--font-weight-medium); padding: 3px 10px; border-radius: var(--radius-full); }
.s-waiting { background: var(--color-waiting-bg); color: #2563EB; }
.s-current { background: var(--color-current-bg); color: #16A34A; }
.s-pending_settlement { background: var(--color-pending-bg); color: #D97706; }
.s-completed { background: var(--color-completed-bg); color: #6B7280; }
.total-price { margin-left: auto; display: flex; align-items: baseline; gap: var(--space-2); }
.price-label { font-size: var(--font-size-sm); color: var(--color-text-secondary); }
.price-value { font-size: var(--font-size-2xl); font-weight: var(--font-weight-bold); color: var(--color-accent); }
.detail-body { display: flex; flex-direction: column; gap: var(--space-4); }
.meta-card { display: flex; gap: var(--space-8); background: var(--color-surface); border-radius: var(--radius-lg); padding: var(--space-4) var(--space-5); box-shadow: var(--shadow-xs); border: 1px solid var(--color-border-light); flex-wrap: wrap; }
.meta-item { display: flex; flex-direction: column; gap: 2px; }
.meta-label { font-size: var(--font-size-xs); color: var(--color-text-muted); }
.meta-value { font-size: var(--font-size-sm); color: var(--color-text); font-weight: var(--font-weight-medium); }
.category-card { background: var(--color-surface); border-radius: var(--radius-lg); box-shadow: var(--shadow-xs); border: 1px solid var(--color-border-light); overflow: hidden; }
.card-new { border-color: var(--color-primary); border-style: dashed; }
.category-head { padding: var(--space-2) var(--space-5); background: var(--color-bg); font-weight: var(--font-weight-semibold); color: var(--color-text); font-size: var(--font-size-sm); border-bottom: 1px solid var(--color-border-light); display: flex; justify-content: space-between; align-items: center; }
.category-body { padding: var(--space-1) var(--space-4); }
.item-row { display: flex; align-items: center; gap: var(--space-2); padding: var(--space-1) 0; }
.item-check { width: 28px; height: 28px; border-radius: var(--radius-sm); border: 2px solid var(--color-border); background: var(--color-surface); cursor: pointer; display: flex; align-items: center; justify-content: center; transition: all var(--transition-fast); flex-shrink: 0; color: transparent; }
.item-check:hover { border-color: var(--color-accent); }
.item-check.done { background: var(--color-accent); border-color: var(--color-accent); color: #FFF; }
.item-content { flex: 1; display: flex; gap: var(--space-2); min-width: 0; align-items: flex-start; flex-wrap: wrap; }
.form-textarea { min-height: 28px; padding: 5px 10px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-bg); color: var(--color-foreground); font-size: var(--font-size-sm); font-family: var(--font-sans); outline: none; resize: none; line-height: 1.4; field-sizing: content; width: 100%; }
.form-textarea:focus { border-color: var(--color-primary); }
.form-textarea-link { flex: 2; min-width: 120px; }
.item-images { display: flex; gap: 4px; flex-wrap: wrap; margin-top: 4px; }
.item-thumb { width: 40px; height: 40px; border-radius: var(--radius-sm); object-fit: cover; cursor: pointer; border: 1px solid var(--color-border); }
.item-thumb:hover { border-color: var(--color-primary); }
.item-price-wrap { display: flex; align-items: center; gap: 2px; flex-shrink: 0; background: var(--color-bg); border-radius: var(--radius-sm); padding: 2px 6px; }
.price-symbol { font-size: var(--font-size-xs); color: var(--color-text-muted); }
.price-input { width: 70px; text-align: right; border: none; background: transparent; font-size: var(--font-size-sm); color: var(--color-accent); font-weight: var(--font-weight-semibold); font-family: var(--font-mono); outline: none; padding: 4px 0; }
.price-input:focus { color: var(--color-text); }
.item-index { width: 22px; text-align: center; font-size: var(--font-size-xs); color: var(--color-text-muted); font-weight: var(--font-weight-medium); }
.btn-icon-remove, .btn-icon-delete { background: none; border: none; cursor: pointer; color: var(--color-text-muted); padding: 4px; border-radius: var(--radius-sm); display: flex; transition: all var(--transition-fast); }
.btn-icon-remove:hover:not(:disabled), .btn-icon-delete:hover { color: var(--color-destructive); background: var(--color-destructive-bg); }
.btn-icon-remove:disabled { opacity: 0.2; cursor: not-allowed; }
.tag-field { background: var(--color-surface); border-radius: var(--radius-lg); padding: var(--space-5); box-shadow: var(--shadow-sm); border: 1px solid var(--color-border-light); }
.tag-label { font-size: var(--font-size-xs); color: var(--color-text-muted); font-weight: var(--font-weight-medium); margin-bottom: var(--space-3); display: block; text-transform: uppercase; letter-spacing: 0.5px; }
.tag-list { display: flex; flex-wrap: wrap; gap: var(--space-2); align-items: center; }
.tag-chip { padding: 6px 14px; border-radius: var(--radius-full); border: 1px solid var(--color-border); background: var(--color-surface); color: var(--color-text-secondary); font-size: var(--font-size-sm); cursor: pointer; transition: all var(--transition-fast); font-family: var(--font-sans); font-weight: var(--font-weight-medium); }
.tag-chip:hover { border-color: var(--color-primary); color: var(--color-primary); background: var(--color-primary-bg); }
.tag-chip.active { background: var(--color-primary); color: #FFF; border-color: var(--color-primary); }
.tag-input { padding: 6px 12px; border-radius: var(--radius-full); border: 1px dashed var(--color-border); background: var(--color-bg); color: var(--color-text); font-size: var(--font-size-sm); font-family: var(--font-sans); outline: none; width: 100px; }
.tag-input:focus { border-color: var(--color-primary); border-style: solid; }
.categories-wrap { display: flex; flex-direction: column; gap: var(--space-3); }
.editor-footer { display: flex; gap: var(--space-3); justify-content: center; padding-top: var(--space-4); }
.btn-primary { padding: 10px 24px; border-radius: var(--radius-md); font-size: var(--font-size-sm); font-weight: var(--font-weight-semibold); cursor: pointer; transition: all var(--transition-fast); font-family: var(--font-sans); display: flex; align-items: center; gap: var(--space-2); box-shadow: var(--shadow-sm); background: var(--color-primary); color: #FFF; border: none; }
.btn-primary:hover { background: var(--color-primary-dark); box-shadow: var(--shadow-md); }
.btn-primary:disabled { opacity: 0.6; cursor: not-allowed; }
.btn-export { margin-left: var(--space-3); padding: 9px 18px; border-radius: var(--radius-md); font-size: var(--font-size-sm); font-weight: var(--font-weight-semibold); cursor: pointer; transition: all var(--transition-fast); font-family: var(--font-sans); display: flex; align-items: center; gap: var(--space-2); background: var(--color-surface); color: var(--color-primary); border: 1px solid var(--color-primary); }
.btn-export:hover:not(:disabled) { background: var(--color-primary-bg); }
.btn-export:disabled { opacity: 0.5; cursor: not-allowed; }
.spinner { width: 16px; height: 16px; border: 2px solid rgba(255,255,255,0.3); border-top-color: #FFF; border-radius: 50%; animation: spin 0.6s linear infinite; }
.spinner-dark { width: 16px; height: 16px; border: 2px solid var(--color-primary-bg-hover); border-top-color: var(--color-primary); border-radius: 50%; animation: spin 0.6s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
.cat-list-enter-active { transition: all var(--transition-base); }
.cat-list-leave-active { transition: all var(--transition-fast); }
.cat-list-enter-from { opacity: 0; transform: translateY(-8px) scale(0.97); }
.cat-list-leave-to { opacity: 0; transform: translateX(-8px); }
.cat-list-move { transition: transform var(--transition-base); }
@media (max-width: 640px) {
  .detail-header { flex-direction: column; align-items: flex-start; gap: var(--space-3); }
  .total-price { margin-left: 0; }
  .btn-export { margin-left: 0; }
  .meta-card { flex-direction: column; gap: var(--space-3); }
  .item-row { flex-wrap: wrap; }
  .item-content { flex-direction: column; gap: 2px; min-width: 0; }
  .tag-list { gap: var(--space-1); }
  .tag-chip { padding: 4px 10px; font-size: 12px; }
}
</style>
