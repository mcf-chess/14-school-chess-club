/*
  Ээлж бүрийн одоогийн дүүргэлт, сул суудал (нүүр, холбоо барих хуудас).

  Серверийн shift_availability() функц зөвхөн ээлж тус бүрийн хүүхдийн тоог буцаана.
  Хүүхдийн нэр, утас зэрэг хувийн мэдээлэл энд ирэхгүй.
  <section data-seats> доторх .seats-list-д ээлж бүрийн мөрийг зурна.
*/
(() => {
  'use strict';

  const boards = [...document.querySelectorAll('[data-seats]')];
  if (!boards.length) return;

  const club = typeof CLUB !== 'undefined' ? CLUB : {};
  const capacity = club.capacity || 22;
  const slots = (club.slots || []).map((slot) => ({ ...slot, shift: `${slot.start}–${slot.end}` }));
  const ready = typeof Backend !== 'undefined' && Backend.isConfigured;

  const el = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  };

  const timeNow = () =>
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Ulaanbaatar',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date());

  function row(slot, taken, cap) {
    const li = el('li', null, 'seats-row');
    const left = taken == null ? null : Math.max(0, cap - taken);
    if (left === 0) li.classList.add('is-full');
    else if (left != null && left <= 3) li.classList.add('is-low');

    const when = el('div', null, 'seats-when');
    when.append(el('strong', slot.shift), el('span', slot.who));

    const meter = el('div', null, 'seats-meter');
    const bar = el('div', null, 'seats-bar');
    const fill = el('span');
    fill.style.width = taken == null ? '0%' : `${Math.min(100, (taken / cap) * 100)}%`;
    bar.append(fill);
    bar.setAttribute('aria-hidden', 'true');
    meter.append(bar, el('span', taken == null ? `${cap} хүүхэд хүртэл` : `${taken} / ${cap} хүүхэд`, 'seats-count'));

    const free = el(
      'p',
      left == null ? '—' : left === 0 ? 'Дүүрсэн' : `${left} сул суудал`,
      'seats-free',
    );

    li.append(when, meter, free);
    return li;
  }

  function render(rows, failed) {
    const byShift = Object.fromEntries((rows || []).map((r) => [r.shift, r]));
    boards.forEach((board) => {
      const list = board.querySelector('.seats-list');
      const stamp = board.querySelector('.seats-stamp');
      list.replaceChildren(
        ...slots.map((slot) => {
          const data = byShift[slot.shift];
          return row(slot, data ? data.taken : null, data ? data.capacity : capacity);
        }),
      );
      if (stamp) {
        if (failed) {
          stamp.textContent = `Сул суудлын тоог одоо харуулж чадсангүй. Багшаас лавлана уу: ${club.phone || ''}`;
        } else if (rows) {
          const free = rows.reduce((sum, r) => sum + Math.max(0, r.capacity - r.taken), 0);
          stamp.textContent = `${timeNow()} цагийн байдлаар. Нийт ${free} сул суудал. Ээлж бүрт ${rows[0]?.capacity || capacity} хүүхэд.`;
        } else {
          stamp.textContent = 'Ачаалж байна…';
        }
      }
      board.setAttribute('aria-busy', String(!rows && !failed));
    });
  }

  async function load() {
    if (!ready) return render(null, true);
    try {
      render(await Backend.callPublic('shift_availability', {}), false);
    } catch {
      render(null, true);
    }
  }

  render(null, false);
  load();
  // Хуудсыг удаан нээлттэй байлгаад буцаж ирэхэд тоог шинэчилнэ.
  let last = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - last > 60000) {
      last = Date.now();
      load();
    }
  });
})();
