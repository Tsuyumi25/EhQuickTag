<script setup lang="ts">
// 紀錄、紅字兩個分頁共用的格狀檢視：封面當主體，按投票那天分段。red 模式只留有紅字的圖庫，再加上已撤回的不良票
import { computed, watch } from 'vue'
import { Eye } from '@lucide/vue'
import { locale, t } from '@/composables/useI18n'
import { openGlance } from '@/services/appOverlays'
import { useTagStats } from '@/composables/useTagStats'
import { useTagStatsCovers } from '@/composables/useTagStatsCovers'
import { useTagLabel } from '@/composables/useTagLabel'
import type { RedVote, TagListGallery, TagListPage } from '@/services/tagStats/tagList'
import { voteParts, type VotePart } from '@/services/tagStats/metrics'
import { groupByDay, sortKey } from './historyViewState'
import RedVoteChip from './RedVoteChip.vue'
import VoteCounts from './VoteCounts.vue'

const props = defineProps<{ all: TagListPage, bad: TagListPage | null, red?: boolean }>()
const { redVotes, withdrawn } = useTagStats()
const { label } = useTagLabel()
const { covers, ensureCovers } = useTagStatsCovers()

const now = new Date()
// 頁面對一本圖庫只給得出「有沒有紅字」；沒紅不等於系統判它對，所以不上成功色
type Outcome = 'red' | 'plain'
interface Row {
  gallery: TagListGallery
  outcome: Outcome
  red: RedVote[]
  /** 發起、在別人的標籤上贊成、反對三段互不重疊，加起來就是票數 */
  parts: Record<VotePart, number>
  latest: Date | null
}

// 60 天清單沒有、只在 badtags 頁上的舊圖庫也排進來，才不會漏掉紅字；整本照 badtags 頁原樣，票數才對
const galleries = computed(() => {
  const inRecent = new Set(props.all.galleries.map(g => g.gid))
  const extra = props.bad?.galleries.filter(g => !inRecent.has(g.gid)) ?? []
  return [...props.all.galleries, ...extra]
})

const redByGid = computed(() => {
  const map = new Map<number, RedVote[]>()
  for (const v of redVotes.value) map.set(v.gid, [...map.get(v.gid) ?? [], v])
  return map
})

const rows = computed<Row[]>(() => galleries.value.map((gallery) => {
  const red = redByGid.value.get(gallery.gid) ?? []
  const latest = gallery.votes.reduce<Date | null>((a, v) => v.at && (!a || v.at > a) ? v.at : a, null)
  const parts = voteParts([gallery])
  return {
    gallery,
    outcome: (red.length ? 'red' : 'plain') as Outcome,
    red,
    parts,
    latest,
  }
}).sort((a, b) => (b.latest?.getTime() ?? 0) - (a.latest?.getTime() ?? 0)))

const shown = computed(() => props.red ? rows.value.filter(r => r.outcome === 'red') : rows.value)
const shownWithdrawn = computed(() => props.red ? withdrawn.value : [])
// 只補目前列出來的那幾本；快取修剪到整份紀錄加上撤回的圖庫，紅字分頁補幾本時不會把其他的清掉
watch([shown, shownWithdrawn], ([list, extra]) => {
  void ensureCovers([...list.map(r => r.gallery), ...extra], new Set([...galleries.value, ...withdrawn.value].map(g => g.gid)))
}, { immediate: true })

// 日期、星期、「N 天前」照介面語言寫；換語言時跟著重建
const relative = computed(() => new Intl.RelativeTimeFormat(locale.value, { numeric: 'auto' }))
const timeFormat = computed(() => new Intl.DateTimeFormat(locale.value, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }))
// 每本只寫頁面給得出來的事：有沒有列在 badtags 頁、那頁寫的判定時間（圖庫層級）
function listing(v: RedVote): string {
  if (!v.listed) return t('tagStats.unlisted')
  return v.assessedAt ? t('tagStats.listedAt', { time: timeFormat.value.format(v.assessedAt) }) : t('tagStats.listed')
}
const galleryHref = (g: { gid: number, token: string }) => `${location.origin}/g/${g.gid}/${g.token}/`

// 按投票那天分段，日界照使用者時區；時間只寫在段落標題，格子裡不再寫
const offsetMs = -now.getTimezoneOffset() * 60_000
const dayKey = (at: Date) => new Date(at.getTime() + offsetMs).toISOString().slice(0, 10)
const dayFormat = computed(() => new Intl.DateTimeFormat(locale.value, { month: '2-digit', day: '2-digit', weekday: 'short' }))
function dayLabel(at: Date): string {
  const days = Math.round((Date.parse(dayKey(at)) - Date.parse(dayKey(now))) / 86_400_000)
  return `${dayFormat.value.format(at)} · ${relative.value.format(days, 'day')}`
}
// shown 本來就照日期新到舊；分段時段落照日期排，排序只影響段落裡的順序
function ordered(list: Row[]): Row[] {
  const key = sortKey.value
  return key === 'date' ? list : [...list].sort((a, b) => b.parts[key] - a.parts[key])
}
const sections = computed(() => {
  if (!groupByDay.value) return [{ key: 'all', label: '', rows: ordered(shown.value) }]
  const map = new Map<string, { key: string, label: string, rows: Row[] }>()
  for (const r of shown.value) {
    const key = r.latest ? dayKey(r.latest) : '-'
    const section = map.get(key) ?? { key, label: r.latest ? dayLabel(r.latest) : '-', rows: [] }
    section.rows.push(r)
    map.set(key, section)
  }
  return [...map.values()].map(s => ({ ...s, rows: ordered(s.rows) }))
})
</script>

<template>
  <div class="eqt-stats-history">
    <p v-if="red && !shown.length" class="eqt-stats-history__empty">{{ t('tagStats.noRedVotes') }}</p>

    <section v-for="s in sections" :key="s.key">
      <h4 v-if="s.label" class="eqt-stats-history__day">{{ s.label }} <small>{{ s.rows.length }}</small></h4>
      <ul class="eqt-stats-history__grid">
        <li v-for="r in s.rows" :key="r.gallery.gid" class="eqt-stats-history__tile" :class="`eqt-stats-history__tile--${r.outcome}`">
          <a class="eqt-stats-history__tile-cover" :href="galleryHref(r.gallery)" target="_blank" rel="noopener" tabindex="-1">
            <img v-if="covers.get(r.gallery.gid)" :src="covers.get(r.gallery.gid)" alt="" loading="lazy">
            <b v-if="r.outcome === 'red'" class="eqt-stats-history__tile-flag">{{ t('tagStats.redVotes') }} {{ r.red.length }}</b>
          </a>
          <a class="eqt-stats-history__tile-title" :href="galleryHref(r.gallery)" target="_blank" rel="noopener" :title="r.gallery.title">{{ r.gallery.title }}</a>
          <span class="eqt-stats-history__meta">{{ r.gallery.category }}</span>
          <template v-if="r.red.length">
            <span class="eqt-stats-history__chips">
              <RedVoteChip v-for="v in r.red" :key="v.tag" :vote="v" />
            </span>
            <span class="eqt-stats-history__meta">{{ listing(r.red[0]) }}</span>
          </template>
          <!-- 紅字不從這行講：封面角標和上面的 chip 才是紅字的資訊 -->
          <span class="eqt-stats-history__tile-row">
            <VoteCounts class="eqt-stats-history__tile-stats" :counts="r.parts" />
            <button type="button" class="eqt-stats-history__tile-glance" :title="t('gallery.glance')" @click="openGlance(galleryHref(r.gallery))">
              <Eye :size="14" />
            </button>
          </span>
        </li>
      </ul>
    </section>

    <section v-if="shownWithdrawn.length">
      <h4 class="eqt-stats-history__day">{{ t('tagStats.withdrawn') }} <small>{{ shownWithdrawn.length }}</small></h4>
      <ul class="eqt-stats-history__grid">
        <li v-for="w in shownWithdrawn" :key="w.gid" class="eqt-stats-history__tile">
          <a class="eqt-stats-history__tile-cover" :href="galleryHref(w)" target="_blank" rel="noopener" tabindex="-1">
            <img v-if="covers.get(w.gid)" :src="covers.get(w.gid)" alt="" loading="lazy">
          </a>
          <a class="eqt-stats-history__tile-title" :href="galleryHref(w)" target="_blank" rel="noopener" :title="w.title">{{ w.title }}</a>
          <span class="eqt-stats-history__meta" :title="w.tags.join(', ')">{{ w.tags.map(tag => label(tag).text).join(', ') }}</span>
          <span class="eqt-stats-history__tile-row">
            <span class="eqt-stats-history__meta">{{ w.category }}</span>
            <button type="button" class="eqt-stats-history__tile-glance" :title="t('gallery.glance')" @click="openGlance(galleryHref(w))">
              <Eye :size="14" />
            </button>
          </span>
        </li>
      </ul>
    </section>
  </div>
</template>

<style lang="scss">
@use '../../../styles/buttons' as *;

.eqt-stats-history {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.eqt-stats-history__empty {
  margin: 0;
  color: var(--eqt-text-hint);
}

.eqt-stats-history__day {
  margin: 0 0 6px;
  font-size: var(--eqt-fs-sm);

  small {
    color: var(--eqt-text-hint);
    font-weight: normal;
  }
}

// 封面當主體：一格一本，封面照 EH 縮圖的直式比例，資訊疊在下面
.eqt-stats-history__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.eqt-stats-history__tile {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 6px;
  border: var(--eqt-border-width-thin) solid var(--eqt-border);
  border-radius: var(--eqt-radius-md);

  &--red {
    border-color: var(--eqt-danger);
    background: color-mix(in srgb, var(--eqt-danger) 8%, var(--eqt-bg));
  }
}

.eqt-stats-history__tile-cover {
  position: relative;
  overflow: hidden;
  aspect-ratio: 5 / 7;
  margin-bottom: 4px;
  border-radius: var(--eqt-radius-sm);
  background: var(--eqt-bg-stripe);

  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
}

// 預覽按鈕排在票數那行（撤回的格子是分類那行）的最右邊；
// 打開的是預覽框，框裡的圖庫頁有完整的標籤區可以直接投票、新增。
// 這行是格子的最後一列、推到底：同一列的格子被 grid 拉成一樣高，標題只有一行的那格才不會把它提上去
.eqt-stats-history__tile-row {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  margin-top: auto;
}

.eqt-stats-history__tile-glance {
  @include btn-toned;
  flex: none;
  margin-left: auto;
  padding: 2px 4px;
}

.eqt-stats-history__tile-flag {
  position: absolute;
  top: 4px;
  left: 4px;
  padding: 0 6px;
  border-radius: var(--eqt-radius-sm);
  background: var(--eqt-danger);
  color: var(--eqt-text-on-color);
  font-size: var(--eqt-fs-xs);
}

.eqt-stats-history__tile-title {
  display: -webkit-box;
  overflow: hidden;
  color: var(--eqt-text);
  font-size: var(--eqt-fs-sm);
  text-decoration: none;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;

  &:hover {
    text-decoration: underline;
  }
}

.eqt-stats-history__meta {
  overflow: hidden;
  color: var(--eqt-text-hint);
  font-size: var(--eqt-fs-xs);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.eqt-stats-history__tile-stats {
  font-size: var(--eqt-fs-xs);
}

.eqt-stats-history__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 3px;
}
</style>
