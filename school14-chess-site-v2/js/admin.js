/*
  Админ хэсэг (admin.html):
    1. Нэвтрэх, гарах
    2. Тамирчдын жагсаалт, хайлт
    3. Тамирчин нэмэх, засах, зураг солих, нийтлэх, устгах
    4. Тэмцээний амжилт нэмэх, засах, нийтлэх, устгах
    5. Хүүхдийн бүртгэл, төлбөр (нэг төлбөр = 8 хичээл)
    6. Ирцийн бүртгэл

  Энэ файл зөвхөн дэлгэцийг удирдана. Хэн юу өөрчилж чадахыг сервер шийднэ
  (supabase/schema.sql): админы жагсаалтад байхгүй хэрэглэгчийн хүсэлтийг сервер өөрөө
  татгалзана. Тиймээс энэ кодыг хөтөч дээр өөрчилсөн ч хамгаалалтыг тойрч чадахгүй.
*/
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);

  const views = { setup: $('setup-view'), login: $('login-view'), app: $('app-view') };
  const statusLine = $('admin-status');
  const errorLine = $('admin-error');

  let athletes = []; // Серверээс ирсэн бүх тамирчин (ноорог орно)
  let news = []; // Эцэг эхэд хүргэх мэдээлэл (ноорог орно)
  let achievements = [];
  let registrations = []; // Эцэг эхийн онлайн бүртгэл
  let payments = []; // Баталгаажсан төлбөр (нэг нь ихэвчлэн 8 хичээл)
  let sessions = []; // Хичээлүүд (ээлж + өдөр)
  let attendance = []; // Ирцийн бичлэг

  /* Туслах функцууд -------------------------------------------------------- */

  function showView(name) {
    for (const [key, element] of Object.entries(views)) element.hidden = key !== name;
  }

  function showStatus(text) {
    errorLine.textContent = '';
    statusLine.textContent = text;
  }

  function showError(error) {
    statusLine.textContent = '';
    errorLine.textContent = error?.message || String(error);
    // Нэвтрэх хугацаа дууссан бол нэвтрэх дэлгэц рүү буцаана.
    if (error?.status === 401 && !Backend.hasSession) showView('login');
  }

  function createElement(tag, text, className) {
    const element = document.createElement(tag);
    if (text != null && text !== '') element.textContent = text;
    if (className) element.className = className;
    return element;
  }

  function createButton(label, className, onClick) {
    const button = createElement('button', label, className);
    button.type = 'button';
    button.addEventListener('click', onClick);
    return button;
  }

  // Товч дарагдсан үед давхар дарахаас сэргийлж түр идэвхгүй болгоно.
  async function withBusy(button, task) {
    button.disabled = true;
    try {
      return await task();
    } finally {
      button.disabled = false;
    }
  }

  const emptyToNull = (value) => (value.trim() === '' ? null : value.trim());
  const athleteName = (id) =>
    athletes.find((athlete) => athlete.id === id)?.full_name || '(устгагдсан тамирчин)';

  /* Баталгаажуулах цонх ---------------------------------------------------- */

  const confirmDialog = $('confirm-dialog');

  function confirmDelete(text, { title = 'Устгах уу?', yes = 'Тийм, устгах' } = {}) {
    $('confirm-title').textContent = title;
    $('confirm-yes').textContent = yes;
    $('confirm-text').textContent = text;
    confirmDialog.showModal();
    $('confirm-no').focus(); // Санамсаргүй Enter дарахад устгахгүй.
    return new Promise((resolve) => {
      const finish = (answer) => {
        $('confirm-yes').onclick = $('confirm-no').onclick = confirmDialog.oncancel = null;
        confirmDialog.close();
        resolve(answer);
      };
      $('confirm-yes').onclick = () => finish(true);
      $('confirm-no').onclick = () => finish(false);
      confirmDialog.oncancel = (event) => {
        event.preventDefault();
        finish(false);
      };
    });
  }

  document.querySelectorAll('[data-close-dialog]').forEach((button) => {
    button.addEventListener('click', () => button.closest('dialog').close());
  });

  /* 1. Нэвтрэх, гарах ------------------------------------------------------ */

  async function enterApp() {
    // Нэвтэрсэн ч админы жагсаалтад байхгүй бол самбарыг нээхгүй.
    if (!(await Backend.isAdmin())) {
      await Backend.signOut();
      showView('login');
      throw new Backend.BackendError(
        'Энэ хэрэглэгч админы жагсаалтад бүртгэгдээгүй байна. Сайтын эзэмшигчид хандана уу.',
      );
    }
    $('admin-email').textContent = Backend.email;
    showView('app');
    await reload();
    openFromSiteLink();
  }

  $('login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('button[type="submit"]');
    showStatus('Нэвтэрч байна…');
    await withBusy(submit, async () => {
      try {
        await Backend.signIn(form.email.value.trim(), form.password.value);
        form.password.value = '';
        await enterApp();
        showStatus('Амжилттай нэвтэрлээ.');
      } catch (error) {
        showError(error);
      }
    });
  });

  $('sign-out').addEventListener('click', async () => {
    await Backend.signOut();
    athletes = [];
    achievements = [];
    $('athlete-rows').replaceChildren();
    $('achievement-rows').replaceChildren();
    registrations = [];
    payments = [];
    sessions = [];
    attendance = [];
    $('att-grid').replaceChildren();
    $('att-shift-tabs').replaceChildren();
    $('reg-rows').replaceChildren();
    $('news-rows').replaceChildren();
    news = [];
    $('removed-rows').replaceChildren();
    $('left-rows').replaceChildren();
    $('shift-tabs').replaceChildren();
    $('panel-profile').hidden = true;
    profileTarget = null;
    showView('login');
    showStatus('Системээс гарлаа.');
  });

  /* Хэсэг солих (Тамирчид / Амжилт) ---------------------------------------- */

  const tabs = [$('tab-athletes'), $('tab-achievements'), $('tab-registrations'), $('tab-attendance'), $('tab-removed'), $('tab-news'), $('tab-audit')];
  let profileTarget = null; // нээлттэй профайлын хүүхэд
  let profileReturnTab = null;

  function showPanel(tab, { focus = false } = {}) {
    tabs.forEach((item) => {
      const isActive = item === tab;
      item.setAttribute('aria-selected', String(isActive));
      item.tabIndex = isActive ? 0 : -1;
      $(item.getAttribute('aria-controls')).hidden = !isActive;
    });
    if (focus) tab.focus();
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => {
      if (!$('panel-profile').hidden) {
        $('panel-profile').hidden = true;
        profileTarget = null;
        if (location.hash.startsWith('#ch=')) history.pushState(null, '', location.pathname + location.search);
      }
      showPanel(tab);
      if (tab.id === 'tab-audit') loadAudit();
    });
    tab.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
      event.preventDefault();
      const step = event.key === 'ArrowRight' ? 1 : tabs.length - 1;
      showPanel(tabs[(index + step) % tabs.length], { focus: true });
    });
  });

  /* Өгөгдөл ачаалах -------------------------------------------------------- */

  async function reload() {
    [athletes, achievements, registrations, payments, sessions, attendance] = await Promise.all([
      Backend.list('athletes', 'select=*&order=full_name.asc'),
      Backend.list('achievements', 'select=*&order=event_date.desc.nullslast,created_at.desc'),
      Backend.list('registrations', 'select=*&order=created_at.desc'),
      Backend.list('payments', 'select=*&order=confirmed_at.asc'),
      Backend.list('class_sessions', 'select=*&order=class_date.asc'),
      Backend.list('attendance', 'select=session_id,registration_id,status&status=eq.Ирсэн'),
    ]);
    news = await Backend.list('announcements', 'select=*&order=pinned.desc,publish_on.desc,created_at.desc').catch((error) => {
      showError(error);
      return [];
    });
    renderNews();
    renderAthletes();
    renderAchievementFilter();
    renderAchievements();
    renderRegistrations();
    renderAttendance();
    if (location.hash.startsWith('#ch=')) profileFromHash();
  }

  /* 2. Тамирчдын жагсаалт, хайлт ------------------------------------------- */

  function badge(text, kind) {
    return createElement('span', text, 'admin-badge ' + kind);
  }

  function renderAthletes() {
    const query = $('athlete-search').value.trim().toLowerCase();
    const visible = athletes.filter((athlete) =>
      [athlete.full_name, athlete.grade, athlete.class_teacher]
        .filter(Boolean)
        .some((value) => value.toLowerCase().includes(query)),
    );

    $('athlete-count').textContent = query
      ? `${visible.length} тамирчин олдлоо (нийт ${athletes.length}).`
      : `Нийт ${athletes.length} тамирчин.`;

    if (visible.length === 0) {
      const empty = createElement(
        'li',
        athletes.length === 0
          ? 'Одоогоор тамирчин бүртгээгүй байна. «+ Шинэ тамирчин» товчоор нэмнэ үү.'
          : 'Хайлтад тохирох тамирчин олдсонгүй.',
        'admin-empty',
      );
      return $('athlete-rows').replaceChildren(empty);
    }

    $('athlete-rows').replaceChildren(
      ...visible.map((athlete) => {
        const row = createElement('li', null, 'admin-row');

        const info = document.createElement('div');
        info.append(createElement('strong', athlete.full_name));
        const details = [
          athlete.grade && `${athlete.grade} анги`,
          athlete.class_teacher && `Багш: ${athlete.class_teacher}`,
          athlete.national_title,
          athlete.national_rating != null && `Дотоод ${athlete.national_rating}`,
          athlete.intl_title,
          athlete.intl_rating != null && `Олон улс ${athlete.intl_rating}`,
        ].filter(Boolean);
        if (details.length > 0) info.append(createElement('p', details.join(' · '), 'admin-hint'));

        const badges = createElement('p', null, 'admin-badges');
        badges.append(
          athlete.is_published ? badge('Нийтэлсэн', 'is-live') : badge('Ноорог', 'is-draft'),
          athlete.consent_info
            ? badge('Зөвшөөрөлтэй', 'is-ok')
            : badge('Зөвшөөрөл аваагүй', 'is-warn'),
        );
        if (athlete.photo_path) {
          badges.append(
            athlete.consent_photo
              ? badge('Зураг нийтэлнэ', 'is-ok')
              : badge('Зураг нуугдсан', 'is-warn'),
          );
        }
        info.append(badges);

        const actions = createElement('div', null, 'admin-row-actions');
        actions.append(
          createButton('Засах', 'admin-button', () => openAthleteForm(athlete)),
          createButton(
            athlete.is_published ? 'Нийтлэхээ болих' : 'Нийтлэх',
            'admin-button',
            (event) => withBusy(event.currentTarget, () => togglePublished('athletes', athlete)),
          ),
          createButton('Устгах', 'admin-button is-danger', () => deleteAthlete(athlete)),
        );

        row.append(info, actions);
        return row;
      }),
    );
  }

  $('athlete-search').addEventListener('input', renderAthletes);

  async function togglePublished(table, record) {
    const publish = !record.is_published;
    if (table === 'athletes' && publish && !record.consent_info) {
      return showError(
        new Error(
          `«${record.full_name}»-г нийтлэхийн өмнө «Засах» дээр дарж мэдээлэл нийтлэх зөвшөөрлийг тэмдэглэнэ үү.`,
        ),
      );
    }
    try {
      await Backend.update(table, record.id, { is_published: publish });
      await reload();
      showStatus(
        publish ? 'Нийтлэгдлээ. Сайт дээр харагдана.' : 'Нийтлэхээ болилоо. Сайт дээр харагдахгүй.',
      );
    } catch (error) {
      showError(error);
    }
  }

  async function deleteAthlete(athlete) {
    const count = achievements.filter((item) => item.athlete_id === athlete.id).length;
    const confirmed = await confirmDelete(
      `«${athlete.full_name}»-н бүртгэл` +
        (count ? `, түүний ${count} амжилт` : '') +
        (athlete.photo_path ? ' болон зураг' : '') +
        ' бүрмөсөн устана. Үүнийг буцаах боломжгүй.',
    );
    if (!confirmed) return;
    try {
      await Backend.remove('athletes', athlete.id);
      // Бүртгэл устсаны дараа зургийг цэвэрлэнэ; зураг устгаж чадаагүй ч бүртгэл устсан хэвээр.
      if (athlete.photo_path) await Backend.removePhoto(athlete.photo_path).catch(() => {});
      await reload();
      showStatus(`«${athlete.full_name}» устгагдлаа.`);
    } catch (error) {
      showError(error);
    }
  }

  /* 3. Тамирчны бүртгэлийн цонх -------------------------------------------- */

  const athleteDialog = $('athlete-dialog');
  const athleteForm = $('athlete-form');
  const photoInput = $('athlete-photo');
  const photoPreview = $('photo-preview');
  const photoStatus = $('photo-status');

  const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
  const PHOTO_MAX_BYTES = 8 * 1024 * 1024; // Сонгох файлын дээд хэмжээ
  const PHOTO_MAX_SIDE = 800; // Хадгалах зургийн урт талын дээд хэмжээ (пиксел)

  let editingAthlete = null; // Засаж буй бүртгэл; шинэ бол null
  let pendingPhoto = null; // Хадгалахад илгээх шинэ зураг (Blob)
  let removePhoto = false; // Хадгалахад одоогийн зургийг устгах эсэх
  let previewUrl = null;

  function setPreview(url) {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = url;
    if (url) {
      const image = document.createElement('img');
      image.src = url;
      image.alt = 'Сонгосон зургийн урьдчилсан харагдац';
      photoPreview.replaceChildren(image);
    } else {
      const placeholder = createElement('span', '♟');
      placeholder.setAttribute('aria-hidden', 'true');
      photoPreview.replaceChildren(placeholder);
    }
    $('photo-remove').hidden = !url;
  }

  // Зургийг урт талаар нь 800 пиксел хүртэл жижигрүүлж JPEG болгоно.
  async function shrinkImage(file) {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff'; // Тунгалаг дэвсгэртэй PNG-д цагаан дэвсгэр өгнө.
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('convert'))),
        'image/jpeg',
        0.85,
      );
    });
  }

  photoInput.addEventListener('change', async () => {
    const file = photoInput.files[0];
    photoInput.value = ''; // Ижил файлыг дахин сонгох боломжтой байлгана.
    if (!file) return;

    if (!PHOTO_TYPES.includes(file.type)) {
      photoStatus.textContent =
        'Энэ төрлийн файлыг хүлээн авахгүй. JPEG, PNG эсвэл WebP зураг сонгоно уу.';
      return;
    }
    if (file.size > PHOTO_MAX_BYTES) {
      photoStatus.textContent = `Файл хэт том байна (${(file.size / 1024 / 1024).toFixed(1)} MB). 8 MB-аас бага зураг сонгоно уу.`;
      return;
    }
    try {
      pendingPhoto = await shrinkImage(file);
      removePhoto = false;
      setPreview(URL.createObjectURL(pendingPhoto));
      photoStatus.textContent = `Зураг сонгогдлоо (${Math.round(pendingPhoto.size / 1024)} KB). «Хадгалах» дарахад серверт хадгалагдана.`;
    } catch {
      photoStatus.textContent = 'Зургийг уншиж чадсангүй. Өөр зураг сонгож үзнэ үү.';
    }
  });

  $('photo-remove').addEventListener('click', () => {
    pendingPhoto = null;
    removePhoto = Boolean(editingAthlete?.photo_path);
    setPreview(null);
    photoStatus.textContent = removePhoto
      ? 'Зураг «Хадгалах» дарахад серверээс устана.'
      : 'Сонгосон зургийг хаслаа.';
  });

  /* Гол амжилтууд (тамирчны маягт дахь 3 мөр) ------------------------------ */

  const HIGHLIGHT_LIMIT = 3;
  let editingHighlights = []; // Маягт нээгдэх үеийн гол амжилтууд (мөрийн дарааллаар)

  const highlightFields = (index) => ({
    tournament: $(`highlight-${index + 1}-tournament`),
    result: $(`highlight-${index + 1}-result`),
    date: $(`highlight-${index + 1}-date`),
  });

  // Тамирчны гол амжилтууд: шинэ огноотой нь эхэнд.
  function featuredOf(athleteId) {
    return achievements.filter((item) => item.athlete_id === athleteId && item.is_featured);
  }

  function fillHighlights(athlete) {
    editingHighlights = athlete ? featuredOf(athlete.id).slice(0, HIGHLIGHT_LIMIT) : [];
    for (let index = 0; index < HIGHLIGHT_LIMIT; index += 1) {
      const fields = highlightFields(index);
      const item = editingHighlights[index];
      fields.tournament.value = item?.tournament_name || '';
      fields.result.value = item?.result || '';
      fields.date.value = item?.event_date || '';
    }
  }

  // Мөр бүрийг уншина. Тэмцээн, үр дүнгийн аль нэгийг л бөглөсөн бол алдаа заана.
  function readHighlights() {
    const rows = [];
    for (let index = 0; index < HIGHLIGHT_LIMIT; index += 1) {
      const fields = highlightFields(index);
      const row = {
        tournament_name: fields.tournament.value.trim(),
        result: fields.result.value.trim(),
        event_date: fields.date.value || null,
      };
      const filled = row.tournament_name || row.result || row.event_date;
      if (filled && !row.tournament_name) {
        fields.tournament.focus();
        throw new Error(`${index + 1}-р гол амжилтын тэмцээний нэрийг оруулна уу.`);
      }
      if (filled && !row.result) {
        fields.result.focus();
        throw new Error(`${index + 1}-р гол амжилтын үр дүнг оруулна уу (жишээ нь «1-р байр»).`);
      }
      rows.push(filled ? row : null);
    }
    return rows;
  }

  /*
    Мөр бүрийг хуучин гол амжилттай нь харьцуулна:
      бөглөсөн + өмнө байсан  → засна
      бөглөсөн + шинэ         → «гол амжилт» болгон нэмнэ
      хоосолсон + өмнө байсан → картнаас хасна (амжилт өөрөө жагсаалтад үлдэнэ)
  */
  async function saveHighlights(athleteId, rows) {
    let changed = 0;
    for (let index = 0; index < HIGHLIGHT_LIMIT; index += 1) {
      const row = rows[index];
      const previous = editingHighlights[index];
      if (row && previous) {
        const same =
          row.tournament_name === previous.tournament_name &&
          row.result === previous.result &&
          row.event_date === (previous.event_date || null);
        if (!same) {
          editingHighlights[index] = await Backend.update('achievements', previous.id, row);
          changed += 1;
        }
      } else if (row) {
        // Хадгалсан мөрийг санана: дараагийн мөр дээр алдаа гараад дахин хадгалахад давхардахгүй.
        editingHighlights[index] = await Backend.insert('achievements', {
          ...row,
          athlete_id: athleteId,
          is_featured: true,
          // Тамирчин нийтлэгдээгүй бол сайтад харагдахгүй (supabase/schema.sql).
          is_published: true,
        });
        changed += 1;
      } else if (previous) {
        await Backend.update('achievements', previous.id, { is_featured: false });
        editingHighlights[index] = undefined;
        changed += 1;
      }
    }
    editingHighlights = [];
    return changed;
  }

  // Зөвшөөрөлгүй бол «Сайтад нийтлэх»-ийг тэмдэглэх боломжгүй.
  function syncPublishCheckbox() {
    const consent = $('athlete-consent-info').checked;
    $('athlete-published').disabled = !consent;
    if (!consent) $('athlete-published').checked = false;
  }
  $('athlete-consent-info').addEventListener('change', syncPublishCheckbox);

  function openAthleteForm(athlete = null) {
    editingAthlete = athlete;
    pendingPhoto = null;
    removePhoto = false;
    athleteForm.reset();
    $('athlete-form-error').textContent = '';
    photoStatus.textContent = '';
    setPreview(null);
    $('athlete-dialog-title').textContent = athlete ? 'Тамирчны мэдээлэл засах' : 'Шинэ тамирчин';

    if (athlete) {
      for (const field of ['full_name', 'grade', 'class_teacher', 'national_title', 'intl_title']) {
        athleteForm[field].value = athlete[field] || '';
      }
      athleteForm.national_rating.value = athlete.national_rating ?? '';
      athleteForm.intl_rating.value = athlete.intl_rating ?? '';
      athleteForm.consent_info.checked = athlete.consent_info;
      athleteForm.consent_photo.checked = athlete.consent_photo;
      athleteForm.is_published.checked = athlete.is_published;
      if (athlete.photo_path) {
        photoStatus.textContent = 'Одоогийн зургийг ачаалж байна…';
        Backend.photoUrl(athlete.photo_path, { asAdmin: true })
          .then((url) => {
            // Энэ хооронд өөр зураг сонгосон эсвэл цонх хаагдсан бол хуучин зургийг тавихгүй.
            if (editingAthlete !== athlete || pendingPhoto || removePhoto)
              return URL.revokeObjectURL(url);
            setPreview(url);
            photoStatus.textContent = 'Одоогийн зураг.';
          })
          .catch(() => {
            photoStatus.textContent = 'Одоогийн зургийг ачаалж чадсангүй.';
          });
      }
    }
    fillHighlights(athlete);
    syncPublishCheckbox();
    athleteDialog.showModal();
    athleteForm.full_name.focus();
  }

  $('add-athlete').addEventListener('click', () => openAthleteForm());

  function readRating(input, label) {
    if (input.value.trim() === '') return null;
    const value = Number(input.value);
    if (!Number.isInteger(value) || value < 0 || value > 4000) {
      input.focus();
      throw new Error(`${label} 0–4000 хоорондох бүхэл тоо байх ёстой.`);
    }
    return value;
  }

  athleteForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const errorBox = $('athlete-form-error');
    errorBox.textContent = '';

    let record;
    let highlights;
    try {
      if (athleteForm.full_name.value.trim() === '') {
        athleteForm.full_name.focus();
        throw new Error('Овог нэрийг оруулна уу.');
      }
      record = {
        full_name: athleteForm.full_name.value.trim(),
        grade: emptyToNull(athleteForm.grade.value),
        class_teacher: emptyToNull(athleteForm.class_teacher.value),
        national_title: emptyToNull(athleteForm.national_title.value),
        national_rating: readRating(athleteForm.national_rating, 'Дотоодын чансаа'),
        intl_title: emptyToNull(athleteForm.intl_title.value),
        intl_rating: readRating(athleteForm.intl_rating, 'Олон улсын чансаа'),
        consent_info: athleteForm.consent_info.checked,
        consent_photo: athleteForm.consent_photo.checked,
        is_published: athleteForm.consent_info.checked && athleteForm.is_published.checked,
      };
      highlights = readHighlights();
    } catch (error) {
      errorBox.textContent = error.message;
      return;
    }

    await withBusy($('athlete-save'), async () => {
      try {
        // 1. Бүртгэлийг хадгална (шинэ бол id авна).
        let saved = editingAthlete
          ? await Backend.update('athletes', editingAthlete.id, record)
          : await Backend.insert('athletes', record);
        editingAthlete = saved; // Зураг дээр алдаа гарвал дахин «Хадгалах» дарахад давхар үүсэхгүй.

        // 2. Зургийн өөрчлөлт.
        let photoMessage = '';
        const oldPath = saved.photo_path;
        if (pendingPhoto) {
          const newPath = `${saved.id}/${Date.now()}.jpg`;
          await Backend.uploadPhoto(newPath, pendingPhoto);
          saved = await Backend.update('athletes', saved.id, { photo_path: newPath });
          if (oldPath) await Backend.removePhoto(oldPath).catch(() => {});
          pendingPhoto = null;
          photoMessage = ' Зураг амжилттай хадгалагдлаа.';
        } else if (removePhoto && oldPath) {
          saved = await Backend.update('athletes', saved.id, { photo_path: null });
          await Backend.removePhoto(oldPath).catch(() => {});
          removePhoto = false;
          photoMessage = ' Зураг устгагдлаа.';
        }

        // 3. Гол амжилтууд.
        const highlightCount = await saveHighlights(saved.id, highlights);
        const highlightMessage = highlightCount ? ' Гол амжилтууд шинэчлэгдлээ.' : '';

        savedFromSiteLink = true;
        athleteDialog.close();
        await reload();
        showStatus(
          `«${saved.full_name}» хадгалагдлаа — ${saved.is_published ? 'сайтад нийтлэгдсэн' : 'ноорог (олон нийтэд харагдахгүй)'}.${photoMessage}${highlightMessage}`,
        );
      } catch (error) {
        errorBox.textContent = error.message;
        if (error.status === 401) {
          athleteDialog.close();
          showError(error);
        }
      }
    });
  });

  athleteDialog.addEventListener('close', () => setPreview(null));

  /* 4. Тэмцээний амжилт ---------------------------------------------------- */

  const achievementDialog = $('achievement-dialog');
  const achievementForm = $('achievement-form');
  let editingAchievement = null;

  function athleteOptions(select, { placeholder }) {
    const selected = select.value;
    const first = createElement('option', placeholder);
    first.value = '';
    select.replaceChildren(
      first,
      ...athletes.map((athlete) => {
        const option = createElement(
          'option',
          athlete.full_name + (athlete.is_published ? '' : ' (ноорог)'),
        );
        option.value = athlete.id;
        return option;
      }),
    );
    select.value = athletes.some((athlete) => athlete.id === selected) ? selected : '';
  }

  function renderAchievementFilter() {
    athleteOptions($('achievement-filter'), { placeholder: 'Бүх тамирчин' });
  }

  function renderAchievements() {
    const filter = $('achievement-filter').value;
    const visible = achievements.filter((item) => !filter || item.athlete_id === filter);

    $('achievement-count').textContent = filter
      ? `${visible.length} амжилт (нийт ${achievements.length}).`
      : `Нийт ${achievements.length} амжилт.`;

    if (visible.length === 0) {
      const empty = createElement(
        'li',
        athletes.length === 0
          ? 'Амжилт нэмэхийн өмнө «Тамирчид» хэсэгт тамирчнаа бүртгэнэ үү.'
          : 'Одоогоор амжилт бүртгээгүй байна. «+ Шинэ амжилт» товчоор нэмнэ үү.',
        'admin-empty',
      );
      return $('achievement-rows').replaceChildren(empty);
    }

    $('achievement-rows').replaceChildren(
      ...visible.map((item) => {
        const athlete = athletes.find((candidate) => candidate.id === item.athlete_id);
        const row = createElement('li', null, 'admin-row');

        const info = document.createElement('div');
        info.append(createElement('strong', `${item.result} — ${item.tournament_name}`));
        info.append(
          createElement(
            'p',
            [athleteName(item.athlete_id), item.event_date?.replaceAll('-', '.')]
              .filter(Boolean)
              .join(' · '),
            'admin-hint',
          ),
        );
        const badges = createElement('p', null, 'admin-badges');
        badges.append(
          item.is_published ? badge('Нийтэлсэн', 'is-live') : badge('Ноорог', 'is-draft'),
        );
        if (item.is_featured) badges.append(badge('Гол амжилт', 'is-ok'));
        if (item.is_published && athlete && !athlete.is_published) {
          badges.append(badge('Тамирчин нийтлэгдээгүй тул харагдахгүй', 'is-warn'));
        }
        info.append(badges);

        const actions = createElement('div', null, 'admin-row-actions');
        actions.append(
          createButton('Засах', 'admin-button', () => openAchievementForm(item)),
          createButton(item.is_published ? 'Нийтлэхээ болих' : 'Нийтлэх', 'admin-button', (event) =>
            withBusy(event.currentTarget, () => togglePublished('achievements', item)),
          ),
          createButton('Устгах', 'admin-button is-danger', () => deleteAchievement(item)),
        );

        row.append(info, actions);
        return row;
      }),
    );
  }

  $('achievement-filter').addEventListener('change', renderAchievements);

  function openAchievementForm(item = null) {
    if (athletes.length === 0) {
      return showError(new Error('Амжилт нэмэхийн өмнө «Тамирчид» хэсэгт тамирчнаа бүртгэнэ үү.'));
    }
    editingAchievement = item;
    achievementForm.reset();
    $('achievement-form-error').textContent = '';
    $('achievement-dialog-title').textContent = item ? 'Амжилт засах' : 'Шинэ амжилт';
    athleteOptions(achievementForm.athlete_id, { placeholder: 'Тамирчин сонгоно уу' });

    if (item) {
      achievementForm.athlete_id.value = item.athlete_id;
      achievementForm.tournament_name.value = item.tournament_name;
      achievementForm.result.value = item.result;
      achievementForm.event_date.value = item.event_date || '';
      achievementForm.description.value = item.description || '';
      achievementForm.is_published.checked = item.is_published;
      achievementForm.is_featured.checked = Boolean(item.is_featured);
    } else {
      achievementForm.athlete_id.value = $('achievement-filter').value;
    }
    achievementDialog.showModal();
    achievementForm.athlete_id.focus();
  }

  $('add-achievement').addEventListener('click', () => openAchievementForm());

  achievementForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const errorBox = $('achievement-form-error');
    errorBox.textContent = '';

    const required = [
      [achievementForm.athlete_id, 'Тамирчнаа сонгоно уу.'],
      [achievementForm.tournament_name, 'Тэмцээний нэрийг оруулна уу.'],
      [achievementForm.result, 'Үр дүнг оруулна уу.'],
    ];
    for (const [field, text] of required) {
      if (field.value.trim() === '') {
        field.focus();
        errorBox.textContent = text;
        return;
      }
    }

    const record = {
      athlete_id: achievementForm.athlete_id.value,
      tournament_name: achievementForm.tournament_name.value.trim(),
      result: achievementForm.result.value.trim(),
      event_date: achievementForm.event_date.value || null,
      description: emptyToNull(achievementForm.description.value),
      is_published: achievementForm.is_published.checked,
      is_featured: achievementForm.is_featured.checked,
    };

    // Нэг тамирчинд 3-аас олон гол амжилт байвал карт ачаалалтай болно.
    const otherFeatured = featuredOf(record.athlete_id).filter(
      (item) => item.id !== editingAchievement?.id,
    );
    if (record.is_featured && otherFeatured.length >= HIGHLIGHT_LIMIT) {
      achievementForm.is_featured.focus();
      errorBox.textContent = `${athleteName(record.athlete_id)} аль хэдийн ${HIGHLIGHT_LIMIT} гол амжилттай. Эхлээд аль нэгийг нь хасна уу.`;
      return;
    }

    await withBusy($('achievement-save'), async () => {
      try {
        if (editingAchievement) await Backend.update('achievements', editingAchievement.id, record);
        else await Backend.insert('achievements', record);
        savedFromSiteLink = true;
        achievementDialog.close();
        await reload();
        showStatus(
          `Амжилт хадгалагдлаа — ${record.is_published ? 'нийтлэгдсэн' : 'ноорог (олон нийтэд харагдахгүй)'}.`,
        );
      } catch (error) {
        errorBox.textContent = error.message;
        if (error.status === 401) {
          achievementDialog.close();
          showError(error);
        }
      }
    });
  });

  async function deleteAchievement(item) {
    const confirmed = await confirmDelete(
      `«${item.result} — ${item.tournament_name}» (${athleteName(item.athlete_id)}) амжилт бүрмөсөн устана. Үүнийг буцаах боломжгүй.`,
    );
    if (!confirmed) return;
    try {
      await Backend.remove('achievements', item.id);
      await reload();
      showStatus('Амжилт устгагдлаа.');
    } catch (error) {
      showError(error);
    }
  }

  /* 5. Бүртгэл, төлбөр (8 хичээлийн багц) ---------------------------------- */

  /*
    Нэг төлбөр = 8 хичээл (payments.lessons). Ирц бүртгэсэн хичээл бүр (ирсэн, тасалсан,
    чөлөөтэй аль нь ч) хүүхдийн хичээлээс нэгийг хасна. Үлдсэн нь 0 болоход дараагийн
    төлбөр төлөх ёстой.
  */
  const STATUSES = ['Шинэ', 'Идэвхтэй', 'Түр зогссон', 'Гарсан'];
  const FEES = (typeof CLUB !== 'undefined' && CLUB.feeBySchool) || { 14: 100000, other: 250000 };
  const UPPER_SHIFTS = (typeof CLUB !== 'undefined' && CLUB.feeUpperShifts) || ['12:00–13:30', '14:00–16:00'];
  const UPPER_FEE = (typeof CLUB !== 'undefined' && CLUB.feeUpperAmount) || 150000;
  // Сервер дээрх public.club_fee(school_type, shift)-тэй ижил.
  const feeFor = (school, shift) => (school === '14' && UPPER_SHIFTS.includes(shift) ? UPPER_FEE : FEES[school]);
  const LESSONS_PER_PAYMENT = 8;
  const LOW_LESSONS = 2; // Ийм буюу цөөн хичээл үлдвэл «Төлбөр» товч гарна.
  const SHIFT_ORDER = (typeof CLUB !== 'undefined' && CLUB.slots?.length
    ? CLUB.slots.map((slot) => `${slot.start}–${slot.end}`)
    : ['10:00–11:00', '11:00–12:00', '12:00–13:30', '14:00–16:00']);
  const SHIFT_CAPACITY = (typeof CLUB !== 'undefined' && CLUB.capacity) || 20;
  // 2026-11-28-ны хичээл хуучин хуваариар (10:00–11:30 гэх мэт) бүртгэгдсэн. Журналд огноогоор нь харуулна.
  const isLegacySession = (session) => !SHIFT_ORDER.includes(session.shift);


  const today = () =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ulaanbaatar' }).format(new Date());
  const dateLabel = (iso) => (iso ? String(iso).slice(0, 10).replace(/-/g, '.') : '');
  const money = (n) => `${Number(n).toLocaleString('en-US')}₮`;
  const ageOf = (birth) => {
    const [ty, tm, td] = today().split('-').map(Number);
    const [by, bm, bd] = birth.split('-').map(Number);
    return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
  };
  // Эцэг эхэд зааварласан гүйлгээний утга: хүүхдийн овог нэр + утас.
  const transferRef = (r) => `${r.child_name} ${r.parent_phone || ''}`.trim();
  const byName = (a, b) => a.child_name.localeCompare(b.child_name, 'mn');

  const paymentsOf = (r) =>
    payments
      .filter((p) => p.registration_id === r.id)
      .sort((x, y) => (x.confirmed_at || '').localeCompare(y.confirmed_at || ''));
  const boughtOf = (r) => paymentsOf(r).reduce((sum, p) => sum + (p.lessons || LESSONS_PER_PAYMENT), 0);
  const usedOf = (r) => attendance.filter((a) => a.registration_id === r.id).length;
  const leftOf = (r) => boughtOf(r) - usedOf(r);
  const isExempt = (r) => Boolean(r.fee_exempt); // багшийн хүүхэд гэх мэт, төлбөргүй
  const hasLessons = (r) => isExempt(r) || leftOf(r) > 0;
  const needsPayment = (r) => !isExempt(r) && leftOf(r) <= LOW_LESSONS;

  /* Ээлжийн товч (бүртгэл, ирц хоёуланд) */

  function shiftButton(shift, selected, lines, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'shift-tab';
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', String(selected));
    button.append(createElement('strong', shift));
    lines.forEach(([text, className]) => button.append(createElement('span', text, className || '')));
    button.addEventListener('click', onClick);
    return button;
  }

  /* Бүртгэлийн хүснэгт ---------------------------------------------------- */

  let currentShift = SHIFT_ORDER[0];
  const showLeft = () => $('reg-left').checked;
  const inShift = (shift) =>
    registrations.filter((r) => r.shift === shift && (showLeft() || r.status !== 'Гарсан'));

  function renderShiftTabs() {
    $('shift-tabs').replaceChildren(
      ...SHIFT_ORDER.map((shift) => {
        const list = inShift(shift);
        const ok = list.filter(hasLessons).length;
        const due = list.length - ok;
        const seats = registrations.filter((r) => r.shift === shift && r.status !== 'Гарсан').length;
        return shiftButton(
          shift,
          shift === currentShift,
          [
            [`${seats}/${SHIFT_CAPACITY} хүүхэд`, seats >= SHIFT_CAPACITY ? 'is-due' : ''],
            [`Төлсөн ${ok}, төлөх ${due}`, due > 0 ? 'is-due' : ''],
          ],
          () => {
            currentShift = shift;
            renderRegistrations();
          },
        );
      }),
    );
  }

  function visibleRegistrations() {
    const query = $('reg-search').value.trim().toLowerCase();
    // Хайлт бичсэн бол бүх ээлжээс хайна.
    const base = query
      ? registrations.filter((r) => showLeft() || r.status !== 'Гарсан')
      : inShift(currentShift);
    return base
      .filter((r) => !$('reg-unpaid').checked || needsPayment(r))
      .filter(
        (r) =>
          !query ||
          [r.child_name, r.parent_name, r.parent_phone].some((v) => (v || '').toLowerCase().includes(query)),
      )
      .sort(byName);
  }

  function paymentCell(r) {
    const td = document.createElement('td');
    const bought = boughtOf(r);
    const left = leftOf(r);
    if (isExempt(r)) {
      td.append(createElement('span', 'Төлбөргүй', 'pay-pill is-paid'), createElement('small', `${usedOf(r)} хичээл суусан`));
    } else if (bought === 0) {
      td.append(createElement('span', 'Төлөөгүй', 'pay-pill is-unpaid'), createElement('small', money(r.monthly_fee)));
      if (canRemoveUnpaid(r)) td.append(removeUnpaidButton(r));
    } else if (left <= 0) {
      td.append(
        createElement('span', 'Төлөх болсон', 'pay-pill is-due'),
        createElement('small', left < 0 ? `${-left} хичээл өртэй` : '8 хичээл дууссан'),
      );
      if (canRemoveUnpaid(r)) td.append(removeUnpaidButton(r));
    } else {
      td.append(
        createElement('span', 'Төлсөн', `pay-pill ${left <= LOW_LESSONS ? 'is-low' : 'is-paid'}`),
        createElement('small', `${left} хичээл үлдсэн`),
      );
    }
    return td;
  }

  function renderRegistrations() {
    renderShiftTabs();
    renderRemoved();
    const visible = visibleRegistrations();
    const query = $('reg-search').value.trim();

    if (visible.length === 0) {
      const tr = document.createElement('tr');
      const td = createElement(
        'td',
        registrations.length === 0
          ? 'Одоогоор бүртгэл ирээгүй байна.'
          : query
            ? 'Хайлтад тохирох хүүхэд олдсонгүй.'
            : 'Энэ ээлжид харуулах хүүхэд алга.',
        'reg-empty',
      );
      td.colSpan = 7;
      tr.append(td);
      return $('reg-rows').replaceChildren(tr);
    }

    $('reg-rows').replaceChildren(
      ...visible.map((r, i) => {
        const tr = document.createElement('tr');
        if (r.status === 'Гарсан' || r.status === 'Түр зогссон') tr.className = 'is-inactive';

        const name = document.createElement('td');
        const open = createElement('button', r.child_name, 'prof-link');
        open.type = 'button';
        open.title = 'Профайл нээх';
        open.addEventListener('click', () => openProfile(r));
        name.append(open);
        const sub = [];
        if (query) sub.push(r.shift);
        if (r.school_type === 'other') sub.push('Бусад сургууль');
        if (r.status !== 'Идэвхтэй') sub.push(r.status);
        if (sub.length) name.append(createElement('small', sub.join(', ')));

        const phone = document.createElement('td');
        if (r.parent_phone) {
          const link = createElement('a', r.parent_phone);
          link.href = 'tel:+976' + r.parent_phone;
          phone.append(link);
        } else {
          phone.append(createElement('span', 'Утасгүй', 'muted'));
        }
        phone.append(createElement('small', r.parent_name));

        const actions = createElement('td', null, 'reg-actions');
        if (needsPayment(r)) {
          actions.append(createButton('Төлбөр', 'button gold small', () => openPaymentForm(r)));
        }
        actions.append(createButton('Ээлж', 'admin-button small', () => openShiftForm(r)));
        actions.append(createButton('Засах', 'admin-button small', () => openRegistrationForm(r)));

        tr.append(
          createElement('td', String(i + 1), 'reg-num'),
          name,
          createElement('td', r.school_grade || ''),
          createElement('td', r.birth_date ? String(ageOf(r.birth_date)) : ''),
          phone,
          paymentCell(r),
          actions,
        );
        return tr;
      }),
    );
    if (profileTarget && !$('panel-profile').hidden) renderProfile();
  }

  /* Эцэг эхэд хүргэх мэдээлэл ---------------------------------------------- */

  const newsDialog = $('news-dialog');
  const newsForm = $('news-form');
  let editingNews = null;

  function renderNews() {
    const live = news.filter((n) => n.is_published).length;
    $('news-count').textContent = news.length
      ? `Нийт ${news.length} мэдээлэл, үүнээс ${live} нь сайтад нийтлэгдсэн.`
      : '';
    if (news.length === 0) {
      return $('news-rows').replaceChildren(
        createElement('li', 'Одоогоор мэдээлэл алга. «+ Шинэ мэдээлэл» товчоор нэмнэ үү.', 'admin-empty'),
      );
    }
    $('news-rows').replaceChildren(
      ...news.map((item) => {
        const row = createElement('li', null, 'admin-row');
        const info = document.createElement('div');
        info.append(createElement('strong', item.title));
        info.append(createElement('p', `${dateLabel(item.publish_on)} · ${item.category}`, 'admin-hint'));
        const preview = item.body.length > 180 ? item.body.slice(0, 180).trimEnd() + '…' : item.body;
        info.append(createElement('p', preview, 'news-preview'));
        const badges = createElement('p', null, 'admin-badges');
        const future = item.publish_on > today();
        badges.append(
          item.is_published
            ? future
              ? badge(`${dateLabel(item.publish_on)}-нд гарна`, 'is-warn')
              : badge('Нийтэлсэн', 'is-live')
            : badge('Ноорог', 'is-draft'),
        );
        if (item.pinned) badges.append(badge('Дээр тогтоосон', 'is-ok'));
        info.append(badges);

        const actions = createElement('div', null, 'admin-row-actions');
        actions.append(
          createButton('Засах', 'admin-button', () => openNewsForm(item)),
          createButton(item.is_published ? 'Нийтлэхээ болих' : 'Нийтлэх', 'admin-button', (event) =>
            withBusy(event.currentTarget, async () => {
              try {
                Object.assign(item, await Backend.update('announcements', item.id, { is_published: !item.is_published, updated_at: new Date().toISOString() }));
                renderNews();
                showStatus(item.is_published ? 'Нийтлэгдлээ. Сайт дээр харагдана.' : 'Нийтлэхээ болилоо.');
              } catch (error) {
                showError(error);
              }
            }),
          ),
          createButton('Устгах', 'admin-button is-danger', () => deleteNews(item)),
        );
        row.append(info, actions);
        return row;
      }),
    );
  }

  function updateNewsCount() {
    const n = $('news-body').value.length;
    $('news-body-count').textContent = `${n} / 5000 тэмдэгт`;
  }

  function openNewsForm(item = null) {
    editingNews = item;
    newsForm.reset();
    $('news-form-error').textContent = '';
    $('news-dialog-title').textContent = item ? 'Мэдээлэл засах' : 'Шинэ мэдээлэл';
    $('news-title').value = item ? item.title : '';
    $('news-category').value = item ? item.category : 'Ерөнхий';
    $('news-date').value = item ? item.publish_on : today();
    $('news-body').value = item ? item.body : '';
    $('news-published').checked = item ? item.is_published : true;
    $('news-pinned').checked = item ? item.pinned : false;
    updateNewsCount();
    newsDialog.showModal();
    $('news-title').focus();
  }

  async function deleteNews(item) {
    const ok = await confirmDelete(`«${item.title}» мэдээлэл бүрмөсөн устана. Үүнийг буцаах боломжгүй.`);
    if (!ok) return;
    try {
      await Backend.remove('announcements', item.id);
      news = news.filter((n) => n !== item);
      renderNews();
      showStatus('Мэдээлэл устлаа.');
    } catch (error) {
      showError(error);
    }
  }

  $('add-news').addEventListener('click', () => openNewsForm());
  $('news-body').addEventListener('input', updateNewsCount);

  newsForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const errorBox = $('news-form-error');
    errorBox.textContent = '';
    const row = {
      title: $('news-title').value.trim(),
      category: $('news-category').value,
      publish_on: $('news-date').value,
      body: $('news-body').value.replace(/\r\n/g, '\n').trim(),
      is_published: $('news-published').checked,
      pinned: $('news-pinned').checked,
    };
    if (!row.title) return (errorBox.textContent = 'Гарчгаа бичнэ үү.');
    if (!row.body) return (errorBox.textContent = 'Мэдээллээ бичнэ үү.');
    if (!row.publish_on) return (errorBox.textContent = 'Огноогоо сонгоно уу.');
    await withBusy($('news-save'), async () => {
      try {
        if (editingNews) {
          Object.assign(editingNews, await Backend.update('announcements', editingNews.id, { ...row, updated_at: new Date().toISOString() }));
        } else {
          news.push(await Backend.insert('announcements', row));
        }
        news.sort(
          (a, b) =>
            Number(b.pinned) - Number(a.pinned) ||
            b.publish_on.localeCompare(a.publish_on) ||
            String(b.created_at).localeCompare(String(a.created_at)),
        );
        newsDialog.close();
        renderNews();
        showStatus(row.is_published ? 'Хадгалагдлаа. Сайт дээр харагдана.' : 'Ноорог болж хадгалагдлаа.');
      } catch (error) {
        errorBox.textContent = error?.message || 'Хадгалж чадсангүй.';
      }
    });
  });

  /* Ээлж солих ------------------------------------------------------------- */

  const shiftDialog = $('shift-dialog');
  let shiftTarget = null;

  const shiftLabel = (shift) => {
    const slot = (typeof CLUB !== 'undefined' ? CLUB.slots : []).find((x) => `${x.start}–${x.end}` === shift);
    return slot ? slot.who : '';
  };

  function updateShiftFeeNote() {
    const chosen = shiftForm.querySelector('input[name="new-shift"]:checked');
    const note = $('shift-fee-note');
    if (!chosen || !shiftTarget) return (note.textContent = '');
    if (isExempt(shiftTarget)) return (note.textContent = 'Төлбөрөөс чөлөөлөгдсөн хүүхэд.');
    const fee = feeFor(shiftTarget.school_type, chosen.value);
    note.textContent =
      fee === Number(shiftTarget.monthly_fee)
        ? `Төлбөр өөрчлөгдөхгүй: ${money(fee)} / 8 хичээл.`
        : `Дараагийн төлбөр ${money(shiftTarget.monthly_fee)} → ${money(fee)} болно. Одоо төлсөн хичээлүүд нь хэвээр.`;
  }

  const shiftForm = $('shift-form');

  function openShiftForm(r) {
    shiftTarget = r;
    $('shift-form-error').textContent = '';
    $('shift-dialog-who').textContent = `${r.child_name} · ${r.school_grade || ''} анги · одоо ${r.shift}`;
    const box = $('shift-options');
    box.replaceChildren(
      ...SHIFT_ORDER.map((shift) => {
        const taken = seatsTaken(shift);
        const label = createElement('label', null, 'shift-option');
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = 'new-shift';
        input.value = shift;
        input.checked = shift === r.shift;
        input.addEventListener('change', updateShiftFeeNote);
        const text = createElement('span');
        text.append(createElement('strong', shift), createElement('small', shiftLabel(shift)));
        const full = taken >= SHIFT_CAPACITY && shift !== r.shift;
        const seats = createElement(
          'span',
          shift === r.shift ? 'Одоогийн ээлж' : full ? `Дүүрсэн ${taken}/${SHIFT_CAPACITY}` : `${taken}/${SHIFT_CAPACITY}`,
          `shift-seats${full ? ' is-full' : ''}`,
        );
        label.append(input, text, seats);
        return label;
      }),
    );
    updateShiftFeeNote();
    shiftDialog.showModal();
  }

  shiftForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const r = shiftTarget;
    const chosen = shiftForm.querySelector('input[name="new-shift"]:checked');
    const errorBox = $('shift-form-error');
    errorBox.textContent = '';
    if (!r || !chosen) return (errorBox.textContent = 'Шинэ ээлжээ сонгоно уу.');
    if (chosen.value === r.shift) return shiftDialog.close();
    const taken = seatsTaken(chosen.value);
    if (taken >= SHIFT_CAPACITY) {
      const ok = await confirmDelete(
        `${chosen.value} ээлж дүүрсэн (${taken}/${SHIFT_CAPACITY}). Хязгаараас давуулж оруулах уу?`,
        { title: 'Ээлж дүүрсэн байна', yes: 'Тийм, оруулах' },
      );
      if (!ok) return;
    }
    const from = r.shift;
    await withBusy($('shift-save'), async () => {
      try {
        const patch = { shift: chosen.value };
        if (!isExempt(r) && (r.school_type === '14' || r.school_type === 'other')) {
          patch.monthly_fee = feeFor(r.school_type, chosen.value);
        }
        const note = [r.admin_note, `${today()}: ээлж ${from} → ${chosen.value}`].filter(Boolean).join(' | ');
        patch.admin_note = note;
        Object.assign(r, await Backend.update('registrations', r.id, patch));
        shiftDialog.close();
        showStatus(`${r.child_name}: ээлж ${from} → ${r.shift} болж солигдлоо.`);
        renderRegistrations();
        renderAttendance();
      } catch (error) {
        errorBox.textContent = error?.message || 'Ээлж сольж чадсангүй.';
      }
    });
  });

  /* Өөрчлөлтийн түүх ------------------------------------------------------- */

  const AUDIT_PAGE = 200;
  let auditRows = [];
  let auditDone = false;

  const FIELD_LABEL = {
    child_name: 'Нэр', school_grade: 'Анги', birth_date: 'Төрсөн огноо', parent_name: 'Эцэг эх',
    parent_phone: 'Утас', shift: 'Ээлж', status: 'Төлөв', monthly_fee: 'Төлбөр', school_type: 'Сургууль',
    admin_note: 'Тэмдэглэл', start_date: 'Эхэлсэн өдөр', fee_exempt: 'Төлбөрөөс чөлөөлөгдсөн',
    removed_reason: 'Хасагдсан шалтгаан', removed_on: 'Хасагдсан өдөр', amount: 'Дүн', paid_on: 'Төлсөн өдөр',
    bank_ref: 'Гүйлгээний утга', note: 'Тэмдэглэл', lessons: 'Хичээл', period_start: 'Эхлэх өдөр',
    title: 'Гарчиг', body: 'Мэдээлэл', category: 'Төрөл', pinned: 'Дээр тогтоосон', is_published: 'Нийтэлсэн',
    publish_on: 'Огноо', full_name: 'Нэр', grade: 'Анги', national_title: 'Зэрэг', national_rating: 'Үнэлгээ',
    tournament_name: 'Тэмцээн', result: 'Үр дүн', event_date: 'Огноо', description: 'Тайлбар',
  };
  const HIDDEN_FIELDS = new Set(['id', 'created_at', 'updated_at', 'confirmed_at', 'confirmed_by', 'marked_by',
    'marked_at', 'created_by', 'registration_id', 'session_id', 'athlete_id', 'consent_data', 'ref_code']);

  const fmtValue = (key, v) => {
    if (v === null || v === undefined || v === '') return '—';
    if (typeof v === 'boolean') return v ? 'Тийм' : 'Үгүй';
    if (key === 'monthly_fee' || key === 'amount') return money(v);
    const text = String(v);
    return text.length > 80 ? text.slice(0, 80) + '…' : text;
  };

  function auditSentence(e) {
    const c = e.changes || {};
    const subj = e.subject || '';
    const ch = (k) => Array.isArray(c[k]) ? c[k] : null;
    switch (e.table_name) {
      case 'attendance':
        return e.action === 'DELETE' ? `Ирц устгасан: ${subj}` : e.action === 'INSERT' ? `Ирц тэмдэглэсэн: ${subj}` : `Ирц зассан: ${subj}`;
      case 'class_sessions':
        return e.action === 'DELETE' ? `Хичээлийн өдрийг устгасан: ${subj}` : e.action === 'INSERT' ? `Хичээл эхлүүлсэн: ${subj}` : `Хичээл зассан: ${subj}`;
      case 'payments':
        if (e.action === 'INSERT') return `Төлбөр бүртгэсэн: ${subj} — ${money(c.amount)}`;
        return e.action === 'DELETE' ? `Төлбөр устгасан: ${subj} — ${money(c.amount)}` : `Төлбөр зассан: ${subj}`;
      case 'registrations': {
        if (e.action === 'INSERT') return e.actor_kind === 'site' ? `Сайтаар бүртгүүлсэн: ${subj}` : `Хүүхэд нэмсэн: ${subj}`;
        if (e.action === 'DELETE') return `Бүртгэл устгасан: ${subj}`;
        const st = ch('status');
        if (st && st[1] === 'Гарсан') return `Бүртгэлээс хассан: ${subj}${c.removed_reason?.[1] ? ` (${c.removed_reason[1]})` : ''}`;
        if (st && st[0] === 'Гарсан') return `Бүртгэлд буцааж оруулсан: ${subj}`;
        const sh = ch('shift');
        if (sh) return `Ээлж солисон: ${subj} — ${sh[0]} → ${sh[1]}`;
        return `Хүүхдийн мэдээлэл зассан: ${subj}`;
      }
      case 'announcements': {
        if (e.action === 'INSERT') return `Мэдээ нэмсэн: «${subj}»`;
        if (e.action === 'DELETE') return `Мэдээ устгасан: «${subj}»`;
        const pub = ch('is_published');
        if (pub) return pub[1] ? `Мэдээ нийтэлсэн: «${subj}»` : `Мэдээ нийтлэхээ болисон: «${subj}»`;
        return `Мэдээ зассан: «${subj}»`;
      }
      case 'athletes':
        return { INSERT: 'Тамирчин нэмсэн', UPDATE: 'Тамирчны мэдээлэл зассан', DELETE: 'Тамирчин устгасан' }[e.action] + `: ${subj}`;
      case 'achievements':
        return { INSERT: 'Амжилт нэмсэн', UPDATE: 'Амжилт зассан', DELETE: 'Амжилт устгасан' }[e.action] + `: ${subj}`;
      default:
        return `${e.table_name} ${e.action}`;
    }
  }

  const actorText = (e) =>
    e.actor_kind === 'admin' ? e.actor_email || 'Админ' : e.actor_kind === 'site' ? 'Сайтаар (эцэг эх)' : 'Систем';

  const timeText = (iso) =>
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ulaanbaatar', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
  const dayKey = (iso) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ulaanbaatar' }).format(new Date(iso));

  function renderAudit() {
    const who = $('audit-who').value;
    const type = $('audit-type').value;
    const q = $('audit-search').value.trim().toLowerCase();
    const list = auditRows.filter((e) => {
      if (who && actorText(e) !== who) return false;
      if (type === 'attendance' && !['attendance', 'class_sessions'].includes(e.table_name)) return false;
      if (type === 'athletes' && !['athletes', 'achievements'].includes(e.table_name)) return false;
      if (type && !['attendance', 'athletes'].includes(type) && e.table_name !== type) return false;
      if (q && !(e.subject || '').toLowerCase().includes(q)) return false;
      return true;
    });

    // «Хэн» сонголтыг шинэчлэх
    const people = [...new Set(auditRows.map(actorText))].sort();
    const whoSel = $('audit-who');
    const current = whoSel.value;
    whoSel.replaceChildren(new Option('Бүгд', ''), ...people.map((p) => new Option(p, p)));
    whoSel.value = people.includes(current) ? current : '';

    $('audit-count').textContent = auditRows.length
      ? `${list.length} өөрчлөлт харагдаж байна (сүүлийн ${auditRows.length}-аас).`
      : 'Одоогоор бүртгэгдсэн өөрчлөлт алга. Энэ хэсэг 2026-12-29-нөөс хойших өөрчлөлтийг харуулна.';

    const groups = new Map();
    list.forEach((e) => {
      const d = dayKey(e.at);
      if (!groups.has(d)) groups.set(d, []);
      groups.get(d).push(e);
    });
    $('audit-list').replaceChildren(
      ...[...groups].map(([day, items]) => {
        const box = createElement('section', null, 'audit-day');
        box.append(createElement('h3', `${dateLabel(day)}, ${WEEKDAYS[weekday(day)]}`, 'audit-day-title'));
        const ul = createElement('ul', null, 'audit-items');
        items.forEach((e) => {
          const li = createElement('li', null, `audit-item is-${e.table_name}`);
          const head = createElement('div', null, 'audit-head');
          head.append(
            createElement('time', timeText(e.at), 'audit-time'),
            createElement('span', auditSentence(e), 'audit-text'),
            createElement('span', actorText(e), `audit-who is-${e.actor_kind}`),
          );
          li.append(head);
          if (e.action === 'UPDATE' && e.changes) {
            const keys = Object.keys(e.changes).filter((k) => !HIDDEN_FIELDS.has(k));
            if (keys.length) {
              const dl = createElement('dl', null, 'audit-diff');
              keys.forEach((k) => {
                const [a, b] = e.changes[k];
                dl.append(createElement('dt', FIELD_LABEL[k] || k), createElement('dd', `${fmtValue(k, a)} → ${fmtValue(k, b)}`));
              });
              li.append(dl);
            }
          }
          ul.append(li);
        });
        box.append(ul);
        return box;
      }),
    );
    $('audit-more').hidden = auditDone || list.length === 0;
  }

  async function loadAudit({ more = false } = {}) {
    try {
      const before = more && auditRows.length ? `&id=lt.${auditRows[auditRows.length - 1].id}` : '';
      const rows = await Backend.list('admin_audit', `select=*&order=id.desc&limit=${AUDIT_PAGE}${before}`);
      auditRows = more ? auditRows.concat(rows) : rows;
      auditDone = rows.length < AUDIT_PAGE;
      renderAudit();
    } catch (error) {
      showError(error);
    }
  }

  $('audit-refresh').addEventListener('click', () => loadAudit());
  $('audit-more').addEventListener('click', () => loadAudit({ more: true }));
  ['audit-who', 'audit-type'].forEach((id) => $(id).addEventListener('change', renderAudit));
  $('audit-search').addEventListener('input', renderAudit);

  /* Хасагдсан хүүхдүүд ----------------------------------------------------- */

  const UNPAID_REASON = 'Төлбөр баталгаажаагүй';
  const isUnpaidRemoved = (r) => r.status === 'Гарсан' && r.removed_reason === UNPAID_REASON;
  // Төлбөр огт төлөөгүй, нэг ч ирцгүй, төлбөрөөс чөлөөлөгдөөгүй идэвхтэй бүртгэл.
  const sweepCandidates = () =>
    registrations.filter(
      (r) => (r.status === 'Шинэ' || r.status === 'Идэвхтэй') && !isExempt(r) && boughtOf(r) === 0 && usedOf(r) === 0,
    );
  const seatsTaken = (shift) => registrations.filter((r) => r.shift === shift && r.status !== 'Гарсан').length;

  function removedRow(r, i, extra, actions) {
    const tr = document.createElement('tr');
    const name = document.createElement('td');
    const open = createElement('button', r.child_name, 'prof-link');
    open.type = 'button';
    open.title = 'Профайл нээх';
    open.addEventListener('click', () => openProfile(r));
    name.append(open, createElement('small', `${r.ref_code} · бүртгүүлсэн ${dateLabel(r.created_at)}`));
    const phone = document.createElement('td');
    if (r.parent_phone) {
      const link = createElement('a', r.parent_phone);
      link.href = 'tel:+976' + r.parent_phone;
      phone.append(link);
    } else {
      phone.append(createElement('span', 'Утасгүй', 'muted'));
    }
    if (r.parent_name) phone.append(createElement('small', r.parent_name));
    const act = createElement('td', null, 'reg-actions');
    act.append(...actions);
    tr.append(
      createElement('td', String(i + 1), 'reg-num'),
      name,
      createElement('td', r.school_grade || ''),
      createElement('td', r.shift || ''),
      phone,
      extra,
      act,
    );
    return tr;
  }

  function emptyRow(text) {
    const tr = document.createElement('tr');
    const td = createElement('td', text, 'reg-empty');
    td.colSpan = 7;
    tr.append(td);
    return tr;
  }

  function renderRemoved() {
    const query = $('removed-search').value.trim().toLowerCase();
    const match = (r) =>
      !query || [r.child_name, r.parent_name, r.parent_phone, r.ref_code].some((v) => (v || '').toLowerCase().includes(query));
    const order = (a, b) =>
      SHIFT_ORDER.indexOf(a.shift) - SHIFT_ORDER.indexOf(b.shift) || byName(a, b);

    const unpaid = registrations.filter((r) => isUnpaidRemoved(r) && match(r)).sort(order);
    const other = registrations.filter((r) => r.status === 'Гарсан' && !isUnpaidRemoved(r) && match(r)).sort(order);
    const total = registrations.filter(isUnpaidRemoved).length;
    const waiting = sweepCandidates().length;

    $('removed-count').textContent =
      `Төлбөр баталгаажаагүй учраас хасагдсан: ${total} хүүхэд. ` +
      (waiting ? `Одоо төлбөр төлөөгүй, ирцгүй ${waiting} хүүхэд бүртгэлтэй байна.` : 'Төлөөгүй, ирцгүй идэвхтэй хүүхэд алга.');
    $('removed-sweep').disabled = waiting === 0;

    $('removed-rows').replaceChildren(
      ...(unpaid.length
        ? unpaid.map((r, i) => {
            const when = document.createElement('td');
            when.append(
              createElement('span', 'Төлбөр баталгаажаагүй', 'pay-pill is-unpaid'),
              createElement('small', r.removed_on ? dateLabel(r.removed_on) : ''),
            );
            return removedRow(r, i, when, [
              createButton('Буцааж оруулах', 'button gold small', () => restoreRegistration(r)),
            ]);
          })
        : [emptyRow(query ? 'Хайлтад тохирох хүүхэд олдсонгүй.' : 'Төлбөрөөс болж хасагдсан хүүхэд алга.')]),
    );

    $('left-rows').replaceChildren(
      ...(other.length
        ? other.map((r, i) => {
            const note = document.createElement('td');
            note.append(
              createElement('span', r.removed_reason || 'Гарсан', 'pay-pill'),
              createElement('small', r.admin_note || ''),
            );
            return removedRow(r, i, note, [
              createButton('Буцааж оруулах', 'admin-button small', () => restoreRegistration(r)),
            ]);
          })
        : [emptyRow(query ? 'Хайлтад тохирох хүүхэд олдсонгүй.' : 'Бусад шалтгаанаар гарсан хүүхэд алга.')]),
    );
  }

  // Төлбөр төлөөгүй (эсвэл 8 хичээл дуусаад дараагийнхаа төлбөрийг төлөөгүй) хүүхдийг хасах.
  const canRemoveUnpaid = (r) => r.status !== 'Гарсан' && !isExempt(r) && (boughtOf(r) === 0 || leftOf(r) <= 0);

  function removeUnpaidButton(r, className = 'pill-remove') {
    const button = createButton('Хасах', className, () => removeUnpaid(r));
    button.title = 'Төлбөр төлөөгүй учраас бүртгэлээс хасах';
    button.setAttribute('aria-label', `${r.child_name}: төлбөр төлөөгүй учраас хасах`);
    return button;
  }

  async function removeUnpaid(r) {
    const ok = await confirmDelete(
      `${r.child_name}-г (${r.shift}) төлбөр төлөөгүй учраас бүртгэлээс хасах уу? ` +
        'Ирцийн түүх нь хадгалагдана. Төлбөрөө төлвөл «Хасагдсан» хэсгээс буцааж оруулна.',
      { title: 'Бүртгэлээс хасах уу?', yes: 'Тийм, хасах' },
    );
    if (!ok) return;
    try {
      const note = [r.admin_note, `${today()}: төлбөр төлөөгүй учраас хасав`].filter(Boolean).join(' | ');
      Object.assign(
        r,
        await Backend.update('registrations', r.id, {
          status: 'Гарсан',
          removed_reason: UNPAID_REASON,
          removed_on: today(),
          admin_note: note,
        }),
      );
      showStatus(`${r.child_name} төлбөр төлөөгүй учраас бүртгэлээс хасагдлаа. «Хасагдсан» хэсэгт харагдана.`);
      renderRegistrations();
      renderAttendance();
    } catch (error) {
      showError(error);
    }
  }

  async function restoreRegistration(r) {
    const taken = seatsTaken(r.shift);
    if (taken >= SHIFT_CAPACITY) {
      return showError(
        new Error(`${r.shift} ээлж дүүрсэн (${taken}/${SHIFT_CAPACITY}). Эхлээд өөр ээлж сонгож «Засах»-аас шилжүүлнэ үү.`),
      );
    }
    const ok = await confirmDelete(
      `${r.child_name}-г ${r.shift} ээлжид буцааж оруулах уу? Одоо ${taken}/${SHIFT_CAPACITY} хүүхэдтэй.`,
      { title: 'Буцааж оруулах уу?', yes: 'Тийм, оруулах' },
    );
    if (!ok) return;
    try {
      Object.assign(
        r,
        await Backend.update('registrations', r.id, { status: 'Шинэ', removed_reason: null, removed_on: null }),
      );
      showStatus(`${r.child_name} ${r.shift} ээлжид буцаж орлоо.`);
      renderRegistrations();
      renderAttendance();
    } catch (error) {
      showError(error);
    }
  }

  $('removed-search').addEventListener('input', renderRemoved);
  $('removed-sweep').addEventListener('click', async () => {
    const list = sweepCandidates();
    if (!list.length) return;
    const ok = await confirmDelete(
      `Төлбөр төлөөгүй, нэг ч хичээлд ирээгүй ${list.length} хүүхдийг бүртгэлээс хасах уу? ` +
        `Тэд «Хасагдсан» хэсэгт үлдэх ба дараа нь буцааж оруулж болно: ` +
        list.map((r) => r.child_name).sort((a, b) => a.localeCompare(b, 'mn')).join(', '),
      { title: 'Бүртгэлээс хасах уу?', yes: 'Тийм, хасах' },
    );
    if (!ok) return;
    await withBusy($('removed-sweep'), async () => {
      let done = 0;
      try {
        for (const r of list) {
          const note = [r.admin_note, `${today()}: төлбөр баталгаажаагүй тул хасав`].filter(Boolean).join(' | ');
          Object.assign(
            r,
            await Backend.update('registrations', r.id, {
              status: 'Гарсан',
              removed_reason: UNPAID_REASON,
              removed_on: today(),
              admin_note: note,
            }),
          );
          done += 1;
        }
        showStatus(`${done} хүүхдийг бүртгэлээс хаслаа.`);
      } catch (error) {
        showError(error);
      }
      renderRegistrations();
      renderAttendance();
    });
  });

  $('reg-search').addEventListener('input', renderRegistrations);
  $('reg-unpaid').addEventListener('change', renderRegistrations);
  $('reg-left').addEventListener('change', renderRegistrations);

  /* Төлбөр баталгаажуулах цонх */

  const paymentDialog = $('payment-dialog');
  const paymentForm = $('payment-form');
  let paymentTarget = null;

  function openPaymentForm(r) {
    paymentTarget = r;
    paymentForm.reset();
    $('payment-form-error').textContent = '';
    const left = leftOf(r);
    $('payment-who').textContent =
      `${r.child_name}, ээлж ${r.shift}. ` +
      (boughtOf(r) === 0 ? 'Анхны төлбөр.' : `Одоо ${Math.max(left, 0)} хичээл үлдсэн.`);
    $('payment-lessons').value = LESSONS_PER_PAYMENT;
    $('payment-amount').value = r.monthly_fee;
    $('payment-date').value = today();
    $('payment-ref').value = transferRef(r);
    paymentDialog.showModal();
    $('payment-date').focus();
  }

  paymentForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const errorBox = $('payment-form-error');
    const lessons = Number($('payment-lessons').value);
    const amount = Number($('payment-amount').value);
    if (!Number.isInteger(lessons) || lessons <= 0) return (errorBox.textContent = 'Хичээлийн тоог зөв бичнэ үү.');
    if (!Number.isInteger(amount) || amount <= 0) return (errorBox.textContent = 'Дүнг зөв бичнэ үү.');

    await withBusy($('payment-save'), async () => {
      try {
        const paidOn = $('payment-date').value || today();
        const saved = await Backend.insert('payments', {
          registration_id: paymentTarget.id,
          period_start: paidOn,
          lessons,
          amount,
          paid_on: paidOn,
          bank_ref: emptyToNull($('payment-ref').value),
          note: emptyToNull($('payment-note').value),
        });
        payments.push(saved);
        // Анх төлбөр төлсөн шинэ бүртгэлийг идэвхтэй болгоно.
        if (paymentTarget.status === 'Шинэ') {
          Object.assign(
            paymentTarget,
            await Backend.update('registrations', paymentTarget.id, { status: 'Идэвхтэй' }),
          );
        }
        paymentDialog.close();
        showStatus(`${paymentTarget.child_name}: төлбөр баталгаажлаа. ${leftOf(paymentTarget)} хичээл үлдсэн.`);
        renderRegistrations();
        renderAttendance();
      } catch (error) {
        errorBox.textContent = error?.message || String(error);
      }
    });
  });

  async function cancelPayment(r, payment) {
    const ok = await confirmDelete(
      `${r.child_name}: ${dateLabel(payment.paid_on || payment.period_start)}-ны ${money(payment.amount)}-ийн төлбөрийн баталгаажуулалтыг цуцлах уу? ${payment.lessons || LESSONS_PER_PAYMENT} хичээл хасагдана.`,
    );
    if (!ok) return;
    try {
      await Backend.remove('payments', payment.id);
      payments = payments.filter((p) => p.id !== payment.id);
      showStatus('Төлбөрийн баталгаажуулалтыг цуцаллаа.');
      renderRegistrations();
      renderAttendance();
    } catch (error) {
      showError(error);
    }
  }

  /* Бүртгэл засах цонх */

  const registrationDialog = $('registration-dialog');
  const registrationForm = $('registration-form');
  let registrationTarget = null;

  function openRegistrationForm(r) {
    registrationTarget = r;
    $('registration-form-error').textContent = '';
    $('registration-who').textContent = `${r.child_name} (${r.ref_code})`;
    $('edit-name').value = r.child_name || '';
    $('edit-grade').value = r.school_grade || '';
    $('edit-birth').value = r.birth_date || '';
    $('edit-parent').value = r.parent_name || '';
    $('edit-phone').value = r.parent_phone || '';
    $('edit-exempt').checked = isExempt(r);
    $('edit-shift').value = r.shift;
    $('edit-school').value = r.school_type;
    $('edit-fee').value = r.monthly_fee;
    $('edit-start').value = r.start_date;
    $('edit-note').value = r.admin_note || '';
    $('edit-status').value = r.status;

    const box = $('edit-payments');
    const paid = paymentsOf(r);
    box.replaceChildren(
      createElement('h3', 'Хичээл, төлбөр'),
      createElement(
        'p',
        `Төлсөн ${boughtOf(r)} хичээл, суусан ${usedOf(r)}, үлдсэн ${leftOf(r)}.`,
        'admin-hint',
      ),
    );
    if (paid.length > 0) {
      const list = document.createElement('ul');
      paid.forEach((p) =>
        list.append(
          createElement(
            'li',
            `${dateLabel(p.paid_on || p.period_start)}: ${money(p.amount)}, ${p.lessons || LESSONS_PER_PAYMENT} хичээл`,
          ),
        ),
      );
      box.append(list);
      box.append(
        createButton('Сүүлийн төлбөрийг цуцлах', 'admin-button small', () => {
          registrationDialog.close();
          cancelPayment(r, paid[paid.length - 1]);
        }),
      );
    }
    box.append(
      createButton('Төлбөр нэмэх', 'admin-button small', () => {
        registrationDialog.close();
        openPaymentForm(r);
      }),
    );
    registrationDialog.showModal();
  }

  // Сургууль солиход стандарт төлбөрийг санал болгоно (гараар өөрчилж болно).
  $('edit-shift').addEventListener('change', () => {
    $('edit-fee').value = feeFor($('edit-school').value, $('edit-shift').value);
  });
  $('edit-school').addEventListener('change', () => {
    $('edit-fee').value = feeFor($('edit-school').value, $('edit-shift').value);
  });

  registrationForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const errorBox = $('registration-form-error');
    const fee = Number($('edit-fee').value);
    if (!Number.isInteger(fee) || fee <= 0) return (errorBox.textContent = 'Төлбөрийн дүнг зөв бичнэ үү.');
    if (!$('edit-start').value) return (errorBox.textContent = 'Бүртгүүлсэн өдрийг сонгоно уу.');
    const childName = $('edit-name').value.trim();
    const parentName = $('edit-parent').value.trim();
    const phone = $('edit-phone').value.replace(/\D/g, '').replace(/^976(?=\d{8}$)/, '');
    if (childName.length < 2) return (errorBox.textContent = 'Хүүхдийн нэрийг бичнэ үү.');
    if (parentName.length < 2) return (errorBox.textContent = 'Эцэг эхийн нэрийг бичнэ үү (мэдэхгүй бол «Тодорхойгүй»).');
    if (phone && !/^\d{8}$/.test(phone)) return (errorBox.textContent = 'Утасны дугаар 8 оронтой байна.');
    if (!$('edit-grade').value.trim()) return (errorBox.textContent = 'Ангийг бичнэ үү.');

    await withBusy($('registration-save'), async () => {
      try {
        Object.assign(
          registrationTarget,
          await Backend.update('registrations', registrationTarget.id, {
            child_name: childName,
            school_grade: $('edit-grade').value.trim(),
            birth_date: $('edit-birth').value || null,
            parent_name: parentName,
            parent_phone: phone || null,
            fee_exempt: $('edit-exempt').checked,
            shift: $('edit-shift').value,
            school_type: $('edit-school').value,
            monthly_fee: fee,
            start_date: $('edit-start').value,
            status: $('edit-status').value,
            admin_note: emptyToNull($('edit-note').value),
            ...($('edit-status').value === 'Гарсан'
              ? registrationTarget.status === 'Гарсан' ? {} : { removed_reason: 'Бусад', removed_on: today() }
              : { removed_reason: null, removed_on: null }),
          }),
        );
        registrationDialog.close();
        showStatus(`${registrationTarget.child_name}: бүртгэл шинэчлэгдлээ.`);
        renderRegistrations();
        renderAttendance();
      } catch (error) {
        errorBox.textContent = error?.message || String(error);
      }
    });
  });

  $('registration-delete').addEventListener('click', () => {
    const r = registrationTarget;
    registrationDialog.close();
    deleteRegistration(r);
  });

  async function deleteRegistration(r) {
    const ok = await confirmDelete(
      `${r.child_name} (${r.ref_code})-ийн бүртгэл, төлбөр, ирцийн бүх бичлэгийг бүрмөсөн устгах уу? Буцаах боломжгүй.`,
    );
    if (!ok) return;
    try {
      await Backend.remove('registrations', r.id);
      registrations = registrations.filter((x) => x.id !== r.id);
      payments = payments.filter((p) => p.registration_id !== r.id);
      attendance = attendance.filter((a) => a.registration_id !== r.id);
      showStatus('Бүртгэлийг устгалаа.');
      renderRegistrations();
      renderAttendance();
    } catch (error) {
      showError(error);
    }
  }

  // Харагдаж буй жагсаалтыг Excel-д нээгдэх CSV болгон татна.
  // Бүх ээлжийн хүүхдийг Excel (.xlsx) файлаар татна. Сонгосон ээлж, хайлтаас үл хамаарна.
  // «Бүх хүүхэд» хуудас + ээлж бүрийн тусдаа хуудас. «Гарсныг харуулах» чагтлаагүй бол гарсан хүүхэд орохгүй.
  $('reg-export').addEventListener('click', () => {
    const columns = [
      { header: '№', width: 5 },
      { header: 'Ээлж', width: 13 },
      { header: 'Хүүхдийн нэр', width: 28 },
      { header: 'Төрсөн өдөр', width: 12 },
      { header: 'Нас', width: 6 },
      { header: 'Сургууль', width: 14 },
      { header: 'Анги', width: 16 },
      { header: 'Шатрын мэдлэг', width: 20 },
      { header: 'Эцэг/эх', width: 22 },
      { header: 'Утас', width: 11 },
      { header: 'Төлөв', width: 12 },
      { header: 'Төлбөрийн дүн', width: 13 },
      { header: 'Төлсөн хичээл', width: 13 },
      { header: 'Суусан', width: 8 },
      { header: 'Үлдсэн', width: 8 },
      { header: 'Сүүлд төлсөн', width: 13 },
      { header: 'Бүртгүүлсэн', width: 12 },
      { header: 'Тэмдэглэл', width: 40 },
    ];
    const rowOf = (r, i) => {
      const paid = paymentsOf(r);
      const last = paid[paid.length - 1];
      return [
        i + 1, r.shift, r.child_name, r.birth_date || '', r.birth_date ? ageOf(r.birth_date) : '',
        r.school_type === '14' ? '14-р сургууль' : 'Бусад', r.school_grade || '', r.experience || '',
        r.parent_name || '', r.parent_phone || '', r.status, Number(r.monthly_fee) || 0,
        boughtOf(r), usedOf(r), leftOf(r), last ? last.paid_on || last.period_start : '',
        (r.created_at || '').slice(0, 10), [r.note, r.admin_note].filter(Boolean).join(' / '),
      ];
    };
    const all = registrations
      .filter((r) => showLeft() || r.status !== 'Гарсан')
      .sort((a, b) => SHIFT_ORDER.indexOf(a.shift) - SHIFT_ORDER.indexOf(b.shift) || byName(a, b));

    const sheets = [{ name: `Бүх хүүхэд (${all.length})`, columns, rows: all.map(rowOf) }];
    SHIFT_ORDER.forEach((shift) => {
      const list = all.filter((r) => r.shift === shift);
      sheets.push({ name: `${shift.replace(/:/g, '.')} (${list.length})`, columns, rows: list.map(rowOf) });
    });

    const blob = MiniXlsx.build(sheets);
    // Файлын нэрэнд цаг оруулж, өмнө татсан файлтай андуурагдахаас сэргийлнэ.
    const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ulaanbaatar', hour: '2-digit', minute: '2-digit' })
      .format(new Date())
      .replace(':', '');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `burtgel-buh-eelj-${today()}-${time}.xlsx`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
    showStatus(`Excel файл татагдлаа: нийт ${all.length} хүүхэд (${SHIFT_ORDER.map((s) => `${s}: ${all.filter((r) => r.shift === s).length}`).join(', ')}).`);
  });

  /* 6. Ирц ----------------------------------------------------------------- */

  /*
    Ирц бүртгэх: ирсэн хүүхдийн нэр дээр дарахад тэр даруй хадгалагдана (хадгалах товчгүй).
    Зөвхөн ирсэн өдрийг бүртгэнэ: 8 удаа ирсний дараа дараагийн төлбөр болно. Ирээгүй өдрийг
    бичихгүй; хичээл болсон ч ирц байхгүй өдрийг «ирээгүй» гэж харуулна (тоологдохгүй).
  */
  const FIRST_CLASS = '2026-11-28'; // Анхны хичээл (Бямба)
  const WEEKDAYS = ['Ням', 'Даваа', 'Мягмар', 'Лхагва', 'Пүрэв', 'Баасан', 'Бямба'];
  const weekday = (iso) => new Date(iso + 'T00:00:00Z').getUTCDay();
  const isClassDay = (iso) => [0, 6].includes(weekday(iso));
  const addDays = (iso, n) => {
    const date = new Date(iso + 'T00:00:00Z');
    date.setUTCDate(date.getUTCDate() + n);
    return date.toISOString().slice(0, 10);
  };
  const shortDate = (iso) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
  const normal = (t) => (t || '').toLowerCase().replace(/[^а-яөүёa-z0-9]/g, '');

  // Өнөөдөр Бямба/Ням бол өнөөдөр, үгүй бол дараагийн Бямба (анхны хичээлээс өмнө биш).
  function defaultClassDate() {
    let iso = today();
    while (!isClassDay(iso)) iso = addDays(iso, 1);
    return iso < FIRST_CLASS ? FIRST_CLASS : iso;
  }

  // Товчоор харуулах өдрүүд: сүүлийн 8 хичээлийн өдөр (дараагийн амралтын өдрийг оруулаад).
  function classDays() {
    const last = defaultClassDate();
    const days = [];
    for (let iso = FIRST_CLASS; iso <= last; iso = addDays(iso, 1)) {
      if (isClassDay(iso)) days.push(iso);
    }
    if (weekday(last) === 6) days.push(addDays(last, 1));
    return days.slice(-8);
  }

  const attDate = $('att-date');
  attDate.value = defaultClassDate();
  let attShift = SHIFT_ORDER[0];
  let attMode = 'mark'; // 'mark' — ирц бүртгэх, 'journal' — ирцийн журнал
  let journalShift = SHIFT_ORDER[0];
  let draftKey = ''; // Журналаас шилжихэд ашиглана (хадгалаагүй өөрчлөлт байхгүй тул хоосон)
  const pending = new Set(); // Хадгалж байгаа хүүхдүүд

  const sessionFor = (shift, date) => sessions.find((s) => s.shift === shift && s.class_date === date);
  const marksOf = (session) => (session ? attendance.filter((a) => a.session_id === session.id) : []);
  const markOf = (session, r) =>
    session ? attendance.find((a) => a.session_id === session.id && a.registration_id === r.id) : null;

  // Жагсаалт: тухайн ээлжийн шинэ/идэвхтэй хүүхэд + энэ хичээлд ирц бүртгэгдсэн бусад хүүхэд.
  function rollFor(shift, date) {
    const marked = new Set(marksOf(sessionFor(shift, date)).map((a) => a.registration_id));
    return registrations
      .filter((r) => marked.has(r.id) || (r.shift === shift && (r.status === 'Шинэ' || r.status === 'Идэвхтэй')))
      .sort(byName);
  }

  // Ирцийн журнал руу шилжихэд хадгалаагүй өөрчлөлт байхгүй (дармагц хадгалагддаг).
  const leaveDraft = async () => true;

  function renderDays() {
    $('att-days').replaceChildren(
      ...classDays().map((iso) => {
        const done = SHIFT_ORDER.filter((shift) => sessionFor(shift, iso)).length;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'att-day-chip';
        button.setAttribute('role', 'tab');
        button.setAttribute('aria-selected', String(iso === attDate.value));
        button.append(
          createElement('strong', `${shortDate(iso)} ${WEEKDAYS[weekday(iso)]}`),
          createElement(
            'span',
            done === SHIFT_ORDER.length ? 'Бүгд ✓' : done > 0 ? `${done}/${SHIFT_ORDER.length} ээлж` : iso === today() ? 'Өнөөдөр' : '',
            done === SHIFT_ORDER.length ? 'is-done' : '',
          ),
        );
        button.addEventListener('click', () => {
          attDate.value = iso;
          $('att-search').value = '';
          renderAttendance();
        });
        return button;
      }),
    );
  }

  // 8 хичээлийн явц ---------------------------------------------------------
  const STATUS_CLASS = { Ирсэн: 'is-present' };
  const STATUS_ICON = { Ирсэн: '✓' };
  const sessionDate = (id) => (sessions.find((x) => x.id === id) || {}).class_date || '';

  // Хүүхдийн бүх ирц огноогоор, төлбөр бүрийн багцад хуваасан.
  function lessonHistory(r) {
    const marks = attendance
      .filter((a) => a.registration_id === r.id)
      .map((a) => ({ date: sessionDate(a.session_id), status: a.status, session_id: a.session_id }))
      .sort((x, y) => x.date.localeCompare(y.date));
    const packs = paymentsOf(r).map((p) => ({ payment: p, size: p.lessons || LESSONS_PER_PAYMENT, marks: [] }));
    let i = 0;
    for (const pack of packs) {
      pack.marks = marks.slice(i, i + pack.size);
      i += pack.size;
    }
    return { marks, packs, owed: marks.slice(i) };
  }

  // Хичээл болсон ч хүүхэд ирээгүй өдрүүд. Зөвхөн мэдээлэл: 8 хичээлээс хасагдахгүй.
  function absentDays(r) {
    const came = new Set(attendance.filter((a) => a.registration_id === r.id).map((a) => sessionDate(a.session_id)));
    const held = new Set();
    sessions.forEach((x) => {
      if (x.shift !== r.shift && !isLegacySession(x)) return;
      held.add(x.class_date);
    });
    return [...held].filter((d) => d <= today() && !came.has(d)).sort();
  }

  // Одоогийн багц: хэд дэх хичээл, хэд үлдсэн, ойролцоогоор хэзээ дуусах.
  function lessonPack(r, fromDate = today()) {
    const { marks, packs, owed } = lessonHistory(r);
    const bought = packs.reduce((s, p) => s + p.size, 0);
    const left = bought - marks.length;
    const current = packs.find((p) => p.marks.length < p.size) || packs[packs.length - 1] || null;
    const lastPaid = paymentsOf(r).at(-1);
    // Үлдсэн хичээлүүд ямар өдрүүдэд таарахыг (Бямба, Ням) тооцно.
    let lastLesson = '';
    let nextPay = '';
    if (left > 0) {
      const latest = marks.length ? marks[marks.length - 1].date : '';
      let iso = latest && latest >= fromDate ? addDays(latest, 1) : fromDate;
      let n = 0;
      for (; n < left; iso = addDays(iso, 1)) {
        if (isClassDay(iso)) {
          n += 1;
          lastLesson = iso;
        }
      }
      nextPay = addDays(lastLesson, 1);
      while (!isClassDay(nextPay)) nextPay = addDays(nextPay, 1);
    }
    return {
      exempt: isExempt(r),
      bought,
      used: marks.length,
      left,
      size: current ? current.size : LESSONS_PER_PAYMENT,
      packMarks: current ? current.marks : [],
      owed: owed.length,
      paidOn: lastPaid ? lastPaid.paid_on || lastPaid.period_start || '' : '',
      lastLesson,
      nextPay,
    };
  }

  function lessonDots(info) {
    const box = createElement('span', null, 'lesson-dots');
    box.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < info.size; i += 1) {
      const dot = createElement('i', null, 'dot');
      if (info.packMarks[i]) dot.classList.add(STATUS_CLASS[info.packMarks[i].status]);
      box.append(dot);
    }
    if (info.owed > 0) box.append(createElement('b', `+${info.owed}`, 'dot-owed'));
    return box;
  }

  // Төлбөрийн мөр: [текст, төрөл]
  function payLine(info) {
    if (info.exempt) return ['Төлбөрөөс чөлөөлөгдсөн', 'is-paid'];
    if (info.bought === 0) {
      return ['Төлбөр төлөөгүй', 'is-unpaid'];
    }
    if (info.left < 0) return [`Төлбөр төлөх болсон (${-info.left} хичээл өртэй)`, 'is-due'];
    if (info.left === 0) return ['Төлбөр төлөх болсон (8 хичээл дууссан)', 'is-due'];
    return [`Төлбөр төлсөн · ${info.left} хичээл үлдсэн`, 'is-paid'];
  }

  // Хуучин нэрээр (бүртгэлийн хүснэгт гэх мэт) ашиглагддаг.
  function leftText(r) {
    const info = lessonPack(r);
    if (info.exempt) return ['Төлбөргүй', 'is-paid'];
    if (info.bought === 0) return ['Төлбөр төлөөгүй', 'is-unpaid'];
    if (info.left <= 0) return ['Төлбөр төлөх болсон', 'is-due'];
    return [`Төлсөн · ${info.left} үлдсэн`, 'is-paid'];
  }

  // Хичээлийн дугаар: «3 дахь хичээл» гэх мэт (одоогийн багц дотор).
  function lessonNumberText(info) {
    if (info.exempt) return `${info.used} хичээл суусан`;
    if (info.bought === 0) return info.owed > 0 ? `${info.owed} хичээл бүртгэгдсэн` : 'Хичээл эхлээгүй';
    if (info.left < 0) return `${info.size}/${info.size} дууссан, +${-info.left}`;
    return `${info.packMarks.length}/${info.size} хичээл`;
  }

  function setState(text, kind = '') {
    $('att-state').textContent = text;
    $('att-state').className = `att-state ${kind}`;
  }

  async function ensureSession(shift, date) {
    let session = sessionFor(shift, date);
    if (session) return session;
    const rows = await Backend.upsert('class_sessions', [{ shift, class_date: date }], 'shift,class_date');
    session = rows[0];
    sessions.push(session);
    return session;
  }

  // Нэг хүүхдийн ирцийг тэр даруй хадгална. status = null бол бичлэгийг устгана.
  async function saveMark(r, status) {
    if (pending.has(r.id)) return;
    pending.add(r.id);
    const date = attDate.value;
    const shift = attShift;
    setState('Хадгалж байна…');
    try {
      const session = await ensureSession(shift, date);
      if (status) {
        // Нэг хүүхэд нэг өдөрт нэг л ирцтэй: өөр ээлжид бүртгэгдсэн байвал түүнийг хасна.
        const twins = attendance.filter(
          (a) => a.registration_id === r.id && a.session_id !== session.id && sessionDate(a.session_id) === date,
        );
        for (const twin of twins) {
          await Backend.removeWhere('attendance', `session_id=eq.${twin.session_id}&registration_id=eq.${r.id}`);
        }
        attendance = attendance.filter((a) => !twins.includes(a));
        const rows = await Backend.upsert(
          'attendance',
          [{ session_id: session.id, registration_id: r.id, status }],
          'session_id,registration_id',
        );
        attendance = attendance
          .filter((a) => !(a.session_id === session.id && a.registration_id === r.id))
          .concat(rows.map((a) => ({ session_id: a.session_id, registration_id: a.registration_id, status: a.status })));
      } else {
        await Backend.removeWhere('attendance', `session_id=eq.${session.id}&registration_id=eq.${r.id}`);
        attendance = attendance.filter((a) => !(a.session_id === session.id && a.registration_id === r.id));
      }
      const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ulaanbaatar', hour: '2-digit', minute: '2-digit' }).format(new Date());
      const info = lessonPack(r);
      const after = info.exempt
        ? `${info.used} хичээл суусан.`
        : info.bought === 0
        ? 'Төлбөр төлөөгүй.'
        : info.left >= 0
          ? `${info.packMarks.length}/${info.size} хичээл, ${info.left} үлдсэн.`
          : `${-info.left} хичээл өртэй.`;
      setState(`${r.child_name}: ${status || 'тэмдэглэгээ арилсан'}. ${after} Хадгалагдсан ✓ ${time}`, 'is-done');
    } catch (error) {
      setState('Хадгалж чадсангүй. Дахин дарна уу.', 'is-dirty');
      showError(error);
    } finally {
      pending.delete(r.id);
      renderAttendance({ keepScroll: true });
      renderRegistrations();
    }
  }

  function tileFor(r, session, { other = false } = {}) {
    const mark = markOf(session, r);
    const status = mark ? mark.status : '';
    const info = lessonPack(r, attDate.value);
    const tile = createElement('div', null, 'att-tile');
    tile.dataset.status = status;

    const main = createElement('button', null, 'att-tile-main');
    main.type = 'button';
    main.setAttribute('aria-pressed', String(status === 'Ирсэн'));
    const check = createElement('span', STATUS_ICON[status] || '', 'att-check');
    const text = createElement('span', null, 'att-tile-text');
    text.append(createElement('strong', r.child_name));
    if (other || r.shift !== attShift) text.append(createElement('small', `${r.shift} ээлжийн хүүхэд`, 'att-other-shift'));

    const count = createElement('span', null, 'att-count-line');
    count.append(createElement('b', lessonNumberText(info)));
    if (info.bought > 0) count.append(lessonDots(info));
    if (info.bought > 0 && info.left > 0) count.append(createElement('span', `${info.left} үлдсэн`, 'att-left'));
    const [payText, payKind] = payLine(info);
    text.append(count, createElement('span', payText, `pay-pill ${payKind}`));
    main.append(check, text);
    main.addEventListener('click', () => saveMark(r, status === 'Ирсэн' ? null : 'Ирсэн'));

    // Доод мөр: энэ багцад ирсэн өдрүүд + дэлгэрэнгүй
    const foot = createElement('div', null, 'att-tile-foot');
    const days = createElement('span', null, 'att-dates');
    const shown = info.bought === 0 ? lessonHistory(r).owed.slice(-8) : info.packMarks;
    const missed = absentDays(r).filter((d) => d !== attDate.value).slice(-4);
    if (shown.length || missed.length) {
      shown.forEach((m) => {
        const chip = createElement('span', `${shortDate(m.date)} ✓`, 'att-date-chip is-present');
        chip.title = `${dateLabel(m.date)}: ирсэн`;
        days.append(chip);
      });
      missed.forEach((d) => {
        const chip = createElement('span', `${shortDate(d)} ✗`, 'att-date-chip is-absent');
        chip.title = `${dateLabel(d)}: ирээгүй (тоологдохгүй)`;
        days.append(chip);
      });
    } else {
      days.append(createElement('span', 'Ирц бүртгэгдээгүй', 'att-dates-empty'));
    }
    const more = createElement('button', 'Дэлгэрэнгүй', 'att-more');
    more.type = 'button';
    more.setAttribute('aria-label', `${r.child_name}: ирц, төлбөрийн дэлгэрэнгүй`);
    more.addEventListener('click', () => openLessonDetail(r));
    foot.append(days, more);

    if (pending.has(r.id)) tile.classList.add('is-saving');
    const top = createElement('div', null, 'att-tile-top');
    top.append(main);
    tile.append(top, foot);
    return tile;
  }

  /* Хүүхдийн ирц, төлбөрийн дэлгэрэнгүй цонх (ирцийг эндээс засна) */

  const detailDialog = $('att-detail');
  let detailTarget = null;
  const sessionShift = (id) => (sessions.find((x) => x.id === id) || {}).shift || '';

  function openLessonDetail(r) {
    detailTarget = r;
    renderLessonDetail();
    $('att-detail-error').textContent = '';
    $('att-add-date').value = attDate.value || today();
    $('att-add-shift').replaceChildren(
      ...SHIFT_ORDER.map((shift) => {
        const option = createElement('option', shift);
        option.value = shift;
        option.selected = shift === r.shift;
        return option;
      }),
    );
    $('att-add-status').value = 'Ирсэн';
    if (!detailDialog.open) detailDialog.showModal();
  }

  // Нэг ирцийн мөр: огноо, ээлж, төлөв сонгох, устгах.
  function lessonRow(r, m, index) {
    const li = createElement('li', null, STATUS_CLASS[m.status]);
    const what = createElement('span', '✓ Ирсэн', 'what att-row-status');
    const remove = createElement('button', '✕', 'att-row-delete');
    remove.type = 'button';
    remove.title = 'Энэ ирцийг устгах';
    remove.setAttribute('aria-label', `${dateLabel(m.date)}-ны ирцийг устгах`);
    remove.addEventListener('click', () => editMark(r, m.session_id, null));
    const when = createElement('span', null, 'when');
    when.append(`${dateLabel(m.date)}, ${WEEKDAYS[weekday(m.date)]}`);
    const shift = sessionShift(m.session_id);
    if (shift && shift !== r.shift) when.append(createElement('small', ` ${shift}`, 'att-row-shift'));
    li.append(createElement('span', `${index + 1}.`, 'num'), when, what, remove);
    return li;
  }

  // Хичээл, төлбөрийн тойм + ирцийн жагсаалт (засах боломжтой). Цонх ба профайлд хоёуланд ашиглана.
  function lessonSections(r) {
    const info = lessonPack(r);
    const { packs, owed } = lessonHistory(r);
    const [payText, payKind] = payLine(info);
    const summary = createElement('div', null, 'att-detail-summary');
    summary.append(
      createElement('span', isExempt(r) ? 'Төлбөрөөс чөлөөлөгдсөн' : `Төлсөн: ${packs.length} удаа, ${info.bought} хичээл`),
      createElement('span', `Хичээллэсэн: ${info.used}`),
      ...(isExempt(r) ? [] : [createElement('span', info.left >= 0 ? `Үлдсэн: ${info.left}` : `Өртэй: ${-info.left}`)]),
      createElement('span', payText, `pay-pill ${payKind}`),
    );
    if (info.left > 0 && info.lastLesson) {
      summary.append(
        createElement(
          'small',
          `Үлдсэн хичээл ≈ ${dateLabel(info.lastLesson)} хүртэл хүрнэ. Дараагийн төлбөрийг ${dateLabel(info.nextPay)}-ны хичээлээс өмнө авна (баярын өдөр тооцоогүй).`,
          'admin-hint',
        ),
      );
    }

    const body = createElement('div', null, 'att-detail-packs');
    if (packs.length === 0 && !isExempt(r)) body.append(createElement('p', 'Төлбөр бүртгэгдээгүй байна.', 'admin-hint'));
    packs.forEach((pack, index) => {
      const p = pack.payment;
      const box = createElement('section', null, 'att-pack');
      box.append(
        createElement('h4', `${index + 1}-р төлбөр: ${dateLabel(p.paid_on || p.period_start)}, ${money(p.amount)}, ${pack.size} хичээл`),
      );
      const list = createElement('ol', null, 'att-pack-list');
      for (let i = 0; i < pack.size; i += 1) {
        const m = pack.marks[i];
        if (m) {
          list.append(lessonRow(r, m, i));
        } else {
          const li = createElement('li', null, 'is-left');
          li.append(createElement('span', `${i + 1}.`, 'num'), createElement('span', '—', 'when'), createElement('span', 'Үлдсэн', 'what'));
          list.append(li);
        }
      }
      box.append(list);
      body.append(box);
    });
    if (owed.length) {
      const box = createElement('section', null, 'att-pack is-owed');
      box.append(
        createElement(
          'h4',
          isExempt(r)
            ? `Суусан ${owed.length} хичээл (төлбөрөөс чөлөөлөгдсөн)`
            : `Төлбөргүй бүртгэгдсэн ${owed.length} хичээл (дараагийн төлбөрөөс хасагдана)`,
        ),
      );
      const list = createElement('ol', null, 'att-pack-list');
      owed.forEach((m, i) => list.append(lessonRow(r, m, i)));
      box.append(list);
      body.append(box);
    }
    if (packs.length === 0 && owed.length === 0) body.append(createElement('p', 'Ирц бүртгэгдээгүй байна.', 'admin-hint'));
    const missed = absentDays(r);
    if (missed.length) {
      const box = createElement('section', null, 'att-pack is-missed');
      box.append(createElement('h4', `Ирээгүй өдрүүд: ${missed.length} (хичээлээс хасагдахгүй)`));
      const chips = createElement('p', null, 'att-dates');
      missed.forEach((d) => chips.append(createElement('span', `${dateLabel(d)}, ${WEEKDAYS[weekday(d)]}`, 'att-date-chip is-absent')));
      box.append(chips);
      body.append(box);
    }
    return [summary, body];
  }

  function renderLessonDetail() {
    const r = detailTarget;
    if (!r) return;
    $('att-detail-title').textContent = r.child_name;
    $('att-detail-who').textContent =
      `${r.school_grade || ''} анги, ${r.shift} ээлж. Эцэг эх: ${r.parent_name || ''} ${r.parent_phone || ''}`.trim();
    $('att-detail-body').replaceChildren(...lessonSections(r));
  }

  // Ирцийг засах: status = null бол устгана.
  function markError(text) {
    $('att-detail-error').textContent = text;
    $('prof-error').textContent = text;
  }

  async function editMark(r, sessionId, status) {
    markError('');
    if (!status) {
      const ok = await confirmDelete(`${r.child_name}: ${dateLabel(sessionDate(sessionId))}-ны ирцийг устгах уу? Хичээл буцаж нэмэгдэнэ.`, {
        title: 'Ирц устгах',
        yes: 'Устгах',
      });
      if (!ok) return renderLessonDetail();
    }
    try {
      if (status) {
        await Backend.upsert('attendance', [{ session_id: sessionId, registration_id: r.id, status }], 'session_id,registration_id');
        attendance = attendance.map((a) => (a.session_id === sessionId && a.registration_id === r.id ? { ...a, status } : a));
      } else {
        await Backend.removeWhere('attendance', `session_id=eq.${sessionId}&registration_id=eq.${r.id}`);
        attendance = attendance.filter((a) => !(a.session_id === sessionId && a.registration_id === r.id));
      }
      showStatus(`${r.child_name}: ${dateLabel(sessionDate(sessionId))} — ${status || 'ирц устгагдлаа'}.`);
    } catch (error) {
      markError(error?.message || 'Хадгалж чадсангүй.');
    }
    renderLessonDetail();
    renderAttendance({ keepScroll: true });
    renderRegistrations();
  }

  // Мартсан ирцийг нэмэх (өдөр, ээлж сонгоно). Алдаа бол текст буцаана.
  async function addMark(r, date, shift, status) {
    if (!date) return 'Өдрөө сонгоно уу.';
    const same = attendance.find((a) => a.registration_id === r.id && sessionDate(a.session_id) === date);
    if (same) return `${dateLabel(date)}-нд ирц аль хэдийн бүртгэгдсэн байна. Жагсаалтаас засна уу.`;
    try {
      const session = await ensureSession(shift, date);
      const rows = await Backend.upsert(
        'attendance',
        [{ session_id: session.id, registration_id: r.id, status }],
        'session_id,registration_id',
      );
      attendance = attendance.concat(
        rows.map((a) => ({ session_id: a.session_id, registration_id: a.registration_id, status: a.status })),
      );
      showStatus(`${r.child_name}: ${dateLabel(date)} — ${status} нэмэгдлээ.`);
      return '';
    } catch (error) {
      return error?.message || 'Хадгалж чадсангүй.';
    }
  }

  $('att-add-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const r = detailTarget;
    if (!r) return;
    markError('');
    await withBusy($('att-add-save'), async () => {
      markError(await addMark(r, $('att-add-date').value, $('att-add-shift').value, $('att-add-status').value));
    });
    renderLessonDetail();
    renderAttendance({ keepScroll: true });
    renderRegistrations();
  });

  $('registration-lessons').addEventListener('click', () => {
    if (!registrationTarget) return;
    $('registration-dialog').close();
    openLessonDetail(registrationTarget);
  });

  /* Хүүхдийн профайл: бүх мэдээлэл, ирц, төлбөр нэг дор (зөвхөн админд) ------ */

  const shiftOptions = (selected) =>
    SHIFT_ORDER.map((shift) => {
      const option = createElement('option', shift);
      option.value = shift;
      option.selected = shift === selected;
      return option;
    });

  function openProfile(r) {
    if (!r) return;
    if (detailDialog.open) detailDialog.close();
    profileTarget = r;
    const active = tabs.find((t) => t.getAttribute('aria-selected') === 'true');
    if (active) profileReturnTab = active;
    tabs.forEach((t) => ($(t.getAttribute('aria-controls')).hidden = true));
    $('panel-profile').hidden = false;
    $('prof-error').textContent = '';
    $('prof-add-date').value = today();
    $('prof-add-shift').replaceChildren(...shiftOptions(r.shift));
    $('prof-add-status').value = 'Ирсэн';
    if (location.hash !== `#ch=${r.ref_code}`) history.pushState(null, '', `#ch=${r.ref_code}`);
    renderProfile();
    window.scrollTo({ top: 0 });
  }

  function closeProfile({ fromHistory = false } = {}) {
    if ($('panel-profile').hidden) return;
    $('panel-profile').hidden = true;
    profileTarget = null;
    showPanel(profileReturnTab || $('tab-registrations'));
    if (!fromHistory && location.hash.startsWith('#ch=')) history.pushState(null, '', location.pathname + location.search);
  }

  function profileFromHash() {
    const match = location.hash.match(/^#ch=(CH\d+)$/);
    if (!match) return closeProfile({ fromHistory: true });
    const r = registrations.find((x) => x.ref_code === match[1]);
    if (r) openProfile(r);
  }
  window.addEventListener('popstate', profileFromHash);

  function infoRow(label, value) {
    const row = createElement('div', null, 'prof-row');
    row.append(createElement('dt', label));
    const dd = createElement('dd');
    if (value instanceof Node) dd.append(value);
    else dd.textContent = value || '—';
    row.append(dd);
    return row;
  }

  function renderProfile() {
    const r = profileTarget && registrations.find((x) => x.id === profileTarget.id);
    if (!r) return;
    profileTarget = r;
    const info = lessonPack(r);

    // Толгой
    $('prof-name').textContent = r.child_name;
    const meta = [`${r.school_grade || ''} анги`, `${r.shift} ээлж`, r.ref_code];
    $('prof-meta').textContent = meta.join(' · ');
    const status = $('prof-status');
    status.textContent = r.status;
    status.className = `prof-status ${r.status === 'Идэвхтэй' ? 'is-active' : r.status === 'Шинэ' ? 'is-new' : 'is-off'}`;
    $('prof-remove').hidden = !canRemoveUnpaid(r);
    const call = $('prof-call');
    call.hidden = !r.parent_phone;
    if (r.parent_phone) call.href = `tel:+976${r.parent_phone}`;

    // Хичээл
    const lessons = createElement('div', null, 'prof-lessons');
    const big = createElement('p', lessonNumberText(info), 'prof-big');
    lessons.append(big);
    if (info.bought > 0) lessons.append(lessonDots(info));
    const [payText, payKind] = payLine(info);
    lessons.append(createElement('span', payText, `pay-pill ${payKind}`));
    if (!isExempt(r) && info.left > 0 && info.lastLesson) {
      lessons.append(
        createElement('p', `Үлдсэн хичээл ≈ ${dateLabel(info.lastLesson)} хүртэл. Дараагийн төлбөр ${dateLabel(info.nextPay)}-нээс өмнө.`, 'admin-hint'),
      );
    }
    $('prof-lessons').replaceChildren(lessons);

    // Мэдээлэл
    const phone = r.parent_phone ? createElement('a', r.parent_phone) : null;
    if (phone) phone.href = `tel:+976${r.parent_phone}`;
    const dl = createElement('dl', null, 'prof-info');
    dl.append(
      infoRow('Анги', r.school_grade),
      infoRow('Сургууль', r.school_type === '14' ? '14-р сургууль' : 'Бусад сургууль'),
      infoRow('Төрсөн өдөр', r.birth_date ? `${dateLabel(r.birth_date)} (${ageOf(r.birth_date)} настай)` : ''),
      infoRow('Ээлж', r.shift),
      infoRow('Эцэг эх', r.parent_name),
      infoRow('Утас', phone || ''),
      infoRow('Шатрын туршлага', r.experience),
      infoRow('Төлбөр', isExempt(r) ? 'Төлбөрөөс чөлөөлөгдсөн' : money(r.monthly_fee) + ' (8 хичээл)'),
      infoRow('Бүртгүүлсэн', r.created_at ? dateLabel(r.created_at.slice(0, 10)) : ''),
    );
    $('prof-info').replaceChildren(dl);

    // Тэмдэглэл
    const notes = [];
    if (r.note) notes.push(createElement('p', `Эцэг эхийн тэмдэглэл: ${r.note}`));
    if (r.admin_note) notes.push(createElement('p', `Админ: ${r.admin_note}`));
    if (!notes.length) notes.push(createElement('p', 'Тэмдэглэл алга.', 'admin-hint'));
    $('prof-notes').replaceChildren(...notes);

    // Ирц (засах боломжтой)
    $('prof-attendance').replaceChildren(lessonSections(r)[1]);

    // Төлбөрийн түүх
    const paid = paymentsOf(r);
    const list = createElement('ul', null, 'prof-payments');
    if (!paid.length) list.append(createElement('li', isExempt(r) ? 'Төлбөрөөс чөлөөлөгдсөн.' : 'Төлбөр бүртгэгдээгүй.', 'admin-hint'));
    paid.forEach((p, i) => {
      const li = createElement('li');
      li.append(
        createElement('strong', `${i + 1}. ${dateLabel(p.paid_on || p.period_start)} — ${money(p.amount)}, ${p.lessons || LESSONS_PER_PAYMENT} хичээл`),
      );
      if (p.note || p.bank_ref) li.append(createElement('small', [p.bank_ref, p.note].filter(Boolean).join(' · ')));
      if (i === paid.length - 1) {
        li.append(createButton('Энэ төлбөрийг цуцлах', 'admin-button small is-danger', () => cancelPayment(r, p)));
      }
      list.append(li);
    });
    $('prof-payments').replaceChildren(list);
  }

  $('prof-back').addEventListener('click', () => closeProfile());
  $('prof-edit').addEventListener('click', () => profileTarget && openRegistrationForm(profileTarget));
  $('prof-pay').addEventListener('click', () => profileTarget && openPaymentForm(profileTarget));
  $('prof-remove').addEventListener('click', () => profileTarget && removeUnpaid(profileTarget));
  $('prof-shift').addEventListener('click', () => profileTarget && openShiftForm(profileTarget));
  $('prof-add-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const r = profileTarget;
    if (!r) return;
    markError('');
    await withBusy($('prof-add-save'), async () => {
      markError(await addMark(r, $('prof-add-date').value, $('prof-add-shift').value, $('prof-add-status').value));
    });
    renderAttendance({ keepScroll: true });
    renderRegistrations();
  });

  $('att-detail-profile').addEventListener('click', () => detailTarget && openProfile(detailTarget));
  $('att-detail-shift').addEventListener('click', () => {
    if (!detailTarget) return;
    const r = detailTarget;
    $('att-detail').close();
    openShiftForm(r);
  });

  $('att-detail-pay').addEventListener('click', () => {
    if (!detailTarget) return;
    detailDialog.close();
    openPaymentForm(detailTarget);
  });

  function renderAttendance({ keepScroll = false } = {}) {
    if (attMode === 'journal') return renderJournal();
    if (!attDate.value) return;
    const scroll = window.scrollY;
    const date = attDate.value;
    renderDays();
    $('att-day').textContent =
      `${dateLabel(date)}, ${WEEKDAYS[weekday(date)]} гараг` + (isClassDay(date) ? '' : '. Энэ өдөр хичээлийн өдөр биш.');
    $('att-day').classList.toggle('is-warn', !isClassDay(date));

    $('att-shift-tabs').replaceChildren(
      ...SHIFT_ORDER.map((shift) => {
        const session = sessionFor(shift, date);
        const marks = marksOf(session);
        const present = marks.filter((a) => a.status === 'Ирсэн').length;
        return shiftButton(
          shift,
          shift === attShift,
          [
            [`${rollFor(shift, date).length} хүүхэд`],
            session ? [`Ирсэн ${present}`, 'is-done'] : ['Ирц бүртгээгүй', 'is-due'],
          ],
          () => {
            attShift = shift;
            $('att-search').value = '';
            renderAttendance();
          },
        );
      }),
    );

    const session = sessionFor(attShift, date);
    const roll = rollFor(attShift, date);
    const query = normal($('att-search').value);
    const match = (r) => !query || normal(r.child_name).includes(query) || (r.parent_phone || '').includes(query);

    // Тоолуур
    const marks = marksOf(session);
    const cameHere = roll.filter((r) => markOf(session, r)).length;
    const unmarked = roll.length - cameHere;
    $('att-counts').replaceChildren(
      ...[
        ['Ирсэн', marks.length],
        ['Ирээгүй', unmarked],
      ].map(([label, n]) => {
        const chip = createElement('span', null, 'att-count');
        chip.dataset.status = label;
        chip.append(createElement('strong', String(n)), ` ${label}`);
        return chip;
      }),
      createElement('span', `Нийт ${roll.length}`, 'att-total'),
    );

    const visible = roll.filter(match);
    $('att-grid').replaceChildren(
      ...(visible.length
        ? visible.map((r) => tileFor(r, session))
        : [createElement('p', query ? 'Энэ ээлжээс олдсонгүй.' : 'Энэ ээлжид хүүхэд алга.', 'reg-empty')]),
    );

    // Хайлтаар бусад ээлжийн хүүхдийг санал болгоно.
    const inRoll = new Set(roll.map((r) => r.id));
    const others = query.length >= 2
      ? registrations.filter((r) => !inRoll.has(r.id) && r.status !== 'Гарсан' && match(r)).sort(byName).slice(0, 12)
      : [];
    $('att-others').hidden = others.length === 0;
    $('att-others-grid').replaceChildren(...others.map((r) => tileFor(r, session, { other: true })));

    // Төлөв, товчнууд
    if (!pending.size && !$('att-state').textContent) {
      setState(session ? 'Энэ хичээлийн ирц хадгалагдсан ✓' : 'Ирсэн хүүхдийн нэр дээр дарж эхэлнэ үү.', session ? 'is-done' : '');
    }
    $('att-finish').disabled = roll.length === 0;
    $('att-delete').hidden = !session;
    if (keepScroll) window.scrollTo(0, scroll);
  }

  $('att-search').addEventListener('input', () => renderAttendance({ keepScroll: true }));
  attDate.addEventListener('change', () => {
    $('att-search').value = '';
    setState('');
    renderAttendance();
  });

  // Хичээл дуусгах: хэн ирсэн, хэн ирээгүйг нэгтгэнэ. Ирээгүй хүүхдийн хичээл хасагдахгүй.
  $('att-finish').addEventListener('click', () => {
    const date = attDate.value;
    const session = sessionFor(attShift, date);
    const roll = rollFor(attShift, date);
    const missing = roll.filter((r) => !markOf(session, r));
    const present = marksOf(session).length;
    setState(
      `${dateLabel(date)}, ${attShift}: ирсэн ${present}, ирээгүй ${missing.length}` +
        (missing.length ? ` (${missing.map((r) => r.child_name).join(', ')})` : '') +
        '. Ирээгүй хүүхдийн хичээл хасагдахгүй.',
      'is-done',
    );
  });

  $('att-delete').addEventListener('click', async () => {
    const session = sessionFor(attShift, attDate.value);
    if (!session) return;
    const ok = await confirmDelete(
      `${dateLabel(session.class_date)}, ${session.shift} ээлжийн ирцийг бүхэлд нь устгах уу? Хүүхдүүдийн хичээл буцаж нэмэгдэнэ.`,
    );
    if (!ok) return;
    try {
      await Backend.remove('class_sessions', session.id);
      sessions = sessions.filter((s) => s.id !== session.id);
      attendance = attendance.filter((a) => a.session_id !== session.id);
      setState('Энэ хичээлийн ирцийг устгалаа.');
      renderAttendance();
      renderRegistrations();
    } catch (error) {
      showError(error);
    }
  });

  /* Ирцийн журнал (ээлж бүрийн бүх хичээл) */


  /* Хичээлийн өдөр нэмэх, устгах ------------------------------------------- */

  async function addDay(event) {
    event.preventDefault();
    const date = $('day-add-date').value;
    const which = $('day-add-shift').value;
    const errorBox = $('day-add-error');
    errorBox.textContent = '';
    if (!date) return (errorBox.textContent = 'Өдрөө сонгоно уу.');
    const shifts = which === 'all' ? SHIFT_ORDER : [journalShift];
    const missing = shifts.filter((shift) => !sessions.some((x) => x.shift === shift && x.class_date === date));
    if (!missing.length) return (errorBox.textContent = `${dateLabel(date)}-нд энэ хичээл аль хэдийн байна.`);
    await withBusy($('day-add-save'), async () => {
      try {
        for (const shift of missing) {
          sessions.push(await Backend.insert('class_sessions', { shift, class_date: date }));
        }
        sessions.sort((a, b) => a.class_date.localeCompare(b.class_date));
        showStatus(`${dateLabel(date)}-ний хичээл нэмэгдлээ (${missing.join(', ')}). Ирсэн хүүхдүүдээ тэмдэглэнэ үү.`);
        renderJournal();
        renderRegistrations();
      } catch (error) {
        errorBox.textContent = error?.message || 'Өдөр нэмж чадсангүй.';
      }
    });
  }

  async function deleteDay(session) {
    const marks = attendance.filter((a) => a.session_id === session.id).length;
    const ok = await confirmDelete(
      `${dateLabel(session.class_date)}, ${session.shift} ээлжийн хичээлийн өдрийг устгах уу?` +
        (marks ? ` Тэр өдрийн ${marks} хүүхдийн ирц устаж, хичээл нь буцаж нэмэгдэнэ.` : ' Энэ өдөр ирц бүртгэгдээгүй.'),
      { title: 'Хичээлийн өдрийг устгах уу?', yes: 'Тийм, устгах' },
    );
    if (!ok) return;
    try {
      await Backend.remove('class_sessions', session.id);
      sessions = sessions.filter((x) => x.id !== session.id);
      attendance = attendance.filter((a) => a.session_id !== session.id);
      showStatus(`${dateLabel(session.class_date)}, ${session.shift} ээлжийн хичээлийн өдөр устлаа.`);
      renderJournal();
      renderRegistrations();
    } catch (error) {
      showError(error);
    }
  }

  $('day-add-form').addEventListener('submit', addDay);

  function setAttMode(mode) {
    attMode = mode;
    $('att-mode-mark').setAttribute('aria-selected', String(mode === 'mark'));
    $('att-mode-journal').setAttribute('aria-selected', String(mode === 'journal'));
    $('att-mark').hidden = mode !== 'mark';
    $('att-journal').hidden = mode !== 'journal';
    if (mode === 'journal') {
      journalShift = attShift;
      renderJournal();
    } else {
      renderAttendance();
    }
  }

  $('att-mode-mark').addEventListener('click', () => setAttMode('mark'));
  $('att-mode-journal').addEventListener('click', async () => {
    if (attMode === 'journal' || !(await leaveDraft())) return;
    draftKey = '';
    setAttMode('journal');
  });

  function renderJournal() {
    const own = sessions.filter((x) => x.shift === journalShift);
    const ids = new Set(own.map((x) => x.id));
    const marked = new Set(attendance.filter((a) => ids.has(a.session_id)).map((a) => a.registration_id));
    const roll = registrations
      .filter((r) => r.status !== 'Гарсан' && (marked.has(r.id) || (r.shift === journalShift && (r.status === 'Шинэ' || r.status === 'Идэвхтэй'))))
      .sort(byName);
    // Багана: энэ ээлжийн хичээл бүр + хуучин хуваарийн өдөр бүр (энэ хүүхдүүдийн аль нэгнийх нь ирцтэй бол).
    const rollIds = new Set(roll.map((r) => r.id));
    const legacyByDate = new Map();
    sessions.filter(isLegacySession).forEach((session) => {
      if (!attendance.some((a) => a.session_id === session.id && rollIds.has(a.registration_id))) return;
      const column = legacyByDate.get(session.class_date) || { class_date: session.class_date, ids: [], legacy: true };
      column.ids.push(session.id);
      legacyByDate.set(session.class_date, column);
    });
    const shiftSessions = own
      .map((session) => ({ ...session, ids: [session.id] }))
      .concat([...legacyByDate.values()])
      .sort((a, b) => a.class_date.localeCompare(b.class_date));

    $('att-journal-shifts').replaceChildren(
      ...SHIFT_ORDER.map((shift) =>
        shiftButton(
          shift,
          shift === journalShift,
          [[`${sessions.filter((x) => x.shift === shift).length} хичээл бүртгэсэн`]],
          () => {
            journalShift = shift;
            renderJournal();
          },
        ),
      ),
    );

    const head = document.createElement('tr');
    head.append(createElement('th', 'Хүүхэд', 'journal-name'));
    shiftSessions.forEach((session) => {
      const th = document.createElement('th');
      th.className = 'journal-date';
      const button = createElement('button', null, 'journal-date-btn');
      button.type = 'button';
      button.title = session.legacy ? 'Хуучин хуваарийн хичээл (засах боломжгүй)' : 'Энэ өдрийн ирцийг засах';
      button.disabled = Boolean(session.legacy);
      button.append(
        createElement('span', shortDate(session.class_date)),
        createElement('small', WEEKDAYS[weekday(session.class_date)].slice(0, 2)),
      );
      button.addEventListener('click', () => {
        attShift = session.shift;
        attDate.value = session.class_date;
        draftKey = '';
        setAttMode('mark');
      });
      th.append(button);
      if (!session.legacy) {
        const del = createButton('✕', 'journal-day-del', () => deleteDay(session));
        del.title = `${dateLabel(session.class_date)}-ны ${session.shift} ээлжийн хичээлийн өдрийг устгах`;
        del.setAttribute('aria-label', del.title);
        th.append(del);
      }
      head.append(th);
    });
    head.append(createElement('th', 'Ирсэн', 'journal-sum'), createElement('th', 'Төлбөр', 'journal-sum'));
    $('att-journal-head').replaceChildren(head);

    if (shiftSessions.length === 0 || roll.length === 0) {
      const tr = document.createElement('tr');
      const td = createElement(
        'td',
        shiftSessions.length === 0
          ? 'Энэ ээлжид ирц бүртгэсэн хичээл алга. «Ирц бүртгэх» хэсгээс эхэлнэ.'
          : 'Энэ ээлжид хүүхэд алга.',
        'reg-empty',
      );
      td.colSpan = shiftSessions.length + 3;
      tr.append(td);
      return $('att-journal-rows').replaceChildren(tr);
    }

    $('att-journal-rows').replaceChildren(
      ...roll.map((r) => {
        const tr = document.createElement('tr');
        const name = createElement('th', null, 'journal-name');
        name.scope = 'row';
        const open = createElement('button', r.child_name, 'prof-link');
        open.type = 'button';
        open.addEventListener('click', () => openProfile(r));
        name.append(open);
        tr.append(name);
        let present = 0;
        shiftSessions.forEach((session) => {
          const mark = attendance.find((a) => session.ids.includes(a.session_id) && a.registration_id === r.id);
          const td = createElement('td', null, 'journal-cell');
          const i = createElement('i', mark ? '✓' : '✗', `mark ${mark ? 'is-present' : 'is-absent'}`);
          i.title = mark ? 'Ирсэн' : 'Ирээгүй';
          td.append(i);
          if (mark) present += 1;
          tr.append(td);
        });
        const left = leftOf(r);
        const leftTd = createElement('td', null, 'journal-sum');
        const [payText, payClass] = isExempt(r)
          ? ['Төлбөргүй', 'is-paid']
          : boughtOf(r) === 0
            ? ['Төлөөгүй', 'is-unpaid']
            : left <= 0
              ? ['Төлөх болсон', 'is-due']
              : ['Төлсөн', 'is-paid'];
        leftTd.append(createElement('span', payText, `pay-pill ${payClass}`));
        if (!isExempt(r) && boughtOf(r) > 0 && left > 0) leftTd.append(createElement('small', `${left} хичээл үлдсэн`, 'journal-left'));
        if (canRemoveUnpaid(r)) leftTd.append(removeUnpaidButton(r));
        tr.append(createElement('td', String(present), 'journal-sum'), leftTd);
        return tr;
      }),
    );
  }

  /* Сайтаас «Засах» дарж ирэх --------------------------------------------- */

  /*
    athletes.html дээрх админы товчнууд энд дараах хаягаар ирнэ:
      admin.html#athlete=<id>           тамирчны маягт
      admin.html#new-athlete            шинэ тамирчин
      admin.html#achievement=<id>       амжилтын маягт
      admin.html#new-achievement=<id>   тухайн тамирчинд шинэ амжилт (id заавал биш)
    Маягтыг хаахад (хадгалсан эсвэл болисон) сайтын хуудас руу буцна.
  */
  let savedFromSiteLink = false;

  function openFromSiteLink() {
    const [action, id = ''] = decodeURIComponent(location.hash.slice(1)).split('=');
    if (!action) return;
    history.replaceState(null, '', location.pathname); // Дахин ачаалахад маягт дахин нээгдэхгүй.

    let dialog = null;
    if (action === 'athlete' || action === 'new-athlete') {
      const athlete = athletes.find((item) => item.id === id) || null;
      if (action === 'athlete' && !athlete) {
        return showError(new Error('Засах тамирчин олдсонгүй. Устгагдсан байж магадгүй.'));
      }
      openAthleteForm(athlete);
      dialog = athleteDialog;
    } else if (action === 'achievement' || action === 'new-achievement') {
      showPanel(tabs[1]);
      const item = achievements.find((candidate) => candidate.id === id) || null;
      if (action === 'achievement' && !item) {
        return showError(new Error('Засах амжилт олдсонгүй. Устгагдсан байж магадгүй.'));
      }
      if (action === 'new-achievement' && athletes.some((athlete) => athlete.id === id)) {
        $('achievement-filter').value = id;
        renderAchievements();
      }
      openAchievementForm(item);
      dialog = achievementDialog;
    }

    if (dialog?.open) {
      dialog.addEventListener(
        'close',
        () => location.assign('athletes.html' + (savedFromSiteLink ? '#saved' : '')),
        { once: true },
      );
    }
  }

  /* Эхлүүлэх --------------------------------------------------------------- */

  if (typeof Backend === 'undefined' || !Backend.isConfigured) {
    showView('setup');
  } else if (Backend.hasSession) {
    // Хуудсыг дахин ачаалсан үед өмнөх нэвтрэлтийг сервертэй дахин шалгана.
    showStatus('Нэвтрэлтийг шалгаж байна…');
    enterApp()
      .then(() => showStatus(''))
      .catch((error) => {
        showView('login');
        showError(error);
      });
  } else {
    showView('login');
  }
})();
