/*
  Эцэг эхэд хүргэх мэдээлэл (нүүр хуудас, medee.html).

  Админ «Эцэг эхэд мэдээлэл» хэсгээс оруулна. Зочин зөвхөн public_announcements
  харагдацаас уншина: тэнд нийтэлсэн, огноо нь болсон мэдээлэл л гарна.
  Текстийг textContent-оор оруулдаг тул HTML код ажиллахгүй.

  <div data-news data-limit="3">  — нүүр хуудсанд: сүүлийн 3, эхний догол мөр
  <div data-news data-full>        — medee.html: бүх мэдээлэл бүтнээр
*/
(() => {
  'use strict';

  const lists = [...document.querySelectorAll('[data-news]')];
  if (!lists.length) return;

  const el = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  };

  const MONTHS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
  const dateText = (iso) => {
    const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
    return `${y} оны ${MONTHS[m - 1]}-р сарын ${d}`;
  };

  // Мөр доторх https:// холбоосыг дарж болдог болгоно (бусад нь энгийн текст).
  function appendText(parent, text) {
    const parts = text.split(/(https?:\/\/[^\s<>"]+)/g);
    parts.forEach((part, i) => {
      if (i % 2 === 1) {
        const clean = part.replace(/[.,;:!?)]+$/, '');
        const a = el('a', clean);
        a.href = clean;
        a.target = '_blank';
        a.rel = 'noopener nofollow';
        parent.append(a, part.slice(clean.length));
      } else if (part) {
        const lines = part.split('\n');
        lines.forEach((line, j) => {
          if (j > 0) parent.append(document.createElement('br'));
          parent.append(line);
        });
      }
    });
  }

  const paragraphs = (body) =>
    String(body)
      .replace(/\r\n/g, '\n')
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean);

  function article(item, { full }) {
    const box = el('article', null, 'news-item' + (item.pinned ? ' is-pinned' : ''));
    box.id = `n-${item.id}`;
    const meta = el('p', null, 'news-meta');
    const time = el('time', dateText(item.publish_on));
    time.dateTime = item.publish_on;
    meta.append(time, el('span', item.category, 'news-tag'));
    if (item.pinned) meta.append(el('span', 'Чухал', 'news-tag is-pinned'));
    box.append(meta, el('h3', item.title, 'news-title'));

    const paras = paragraphs(item.body);
    const shown = full ? paras : paras.slice(0, 1);
    const body = el('div', null, 'news-body');
    shown.forEach((text) => {
      const p = document.createElement('p');
      appendText(p, text);
      body.append(p);
    });
    box.append(body);
    if (!full && paras.length > 1) {
      const more = el('a', 'Дэлгэрэнгүй унших', 'text-link news-more');
      more.href = `medee.html#n-${item.id}`;
      box.append(more);
    }
    return box;
  }

  function render(items, failed) {
    lists.forEach((list) => {
      const full = list.hasAttribute('data-full');
      const limit = Number(list.dataset.limit) || Infinity;
      const section = list.closest('[data-news-section]');
      list.setAttribute('aria-busy', 'false');
      if (failed) {
        if (section) section.hidden = true;
        list.replaceChildren(el('p', 'Мэдээллийг одоо ачаалж чадсангүй. Дараа дахин оролдоно уу.', 'news-empty'));
        return;
      }
      if (!items.length) {
        if (section) section.hidden = true;
        list.replaceChildren(el('p', 'Одоогоор шинэ мэдээлэл алга.', 'news-empty'));
        return;
      }
      if (section) section.hidden = false;
      list.replaceChildren(...items.slice(0, limit).map((item) => article(item, { full })));
    });
    // medee.html#n-... холбоосоор ирсэн бол тэр мэдээлэл рүү гүйлгэнэ.
    if (location.hash.startsWith('#n-')) {
      const target = document.getElementById(location.hash.slice(1));
      if (target) {
        target.classList.add('is-target');
        target.scrollIntoView({ block: 'start' });
      }
    }
  }

  async function load() {
    if (typeof Backend === 'undefined' || !Backend.isConfigured) return render([], true);
    try {
      const rows = await Backend.readPublic(
        'public_announcements',
        'select=id,title,body,category,pinned,publish_on&order=pinned.desc,publish_on.desc&limit=50',
      );
      render(rows || [], false);
    } catch {
      render([], true);
    }
  }

  load();
})();
