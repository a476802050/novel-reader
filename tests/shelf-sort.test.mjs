import assert from 'node:assert/strict';
import { sortBooks, getRecentTime } from '../src/utils/bookSorter.js';

const books = [
  { id: 'a', title: '阿凡提', addedAt: 1000 },
  { id: 'b', title: '白夜行', addedAt: 2000 },
  { id: 'c', title: '曹操传', addedAt: 3000 },
  { id: 'd', title: '斗罗大陆', addedAt: 4000 },
];

const ids = list => list.map(b => b.id);
let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log('  ok  ' + name);
}

console.log('书架排序测试');

check('无任何打开记录时，按添加时间倒序（刚导入在最前）', () => {
  assert.deepEqual(ids(sortBooks(books, { mode: 'recent' })), ['d', 'c', 'b', 'a']);
});

check('打开一本书后，它排到最前', () => {
  const lastOpened = { b: 9000 };
  assert.deepEqual(ids(sortBooks(books, { mode: 'recent', lastOpened })), ['b', 'd', 'c', 'a']);
});

check('再次打开另一本，最新的那本顶到第一', () => {
  const lastOpened = { b: 9000, a: 10000 };
  assert.deepEqual(ids(sortBooks(books, { mode: 'recent', lastOpened })), ['a', 'b', 'd', 'c']);
});

check('旧版阅读进度 updatedAt 可以兜底（升级不丢历史顺序）', () => {
  const progress = { c: { chapterIndex: 2, scrollPosition: 0, updatedAt: 12000 } };
  assert.deepEqual(ids(sortBooks(books, { mode: 'recent', progress })), ['c', 'd', 'b', 'a']);
});

check('打开时间与进度时间取较新的一个', () => {
  const lastOpened = { a: 15000, c: 11000 };
  const progress = { c: { updatedAt: 20000 }, b: { updatedAt: 16000 } };
  assert.deepEqual(ids(sortBooks(books, { mode: 'recent', lastOpened, progress })),
    ['c', 'b', 'a', 'd']);
});

check('切回「添加顺序」时保持原数组顺序（老行为可逆）', () => {
  const lastOpened = { a: 99999 };
  assert.deepEqual(ids(sortBooks(books, { mode: 'added', lastOpened })), ['a', 'b', 'c', 'd']);
});

check('「书名」按中文排序', () => {
  const result = sortBooks(books, { mode: 'title' });
  assert.equal(result.length, 4);
  for (let i = 1; i < result.length; i += 1) {
    assert.ok(result[i - 1].title.localeCompare(result[i].title, 'zh-CN') <= 0);
  }
});

check('时间相同时按添加时间倒序，再按原顺序稳定收尾', () => {
  const same = { a: 8000, b: 8000 };
  assert.deepEqual(ids(sortBooks(books, { mode: 'recent', lastOpened: same })),
    ['b', 'a', 'd', 'c']);
});

check('不修改传入的原数组', () => {
  const original = books.slice();
  sortBooks(books, { mode: 'recent', lastOpened: { a: 99999 } });
  assert.deepEqual(books, original);
  assert.equal(books[0].lastOpenedAt, undefined);
});

check('异常输入不崩溃', () => {
  assert.deepEqual(sortBooks(null, { mode: 'recent' }), []);
  assert.deepEqual(sortBooks([], { mode: 'title' }), []);
  assert.equal(getRecentTime(null, {}, {}), 0);
  assert.equal(getRecentTime({ id: 'x', addedAt: '3000' }, { x: 'bad' }, { x: { updatedAt: null } }), 3000);
  assert.equal(getRecentTime({ id: 'x', addedAt: 100 }, { x: 500 }, {}), 500);
});

console.log(`\n${passed} 项断言全部通过`);
