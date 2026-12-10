(function () {
  'use strict';

  var STORAGE_KEY = 'davlenie_diary_v1';
  var WEEKDAYS_SHORT = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
  var MONTHS_GEN = [
    'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
    'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'
  ];
  var SLOT_INFO = [
    { key: 'morning', title: 'Утро', icon: '☀️' },
    { key: 'day', title: 'День', icon: '🌤️' },
    { key: 'evening', title: 'Вечер', icon: '🌙' }
  ];
  var MONOGRAM_THEMES = {
    gold: { frameDark: '#EAB308', textDark: '#FEF08A', frameLight: '#B45309', textLight: '#78350F' },
    copper: { frameDark: '#F97316', textDark: '#FED7AA', frameLight: '#C2410C', textLight: '#7C2D12' },
    teal: { frameDark: '#14B8A6', textDark: '#99F6E4', frameLight: '#0F766E', textLight: '#134E4A' },
    violet: { frameDark: '#A855F7', textDark: '#E9D5FF', frameLight: '#7E22CE', textLight: '#581C87' },
    ruby: { frameDark: '#F43F5E', textDark: '#FECDD3', frameLight: '#BE123C', textLight: '#881337' }
  };

  var state = loadState();
  var activeTab = 'pressure';
  var selectedFeeling = 'Отлично';
  var chartDays = 7;
  var doctorDays = 14;
  var showAllReadings = false;
  var pillsDateStr = getLocalDateStr(new Date());
  var toastTimer = null;

  /* ---------- ЗАГРУЗКА И СОХРАНЕНИЕ ---------- */

  function createDefaultState() {
    return {
      settings: {
        largeFont: false,
        darkTheme: true,
        userName: '',
        showMonogram: true,
        monogramTheme: 'gold',
        monogramIntensity: 'medium',
        cockpitDesignV1: true
      },
      readings: [],
      meds: [],
      intake: {}
    };
  }

  function loadState() {
    var def = createDefaultState();
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return def;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return def;

      var s = parsed.settings || {};
      var migratedDark = s.cockpitDesignV1 ? Boolean(s.darkTheme) : true;

      return {
        settings: {
          largeFont: Boolean(s.largeFont),
          darkTheme: migratedDark,
          userName: typeof s.userName === 'string' ? s.userName : '',
          showMonogram: s.showMonogram !== false,
          monogramTheme: s.monogramTheme || 'gold',
          monogramIntensity: s.monogramIntensity || 'medium',
          cockpitDesignV1: true
        },
        readings: Array.isArray(parsed.readings) ? parsed.readings : [],
        meds: Array.isArray(parsed.meds) ? parsed.meds : [],
        intake: parsed.intake && typeof parsed.intake === 'object' ? parsed.intake : {}
      };
    } catch (e) {
      return def;
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      showToast('Не удалось сохранить данные в память устройства');
    }
  }

  /* ---------- УТИЛИТЫ ДАТ, ЧИСЕЛ И БЕЗОПАСНОСТИ ---------- */

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function getLocalDateStr(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function getLocalTimeStr(d) {
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function parseLocalDate(dateStr) {
    var parts = String(dateStr || '').split('-');
    if (parts.length !== 3) return new Date();
    return new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  }

  function addDaysToDateStr(dateStr, delta) {
    var d = parseLocalDate(dateStr);
    d.setDate(d.getDate() + delta);
    return getLocalDateStr(d);
  }

  function formatDateHuman(dateStr) {
    var today = getLocalDateStr(new Date());
    var yesterday = addDaysToDateStr(today, -1);
    var d = parseLocalDate(dateStr);
    var base = d.getDate() + ' ' + MONTHS_GEN[d.getMonth()];
    if (dateStr === today) return 'Сегодня, ' + base;
    if (dateStr === yesterday) return 'Вчера, ' + base;
    return WEEKDAYS_SHORT[d.getDay()] + ', ' + base;
  }

  function formatDateShort(dateStr) {
    var parts = String(dateStr || '').split('-');
    if (parts.length !== 3) return dateStr;
    return parts[2] + '.' + parts[1];
  }

  function formatDateFull(dateStr) {
    var parts = String(dateStr || '').split('-');
    if (parts.length !== 3) return dateStr;
    return parts[2] + '.' + parts[1] + '.' + parts[0];
  }

  function roundQty(val) {
    return Math.round(Number(val) * 100) / 100;
  }

  function formatQty(val) {
    var num = roundQty(val);
    return String(num).replace('.', ',');
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function makeId(prefix) {
    return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  }

  function showToast(message) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.hidden = true;
    }, 2800);
  }

  /* ---------- ОЦЕНКА ДАВЛЕНИЯ И ПУЛЬСА ---------- */

  function classifyBP(sys, dia) {
    if (sys >= 180 || dia >= 110) {
      return {
        tone: 'danger',
        label: 'Очень высокое',
        advice: 'Отдохните в тишине. При плохом самочувствии обратитесь за помощью к врачу.'
      };
    }
    if (sys >= 140 || dia >= 90) {
      return {
        tone: 'high',
        label: 'Повышенное',
        advice: 'Давление выше нормы. Желательно отдохнуть и перемерить через 15 минут.'
      };
    }
    if (sys >= 130 || dia >= 85) {
      return {
        tone: 'warn',
        label: 'Чуть повышенное',
        advice: 'Верхняя граница нормы. Обратите внимание на отдых и приём лекарств.'
      };
    }
    if (sys < 90 || dia < 60) {
      return {
        tone: 'low',
        label: 'Пониженное',
        advice: 'Если кружится голова или есть слабость, прилягте и выпейте воды.'
      };
    }
    if (sys < 120 && dia < 80) {
      return {
        tone: 'ok',
        label: 'Отличное',
        advice: 'Показатели в самой хорошей зоне.'
      };
    }
    return {
      tone: 'ok',
      label: 'Нормальное',
      advice: 'Хорошее, спокойное давление.'
    };
  }

  function classifyPulse(pulse) {
    if (!pulse) return '';
    if (pulse < 55) return 'пульс редкий (' + pulse + ')';
    if (pulse > 100) return 'пульс учащённый (' + pulse + ')';
    return 'пульс в норме (' + pulse + ')';
  }

  /* ---------- ПРИМЕНЕНИЕ НАСТРОЕК ТЕМЫ И ШРИФТА ---------- */

  function getUserInitials(fullName) {
    var parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'ДД';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
  }

  function getMonogramOpacity() {
    if (state.settings.showMonogram === false) return 0;
    var isDark = Boolean(state.settings.darkTheme);
    var level = state.settings.monogramIntensity || 'medium';
    if (level === 'subtle') return isDark ? 0.34 : 0.28;
    if (level === 'bold') return isDark ? 0.78 : 0.66;
    return isDark ? 0.56 : 0.46;
  }

  function syncMonogramUI(liveNameOverride) {
    var nameForInitials = typeof liveNameOverride === 'string' ? liveNameOverride : state.settings.userName;
    var initials = getUserInitials(nameForInitials);
    var isDark = Boolean(state.settings.darkTheme);
    var themeId = state.settings.monogramTheme || 'gold';
    var palette = MONOGRAM_THEMES[themeId] || MONOGRAM_THEMES.gold;
    var frameColor = isDark ? palette.frameDark : palette.frameLight;
    var textColor = isDark ? palette.textDark : palette.textLight;

    var bgText = document.getElementById('bg-monogram-text');
    var emblem = document.getElementById('bg-monogram-emblem');
    if (bgText) {
      bgText.textContent = initials;
      bgText.style.fill = textColor;
    }
    if (emblem) {
      emblem.style.color = frameColor;
      emblem.style.opacity = String(getMonogramOpacity());
      emblem.style.filter = isDark
        ? ('drop-shadow(0 0 26px ' + frameColor + '66)')
        : ('drop-shadow(0 0 12px ' + frameColor + '33)');
    }

    var previewLabel = document.getElementById('monogram-preview-label');
    if (previewLabel) {
      previewLabel.textContent = 'Инициалы «' + initials + '» на заднем плане';
    }
    var toggleMono = document.getElementById('toggle-monogram');
    if (toggleMono) {
      toggleMono.checked = state.settings.showMonogram !== false;
    }

    var swatches = document.querySelectorAll('[data-monogram-theme]');
    for (var i = 0; i < swatches.length; i++) {
      swatches[i].classList.toggle('active', swatches[i].getAttribute('data-monogram-theme') === themeId);
    }

    var intensity = state.settings.monogramIntensity || 'medium';
    var intBtns = document.querySelectorAll('[data-monogram-intensity]');
    for (var j = 0; j < intBtns.length; j++) {
      intBtns[j].classList.toggle('active', intBtns[j].getAttribute('data-monogram-intensity') === intensity);
    }
  }

  function applySettingsToDom() {
    var large = Boolean(state.settings.largeFont);
    var dark = Boolean(state.settings.darkTheme);

    document.documentElement.classList.toggle('large-font', large);
    document.body.classList.toggle('large-font', large);
    document.body.classList.toggle('dark-theme', dark);

    var metaTheme = document.getElementById('meta-theme-color');
    if (metaTheme) {
      metaTheme.setAttribute('content', dark ? '#070B14' : '#D8E2F0');
    }

    var fontQuick = document.getElementById('btn-font-quick');
    if (fontQuick) fontQuick.classList.toggle('active', large);

    var themeQuick = document.getElementById('btn-theme-quick');
    if (themeQuick) {
      themeQuick.innerHTML = dark
        ? '<svg width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 3v2.25m6.364.386l-1.591 1.591M21 12h-2.25m-.386 6.364l-1.591-1.591M12 18.75V21m-4.773-4.227l-1.591 1.591M5.25 12H3m4.227-4.773L5.636 5.636M15.75 12a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0z" /></svg>'
        : '<svg width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M21.752 15.002A9.718 9.718 0 0118 15.75c-5.385 0-9.75-4.365-9.75-9.75 0-1.33.266-2.597.748-3.752A9.753 9.753 0 003 11.25C3 16.635 7.365 21 12.75 21a9.753 9.753 0 009.002-5.998z" /></svg>';
    }

    var toggleLarge = document.getElementById('toggle-large-font');
    var toggleDark = document.getElementById('toggle-dark-theme');
    var nameInput = document.getElementById('input-user-name');
    if (toggleLarge) toggleLarge.checked = large;
    if (toggleDark) toggleDark.checked = dark;
    if (nameInput && nameInput.value !== state.settings.userName) {
      nameInput.value = state.settings.userName || '';
    }

    syncMonogramUI();
  }

  /* ---------- ПЕРЕКЛЮЧЕНИЕ ВКЛАДОК И ШАПКА ---------- */

  function switchTab(tabName) {
    activeTab = tabName;

    var views = document.querySelectorAll('.tab-view');
    for (var i = 0; i < views.length; i++) {
      views[i].classList.toggle('active', views[i].id === 'tab-' + tabName);
    }

    var navBtns = document.querySelectorAll('.nav-btn');
    for (var j = 0; j < navBtns.length; j++) {
      navBtns[j].classList.toggle('active', navBtns[j].getAttribute('data-tab') === tabName);
    }

    if (tabName === 'pressure') {
      renderPressureTab();
    } else if (tabName === 'pills') {
      renderPillsTab();
    } else if (tabName === 'doctor') {
      renderDoctorTab();
    }

    updateHeader();
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function updateHeader() {
    var titleEl = document.getElementById('header-title');
    var subEl = document.getElementById('header-subtitle');
    var pillEl = document.getElementById('header-pill');
    var today = getLocalDateStr(new Date());

    var titles = {
      pressure: 'Дневник давления',
      pills: 'Таблетки и приём',
      doctor: 'Отчёт для врача',
      settings: 'Настройки'
    };
    var subs = {
      pressure: formatDateHuman(today),
      pills: 'Расписание на утро, день и вечер',
      doctor: 'Таблица за ' + doctorDays + ' дней и сводка',
      settings: 'Шрифт, тема и резервная копия'
    };

    titleEl.textContent = titles[activeTab] || 'Дневник давления';
    subEl.textContent = subs[activeTab] || '';

    if (activeTab === 'pills') {
      var stats = getDayPillStats(pillsDateStr);
      pillEl.textContent = stats.total > 0
        ? 'Выпито ' + stats.taken + ' из ' + stats.total
        : 'Нет лекарств';
    } else {
      var sorted = getSortedReadings();
      if (sorted.length > 0) {
        pillEl.textContent = sorted[0].sys + ' / ' + sorted[0].dia;
      } else {
        pillEl.textContent = 'Нет замеров';
      }
    }
  }

  /* ---------- ВКЛАДКА 1: ДАВЛЕНИЕ ---------- */

  function getSortedReadings() {
    return state.readings.slice().sort(function (a, b) {
      var keyA = (a.date || '') + ' ' + (a.time || '00:00');
      var keyB = (b.date || '') + ' ' + (b.time || '00:00');
      if (keyA !== keyB) return keyB.localeCompare(keyA);
      return (b.ts || 0) - (a.ts || 0);
    });
  }

  function resetPressureFormDatetime() {
    var now = new Date();
    var dateInput = document.getElementById('input-date');
    var timeInput = document.getElementById('input-time');
    if (dateInput) dateInput.value = getLocalDateStr(now);
    if (timeInput) timeInput.value = getLocalTimeStr(now);
  }

  function updateLiveHint() {
    var sysVal = parseInt(document.getElementById('input-sys').value, 10);
    var diaVal = parseInt(document.getElementById('input-dia').value, 10);
    var pulseVal = parseInt(document.getElementById('input-pulse').value, 10);
    var hintEl = document.getElementById('live-hint');

    if (!sysVal || !diaVal) {
      hintEl.className = 'live-hint neutral';
      hintEl.innerHTML =
        '<span class="hint-dot"></span>' +
        '<div class="hint-text">' +
        '<strong>Введите верхнее и нижнее давление</strong>' +
        '<span>Сразу покажем подсказку по уровню давления и пульса</span>' +
        '</div>';
      return;
    }

    if (sysVal <= diaVal) {
      hintEl.className = 'live-hint warn';
      hintEl.innerHTML =
        '<span class="hint-dot"></span>' +
        '<div class="hint-text">' +
        '<strong>Проверьте цифры</strong>' +
        '<span>Верхнее давление обычно больше нижнего</span>' +
        '</div>';
      return;
    }

    var info = classifyBP(sysVal, diaVal);
    var pulseNote = pulseVal ? ' · ' + classifyPulse(pulseVal) : '';
    hintEl.className = 'live-hint ' + info.tone;
    hintEl.innerHTML =
      '<span class="hint-dot"></span>' +
      '<div class="hint-text">' +
      '<strong>' + escapeHtml(info.label) + ' (' + sysVal + '/' + diaVal + ')' + escapeHtml(pulseNote) + '</strong>' +
      '<span>' + escapeHtml(info.advice) + '</span>' +
      '</div>';
  }

  function handlePressureSubmit(e) {
    e.preventDefault();
    var errEl = document.getElementById('pressure-error');
    errEl.hidden = true;

    var sys = parseInt(document.getElementById('input-sys').value, 10);
    var dia = parseInt(document.getElementById('input-dia').value, 10);
    var pulseRaw = document.getElementById('input-pulse').value.trim();
    var pulse = pulseRaw ? parseInt(pulseRaw, 10) : null;
    var date = document.getElementById('input-date').value;
    var time = document.getElementById('input-time').value;
    var note = document.getElementById('input-note').value.trim();

    if (isNaN(sys) || sys < 50 || sys > 260) {
      errEl.textContent = 'Укажите верхнее давление числом от 50 до 260.';
      errEl.hidden = false;
      return;
    }
    if (isNaN(dia) || dia < 30 || dia > 160) {
      errEl.textContent = 'Укажите нижнее давление числом от 30 до 160.';
      errEl.hidden = false;
      return;
    }
    if (sys <= dia) {
      errEl.textContent = 'Верхнее давление должно быть больше нижнего.';
      errEl.hidden = false;
      return;
    }
    if (pulse !== null && (isNaN(pulse) || pulse < 30 || pulse > 220)) {
      errEl.textContent = 'Пульс должен быть от 30 до 220 (или оставьте поле пустым).';
      errEl.hidden = false;
      return;
    }
    if (!date || !time) {
      errEl.textContent = 'Укажите дату и время измерения.';
      errEl.hidden = false;
      return;
    }

    state.readings.push({
      id: makeId('bp'),
      date: date,
      time: time,
      ts: Date.now(),
      sys: sys,
      dia: dia,
      pulse: pulse,
      feeling: selectedFeeling,
      note: note
    });
    saveState();

    document.getElementById('input-sys').value = '';
    document.getElementById('input-dia').value = '';
    document.getElementById('input-pulse').value = '';
    document.getElementById('input-note').value = '';
    resetPressureFormDatetime();
    updateLiveHint();
    renderPressureTab();
    updateHeader();
    showToast('Измерение сохранено');
  }

  function getReadingsForDays(days) {
    var todayStr = getLocalDateStr(new Date());
    var cutoffStr = addDaysToDateStr(todayStr, -(days - 1));
    return getSortedReadings().filter(function (r) {
      return r.date >= cutoffStr && r.date <= todayStr;
    });
  }

  function renderChart() {
    var list = getReadingsForDays(chartDays).slice().reverse();
    var statsEl = document.getElementById('chart-stats');
    var emptyEl = document.getElementById('chart-empty');
    var svgEl = document.getElementById('bp-chart');
    var legendEl = document.getElementById('chart-legend');

    if (list.length === 0) {
      statsEl.innerHTML = '<span class="muted">За последние ' + chartDays + ' дней замеров нет.</span>';
      emptyEl.textContent = 'Добавьте хотя бы два измерения, чтобы увидеть понятный график изменений.';
      emptyEl.hidden = false;
      svgEl.hidden = true;
      legendEl.hidden = true;
      return;
    }

    var sumSys = 0;
    var sumDia = 0;
    var minSys = list[0].sys;
    var maxSys = list[0].sys;
    for (var i = 0; i < list.length; i++) {
      sumSys += list[i].sys;
      sumDia += list[i].dia;
      if (list[i].sys < minSys) minSys = list[i].sys;
      if (list[i].sys > maxSys) maxSys = list[i].sys;
    }
    var avgSys = Math.round(sumSys / list.length);
    var avgDia = Math.round(sumDia / list.length);

    statsEl.innerHTML =
      '<span>Среднее: <strong>' + avgSys + ' / ' + avgDia + '</strong></span>' +
      '<span>Верхнее: <strong>' + minSys + '–' + maxSys + '</strong></span>' +
      '<span>Замеров: <strong>' + list.length + '</strong></span>';

    if (list.length < 2) {
      emptyEl.textContent = 'Есть 1 замер за период. Добавьте ещё один, чтобы построить линию графика.';
      emptyEl.hidden = false;
      svgEl.hidden = true;
      legendEl.hidden = true;
      return;
    }

    emptyEl.hidden = true;
    svgEl.hidden = false;
    legendEl.hidden = false;

    var W = 500;
    var H = 220;
    var padL = 38;
    var padR = 16;
    var padT = 18;
    var padB = 30;
    var plotW = W - padL - padR;
    var plotH = H - padT - padB;

    var minY = 50;
    var maxY = 170;
    for (var k = 0; k < list.length; k++) {
      if (list[k].dia - 10 < minY) minY = Math.max(30, list[k].dia - 10);
      if (list[k].sys + 15 > maxY) maxY = Math.min(260, list[k].sys + 15);
    }

    function toX(idx) {
      if (list.length === 1) return padL + plotW / 2;
      return padL + (idx / (list.length - 1)) * plotW;
    }

    function toY(val) {
      var ratio = (val - minY) / (maxY - minY);
      return padT + plotH - ratio * plotH;
    }

    var parts = [];
    // Зелёная зона комфортного коридора (60–130)
    var yZoneTop = toY(Math.min(130, maxY));
    var yZoneBot = toY(Math.max(60, minY));
    if (yZoneBot > yZoneTop) {
      parts.push(
        '<rect x="' + padL + '" y="' + yZoneTop.toFixed(1) + '" width="' + plotW +
        '" height="' + (yZoneBot - yZoneTop).toFixed(1) +
        '" fill="rgba(31, 138, 91, 0.14)" rx="4"></rect>'
      );
    }

    // Горизонтальная сетка
    var ticks = [60, 90, 120, 150, 180, 210];
    for (var t = 0; t < ticks.length; t++) {
      var tick = ticks[t];
      if (tick < minY || tick > maxY) continue;
      var ty = toY(tick).toFixed(1);
      parts.push(
        '<line x1="' + padL + '" y1="' + ty + '" x2="' + (W - padR) + '" y2="' + ty +
        '" stroke="currentColor" stroke-opacity="0.14" stroke-dasharray="3 3"></line>'
      );
      parts.push(
        '<text x="' + (padL - 6) + '" y="' + (Number(ty) + 4) +
        '" text-anchor="end" font-size="11" fill="currentColor" opacity="0.65">' + tick + '</text>'
      );
    }

    // Точки линий
    var sysPts = [];
    var diaPts = [];
    for (var m = 0; m < list.length; m++) {
      var px = toX(m).toFixed(1);
      sysPts.push(px + ',' + toY(list[m].sys).toFixed(1));
      diaPts.push(px + ',' + toY(list[m].dia).toFixed(1));
    }

    parts.push(
      '<polyline fill="none" stroke="#d24537" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" points="' +
      sysPts.join(' ') + '"></polyline>'
    );
    parts.push(
      '<polyline fill="none" stroke="#1b6ca8" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" points="' +
      diaPts.join(' ') + '"></polyline>'
    );

    // Точки и редкие подписи по оси X
    var labelStep = list.length <= 7 ? 1 : Math.ceil(list.length / 6);
    for (var p = 0; p < list.length; p++) {
      var cx = toX(p).toFixed(1);
      var sy = toY(list[p].sys).toFixed(1);
      var dy = toY(list[p].dia).toFixed(1);
      parts.push('<circle cx="' + cx + '" cy="' + sy + '" r="4.2" fill="#d24537" stroke="#ffffff" stroke-width="1.5"></circle>');
      parts.push('<circle cx="' + cx + '" cy="' + dy + '" r="4.2" fill="#1b6ca8" stroke="#ffffff" stroke-width="1.5"></circle>');

      if (list.length <= 10) {
        parts.push(
          '<text x="' + cx + '" y="' + (Number(sy) - 8) +
          '" text-anchor="middle" font-size="10" font-weight="700" fill="#d24537">' + list[p].sys + '</text>'
        );
      }

      if (p === 0 || p === list.length - 1 || p % labelStep === 0) {
        parts.push(
          '<text x="' + cx + '" y="' + (H - 8) +
          '" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.7">' +
          escapeHtml(formatDateShort(list[p].date)) + '</text>'
        );
      }
    }

    svgEl.innerHTML = parts.join('');
  }

  function renderReadingsList() {
    var listEl = document.getElementById('readings-list');
    var countEl = document.getElementById('readings-count-label');
    var showAllBtn = document.getElementById('btn-show-all-readings');
    var sorted = getSortedReadings();

    countEl.textContent = sorted.length > 0 ? 'Всего: ' + sorted.length : '';

    var fillBtn = document.getElementById('btn-fill-last');
    if (fillBtn) {
      fillBtn.hidden = sorted.length === 0;
    }

    if (sorted.length === 0) {
      listEl.innerHTML = '<div class="empty-box">Записей пока нет. Введите первое измерение выше.</div>';
      showAllBtn.hidden = true;
      return;
    }

    var limit = showAllReadings ? sorted.length : 10;
    var visible = sorted.slice(0, limit);
    var html = [];

    for (var i = 0; i < visible.length; i++) {
      var r = visible[i];
      var info = classifyBP(r.sys, r.dia);
      var pulseHtml = r.pulse ? '<span class="reading-pulse">♥ ' + r.pulse + '</span>' : '';
      var noteHtml = r.note ? '<div class="reading-note">' + escapeHtml(r.note) + '</div>' : '';

      html.push(
        '<div class="reading-item tone-' + info.tone + '">' +
        '  <div class="reading-main">' +
        '    <div class="reading-top">' +
        '      <span class="reading-bp">' + r.sys + ' / ' + r.dia + '</span>' +
        pulseHtml +
        '      <span class="badge tone-' + info.tone + '">' + escapeHtml(info.label) + '</span>' +
        '    </div>' +
        '    <div class="reading-meta">' +
        escapeHtml(formatDateHuman(r.date)) + ' · ' + escapeHtml(r.time) +
        (r.feeling ? ' · ' + escapeHtml(r.feeling) : '') +
        '    </div>' +
        noteHtml +
        '  </div>' +
        '  <button type="button" class="icon-del-btn" data-del-reading="' + escapeHtml(r.id) + '" aria-label="Удалить запись">✕</button>' +
        '</div>'
      );
    }

    listEl.innerHTML = html.join('');

    if (sorted.length > 10) {
      showAllBtn.hidden = false;
      showAllBtn.textContent = showAllReadings
        ? 'Свернуть список'
        : 'Показать все записи (' + sorted.length + ')';
    } else {
      showAllBtn.hidden = true;
    }
  }

  function renderPressureTab() {
    renderChart();
    renderReadingsList();
  }

  /* ---------- ВКЛАДКА 2: ТАБЛЕТКИ ---------- */

  function getIntakeEntry(dateStr, medId, slotKey) {
    var dayObj = state.intake[dateStr];
    if (!dayObj) return null;
    return dayObj[medId + '_' + slotKey] || null;
  }

  function getDayPillStats(dateStr) {
    var total = 0;
    var taken = 0;
    for (var i = 0; i < state.meds.length; i++) {
      var med = state.meds[i];
      var times = Array.isArray(med.times) ? med.times : [];
      for (var j = 0; j < times.length; j++) {
        total += 1;
        if (getIntakeEntry(dateStr, med.id, times[j])) {
          taken += 1;
        }
      }
    }
    return { total: total, taken: taken };
  }

  function estimateDaysLeft(med) {
    var perDay = roundQty((med.perTake || 1) * (med.times ? med.times.length : 0));
    if (perDay <= 0 || med.stock <= 0) return 0;
    return Math.floor(med.stock / perDay);
  }

  function toggleMedIntake(medId, slotKey) {
    var med = null;
    for (var i = 0; i < state.meds.length; i++) {
      if (state.meds[i].id === medId) {
        med = state.meds[i];
        break;
      }
    }
    if (!med) return;

    if (!state.intake[pillsDateStr]) {
      state.intake[pillsDateStr] = {};
    }
    var key = medId + '_' + slotKey;
    var existing = state.intake[pillsDateStr][key];

    if (existing) {
      var returnAmt = Number(existing.amount || med.perTake || 1);
      med.stock = roundQty((Number(med.stock) || 0) + returnAmt);
      delete state.intake[pillsDateStr][key];
      showToast('Отметка снята, остаток возвращён');
    } else {
      var takeAmt = Number(med.perTake || 1);
      var currentStock = Number(med.stock) || 0;
      var deducted = Math.min(currentStock, takeAmt);
      med.stock = roundQty(Math.max(0, currentStock - takeAmt));
      state.intake[pillsDateStr][key] = {
        time: getLocalTimeStr(new Date()),
        amount: roundQty(deducted)
      };
      showToast('Отмечено: ' + med.name);
    }

    saveState();
    renderPillsTab();
    updateHeader();
  }

  function renderPillsTab() {
    var today = getLocalDateStr(new Date());
    var dateTitleEl = document.getElementById('pills-date-title');
    var dateSubEl = document.getElementById('pills-date-sub');
    var todayWrapEl = document.getElementById('pills-today-wrap');

    dateTitleEl.textContent = pillsDateStr === today ? 'Сегодня' : formatDateHuman(pillsDateStr);
    dateSubEl.textContent = formatDateFull(pillsDateStr);
    todayWrapEl.hidden = pillsDateStr === today;

    var stats = getDayPillStats(pillsDateStr);
    var pct = stats.total > 0 ? Math.round((stats.taken / stats.total) * 100) : 0;
    document.getElementById('pills-progress-fill').style.width = pct + '%';
    document.getElementById('pills-progress-text').textContent = stats.total > 0
      ? 'Выпито ' + stats.taken + ' из ' + stats.total + ' приёмов (' + pct + '%)'
      : 'На этот день приёмов пока нет';

    var emptyCard = document.getElementById('pills-empty-state');
    var slotsWrap = document.getElementById('pills-schedule-slots');
    var manageList = document.getElementById('meds-manage-list');

    if (state.meds.length === 0) {
      emptyCard.hidden = false;
      slotsWrap.innerHTML = '';
      manageList.innerHTML = '<div class="empty-box">Список лекарств пока пуст.</div>';
      return;
    }

    emptyCard.hidden = true;

    // Секции Утро / День / Вечер
    var slotsHtml = [];
    for (var s = 0; s < SLOT_INFO.length; s++) {
      var slot = SLOT_INFO[s];
      var medsInSlot = state.meds.filter(function (m) {
        return Array.isArray(m.times) && m.times.indexOf(slot.key) !== -1;
      });
      if (medsInSlot.length === 0) continue;

      var slotTaken = 0;
      var rowsHtml = [];
      for (var i = 0; i < medsInSlot.length; i++) {
        var med = medsInSlot[i];
        var entry = getIntakeEntry(pillsDateStr, med.id, slot.key);
        if (entry) slotTaken += 1;

        var daysLeft = estimateDaysLeft(med);
        var stockClass = '';
        var stockWarn = '';
        if (med.stock <= 0) {
          stockClass = 'stock-empty';
          stockWarn = ' · Упаковка закончилась!';
        } else if (daysLeft <= 5 || med.stock <= 5) {
          stockClass = 'stock-low';
          stockWarn = ' · Скоро закончатся';
        }

        var subParts = [];
        if (med.dose) subParts.push(med.dose);
        subParts.push('по ' + formatQty(med.perTake || 1) + ' шт.');
        if (med.note) subParts.push(med.note);

        rowsHtml.push(
          '<div class="pill-row' + (entry ? ' taken' : '') + '">' +
          '  <div class="pill-info">' +
          '    <div class="pill-name">' + escapeHtml(med.name) + '</div>' +
          '    <div class="pill-sub">' + escapeHtml(subParts.join(' · ')) + '</div>' +
          '    <div class="pill-stock ' + stockClass + '">' +
          '      Осталось: ' + formatQty(med.stock) + ' шт.' +
          (med.stock > 0 ? ' (~' + daysLeft + ' дн.)' : '') +
          escapeHtml(stockWarn) +
          '    </div>' +
          '  </div>' +
          '  <button type="button" class="take-btn' + (entry ? ' taken' : '') + '" data-take-med="' + escapeHtml(med.id) + '" data-take-slot="' + slot.key + '">' +
          (entry
            ? '✓ Выпил<small>в ' + escapeHtml(entry.time) + '</small>'
            : 'Выпил<small>нажмите</small>') +
          '  </button>' +
          '</div>'
        );
      }

      slotsHtml.push(
        '<div class="card">' +
        '  <div class="slot-card-head">' +
        '    <h3 class="slot-title">' + slot.icon + ' ' + slot.title + '</h3>' +
        '    <span class="muted small-text">' + slotTaken + ' из ' + medsInSlot.length + '</span>' +
        '  </div>' +
        '  <div class="slot-list">' + rowsHtml.join('') + '</div>' +
        '</div>'
      );
    }
    slotsWrap.innerHTML = slotsHtml.join('');

    // Список управления всеми лекарствами
    var manageHtml = [];
    for (var m = 0; m < state.meds.length; m++) {
      var item = state.meds[m];
      var slotLabels = [];
      for (var k = 0; k < SLOT_INFO.length; k++) {
        if (item.times.indexOf(SLOT_INFO[k].key) !== -1) {
          slotLabels.push(SLOT_INFO[k].title);
        }
      }
      var packSize = item.packSize || 30;
      var dLeft = estimateDaysLeft(item);
      var warnBadge = item.stock <= 0
        ? '<span class="badge tone-danger">Закончились</span>'
        : (dLeft <= 5 || item.stock <= 5 ? '<span class="badge tone-warn">Мало</span>' : '');

      manageHtml.push(
        '<div class="med-manage-item">' +
        '  <div class="med-manage-top">' +
        '    <div>' +
        '      <strong>' + escapeHtml(item.name) + (item.dose ? ' (' + escapeHtml(item.dose) + ')' : '') + '</strong>' +
        '      <div class="muted small-text">' + escapeHtml(slotLabels.join(', ')) + ' · по ' + formatQty(item.perTake) + ' шт.</div>' +
        '      <div class="small-text" style="margin-top:4px;">В упаковке: <strong>' + formatQty(item.stock) + ' шт.</strong>' +
        (item.stock > 0 ? ' (хватит примерно на ' + dLeft + ' дн.)' : '') +
        '</div>' +
        '    </div>' +
        warnBadge +
        '  </div>' +
        '  <div class="med-manage-actions">' +
        '    <button type="button" class="btn btn-soft btn-sm" data-refill-med="' + escapeHtml(item.id) + '">+ Пополнить (+' + packSize + ' шт.)</button>' +
        '    <button type="button" class="btn btn-soft btn-sm" data-edit-med="' + escapeHtml(item.id) + '">Изменить</button>' +
        '    <button type="button" class="btn btn-danger-soft btn-sm" data-del-med="' + escapeHtml(item.id) + '">Удалить</button>' +
        '  </div>' +
        '</div>'
      );
    }
    manageList.innerHTML = manageHtml.join('');
  }

  function openMedModal(medId) {
    var modal = document.getElementById('med-modal');
    var titleEl = document.getElementById('med-modal-title');
    var errEl = document.getElementById('med-form-error');
    errEl.hidden = true;

    var med = null;
    if (medId) {
      for (var i = 0; i < state.meds.length; i++) {
        if (state.meds[i].id === medId) {
          med = state.meds[i];
          break;
        }
      }
    }

    document.getElementById('med-edit-id').value = med ? med.id : '';
    titleEl.textContent = med ? 'Изменить лекарство' : 'Новое лекарство';
    document.getElementById('med-name').value = med ? med.name : '';
    document.getElementById('med-dose').value = med ? (med.dose || '') : '';
    document.getElementById('med-per-take').value = med ? med.perTake : 1;
    document.getElementById('med-stock').value = med ? med.stock : 30;
    document.getElementById('med-pack-size').value = med ? (med.packSize || 30) : 30;
    document.getElementById('med-note').value = med ? (med.note || '') : '';

    var slots = med && Array.isArray(med.times) ? med.times : ['morning'];
    var checkboxes = document.querySelectorAll('#med-slots input[type="checkbox"]');
    for (var j = 0; j < checkboxes.length; j++) {
      checkboxes[j].checked = slots.indexOf(checkboxes[j].value) !== -1;
    }

    syncQuickAmountChips();
    modal.hidden = false;
    document.getElementById('med-name').focus();
  }

  function closeMedModal() {
    document.getElementById('med-modal').hidden = true;
  }

  function syncQuickAmountChips() {
    var val = parseFloat(document.getElementById('med-per-take').value);
    var chips = document.querySelectorAll('#quick-per-take .chip-btn');
    for (var i = 0; i < chips.length; i++) {
      var amt = parseFloat(chips[i].getAttribute('data-amt'));
      chips[i].classList.toggle('active', !isNaN(val) && Math.abs(val - amt) < 0.01);
    }
  }

  function handleMedSubmit(e) {
    e.preventDefault();
    var errEl = document.getElementById('med-form-error');
    errEl.hidden = true;

    var editId = document.getElementById('med-edit-id').value;
    var name = document.getElementById('med-name').value.trim();
    var dose = document.getElementById('med-dose').value.trim();
    var perTake = parseFloat(document.getElementById('med-per-take').value);
    var stock = parseFloat(document.getElementById('med-stock').value);
    var packSize = parseInt(document.getElementById('med-pack-size').value, 10);
    var note = document.getElementById('med-note').value.trim();

    var times = [];
    var checkboxes = document.querySelectorAll('#med-slots input[type="checkbox"]');
    for (var i = 0; i < checkboxes.length; i++) {
      if (checkboxes[i].checked) times.push(checkboxes[i].value);
    }

    if (!name) {
      errEl.textContent = 'Напишите название лекарства.';
      errEl.hidden = false;
      return;
    }
    if (isNaN(perTake) || perTake <= 0 || perTake > 20) {
      errEl.textContent = 'Укажите количество штук за один приём (от 0,25 до 20).';
      errEl.hidden = false;
      return;
    }
    if (times.length === 0) {
      errEl.textContent = 'Выберите хотя бы одно время приёма (Утро, День или Вечер).';
      errEl.hidden = false;
      return;
    }
    if (isNaN(stock) || stock < 0) {
      errEl.textContent = 'Остаток в упаковке не может быть меньше нуля.';
      errEl.hidden = false;
      return;
    }
    if (isNaN(packSize) || packSize < 1) {
      packSize = 30;
    }

    if (editId) {
      for (var m = 0; m < state.meds.length; m++) {
        if (state.meds[m].id === editId) {
          state.meds[m].name = name;
          state.meds[m].dose = dose;
          state.meds[m].perTake = roundQty(perTake);
          state.meds[m].times = times;
          state.meds[m].stock = roundQty(stock);
          state.meds[m].packSize = packSize;
          state.meds[m].note = note;
          break;
        }
      }
      showToast('Лекарство обновлено');
    } else {
      state.meds.push({
        id: makeId('med'),
        name: name,
        dose: dose,
        perTake: roundQty(perTake),
        times: times,
        stock: roundQty(stock),
        packSize: packSize,
        note: note
      });
      showToast('Лекарство добавлено');
    }

    saveState();
    closeMedModal();
    renderPillsTab();
    updateHeader();
  }

  function loadDemoMeds() {
    state.meds.push(
      {
        id: makeId('med'),
        name: 'Утренняя таблетка (пример)',
        dose: '5 мг',
        perTake: 1,
        times: ['morning'],
        stock: 28,
        packSize: 30,
        note: 'после завтрака'
      },
      {
        id: makeId('med'),
        name: 'Витамин D3 (пример)',
        dose: '2000 МЕ',
        perTake: 1,
        times: ['morning'],
        stock: 45,
        packSize: 60,
        note: 'во время еды'
      },
      {
        id: makeId('med'),
        name: 'Магний B6 (пример)',
        dose: '100 мг',
        perTake: 1,
        times: ['day', 'evening'],
        stock: 12,
        packSize: 30,
        note: 'запить водой'
      }
    );
    saveState();
    renderPillsTab();
    updateHeader();
    showToast('Примеры лекарств добавлены');
  }

  /* ---------- ВКЛАДКА 3: ДЛЯ ВРАЧА ---------- */

  function computeDoctorStats(list) {
    if (list.length === 0) {
      return null;
    }

    var sumSys = 0;
    var sumDia = 0;
    var sumPulse = 0;
    var pulseCount = 0;
    var minSys = list[0].sys;
    var minDia = list[0].dia;
    var maxSys = list[0].sys;
    var maxDia = list[0].dia;
    var highCount = 0;

    var morningSys = 0, morningDia = 0, morningCount = 0;
    var eveningSys = 0, eveningDia = 0, eveningCount = 0;

    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      sumSys += r.sys;
      sumDia += r.dia;
      if (r.pulse) {
        sumPulse += r.pulse;
        pulseCount += 1;
      }
      if (r.sys < minSys) { minSys = r.sys; minDia = r.dia; }
      if (r.sys > maxSys) { maxSys = r.sys; maxDia = r.dia; }
      if (r.sys >= 140 || r.dia >= 90) highCount += 1;

      var hour = parseInt(String(r.time || '12:00').split(':')[0], 10);
      if (hour >= 4 && hour <= 12) {
        morningSys += r.sys;
        morningDia += r.dia;
        morningCount += 1;
      } else if (hour >= 18 || hour <= 3) {
        eveningSys += r.sys;
        eveningDia += r.dia;
        eveningCount += 1;
      }
    }

    return {
      count: list.length,
      avgSys: Math.round(sumSys / list.length),
      avgDia: Math.round(sumDia / list.length),
      avgPulse: pulseCount > 0 ? Math.round(sumPulse / pulseCount) : null,
      minPair: minSys + ' / ' + minDia,
      maxPair: maxSys + ' / ' + maxDia,
      highCount: highCount,
      morningAvg: morningCount > 0 ? Math.round(morningSys / morningCount) + ' / ' + Math.round(morningDia / morningCount) : 'нет данных',
      eveningAvg: eveningCount > 0 ? Math.round(eveningSys / eveningCount) + ' / ' + Math.round(eveningDia / eveningCount) : 'нет данных'
    };
  }

  function renderDoctorTab() {
    var list = getReadingsForDays(doctorDays);
    var stats = computeDoctorStats(list);
    var todayStr = getLocalDateStr(new Date());
    var fromStr = addDaysToDateStr(todayStr, -(doctorDays - 1));

    var printHeader = document.getElementById('print-header');
    var userTitle = state.settings.userName
      ? 'Пациент: ' + escapeHtml(state.settings.userName) + ' · '
      : '';
    printHeader.innerHTML =
      '<h1>Дневник артериального давления и приёма лекарств</h1>' +
      '<div>' + userTitle + 'Период: ' + formatDateFull(fromStr) + ' — ' + formatDateFull(todayStr) +
      ' (' + doctorDays + ' дней)</div>';

    document.getElementById('doctor-summary-title').textContent = 'Сводка за ' + doctorDays + ' дней';

    var gridEl = document.getElementById('doctor-summary-grid');
    if (!stats) {
      gridEl.innerHTML = '<div class="empty-box" style="grid-column:1/-1;">За этот период измерений пока нет.</div>';
    } else {
      gridEl.innerHTML =
        '<div class="stat-box"><div class="stat-label">Среднее давление</div><div class="stat-value">' + stats.avgSys + ' / ' + stats.avgDia + '</div></div>' +
        '<div class="stat-box"><div class="stat-label">Средний пульс</div><div class="stat-value">' + (stats.avgPulse ? stats.avgPulse + ' уд/мин' : '—') + '</div></div>' +
        '<div class="stat-box"><div class="stat-label">Утреннее среднее</div><div class="stat-value">' + escapeHtml(stats.morningAvg) + '</div></div>' +
        '<div class="stat-box"><div class="stat-label">Вечернее среднее</div><div class="stat-value">' + escapeHtml(stats.eveningAvg) + '</div></div>' +
        '<div class="stat-box"><div class="stat-label">Самое низкое / высокое</div><div class="stat-value">' + stats.minPair + ' · ' + stats.maxPair + '</div></div>' +
        '<div class="stat-box"><div class="stat-label">Всего замеров / повышенных</div><div class="stat-value">' + stats.count + ' / ' + stats.highCount + '</div></div>';
    }

    // Лекарства
    var medsEl = document.getElementById('doctor-meds-list');
    if (state.meds.length === 0) {
      medsEl.innerHTML = '<p class="muted small-text" style="margin:8px 0 0;">Лекарства не добавлены.</p>';
    } else {
      var medsHtml = ['<ul class="doctor-meds-ul">'];
      for (var m = 0; m < state.meds.length; m++) {
        var med = state.meds[m];
        var slotNames = [];
        for (var s = 0; s < SLOT_INFO.length; s++) {
          if (med.times.indexOf(SLOT_INFO[s].key) !== -1) {
            slotNames.push(SLOT_INFO[s].title.toLowerCase());
          }
        }
        // Посчитаем приёмы за период
        var expected = med.times.length * doctorDays;
        var takenCount = 0;
        for (var d = 0; d < doctorDays; d++) {
          var dStr = addDaysToDateStr(todayStr, -d);
          for (var t = 0; t < med.times.length; t++) {
            if (getIntakeEntry(dStr, med.id, med.times[t])) takenCount += 1;
          }
        }
        medsHtml.push(
          '<li><strong>' + escapeHtml(med.name) + '</strong>' +
          (med.dose ? ' (' + escapeHtml(med.dose) + ')' : '') +
          ' — ' + escapeHtml(slotNames.join(', ')) +
          ', по ' + formatQty(med.perTake) + ' шт.' +
          ' <span class="muted">(отмечено ' + takenCount + ' из ' + expected + ' за ' + doctorDays + ' дн.)</span></li>'
        );
      }
      medsHtml.push('</ul>');
      medsEl.innerHTML = medsHtml.join('');
    }

    // Таблица измерений
    var tbody = document.getElementById('doctor-table-body');
    var tableEl = document.getElementById('doctor-table');
    var emptyTableEl = document.getElementById('doctor-table-empty');
    document.getElementById('doctor-table-count').textContent = list.length > 0 ? 'Записей: ' + list.length : '';

    if (list.length === 0) {
      tableEl.hidden = true;
      emptyTableEl.hidden = false;
      tbody.innerHTML = '';
      return;
    }

    tableEl.hidden = false;
    emptyTableEl.hidden = true;
    var rows = [];
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      var info = classifyBP(r.sys, r.dia);
      var feelNote = [r.feeling, r.note].filter(Boolean).join('. ');
      rows.push(
        '<tr>' +
        '<td>' + escapeHtml(formatDateShort(r.date)) + ' ' + escapeHtml(r.time) + '</td>' +
        '<td><strong>' + r.sys + ' / ' + r.dia + '</strong></td>' +
        '<td>' + (r.pulse ? r.pulse : '—') + '</td>' +
        '<td><span class="badge tone-' + info.tone + '">' + escapeHtml(info.label) + '</span></td>' +
        '<td>' + escapeHtml(feelNote || '—') + '</td>' +
        '</tr>'
      );
    }
    tbody.innerHTML = rows.join('');
  }

  function buildFamilySummaryText() {
    var list = getReadingsForDays(doctorDays);
    var stats = computeDoctorStats(list);
    var today = getLocalDateStr(new Date());
    var lines = [];

    lines.push('Сводка давления за ' + doctorDays + ' дней (' + formatDateFull(today) + ')');
    if (state.settings.userName) {
      lines.push('Имя: ' + state.settings.userName);
    }
    lines.push('');

    if (!stats) {
      lines.push('Измерений давления за этот период пока нет.');
    } else {
      lines.push('• Среднее давление: ' + stats.avgSys + ' / ' + stats.avgDia);
      if (stats.avgPulse) lines.push('• Средний пульс: ' + stats.avgPulse + ' уд/мин');
      lines.push('• Утром в среднем: ' + stats.morningAvg);
      lines.push('• Вечером в среднем: ' + stats.eveningAvg);
      lines.push('• Самое низкое / высокое: ' + stats.minPair + ' / ' + stats.maxPair);
      lines.push('• Всего замеров: ' + stats.count + ' (повышенных: ' + stats.highCount + ')');
      lines.push('• Последний замер: ' + list[0].sys + ' / ' + list[0].dia +
        (list[0].pulse ? ', пульс ' + list[0].pulse : '') +
        ' (' + formatDateShort(list[0].date) + ' в ' + list[0].time + ')');
    }

    var todayPills = getDayPillStats(today);
    if (todayPills.total > 0) {
      lines.push('');
      lines.push('Таблетки сегодня: выпито ' + todayPills.taken + ' из ' + todayPills.total + '.');
    }

    return lines.join('\n');
  }

  function copyTextToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      try {
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) resolve();
        else reject();
      } catch (err) {
        document.body.removeChild(ta);
        reject(err);
      }
    });
  }

  function shareFamilySummary() {
    var text = buildFamilySummaryText();
    if (navigator.share) {
      navigator.share({
        title: 'Сводка давления',
        text: text
      }).catch(function (err) {
        if (err && err.name === 'AbortError') return;
        openShareFallbackModal(text);
      });
    } else {
      openShareFallbackModal(text);
    }
  }

  function openShareFallbackModal(text) {
    document.getElementById('share-summary-text').value = text;
    document.getElementById('share-modal').hidden = false;
    copyTextToClipboard(text).then(function () {
      showToast('Сводка скопирована — можно вставить в сообщение');
    }).catch(function () {});
  }

  /* ---------- ВКЛАДКА 4: НАСТРОЙКИ, КОПИЯ, ПОДЕЛИТЬСЯ ---------- */

  function exportBackup() {
    var payload = {
      app: 'Дневник давления и таблетки',
      version: 1,
      exportedAt: new Date().toISOString(),
      data: state
    };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'dnevnik-davleniya-' + getLocalDateStr(new Date()) + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Резервная копия сохранена');
  }

  function importBackupFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var parsed = JSON.parse(String(reader.result || ''));
        var data = parsed && parsed.data ? parsed.data : parsed;
        if (!data || !Array.isArray(data.readings) || !Array.isArray(data.meds)) {
          showToast('Файл не похож на резервную копию дневника');
          return;
        }
        if (!confirm('Заменить текущие записи данными из выбранной копии?')) {
          return;
        }
        state = {
          settings: {
            largeFont: Boolean(data.settings && data.settings.largeFont),
            darkTheme: Boolean(data.settings && data.settings.darkTheme),
            userName: data.settings && typeof data.settings.userName === 'string'
              ? data.settings.userName
              : ''
          },
          readings: data.readings,
          meds: data.meds,
          intake: data.intake && typeof data.intake === 'object' ? data.intake : {}
        };
        saveState();
        applySettingsToDom();
        renderPressureTab();
        renderPillsTab();
        renderDoctorTab();
        updateHeader();
        showToast('Данные успешно восстановлены');
      } catch (e) {
        showToast('Не удалось прочитать файл копии');
      }
    };
    reader.readAsText(file);
  }

  function shareApplication() {
    var shareText = 'Удобное простое приложение «Дневник давления и таблетки»: быстрый учёт давления, пульса, приёма лекарств и готовый отчёт для врача.';
    var shareUrl = location.protocol.indexOf('http') === 0 ? location.href : '';

    if (navigator.share) {
      var shareData = { title: 'Дневник давления и таблетки', text: shareText };
      if (shareUrl) shareData.url = shareUrl;
      navigator.share(shareData).catch(function (err) {
        if (err && err.name === 'AbortError') return;
        copyTextToClipboard(shareUrl ? shareText + '\n' + shareUrl : shareText)
          .then(function () { showToast('Текст приглашения скопирован'); });
      });
    } else {
      copyTextToClipboard(shareUrl ? shareText + '\n' + shareUrl : shareText)
        .then(function () { showToast('Текст и ссылка скопированы в буфер'); })
        .catch(function () { showToast('Скопируйте адрес из строки браузера'); });
    }
  }

  /* ---------- ПРИВЯЗКА СОБЫТИЙ И ЗАПУСК ---------- */

  function bindEvents() {
    // Нижняя навигация
    var navBtns = document.querySelectorAll('.nav-btn');
    for (var i = 0; i < navBtns.length; i++) {
      navBtns[i].addEventListener('click', function () {
        switchTab(this.getAttribute('data-tab'));
      });
    }

    // Шаговые кнопки +/- у давления и пульса
    var stepBtns = document.querySelectorAll('.step-btn');
    for (var s = 0; s < stepBtns.length; s++) {
      stepBtns[s].addEventListener('click', function () {
        var input = document.getElementById(this.getAttribute('data-target'));
        var step = parseInt(this.getAttribute('data-step'), 10);
        var min = parseInt(input.min, 10);
        var max = parseInt(input.max, 10);
        var placeholder = parseInt(input.placeholder, 10) || 100;
        var cur = input.value ? parseInt(input.value, 10) : placeholder;
        var next = Math.max(min, Math.min(max, cur + step));
        input.value = next;
        updateLiveHint();
      });
    }

    // Живая подсказка при вводе
    ['input-sys', 'input-dia', 'input-pulse'].forEach(function (id) {
      document.getElementById(id).addEventListener('input', updateLiveHint);
    });

    // Подставить прошлое измерение
    document.getElementById('btn-fill-last').addEventListener('click', function () {
      var sorted = getSortedReadings();
      if (sorted.length === 0) return;
      document.getElementById('input-sys').value = sorted[0].sys;
      document.getElementById('input-dia').value = sorted[0].dia;
      document.getElementById('input-pulse').value = sorted[0].pulse || '';
      updateLiveHint();
    });

    // Чипы самочувствия
    var feelingBtns = document.querySelectorAll('#feeling-grid .chip-btn');
    for (var f = 0; f < feelingBtns.length; f++) {
      feelingBtns[f].addEventListener('click', function () {
        selectedFeeling = this.getAttribute('data-feeling');
        for (var k = 0; k < feelingBtns.length; k++) {
          feelingBtns[k].classList.toggle('active', feelingBtns[k] === this);
        }
      });
    }

    // Сохранение измерения
    document.getElementById('pressure-form').addEventListener('submit', handlePressureSubmit);

    // Период графика
    var chartBtns = document.querySelectorAll('#chart-period-group .seg-btn');
    for (var c = 0; c < chartBtns.length; c++) {
      chartBtns[c].addEventListener('click', function () {
        chartDays = parseInt(this.getAttribute('data-days'), 10);
        for (var k = 0; k < chartBtns.length; k++) {
          chartBtns[k].classList.toggle('active', chartBtns[k] === this);
        }
        renderChart();
      });
    }

    // Показать все записи / удалить запись
    document.getElementById('btn-show-all-readings').addEventListener('click', function () {
      showAllReadings = !showAllReadings;
      renderReadingsList();
    });

    document.getElementById('readings-list').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-del-reading]');
      if (!btn) return;
      var id = btn.getAttribute('data-del-reading');
      if (!confirm('Удалить эту запись давления?')) return;
      state.readings = state.readings.filter(function (r) { return r.id !== id; });
      saveState();
      renderPressureTab();
      updateHeader();
      showToast('Запись удалена');
    });

    // Вкладка Таблетки: навигация по дням
    document.getElementById('pills-prev-day').addEventListener('click', function () {
      pillsDateStr = addDaysToDateStr(pillsDateStr, -1);
      renderPillsTab();
      updateHeader();
    });

    document.getElementById('pills-next-day').addEventListener('click', function () {
      pillsDateStr = addDaysToDateStr(pillsDateStr, 1);
      renderPillsTab();
      updateHeader();
    });

    document.getElementById('pills-go-today').addEventListener('click', function () {
      pillsDateStr = getLocalDateStr(new Date());
      renderPillsTab();
      updateHeader();
    });

    document.getElementById('btn-add-med').addEventListener('click', function () { openMedModal(null); });
    document.getElementById('btn-add-med-empty').addEventListener('click', function () { openMedModal(null); });
    document.getElementById('btn-load-demo-meds').addEventListener('click', loadDemoMeds);

    document.getElementById('pills-schedule-slots').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-take-med]');
      if (!btn) return;
      toggleMedIntake(btn.getAttribute('data-take-med'), btn.getAttribute('data-take-slot'));
    });

    document.getElementById('meds-manage-list').addEventListener('click', function (e) {
      var refillBtn = e.target.closest('[data-refill-med]');
      if (refillBtn) {
        var rId = refillBtn.getAttribute('data-refill-med');
        for (var i = 0; i < state.meds.length; i++) {
          if (state.meds[i].id === rId) {
            var add = state.meds[i].packSize || 30;
            state.meds[i].stock = roundQty((Number(state.meds[i].stock) || 0) + add);
            saveState();
            renderPillsTab();
            showToast('Добавлено +' + add + ' шт.');
            break;
          }
        }
        return;
      }

      var editBtn = e.target.closest('[data-edit-med]');
      if (editBtn) {
        openMedModal(editBtn.getAttribute('data-edit-med'));
        return;
      }

      var delBtn = e.target.closest('[data-del-med]');
      if (delBtn) {
        var dId = delBtn.getAttribute('data-del-med');
        if (!confirm('Удалить это лекарство из списка?')) return;
        state.meds = state.meds.filter(function (m) { return m.id !== dId; });
        saveState();
        renderPillsTab();
        updateHeader();
        showToast('Лекарство удалено');
      }
    });

    // Модалка лекарства
    document.getElementById('med-modal-close').addEventListener('click', closeMedModal);
    document.getElementById('med-modal-cancel').addEventListener('click', closeMedModal);
    document.getElementById('med-modal').addEventListener('click', function (e) {
      if (e.target === this) closeMedModal();
    });
    document.getElementById('med-form').addEventListener('submit', handleMedSubmit);
    document.getElementById('med-per-take').addEventListener('input', syncQuickAmountChips);

    var quickAmts = document.querySelectorAll('#quick-per-take .chip-btn');
    for (var q = 0; q < quickAmts.length; q++) {
      quickAmts[q].addEventListener('click', function () {
        document.getElementById('med-per-take').value = this.getAttribute('data-amt');
        syncQuickAmountChips();
      });
    }

    // Вкладка Для врача
    var docBtns = document.querySelectorAll('#doctor-period-group .seg-btn');
    for (var d = 0; d < docBtns.length; d++) {
      docBtns[d].addEventListener('click', function () {
        doctorDays = parseInt(this.getAttribute('data-days'), 10);
        for (var k = 0; k < docBtns.length; k++) {
          docBtns[k].classList.toggle('active', docBtns[k] === this);
        }
        renderDoctorTab();
        updateHeader();
      });
    }

    document.getElementById('btn-print-report').addEventListener('click', function () {
      renderDoctorTab();
      window.print();
    });

    document.getElementById('btn-share-family').addEventListener('click', shareFamilySummary);

    // Модалка сводки близким
    document.getElementById('share-modal-close').addEventListener('click', function () {
      document.getElementById('share-modal').hidden = true;
    });
    document.getElementById('share-modal-cancel').addEventListener('click', function () {
      document.getElementById('share-modal').hidden = true;
    });
    document.getElementById('share-modal').addEventListener('click', function (e) {
      if (e.target === this) this.hidden = true;
    });
    document.getElementById('btn-copy-summary').addEventListener('click', function () {
      var text = document.getElementById('share-summary-text').value;
      copyTextToClipboard(text).then(function () {
        showToast('Текст скопирован');
      });
    });

    // Вкладка Настройки
    document.getElementById('btn-font-quick').addEventListener('click', function () {
      state.settings.largeFont = !state.settings.largeFont;
      saveState();
      applySettingsToDom();
      showToast(state.settings.largeFont ? 'Крупный шрифт включён' : 'Обычный шрифт включён');
    });

    document.getElementById('btn-theme-quick').addEventListener('click', function () {
      state.settings.darkTheme = !state.settings.darkTheme;
      saveState();
      applySettingsToDom();
      showToast(state.settings.darkTheme ? 'Включена тёмная тема' : 'Включена светлая тема');
    });

    document.getElementById('toggle-monogram').addEventListener('change', function () {
      state.settings.showMonogram = this.checked;
      saveState();
      syncMonogramUI();
    });

    document.getElementById('monogram-theme-swatches').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-monogram-theme]');
      if (!btn) return;
      state.settings.monogramTheme = btn.getAttribute('data-monogram-theme');
      saveState();
      syncMonogramUI();
    });

    document.getElementById('monogram-intensity-row').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-monogram-intensity]');
      if (!btn) return;
      state.settings.monogramIntensity = btn.getAttribute('data-monogram-intensity');
      saveState();
      syncMonogramUI();
    });

    document.getElementById('toggle-large-font').addEventListener('change', function () {
      state.settings.largeFont = this.checked;
      saveState();
      applySettingsToDom();
      showToast(this.checked ? 'Крупный шрифт включён' : 'Обычный шрифт включён');
    });

    document.getElementById('toggle-dark-theme').addEventListener('change', function () {
      state.settings.darkTheme = this.checked;
      saveState();
      applySettingsToDom();
    });

    document.getElementById('input-user-name').addEventListener('input', function () {
      state.settings.userName = this.value.trim();
      saveState();
      syncMonogramUI(this.value);
    });

    document.getElementById('btn-export-backup').addEventListener('click', exportBackup);
    document.getElementById('btn-import-backup').addEventListener('click', function () {
      document.getElementById('input-import-file').click();
    });
    document.getElementById('input-import-file').addEventListener('change', function () {
      if (this.files && this.files[0]) {
        importBackupFile(this.files[0]);
      }
      this.value = '';
    });

    document.getElementById('btn-share-app').addEventListener('click', shareApplication);

    document.getElementById('btn-clear-all').addEventListener('click', function () {
      if (!confirm('Удалить все измерения давления и список лекарств? Это действие нельзя отменить.')) {
        return;
      }
      if (!confirm('Вы точно уверены? Советуем сначала сохранить резервную копию.')) {
        return;
      }
      state = createDefaultState();
      saveState();
      applySettingsToDom();
      renderPressureTab();
      renderPillsTab();
      renderDoctorTab();
      updateHeader();
      showToast('Все данные очищены');
    });
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && (location.protocol === 'http:' || location.protocol === 'https:')) {
      navigator.serviceWorker.register('./sw.js').catch(function () {});
    }
  }

  function init() {
    applySettingsToDom();
    resetPressureFormDatetime();
    bindEvents();
    updateLiveHint();
    renderPressureTab();
    updateHeader();
    registerServiceWorker();
  }

  init();
})();
