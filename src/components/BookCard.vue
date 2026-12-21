<template>
  <div class="book-card" @click="$emit('open', book)">
    <div class="book-cover">
      <div class="book-icon">📖</div>
      <div class="book-title">{{ book.title }}</div>
    </div>
    <div v-if="book.author" class="book-author" :title="book.author">{{ book.author }}</div>
    <div class="book-info">
      <div class="info-item">{{ formatWordCount(book.wordCount) }}</div>
      <div class="info-item info-time" :title="timeTitle">{{ timeLabel }}</div>
    </div>
    <button class="delete-btn" @click.stop="$emit('delete', book.id)" title="删除">
      ×
    </button>
  </div>
</template>

<script setup>
import { computed } from 'vue';

const props = defineProps({
  book: {
    type: Object,
    required: true
  }
});

defineEmits(['open', 'delete']);

function formatWordCount(count) {
  if (count >= 10000) {
    return `${(count / 10000).toFixed(1)}万字`;
  }
  return `${count}字`;
}

function formatDate(timestamp) {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

function fullDate(timestamp) {
  if (!timestamp) return '未知';
  const d = new Date(timestamp);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function isSameDay(a, b) {
  return a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate();
}

// 打开过的书显示「最近打开」，没打开过的仍显示添加日期，和排序依据保持一致
const timeLabel = computed(() => {
  const opened = Number(props.book.lastOpenedAt) || 0;
  if (!opened) return formatDate(props.book.addedAt);

  const now = new Date();
  const d = new Date(opened);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  if (now.getTime() - opened < 60 * 60 * 1000 && opened <= now.getTime()) return '刚刚';
  if (isSameDay(d, today)) return '今天';
  if (isSameDay(d, new Date(today.getTime() - 86400000))) return '昨天';
  return d.getFullYear() !== now.getFullYear()
    ? `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`
    : formatDate(opened);
});

const timeTitle = computed(() => {
  const opened = Number(props.book.lastOpenedAt) || 0;
  return opened
    ? `最近打开：${fullDate(opened)}`
    : `添加于：${fullDate(props.book.addedAt)}`;
});
</script>

<style scoped>
.book-card {
  position: relative;
  background: white;
  border-radius: 8px;
  padding: 20px;
  cursor: pointer;
  transition: all 0.3s;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
}

.book-card:hover {
  transform: translateY(-4px);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.15);
}

.book-cover {
  text-align: center;
  margin-bottom: 12px;
}

.book-icon {
  font-size: 48px;
  margin-bottom: 8px;
}

.book-title {
  font-size: 16px;
  font-weight: 600;
  color: #333;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.book-author {
  font-size: 12px;
  color: #999;
  margin-bottom: 4px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.book-info {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: #999;
}

.info-time {
  white-space: nowrap;
}

.delete-btn {
  position: absolute;
  top: 8px;
  right: 8px;
  width: 24px;
  height: 24px;
  border: none;
  background: rgba(255, 0, 0, 0.1);
  color: #ff4444;
  border-radius: 50%;
  cursor: pointer;
  font-size: 20px;
  line-height: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0;
  transition: opacity 0.3s;
}

.book-card:hover .delete-btn {
  opacity: 1;
}

.delete-btn:hover {
  background: rgba(255, 0, 0, 0.2);
}
</style>
