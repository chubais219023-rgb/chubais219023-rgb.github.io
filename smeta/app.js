(function () {
  'use strict';

  var STORAGE_KEY = 'smeta_mastera_v1';
  var PRESETS = window.MASTER_PRESETS || { PROFESSIONS: [], createDemoOrders: function () { return []; } };
  var VOICE = window.MASTER_VOICE || {
    parseMasterSpeech: function () {
      return { clientName: '', clientPhone: '', address: '', works: [], materials: [], unmatched: [], totalSum: 0 };
    },
    parseSingleFieldValue: function (field, raw) {
      return field === 'work' ? { work: raw || '', price: null } : (raw || '');
    }
  };

  var MONTHS_NOM = [
    'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
    'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'
  ];
  var MONTHS_GEN = [
    'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
    'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'
  ];
  var MONTHS_SHORT = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек'];
  var STATUS_LABELS = {
    estimate: 'Смета',
    work: 'В работе',
    done: 'Выполнено',
    canceled: 'Отменён'
  };
  var DOC_TITLES = {
    estimate: 'СМЕТА (расчёт стоимости)',
    act: 'АКТ ВЫПОЛНЕННЫХ РАБОТ',
    receipt: 'КВИТАНЦИЯ НА ОПЛАТУ'
  };
  var DEFAULT_EXPENSE_CATEGORIES = [
    'Бензин и дорога',
    'Реклама',
    'Расходники и запчасти',
    'Инструмент',
    'Связь и налоги',
    'Процент фирме',
    'Прочее'
  ];
  var MONOGRAM_THEMES = {
    gold: { frameDark: '#EAB308', textDark: '#FEF08A', frameLight: '#B45309', textLight: '#78350F' },
    copper: { frameDark: '#F97316', textDark: '#FED7AA', frameLight: '#C2410C', textLight: '#7C2D12' },
    teal: { frameDark: '#14B8A6', textDark: '#99F6E4', frameLight: '#0F766E', textLight: '#134E4A' },
    violet: { frameDark: '#A855F7', textDark: '#E9D5FF', frameLight: '#7E22CE', textLight: '#581C87' },
    ruby: { frameDark: '#F43F5E', textDark: '#FECDD3', frameLight: '#BE123C', textLight: '#881337' }
  };

  var state = loadState();
  var activeTab = 'orders';
  var statusFilter = 'all';
  var expenseCatFilter = 'all';
  var expenseListMode = 'month';
  var expenseFilterDate = getLocalDateStr(new Date());
  var ordersDayMode = 'day';
  var ordersDateStr = getLocalDateStr(new Date());
  var moneyPeriodMode = 'day';
  var moneyDateStr = getLocalDateStr(new Date());
  var moneyMonthStr = getLocalMonthStr(new Date());
  var editingWorks = [];
  var editingMaterials = [];
  var currentDocOrderId = null;
  var currentShareOrderId = null;
  var currentDocType = state.settings.defaultDocType || 'estimate';
  var voiceResult = null;
  var voiceRecognition = null;
  var isVoiceRecording = false;
  var voiceTargetMode = 'new';
  var voiceActiveField = 'all';
  var toastTimer = null;

  /* ---------- СОХРАНЕНИЕ И ЗАГРУЗКА ---------- */

  function createDefaultState() {
    return {
      settings: {
        masterName: '',
        masterPhone: '',
        masterCity: '',
        warranty: 'Гарантия на выполненные работы — 12 месяцев.',
        defaultDocType: 'estimate',
        darkTheme: true,
        largeFont: false,
        hideQuickStart: false,
        showMonogram: true,
        monogramTheme: 'gold',
        monogramIntensity: 'medium',
        cockpitDesignV1: true
      },
      nextOrderNum: 1,
      priceList: [],
      orders: [],
      expenses: []
    };
  }

  function loadState() {
    var def = createDefaultState();
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return def;
      var p = JSON.parse(raw);
      if (!p || typeof p !== 'object') return def;

      var mergedSettings = Object.assign({}, def.settings, p.settings || {});
      if (!p.settings || !p.settings.cockpitDesignV1) {
        mergedSettings.darkTheme = true;
        mergedSettings.cockpitDesignV1 = true;
      }

      return {
        settings: mergedSettings,
        nextOrderNum: Number(p.nextOrderNum) >= 1 ? Math.round(Number(p.nextOrderNum)) : 1,
        priceList: Array.isArray(p.priceList) ? p.priceList : [],
        orders: Array.isArray(p.orders) ? p.orders : [],
        expenses: Array.isArray(p.expenses) ? p.expenses : []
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

  /* ---------- УТИЛИТЫ ---------- */

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function getLocalDateStr(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function getLocalTimeStr(d) {
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function getTimeBucket(timeStr) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(timeStr || '').trim());
    if (!m) return 'none';
    var mins = Number(m[1]) * 60 + Number(m[2]);
    if (mins >= 360 && mins < 720) return 'morning';
    if (mins >= 720 && mins < 960) return 'day';
    if (mins >= 960 && mins < 1320) return 'evening';
    return 'night';
  }

  function getLocalMonthStr(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1);
  }

  function shiftMonthStr(ym, delta) {
    var parts = ym.split('-');
    var d = new Date(Number(parts[0]), Number(parts[1]) - 1 + delta, 1);
    return getLocalMonthStr(d);
  }

  function shiftDateStr(ymd, deltaDays) {
    var parts = String(ymd || '').split('-');
    if (parts.length !== 3) return getLocalDateStr(new Date());
    var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]) + deltaDays);
    return getLocalDateStr(d);
  }

  function formatMonthTitle(ym) {
    var parts = ym.split('-');
    return MONTHS_NOM[Number(parts[1]) - 1] + ' ' + parts[0];
  }

  function formatDateFull(dateStr) {
    var parts = String(dateStr || '').split('-');
    if (parts.length !== 3) return dateStr || '';
    return parts[2] + '.' + parts[1] + '.' + parts[0];
  }

  function formatDateShort(dateStr) {
    var parts = String(dateStr || '').split('-');
    if (parts.length !== 3) return dateStr || '';
    return parts[2] + '.' + parts[1];
  }

  function formatDayHeading(ymd) {
    var today = getLocalDateStr(new Date());
    var yest = shiftDateStr(today, -1);
    var parts = String(ymd || '').split('-');
    var readable = parts.length === 3
      ? (Number(parts[2]) + ' ' + MONTHS_GEN[Number(parts[1]) - 1] + ' ' + parts[0])
      : formatDateFull(ymd);
    if (ymd === today) return 'Сегодня, ' + readable;
    if (ymd === yest) return 'Вчера, ' + readable;
    return readable;
  }

  function formatHeroDate(ymd) {
    var SHORT_MON = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
    var today = getLocalDateStr(new Date());
    var yest = shiftDateStr(today, -1);
    var parts = String(ymd || '').split('-');
    if (parts.length !== 3) return ymd || '';
    var dNum = Number(parts[2]);
    var mName = SHORT_MON[Number(parts[1]) - 1] || parts[1];
    var curYear = today.slice(0, 4);
    var shortTxt = dNum + ' ' + mName + (parts[0] !== curYear ? ' ' + parts[0] : '');
    if (ymd === today) return 'Сегодня, ' + dNum + ' ' + mName;
    if (ymd === yest) return 'Вчера, ' + dNum + ' ' + mName;
    return shortTxt;
  }

  function matchesPeriod(dateStr, filterVal, mode) {
    var m = mode;
    if (!m) {
      if (!filterVal) m = 'all';
      else if (String(filterVal).length === 10) m = 'day';
      else m = 'month';
    }
    if (m === 'all') return true;
    if (m === 'day') return String(dateStr || '') === filterVal;
    return String(dateStr || '').slice(0, 7) === filterVal;
  }

  function normalizeExpenseKey(category, title) {
    var c = String(category || 'Прочее').trim().toLowerCase() || 'прочее';
    var t = String(title || '').trim().toLowerCase() || c;
    return c + '||' + t;
  }

  function orderMatchesQuery(o, rawQuery) {
    var q = String(rawQuery || '').trim().toLowerCase();
    if (!q) return true;

    var qDigits = q.replace(/\D/g, '');
    var pDigits = String(o.clientPhone || '').replace(/\D/g, '');
    if (qDigits.length >= 2 && pDigits) {
      if (pDigits.indexOf(qDigits) >= 0) return true;
      var qNorm = (qDigits.length === 11 && (qDigits.charAt(0) === '8' || qDigits.charAt(0) === '7'))
        ? qDigits.slice(1)
        : qDigits;
      var pNorm = (pDigits.length === 11 && (pDigits.charAt(0) === '8' || pDigits.charAt(0) === '7'))
        ? pDigits.slice(1)
        : pDigits;
      if (qNorm.length >= 2 && pNorm.indexOf(qNorm) >= 0) return true;
    }

    var workNames = (o.works || []).map(function (w) { return w.name || ''; }).join(' ');
    var hay = [o.address, o.clientName, o.clientPhone, o.note, String(o.num || ''), workNames]
      .join(' ')
      .toLowerCase()
      .replace(/[.,;:()\-–—\/]+/g, ' ');
    var tokens = q.replace(/[.,;:()\-–—\/]+/g, ' ').split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return true;
    for (var i = 0; i < tokens.length; i++) {
      if (hay.indexOf(tokens[i]) < 0) return false;
    }
    return true;
  }

  function formatMoney(val) {
    var num = Math.round(Number(val) || 0);
    return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' ₽';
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

  function showToast(msg) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.hidden = true;
    }, 2800);
  }

  function closeModalSmooth(target) {
    var el = typeof target === 'string' ? document.getElementById(target) : target;
    if (!el || el.hidden || el.classList.contains('closing')) return;
    el.classList.add('closing');
    setTimeout(function () {
      el.hidden = true;
      el.classList.remove('closing');
    }, 200);
  }

  /* ---------- РАСЧЁТ ЗАКАЗА И ДЕНЕГ ---------- */

  function calcOrderTotals(order) {
    var works = Array.isArray(order.works) ? order.works : [];
    var materials = Array.isArray(order.materials) ? order.materials : [];
    var worksSum = 0;
    var clientMaterialsSum = 0;
    var masterCostsSum = 0;

    for (var i = 0; i < works.length; i++) {
      var w = works[i];
      worksSum += (Number(w.qty) || 0) * (Number(w.price) || 0);
    }

    for (var j = 0; j < materials.length; j++) {
      var m = materials[j];
      var cost = Number(m.cost) || 0;
      if (m.billClient) {
        clientMaterialsSum += cost;
      } else {
        masterCostsSum += cost;
      }
    }

    var subtotal = worksSum + clientMaterialsSum;
    var discVal = Number(order.discountValue) || 0;
    var discount = order.discountType === 'pct'
      ? Math.round((subtotal * Math.max(0, Math.min(100, discVal))) / 100)
      : Math.max(0, Math.round(discVal));
    if (discount > subtotal) discount = Math.round(subtotal);

    var clientTotal = Math.max(0, Math.round(subtotal - discount));
    var profitBeforeFirm = Math.round(worksSum - discount - masterCostsSum);
    var firmPercent = Math.max(0, Math.min(100, Number(order.firmPercent) || 0));
    var firmFee = (firmPercent > 0 && profitBeforeFirm > 0)
      ? Math.round((profitBeforeFirm * firmPercent) / 100)
      : 0;
    var netProfit = profitBeforeFirm - firmFee;

    return {
      worksSum: Math.round(worksSum),
      clientMaterialsSum: Math.round(clientMaterialsSum),
      masterCostsSum: Math.round(masterCostsSum),
      subtotal: Math.round(subtotal),
      discount: discount,
      clientTotal: clientTotal,
      profitBeforeFirm: profitBeforeFirm,
      firmPercent: firmPercent,
      firmFee: firmFee,
      netProfit: netProfit
    };
  }

  function calcPeriodFinances(filterVal, mode) {
    var revenue = 0;
    var orderCosts = 0;
    var firmCosts = 0;
    var generalCosts = 0;
    var doneProfit = 0;
    var doneCount = 0;
    var pipelineSum = 0;

    for (var i = 0; i < state.orders.length; i++) {
      var ord = state.orders[i];
      if (!matchesPeriod(ord.date, filterVal, mode)) continue;
      var t = calcOrderTotals(ord);
      if (ord.status === 'done') {
        doneCount += 1;
        revenue += t.clientTotal;
        orderCosts += t.masterCostsSum;
        firmCosts += t.firmFee;
        doneProfit += t.netProfit;
      } else if (ord.status === 'work' || ord.status === 'estimate') {
        pipelineSum += t.clientTotal;
      }
    }

    for (var j = 0; j < state.expenses.length; j++) {
      var exp = state.expenses[j];
      if (!matchesPeriod(exp.date, filterVal, mode)) continue;
      generalCosts += Number(exp.amount) || 0;
    }

    var netProfit = doneProfit - generalCosts;
    var totalCosts = orderCosts + firmCosts + generalCosts;
    var avgCheck = doneCount > 0 ? Math.round(revenue / doneCount) : 0;

    return {
      revenue: revenue,
      orderCosts: orderCosts,
      firmCosts: firmCosts,
      generalCosts: generalCosts,
      totalCosts: totalCosts,
      netProfit: netProfit,
      doneCount: doneCount,
      avgCheck: avgCheck,
      pipelineSum: pipelineSum
    };
  }

  /* ---------- НАСТРОЙКИ И НАВИГАЦИЯ ---------- */

  function getUserInitials(fullName) {
    var parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'СМ';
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
    var nameForInitials = typeof liveNameOverride === 'string' ? liveNameOverride : state.settings.masterName;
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

    var meta = document.getElementById('meta-theme-color');
    if (meta) meta.setAttribute('content', dark ? '#070B14' : '#D8E2F0');

    var fontQuick = document.getElementById('btn-font-quick');
    if (fontQuick) fontQuick.classList.toggle('active', large);

    var themeQuick = document.getElementById('btn-theme-quick');
    if (themeQuick) {
      themeQuick.innerHTML = dark
        ? '<svg width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 3v2.25m6.364.386l-1.591 1.591M21 12h-2.25m-.386 6.364l-1.591-1.591M12 18.75V21m-4.773-4.227l-1.591 1.591M5.25 12H3m4.227-4.773L5.636 5.636M15.75 12a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0z" /></svg>'
        : '<svg width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M21.752 15.002A9.718 9.718 0 0118 15.75c-5.385 0-9.75-4.365-9.75-9.75 0-1.33.266-2.597.748-3.752A9.753 9.753 0 003 11.25C3 16.635 7.365 21 12.75 21a9.753 9.753 0 009.002-5.998z" /></svg>';
    }

    document.getElementById('toggle-large-font').checked = large;
    document.getElementById('toggle-dark-theme').checked = dark;
    document.getElementById('set-master-name').value = state.settings.masterName || '';
    document.getElementById('set-master-phone').value = state.settings.masterPhone || '';
    document.getElementById('set-master-city').value = state.settings.masterCity || '';
    document.getElementById('set-warranty').value = state.settings.warranty || '';
    document.getElementById('set-default-doc').value = state.settings.defaultDocType || 'estimate';

    var hideQs = Boolean(state.settings.hideQuickStart);
    document.getElementById('professions-box').hidden = hideQs;
    document.getElementById('show-professions-wrap').hidden = !hideQs;

    syncMonogramUI();
  }

  function updateHeader() {
    var titles = {
      orders: 'Заказы и сметы',
      price: 'Прайс-лист',
      money: 'Доходы и расходы',
      settings: 'Настройки мастера'
    };
    var moneySub = moneyPeriodMode === 'all'
      ? 'За всё время работы'
      : (moneyPeriodMode === 'day' ? formatDayHeading(moneyDateStr) : formatMonthTitle(moneyMonthStr));

    var subs = {
      orders: state.settings.darkTheme ? 'Тёмный кокпит' : 'Светлый финтех',
      price: 'Услуги в прайсе: ' + state.priceList.length,
      money: moneySub,
      settings: state.settings.masterName ? state.settings.masterName : 'Реквизиты для смет и актов'
    };

    document.getElementById('header-title').textContent = titles[activeTab] || 'СметаМастера';
    document.getElementById('header-subtitle').textContent = subs[activeTab] || '';

    var curMonthFin = calcPeriodFinances(getLocalMonthStr(new Date()));
    document.getElementById('header-pill').textContent = formatMoney(curMonthFin.netProfit);
  }

  function switchTab(tabName) {
    activeTab = tabName;
    var views = document.querySelectorAll('.tab-view');
    for (var i = 0; i < views.length; i++) {
      views[i].classList.toggle('active', views[i].id === 'tab-' + tabName);
    }
    var btns = document.querySelectorAll('.nav-btn');
    for (var j = 0; j < btns.length; j++) {
      btns[j].classList.toggle('active', btns[j].getAttribute('data-tab') === tabName);
    }

    if (tabName === 'orders') renderOrdersTab();
    else if (tabName === 'price') renderPriceTab();
    else if (tabName === 'money') renderMoneyTab();

    updateHeader();
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  /* ---------- ВКЛАДКА 1: ЗАКАЗЫ ---------- */

  function renderOrdersTab() {
    var todayStr = getLocalDateStr(new Date());
    var isAllDays = ordersDayMode === 'all';
    var isToday = ordersDateStr === todayStr;

    var fin = isAllDays
      ? calcPeriodFinances(getLocalMonthStr(new Date()), 'month')
      : calcPeriodFinances(ordersDateStr, 'day');

    var activeCount = state.orders.filter(function (o) {
      var isAct = o.status === 'work' || o.status === 'estimate';
      if (!isAct) return false;
      return isAllDays ? true : String(o.date || '') === ordersDateStr;
    }).length;

    document.getElementById('orders-hero-label').textContent = isAllDays ? 'Чистая прибыль за месяц' : 'Чистая прибыль за день';
    document.getElementById('orders-hero-tag').textContent = isAllDays
      ? 'В этом месяце'
      : formatHeroDate(ordersDateStr);
    document.getElementById('orders-stat-profit').textContent = formatMoney(fin.netProfit);
    document.getElementById('orders-stat-active').textContent = String(activeCount);
    document.getElementById('orders-stat-revenue').textContent = formatMoney(fin.revenue);
    var swipeHintEl = document.getElementById('orders-hero-swipe-hint');
    if (swipeHintEl) {
      swipeHintEl.textContent = isAllDays ? '‹ смахните, чтобы вернуться к дням ›' : '‹ смахивайте по дням ›';
    }

    var filterChips = document.querySelectorAll('#orders-filter-chips [data-order-chip]');
    for (var fc = 0; fc < filterChips.length; fc++) {
      var chipKey = filterChips[fc].getAttribute('data-order-chip');
      var isActiveChip = false;
      if (chipKey === 'today') isActiveChip = !isAllDays && statusFilter === 'all' && isToday;
      else if (chipKey === 'all') isActiveChip = isAllDays && statusFilter === 'all';
      else isActiveChip = statusFilter === chipKey;
      filterChips[fc].classList.toggle('active', isActiveChip);
    }

    var emptyCard = document.getElementById('orders-empty-card');
    var listEl = document.getElementById('orders-list');
    var q = document.getElementById('orders-search').value.trim();
    var clearBtn = document.getElementById('orders-search-clear');
    var hintEl = document.getElementById('orders-search-hint');
    if (clearBtn) clearBtn.hidden = !q;

    if (state.orders.length === 0) {
      emptyCard.hidden = false;
      if (hintEl) hintEl.hidden = true;
      listEl.innerHTML = '';
      return;
    }
    emptyCard.hidden = true;

    var filtered = state.orders.filter(function (o) {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (q) return orderMatchesQuery(o, q);
      if (!isAllDays && String(o.date || '') !== ordersDateStr) return false;
      return true;
    });

    if (hintEl) {
      if (q) {
        hintEl.textContent = 'Поиск по всем датам · найдено заказов: ' + filtered.length;
        hintEl.hidden = false;
      } else {
        hintEl.hidden = true;
      }
    }

    filtered.sort(function (a, b) {
      if (a.date !== b.date) return String(b.date || '').localeCompare(String(a.date || ''));
      if ((a.time || '') !== (b.time || '')) return String(b.time || '').localeCompare(String(a.time || ''));
      return (b.num || 0) - (a.num || 0);
    });

    if (filtered.length === 0) {
      if (!q && !isAllDays) {
        listEl.innerHTML =
          '<div class="empty-box">' +
          'За ' + escapeHtml(formatDateFull(ordersDateStr)) + ' заказов нет.' +
          '<div style="margin-top:8px;"><button type="button" class="btn btn-soft btn-sm" data-show-all-days="1">Показать за все дни</button></div>' +
          '</div>';
      } else {
        listEl.innerHTML = '<div class="empty-box">По выбранному запросу заказов не найдено.</div>';
      }
      return;
    }

    var html = [];
    for (var i = 0; i < filtered.length; i++) {
      var o = filtered[i];
      var t = calcOrderTotals(o);
      var statusLabel = STATUS_LABELS[o.status] || 'В работе';
      var telClean = String(o.clientPhone || '').replace(/[^\d+]/g, '');
      var hasPhone = Boolean(telClean && /\d/.test(telClean));

      var metaParts = [];
      if (o.address) metaParts.push(escapeHtml(o.address));
      if (o.clientPhone) {
        metaParts.push(
          hasPhone
            ? '<a class="order-phone-link" href="tel:' + escapeHtml(telClean) + '">' + escapeHtml(o.clientPhone) + '</a>'
            : escapeHtml(o.clientPhone)
        );
      }
      var metaHtml = metaParts.join(' · ') || 'Адрес и телефон не указаны';

      var actionBtns = [
        '<button type="button" class="btn btn-primary btn-sm" data-open-doc="' + escapeHtml(o.id) + '">Смета / PDF</button>',
        '<button type="button" class="btn btn-soft btn-sm" data-share-order="' + escapeHtml(o.id) + '">Клиенту</button>'
      ];
      if (hasPhone) {
        actionBtns.push('<a class="btn btn-soft btn-sm" href="tel:' + escapeHtml(telClean) + '">📞 Позвонить</a>');
      }
      actionBtns.push(
        '<button type="button" class="btn btn-soft btn-sm' + ((!hasPhone && o.status === 'done') ? ' btn-full-row' : '') + '" data-edit-order="' + escapeHtml(o.id) + '">Изменить</button>'
      );
      if (o.status !== 'done') {
        actionBtns.push(
          '<button type="button" class="btn btn-ok-soft btn-sm' + (hasPhone ? ' btn-full-row' : '') + '" data-mark-done="' + escapeHtml(o.id) + '">✓ Выполнен</button>'
        );
      }

      html.push(
        '<article class="order-card status-' + escapeHtml(o.status) + '">' +
        '  <div class="order-top">' +
        '    <span class="order-num-date">Заказ № ' + (o.num || 1) + ' · ' + escapeHtml(formatDateFull(o.date)) + (o.time ? ' · ' + escapeHtml(o.time) : '') + '</span>' +
        '    <span class="status-badge ' + escapeHtml(o.status) + '">' + escapeHtml(statusLabel) + '</span>' +
        '  </div>' +
        '  <div class="order-client">' + escapeHtml(o.clientName || 'Без имени') + '</div>' +
        '  <div class="order-meta">' + metaHtml + '</div>' +
        '  <div class="order-summary-row">' +
        '    <span>Клиенту: <strong>' + escapeHtml(formatMoney(t.clientTotal)) + '</strong></span>' +
        (t.firmFee > 0 ? '<span class="order-firm-cut">Фирме (' + t.firmPercent + '%): −' + escapeHtml(formatMoney(t.firmFee)) + '</span>' : '') +
        '    <span class="order-profit">Прибыль: ' + escapeHtml(formatMoney(t.netProfit)) + '</span>' +
        '  </div>' +
        '  <div class="order-actions">' +
        '    ' + actionBtns.join('') +
        '  </div>' +
        '</article>'
      );
    }
    listEl.innerHTML = html.join('');
  }

  /* ---------- ВКЛАДКА 2: ПРАЙС ---------- */

  function renderProfessionsChips() {
    var wrap = document.getElementById('profession-chips');
    var html = [];
    for (var i = 0; i < PRESETS.PROFESSIONS.length; i++) {
      var prof = PRESETS.PROFESSIONS[i];
      html.push(
        '<button type="button" class="chip" data-load-prof="' + escapeHtml(prof.id) + '">' +
        escapeHtml(prof.title) + '</button>'
      );
    }
    wrap.innerHTML = html.join('');
  }

  function renderPriceTab() {
    var hideQs = Boolean(state.settings.hideQuickStart);
    document.getElementById('professions-box').hidden = hideQs;
    document.getElementById('show-professions-wrap').hidden = !hideQs;
    document.getElementById('btn-clear-price').hidden = state.priceList.length === 0;

    var listEl = document.getElementById('price-list');
    var q = document.getElementById('price-search').value.trim().toLowerCase();
    var filtered = state.priceList.filter(function (item) {
      if (!q) return true;
      return (item.name + ' ' + (item.category || '')).toLowerCase().indexOf(q) >= 0;
    });

    if (state.priceList.length === 0) {
      listEl.innerHTML = '<div class="empty-box">Прайс пока пуст. Выберите профессию выше или добавьте свою услугу.</div>';
      return;
    }
    if (filtered.length === 0) {
      listEl.innerHTML = '<div class="empty-box">Услуга с таким названием не найдена.</div>';
      return;
    }

    var html = [];
    for (var i = 0; i < filtered.length; i++) {
      var item = filtered[i];
      html.push(
        '<div class="price-item">' +
        '  <div class="price-item-info">' +
        '    <div class="price-item-name">' + escapeHtml(item.name) + '</div>' +
        '    <div class="price-item-sub">' + escapeHtml((item.category || 'Услуга') + ' · за 1 ' + (item.unit || 'шт')) + '</div>' +
        '  </div>' +
        '  <div class="price-item-right">' +
        '    <span class="price-val">' + escapeHtml(formatMoney(item.price)) + '</span>' +
        '    <button type="button" class="icon-btn" data-edit-price="' + escapeHtml(item.id) + '" aria-label="Изменить">✎</button>' +
        '    <button type="button" class="icon-btn del" data-del-price="' + escapeHtml(item.id) + '" aria-label="Удалить">✕</button>' +
        '  </div>' +
        '</div>'
      );
    }
    listEl.innerHTML = html.join('');
  }

  function openPriceModal(priceId) {
    document.getElementById('pr-form-error').hidden = true;
    var item = null;
    if (priceId) {
      for (var i = 0; i < state.priceList.length; i++) {
        if (state.priceList[i].id === priceId) { item = state.priceList[i]; break; }
      }
    }
    document.getElementById('pr-id').value = item ? item.id : '';
    document.getElementById('price-modal-title').textContent = item ? 'Изменить услугу' : 'Новая услуга';
    document.getElementById('pr-name').value = item ? item.name : '';
    document.getElementById('pr-category').value = item ? (item.category || '') : '';
    document.getElementById('pr-unit').value = item ? (item.unit || 'шт') : 'шт';
    document.getElementById('pr-price').value = item ? item.price : '';
    document.getElementById('price-modal').hidden = false;
    document.getElementById('pr-name').focus();
  }

  /* ---------- ВКЛАДКА 3: ДОХОДЫ ---------- */

  function renderMoneyChart() {
    var svg = document.getElementById('money-chart');
    var titleEl = document.getElementById('money-chart-title');
    var data = [];
    var maxVal = 5000;

    if (moneyPeriodMode === 'day') {
      if (titleEl) titleEl.textContent = 'Выручка и прибыль за 7 дней';
      for (var d = -6; d <= 0; d++) {
        var dayStr = shiftDateStr(moneyDateStr, d);
        var dFin = calcPeriodFinances(dayStr, 'day');
        var dRev = Math.max(0, dFin.revenue);
        var dProf = Math.max(0, dFin.netProfit);
        if (dRev > maxVal) maxVal = dRev;
        if (dProf > maxVal) maxVal = dProf;
        data.push({
          label: formatDateShort(dayStr),
          rev: dRev,
          prof: dProf
        });
      }
    } else {
      if (titleEl) titleEl.textContent = 'Выручка и прибыль за 6 месяцев';
      var baseMonth = moneyPeriodMode === 'month' ? moneyMonthStr : getLocalMonthStr(new Date());
      for (var m = -5; m <= 0; m++) {
        var ym = shiftMonthStr(baseMonth, m);
        var fin = calcPeriodFinances(ym, 'month');
        var rev = Math.max(0, fin.revenue);
        var prof = Math.max(0, fin.netProfit);
        if (rev > maxVal) maxVal = rev;
        if (prof > maxVal) maxVal = prof;
        data.push({
          label: MONTHS_SHORT[Number(ym.split('-')[1]) - 1],
          rev: rev,
          prof: prof
        });
      }
    }

    var W = 500;
    var H = 200;
    var padL = 14;
    var padR = 14;
    var padT = 22;
    var padB = 28;
    var plotW = W - padL - padR;
    var plotH = H - padT - padB;
    var groupW = plotW / data.length;
    var barW = Math.min(26, (groupW - 18) / 2);

    var parts = [];
    parts.push('<line x1="' + padL + '" y1="' + (H - padB) + '" x2="' + (W - padR) + '" y2="' + (H - padB) + '" stroke="currentColor" stroke-opacity="0.2"></line>');

    var isDark = Boolean(state.settings.darkTheme);
    var revColor = isDark ? '#3B82F6' : '#2563EB';
    var profColor = isDark ? '#34D399' : '#047857';

    for (var k = 0; k < data.length; k++) {
      var cx = padL + groupW * k + groupW / 2;
      var hRev = Math.round((data[k].rev / maxVal) * plotH);
      var hProf = Math.round((data[k].prof / maxVal) * plotH);
      var yRev = H - padB - hRev;
      var yProf = H - padB - hProf;

      parts.push('<rect x="' + (cx - barW - 2).toFixed(1) + '" y="' + yRev + '" width="' + barW + '" height="' + hRev + '" rx="4" fill="' + revColor + '"></rect>');
      parts.push('<rect x="' + (cx + 2).toFixed(1) + '" y="' + yProf + '" width="' + barW + '" height="' + hProf + '" rx="4" fill="' + profColor + '"></rect>');

      if (data[k].prof > 0) {
        parts.push('<text x="' + (cx + 2 + barW / 2).toFixed(1) + '" y="' + (yProf - 5) + '" text-anchor="middle" font-size="10" font-weight="700" fill="' + profColor + '">' + Math.round(data[k].prof / 1000) + 'т</text>');
      }
      parts.push('<text x="' + cx.toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.75">' + data[k].label + '</text>');
    }
    svg.innerHTML = parts.join('');
  }

  function populateExpenseCategorySelect() {
    var sel = document.getElementById('exp-category');
    if (!sel) return;
    var currentVal = sel.value;
    var cats = DEFAULT_EXPENSE_CATEGORIES.slice();
    for (var i = 0; i < state.expenses.length; i++) {
      var c = String(state.expenses[i].category || '').trim();
      if (c && cats.indexOf(c) === -1) cats.push(c);
    }
    var opts = [];
    for (var j = 0; j < cats.length; j++) {
      opts.push('<option value="' + escapeHtml(cats[j]) + '">' + escapeHtml(cats[j]) + '</option>');
    }
    opts.push('<option value="__custom__">+ Своя категория...</option>');
    sel.innerHTML = opts.join('');
    if (currentVal && (cats.indexOf(currentVal) >= 0 || currentVal === '__custom__')) {
      sel.value = currentVal;
    } else {
      sel.value = DEFAULT_EXPENSE_CATEGORIES[0];
    }
  }

  function renderDailyBreakdown(mode, periodVal) {
    var card = document.getElementById('money-daily-card');
    var listEl = document.getElementById('money-daily-list');
    if (!card || !listEl) return;

    if (mode === 'day') {
      card.hidden = true;
      return;
    }
    card.hidden = false;

    var daySet = {};
    var i;
    for (i = 0; i < state.orders.length; i++) {
      var o = state.orders[i];
      if (o.status === 'canceled' || !o.date) continue;
      if (!matchesPeriod(o.date, periodVal, mode)) continue;
      if (!daySet[o.date]) daySet[o.date] = 0;
      daySet[o.date] += 1;
    }
    for (i = 0; i < state.expenses.length; i++) {
      var ex = state.expenses[i];
      if (!ex.date) continue;
      if (!matchesPeriod(ex.date, periodVal, mode)) continue;
      if (!daySet[ex.date]) daySet[ex.date] = 0;
    }

    var days = Object.keys(daySet).sort(function (a, b) {
      return b.localeCompare(a);
    });

    if (days.length === 0) {
      listEl.innerHTML = '<div class="empty-box">За выбранный период данных по дням нет.</div>';
      return;
    }

    var todayStr = getLocalDateStr(new Date());
    var html = [];
    for (var k = 0; k < days.length; k++) {
      var dStr = days[k];
      var dFin = calcPeriodFinances(dStr, 'day');
      var totalOrders = daySet[dStr];
      var dayTitle = formatDateFull(dStr) + (dStr === todayStr ? ' · сегодня' : '');
      var profitColor = dFin.netProfit < 0 ? 'var(--danger)' : 'var(--ok)';
      html.push(
        '<button type="button" class="daily-row" data-open-money-day="' + escapeHtml(dStr) + '">' +
        '  <div class="daily-row-left">' +
        '    <strong>' + escapeHtml(dayTitle) + '</strong>' +
        '    <span class="muted small-text">' +
        '      Выполнено ' + dFin.doneCount + ' из ' + totalOrders + ' · Выручка ' + escapeHtml(formatMoney(dFin.revenue)) +
        (dFin.totalCosts > 0 ? ' · Затраты ' + escapeHtml(formatMoney(dFin.totalCosts)) : '') +
        '    </span>' +
        '  </div>' +
        '  <span class="daily-row-profit" style="color:' + profitColor + ';">' + escapeHtml(formatMoney(dFin.netProfit)) + '</span>' +
        '</button>'
      );
    }
    listEl.innerHTML = html.join('');
  }

  function renderTimeStats(periodFilter, mode) {
    var wrap = document.getElementById('money-time-stats');
    if (!wrap) return;

    var buckets = {
      morning: { label: 'Утро · 06:00–12:00', count: 0, sum: 0 },
      day: { label: 'День · 12:00–16:00', count: 0, sum: 0 },
      evening: { label: 'Вечер · 16:00–22:00', count: 0, sum: 0 },
      night: { label: 'Ночь · 22:00–06:00', count: 0, sum: 0 },
      none: { label: 'Без времени', count: 0, sum: 0 }
    };

    var totalOrders = 0;
    for (var i = 0; i < state.orders.length; i++) {
      var o = state.orders[i];
      if (o.status === 'canceled') continue;
      if (!matchesPeriod(o.date, periodFilter, mode)) continue;
      var key = getTimeBucket(o.time);
      var t = calcOrderTotals(o);
      buckets[key].count += 1;
      buckets[key].sum += t.clientTotal;
      totalOrders += 1;
    }

    if (totalOrders === 0) {
      wrap.innerHTML = '<div class="empty-box">За выбранный период заявок нет.</div>';
      return;
    }

    var orderKeys = ['morning', 'day', 'evening'];
    if (buckets.night.count > 0) orderKeys.push('night');
    if (buckets.none.count > 0) orderKeys.push('none');

    var html = [];
    for (var k = 0; k < orderKeys.length; k++) {
      var b = buckets[orderKeys[k]];
      var pct = Math.round((b.count / totalOrders) * 100);
      html.push(
        '<div class="stat-bar-row">' +
        '  <div class="stat-bar-head">' +
        '    <strong>' + escapeHtml(b.label) + '</strong>' +
        '    <span class="stat-bar-sub">' + b.count + ' зак. (' + pct + '%) · ' + escapeHtml(formatMoney(b.sum)) + '</span>' +
        '  </div>' +
        '  <div class="stat-bar-track"><div class="stat-bar-fill" style="width:' + pct + '%;"></div></div>' +
        '</div>'
      );
    }
    wrap.innerHTML = html.join('');
  }

  function renderExpenseCategoryStats(fin, filteredExp) {
    var wrap = document.getElementById('money-expense-categories');
    if (!wrap) return;

    var catMap = {};
    function addCat(name, amount, countDelta, isAuto) {
      if (!catMap[name]) catMap[name] = { name: name, amount: 0, count: 0, autoHint: false };
      catMap[name].amount += amount;
      catMap[name].count += countDelta;
      if (isAuto) catMap[name].autoHint = true;
    }

    if (fin.firmCosts > 0) addCat('Процент фирме', fin.firmCosts, 0, true);
    if (fin.orderCosts > 0) addCat('Материалы и выезды по заказам', fin.orderCosts, 0, true);

    for (var i = 0; i < filteredExp.length; i++) {
      var ex = filteredExp[i];
      var cat = String(ex.category || 'Прочее').trim() || 'Прочее';
      addCat(cat, Number(ex.amount) || 0, 1, false);
    }

    var list = Object.keys(catMap).map(function (k) { return catMap[k]; }).filter(function (x) {
      return x.amount > 0;
    });
    list.sort(function (a, b) { return b.amount - a.amount; });

    if (list.length === 0) {
      wrap.innerHTML = '<div class="empty-box">За выбранный период затрат нет.</div>';
      return;
    }

    var total = fin.totalCosts > 0 ? fin.totalCosts : 1;
    var html = [];
    for (var j = 0; j < list.length; j++) {
      var item = list[j];
      var pct = Math.min(100, Math.round((item.amount / total) * 100));
      var hint = item.autoHint ? ' (вкл. авто из заказов)' : '';
      html.push(
        '<div class="stat-bar-row">' +
        '  <div class="stat-bar-head">' +
        '    <strong>' + escapeHtml(item.name) + '<span class="muted small-text">' + escapeHtml(hint) + '</span></strong>' +
        '    <span class="stat-bar-sub">' + escapeHtml(formatMoney(item.amount)) + ' (' + pct + '%)</span>' +
        '  </div>' +
        '  <div class="stat-bar-track"><div class="stat-bar-fill cost" style="width:' + pct + '%;"></div></div>' +
        '</div>'
      );
    }
    wrap.innerHTML = html.join('');
  }

  function renderMoneyTab() {
    var todayStr = getLocalDateStr(new Date());
    var curMonthStr = getLocalMonthStr(new Date());
    var periodFilter = moneyPeriodMode === 'day'
      ? moneyDateStr
      : (moneyPeriodMode === 'month' ? moneyMonthStr : null);
    var fin = calcPeriodFinances(periodFilter, moneyPeriodMode);

    var modeBtns = document.querySelectorAll('#money-period-switch [data-money-mode]');
    for (var mb = 0; mb < modeBtns.length; mb++) {
      modeBtns[mb].classList.toggle('active', modeBtns[mb].getAttribute('data-money-mode') === moneyPeriodMode);
    }

    var titleText = 'За всё время';
    var subText = 'Все заказы и расходы';
    if (moneyPeriodMode === 'day') {
      titleText = formatDayHeading(moneyDateStr);
      subText = moneyDateStr === todayStr ? 'Показатели за сегодня' : 'Показатели за выбранный день';
    } else if (moneyPeriodMode === 'month') {
      titleText = formatMonthTitle(moneyMonthStr);
      subText = 'Показатели за месяц';
    }

    document.getElementById('money-period-title').textContent = titleText;
    document.getElementById('money-period-sub').textContent = subText;
    document.getElementById('money-prev-period').disabled = moneyPeriodMode === 'all';
    document.getElementById('money-next-period').disabled = moneyPeriodMode === 'all';

    var todayWrap = document.getElementById('money-today-wrap');
    var goTodayBtn = document.getElementById('money-go-today');
    if (moneyPeriodMode === 'day' && moneyDateStr !== todayStr) {
      todayWrap.hidden = false;
      goTodayBtn.textContent = 'Вернуться на сегодня';
    } else if (moneyPeriodMode === 'month' && moneyMonthStr !== curMonthStr) {
      todayWrap.hidden = false;
      goTodayBtn.textContent = 'Текущий месяц';
    } else {
      todayWrap.hidden = true;
    }

    var profitEl = document.getElementById('money-net-profit');
    profitEl.textContent = formatMoney(fin.netProfit);
    profitEl.style.color = fin.netProfit < 0 ? 'var(--danger)' : 'var(--ok)';

    document.getElementById('money-revenue').textContent = formatMoney(fin.revenue);
    document.getElementById('money-done-count').textContent = String(fin.doneCount);
    document.getElementById('money-order-costs').textContent = formatMoney(fin.orderCosts);
    document.getElementById('money-firm-costs').textContent = formatMoney(fin.firmCosts);
    document.getElementById('money-general-costs').textContent = formatMoney(fin.generalCosts);
    document.getElementById('money-total-costs').textContent = formatMoney(fin.totalCosts);
    document.getElementById('money-avg-check').textContent = formatMoney(fin.avgCheck);
    document.getElementById('money-pipeline').textContent = formatMoney(fin.pipelineSum);

    document.getElementById('money-print-header').innerHTML =
      '<h1>Финансовый отчёт мастера</h1>' +
      '<div>' +
      (state.settings.masterName ? escapeHtml(state.settings.masterName) + ' · ' : '') +
      'Период: ' + escapeHtml(titleText) +
      ' · Сформировано: ' + escapeHtml(formatDateFull(todayStr)) +
      '</div>';

    var expDate = document.getElementById('exp-date');
    if (moneyPeriodMode === 'day') {
      expDate.value = moneyDateStr;
    } else if (!expDate.value) {
      expDate.value = todayStr;
    }

    populateExpenseCategorySelect();
    renderDailyBreakdown(moneyPeriodMode, periodFilter);
    renderTimeStats(periodFilter, moneyPeriodMode);

    var filteredExp = state.expenses.filter(function (ex) {
      return matchesPeriod(ex.date, periodFilter, moneyPeriodMode);
    }).sort(function (a, b) {
      return String(b.date || '').localeCompare(String(a.date || ''));
    });

    renderExpenseCategoryStats(fin, filteredExp);

    var listMonthStr = moneyPeriodMode === 'month'
      ? moneyMonthStr
      : (moneyPeriodMode === 'day' ? moneyDateStr.slice(0, 7) : expenseFilterDate.slice(0, 7));

    var listExp = state.expenses.filter(function (ex) {
      if (expenseListMode === 'day') return String(ex.date || '') === expenseFilterDate;
      return String(ex.date || '').slice(0, 7) === listMonthStr;
    }).sort(function (a, b) {
      return String(b.date || '').localeCompare(String(a.date || ''));
    });

    var expModeBtns = document.querySelectorAll('#exp-list-mode [data-exp-mode]');
    for (var em = 0; em < expModeBtns.length; em++) {
      expModeBtns[em].classList.toggle('active', expModeBtns[em].getAttribute('data-exp-mode') === expenseListMode);
    }
    var expFilterDateEl = document.getElementById('exp-filter-date');
    if (expFilterDateEl) expFilterDateEl.value = expenseFilterDate;

    var listSum = 0;
    for (var ls = 0; ls < listExp.length; ls++) {
      listSum += Number(listExp[ls].amount) || 0;
    }
    var expSummaryEl = document.getElementById('exp-list-summary');
    if (expSummaryEl) {
      expSummaryEl.textContent = (expenseListMode === 'day'
        ? 'Траты за ' + formatDateFull(expenseFilterDate)
        : 'Траты за ' + formatMonthTitle(listMonthStr)) + ' · Итого: −' + formatMoney(listSum);
    }

    var catCounts = {};
    for (var cIdx = 0; cIdx < listExp.length; cIdx++) {
      var catName = String(listExp[cIdx].category || 'Прочее').trim() || 'Прочее';
      catCounts[catName] = (catCounts[catName] || 0) + 1;
    }
    if (expenseCatFilter !== 'all' && !catCounts[expenseCatFilter]) {
      expenseCatFilter = 'all';
    }

    var chipsWrap = document.getElementById('expenses-cat-chips');
    if (listExp.length > 0) {
      var chipHtml = ['<button type="button" class="chip' + (expenseCatFilter === 'all' ? ' active' : '') + '" data-exp-cat="all">Все (' + listExp.length + ')</button>'];
      var catKeys = Object.keys(catCounts);
      for (var ck = 0; ck < catKeys.length; ck++) {
        var cname = catKeys[ck];
        chipHtml.push(
          '<button type="button" class="chip' + (expenseCatFilter === cname ? ' active' : '') + '" data-exp-cat="' + escapeHtml(cname) + '">' +
          escapeHtml(cname) + ' (' + catCounts[cname] + ')</button>'
        );
      }
      chipsWrap.innerHTML = chipHtml.join('');
    } else {
      chipsWrap.innerHTML = '';
    }

    var visibleExp = expenseCatFilter === 'all'
      ? listExp
      : listExp.filter(function (ex) { return (String(ex.category || 'Прочее').trim() || 'Прочее') === expenseCatFilter; });

    var expListEl = document.getElementById('expenses-list');
    if (visibleExp.length === 0) {
      expListEl.innerHTML = '<div class="empty-box">' +
        (expenseListMode === 'day'
          ? 'Расходов за ' + escapeHtml(formatDateFull(expenseFilterDate)) + ' нет.'
          : 'Расходов за ' + escapeHtml(formatMonthTitle(listMonthStr)) + ' нет.') +
        '</div>';
    } else {
      var grouped = [];
      var groupMap = {};
      for (var i = 0; i < visibleExp.length; i++) {
        var ex = visibleExp[i];
        var exCat = String(ex.category || 'Прочее').trim() || 'Прочее';
        var exTitle = String(ex.title || '').trim() || exCat;
        var gKey = normalizeExpenseKey(exCat, exTitle);
        if (!groupMap[gKey]) {
          groupMap[gKey] = {
            category: exCat,
            title: exTitle,
            amount: 0,
            ids: [],
            dates: []
          };
          grouped.push(groupMap[gKey]);
        }
        groupMap[gKey].amount += Number(ex.amount) || 0;
        groupMap[gKey].ids.push(ex.id);
        if (ex.date && groupMap[gKey].dates.indexOf(ex.date) === -1) {
          groupMap[gKey].dates.push(ex.date);
        }
      }

      var html = [];
      for (var g = 0; g < grouped.length; g++) {
        var grp = grouped[g];
        var dateLabel = '';
        if (grp.dates.length <= 1) {
          dateLabel = formatDateFull(grp.dates[0] || '') + (grp.ids.length > 1 ? ' · ' + grp.ids.length + ' зап.' : '');
        } else if (grp.dates.length <= 3) {
          dateLabel = grp.ids.length + ' зап. · ' + grp.dates.map(formatDateShort).join(', ');
        } else {
          dateLabel = grp.ids.length + ' зап. · ' + formatDateShort(grp.dates[grp.dates.length - 1]) + '–' + formatDateShort(grp.dates[0]);
        }

        html.push(
          '<div class="expense-row">' +
          '  <div>' +
          '    <span class="expense-cat-badge">' + escapeHtml(grp.category) + '</span>' +
          '    <div><strong>' + escapeHtml(grp.title) + '</strong></div>' +
          '    <div class="muted small-text">' + escapeHtml(dateLabel) + '</div>' +
          '  </div>' +
          '  <div style="display:flex;align-items:center;gap:8px;">' +
          '    <strong>−' + escapeHtml(formatMoney(grp.amount)) + '</strong>' +
          '    <button type="button" class="icon-btn del no-print" data-del-expense-ids="' + escapeHtml(grp.ids.join(',')) + '" data-del-expense-label="' + escapeHtml(grp.title) + '" data-del-expense-sum="' + escapeHtml(formatMoney(grp.amount)) + '" aria-label="Удалить">✕</button>' +
          '  </div>' +
          '</div>'
        );
      }
      expListEl.innerHTML = html.join('');
    }

    renderMoneyChart();
  }

  /* ---------- МОДАЛЬНОЕ ОКНО ЗАКАЗА ---------- */

  function populateOrderPriceSelect() {
    var sel = document.getElementById('ord-price-select');
    if (state.priceList.length === 0) {
      sel.innerHTML = '<option value="">Сначала добавьте услуги в «Прайс»</option>';
      return;
    }
    var opts = [];
    for (var i = 0; i < state.priceList.length; i++) {
      var p = state.priceList[i];
      opts.push('<option value="' + escapeHtml(p.id) + '">' + escapeHtml(p.name) + ' — ' + formatMoney(p.price) + '</option>');
    }
    sel.innerHTML = opts.join('');
  }

  function syncFirmChips(val) {
    var num = Math.round(Number(val) || 0);
    var chips = document.querySelectorAll('#ord-firm-chips [data-firm-pct]');
    for (var i = 0; i < chips.length; i++) {
      var chipPct = Number(chips[i].getAttribute('data-firm-pct'));
      chips[i].classList.toggle('active', chipPct === num);
    }
  }

  function updateOrderLiveTotals() {
    var t = calcOrderTotals({
      works: editingWorks,
      materials: editingMaterials,
      discountValue: document.getElementById('ord-discount-val').value,
      discountType: document.getElementById('ord-discount-type').value,
      firmPercent: document.getElementById('ord-firm-pct').value
    });

    document.getElementById('ord-live-totals').innerHTML =
      '<span>Итого клиенту: <strong>' + escapeHtml(formatMoney(t.clientTotal)) + '</strong></span>' +
      (t.firmFee > 0 ? '<span style="color:var(--warn);">Фирме (' + t.firmPercent + '%): <strong>−' + escapeHtml(formatMoney(t.firmFee)) + '</strong></span>' : '') +
      '<span>Чистая прибыль: <strong style="color:var(--ok);">' + escapeHtml(formatMoney(t.netProfit)) + '</strong></span>';
  }

  function renderOrderWorks() {
    var wrap = document.getElementById('ord-works-list');
    if (editingWorks.length === 0) {
      wrap.innerHTML = '<div class="muted small-text">Добавьте услуги из прайса или свою строку работы.</div>';
      updateOrderLiveTotals();
      return;
    }
    var html = [];
    for (var i = 0; i < editingWorks.length; i++) {
      var w = editingWorks[i];
      var lineSum = Math.round((Number(w.qty) || 0) * (Number(w.price) || 0));
      html.push(
        '<div class="line-row">' +
        '  <div class="line-row-top">' +
        '    <input type="text" class="input" data-work-field="name" data-idx="' + i + '" value="' + escapeHtml(w.name) + '" placeholder="Название работы">' +
        '    <button type="button" class="icon-btn del" data-del-work="' + i + '" aria-label="Удалить">✕</button>' +
        '  </div>' +
        '  <div class="line-row-nums">' +
        '    <input type="number" class="input" data-work-field="qty" data-idx="' + i + '" step="0.5" min="0.5" value="' + escapeHtml(w.qty) + '" title="Количество">' +
        '    <input type="text" class="input" data-work-field="unit" data-idx="' + i + '" value="' + escapeHtml(w.unit || 'шт') + '" placeholder="Ед.">' +
        '    <input type="number" class="input" data-work-field="price" data-idx="' + i + '" min="0" value="' + escapeHtml(w.price) + '" placeholder="Цена ₽">' +
        '    <span class="line-sum" data-work-sum="' + i + '">' + escapeHtml(formatMoney(lineSum)) + '</span>' +
        '  </div>' +
        '</div>'
      );
    }
    wrap.innerHTML = html.join('');
    updateOrderLiveTotals();
  }

  function renderOrderMaterials() {
    var wrap = document.getElementById('ord-materials-list');
    if (editingMaterials.length === 0) {
      wrap.innerHTML = '';
      updateOrderLiveTotals();
      return;
    }
    var html = [];
    for (var i = 0; i < editingMaterials.length; i++) {
      var m = editingMaterials[i];
      html.push(
        '<div class="line-row">' +
        '  <div class="line-row-top">' +
        '    <input type="text" class="input" data-mat-field="name" data-idx="' + i + '" value="' + escapeHtml(m.name) + '" placeholder="Материал или расход (напр. замок / бензин)">' +
        '    <button type="button" class="icon-btn del" data-del-mat="' + i + '" aria-label="Удалить">✕</button>' +
        '  </div>' +
        '  <div class="mat-row-nums">' +
        '    <input type="number" class="input" data-mat-field="cost" data-idx="' + i + '" min="0" value="' + escapeHtml(m.cost) + '" placeholder="Сумма ₽">' +
        '    <select class="input" data-mat-field="billClient" data-idx="' + i + '">' +
        '      <option value="1"' + (m.billClient ? ' selected' : '') + '>В счёт клиенту</option>' +
        '      <option value="0"' + (!m.billClient ? ' selected' : '') + '>Личный расход мастера</option>' +
        '    </select>' +
        '  </div>' +
        '</div>'
      );
    }
    wrap.innerHTML = html.join('');
    updateOrderLiveTotals();
  }

  function openOrderModal(orderId) {
    document.getElementById('ord-form-error').hidden = true;
    populateOrderPriceSelect();

    var ord = null;
    if (orderId) {
      for (var i = 0; i < state.orders.length; i++) {
        if (state.orders[i].id === orderId) { ord = state.orders[i]; break; }
      }
    }

    document.getElementById('ord-id').value = ord ? ord.id : '';
    document.getElementById('order-modal-title').textContent = ord ? 'Заказ № ' + ord.num : 'Новый заказ / Смета';
    document.getElementById('ord-client-name').value = ord ? (ord.clientName || '') : '';
    document.getElementById('ord-client-phone').value = ord ? (ord.clientPhone || '') : '';
    document.getElementById('ord-address').value = ord ? (ord.address || '') : '';
    document.getElementById('ord-date').value = ord ? (ord.date || getLocalDateStr(new Date())) : getLocalDateStr(new Date());
    document.getElementById('ord-time').value = ord ? (ord.time || '') : getLocalTimeStr(new Date());
    document.getElementById('ord-status').value = ord ? (ord.status || 'work') : 'work';
    var firmPct = ord ? (Number(ord.firmPercent) || 0) : 0;
    document.getElementById('ord-firm-pct').value = firmPct;
    syncFirmChips(firmPct);
    document.getElementById('ord-discount-val').value = ord ? (ord.discountValue || 0) : 0;
    document.getElementById('ord-discount-type').value = ord ? (ord.discountType || 'rub') : 'rub';
    document.getElementById('ord-note').value = ord ? (ord.note || '') : '';
    document.getElementById('btn-delete-order').hidden = !ord;

    editingWorks = ord && Array.isArray(ord.works) ? JSON.parse(JSON.stringify(ord.works)) : [];
    editingMaterials = ord && Array.isArray(ord.materials) ? JSON.parse(JSON.stringify(ord.materials)) : [];

    renderOrderWorks();
    renderOrderMaterials();
    document.getElementById('order-modal').hidden = false;
  }

  /* ---------- ДОКУМЕНТ СМЕТА / АКТ И ОТПРАВКА КЛИЕНТУ ---------- */

  function findOrderById(orderId) {
    for (var i = 0; i < state.orders.length; i++) {
      if (state.orders[i].id === orderId) return state.orders[i];
    }
    return null;
  }

  function renderPrintableDocument() {
    var order = findOrderById(currentDocOrderId);
    if (!order) return;

    var t = calcOrderTotals(order);
    var docTitle = DOC_TITLES[currentDocType] || DOC_TITLES.estimate;
    var masterInfo = [state.settings.masterName, state.settings.masterPhone, state.settings.masterCity].filter(Boolean);
    var clientMats = (order.materials || []).filter(function (m) { return m.billClient; });

    var rowsHtml = [];
    for (var i = 0; i < (order.works || []).length; i++) {
      var w = order.works[i];
      var sum = Math.round((Number(w.qty) || 0) * (Number(w.price) || 0));
      rowsHtml.push(
        '<tr>' +
        '<td>' + (i + 1) + '. ' + escapeHtml(w.name) + '</td>' +
        '<td class="num">' + escapeHtml(w.qty + ' ' + (w.unit || 'шт')) + '</td>' +
        '<td class="num">' + escapeHtml(formatMoney(w.price)) + '</td>' +
        '<td class="num"><strong>' + escapeHtml(formatMoney(sum)) + '</strong></td>' +
        '</tr>'
      );
    }

    for (var j = 0; j < clientMats.length; j++) {
      var cm = clientMats[j];
      rowsHtml.push(
        '<tr>' +
        '<td>Материал: ' + escapeHtml(cm.name) + '</td>' +
        '<td class="num">1 шт</td>' +
        '<td class="num">' + escapeHtml(formatMoney(cm.cost)) + '</td>' +
        '<td class="num"><strong>' + escapeHtml(formatMoney(cm.cost)) + '</strong></td>' +
        '</tr>'
      );
    }

    var discLine = t.discount > 0
      ? '<div style="text-align:right;margin-bottom:4px;font-size:0.88rem;">Скидка: −' + escapeHtml(formatMoney(t.discount)) + '</div>'
      : '';

    var signsHtml = currentDocType === 'act' || currentDocType === 'receipt'
      ? '<div class="doc-signs">' +
        '  <div><div class="sign-line"></div><div>Исполнитель: ' + escapeHtml(state.settings.masterName || 'Мастер') + '</div></div>' +
        '  <div><div class="sign-line"></div><div>Заказчик (претензий не имею)</div></div>' +
        '</div>'
      : '';

    document.getElementById('printable-doc').innerHTML =
      '<div class="doc-head">' +
      '  <div>' +
      '    <h2 class="doc-title">' + escapeHtml(docTitle) + '</h2>' +
      '    <div>Документ № ' + (order.num || 1) + ' от ' + escapeHtml(formatDateFull(order.date)) + '</div>' +
      '  </div>' +
      '  <div style="text-align:right;">' +
      (masterInfo.length ? '<strong>' + escapeHtml(masterInfo[0]) + '</strong><br>' + escapeHtml(masterInfo.slice(1).join(' · ')) : 'Исполнитель: Мастер') +
      '  </div>' +
      '</div>' +
      '<div class="doc-meta-grid">' +
      '  <div><strong>Заказчик:</strong> ' + escapeHtml(order.clientName || '—') + '</div>' +
      '  <div><strong>Телефон:</strong> ' + escapeHtml(order.clientPhone || '—') + '</div>' +
      '  <div style="grid-column:1/-1;"><strong>Адрес:</strong> ' + escapeHtml(order.address || '—') + '</div>' +
      '</div>' +
      '<table class="doc-table">' +
      '  <thead><tr><th>Наименование</th><th class="num">Кол-во</th><th class="num">Цена</th><th class="num">Сумма</th></tr></thead>' +
      '  <tbody>' + (rowsHtml.length ? rowsHtml.join('') : '<tr><td colspan="4">Позиции не добавлены</td></tr>') + '</tbody>' +
      '</table>' +
      discLine +
      '<div class="doc-total-box">Итого к оплате: ' + escapeHtml(formatMoney(t.clientTotal)) + '</div>' +
      (state.settings.warranty ? '<div class="doc-warranty">' + escapeHtml(state.settings.warranty) + '</div>' : '') +
      signsHtml;
  }

  function openDocModal(orderId) {
    currentDocOrderId = orderId;
    currentDocType = state.settings.defaultDocType || 'estimate';
    var btns = document.querySelectorAll('#doc-type-switch .seg-btn');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('active', btns[i].getAttribute('data-doc-type') === currentDocType);
    }
    renderPrintableDocument();
    document.getElementById('doc-modal').hidden = false;
  }

  function buildClientShareText(order) {
    var t = calcOrderTotals(order);
    var lines = [];
    var docName = currentDocType === 'act' ? 'Акт работ' : (currentDocType === 'receipt' ? 'Квитанция' : 'Смета');
    lines.push(docName + ' № ' + (order.num || 1) + ' от ' + formatDateFull(order.date));
    if (order.clientName) lines.push('Клиент: ' + order.clientName);
    if (order.address) lines.push('Адрес: ' + order.address);
    lines.push('');

    var works = order.works || [];
    for (var i = 0; i < works.length; i++) {
      var w = works[i];
      var s = Math.round((Number(w.qty) || 0) * (Number(w.price) || 0));
      lines.push((i + 1) + '. ' + w.name + ' (' + w.qty + ' ' + (w.unit || 'шт') + ') — ' + formatMoney(s));
    }

    var clientMats = (order.materials || []).filter(function (m) { return m.billClient; });
    for (var j = 0; j < clientMats.length; j++) {
      lines.push('• Материал: ' + clientMats[j].name + ' — ' + formatMoney(clientMats[j].cost));
    }

    if (t.discount > 0) {
      lines.push('Скидка: −' + formatMoney(t.discount));
    }
    lines.push('');
    lines.push('Итого к оплате: ' + formatMoney(t.clientTotal));
    if (state.settings.warranty) lines.push(state.settings.warranty);
    if (state.settings.masterName || state.settings.masterPhone) {
      lines.push('');
      lines.push([state.settings.masterName, state.settings.masterPhone].filter(Boolean).join(', '));
    }
    return lines.join('\n');
  }

  function copyText(text) {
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
        if (ok) resolve(); else reject();
      } catch (e) {
        document.body.removeChild(ta);
        reject(e);
      }
    });
  }

  function normalizeRuPhone(rawPhone) {
    var digits = String(rawPhone || '').replace(/[^\d]/g, '');
    if (digits.length === 11 && digits.charAt(0) === '8') {
      return '7' + digits.slice(1);
    }
    if (digits.length === 10 && digits.charAt(0) === '9') {
      return '7' + digits;
    }
    return digits;
  }

  function shareOrderToClient(orderId) {
    var order = findOrderById(orderId);
    if (!order) return;
    currentShareOrderId = orderId;
    var text = buildClientShareText(order);
    document.getElementById('share-client-textarea').value = text;
    document.getElementById('share-client-email').value = '';
    document.getElementById('share-text-modal').hidden = false;
  }

  /* ---------- СОБЫТИЯ ---------- */

  function bindEvents() {
    // Нижняя навигация
    var navBtns = document.querySelectorAll('.nav-btn');
    for (var i = 0; i < navBtns.length; i++) {
      navBtns[i].addEventListener('click', function () {
        switchTab(this.getAttribute('data-tab'));
      });
    }

    // Заказы
    document.getElementById('btn-new-order').addEventListener('click', function () { openOrderModal(null); });
    document.getElementById('btn-empty-new-order').addEventListener('click', function () { openOrderModal(null); });

    document.getElementById('btn-load-demo-orders').addEventListener('click', function () {
      var today = new Date();
      var yest = new Date();
      yest.setDate(yest.getDate() - 1);
      var demos = PRESETS.createDemoOrders(getLocalDateStr(today), getLocalDateStr(yest));
      state.orders = state.orders.concat(demos);
      state.nextOrderNum = Math.max(state.nextOrderNum, 3);
      saveState();
      renderOrdersTab();
      updateHeader();
      showToast('Добавлено 2 примера заказов');
    });

    function animateSlideTransition(slideEl, dir, updateFn) {
      if (!slideEl) {
        updateFn();
        return;
      }
      if (slideEl._slideTimer) {
        clearTimeout(slideEl._slideTimer);
        slideEl._slideTimer = null;
      }
      // dir === -1: свайп вправо (вчера) -> уходит вправо (+28px), новый въезжает слева (-24px)
      // dir === 1: свайп влево (завтра) -> уходит влево (-28px), новый въезжает справа (+24px)
      var outX = dir < 0 ? 28 : -28;
      var inX = dir < 0 ? -24 : 24;

      slideEl.style.transition = 'transform 115ms ease-in, opacity 115ms ease-in';
      slideEl.style.transform = 'translateX(' + outX + 'px)';
      slideEl.style.opacity = '0';

      slideEl._slideTimer = setTimeout(function () {
        slideEl._slideTimer = null;
        updateFn();
        slideEl.style.transition = 'none';
        slideEl.style.transform = 'translateX(' + inX + 'px)';
        slideEl.style.opacity = '0';
        void slideEl.offsetWidth;
        slideEl.style.transition = 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease-out';
        slideEl.style.transform = 'translateX(0)';
        slideEl.style.opacity = '1';
      }, 115);
    }

    function bindHorizontalSwipe(areaEl, slideEl, onSwipe, canSwipeFn) {
      if (!areaEl || !slideEl) return;
      var startX = 0;
      var startY = 0;
      var curDx = 0;
      var tracking = false;
      var axis = null; // 'x' | 'y'

      function isInteractive(target) {
        return Boolean(target && target.closest && target.closest('button, input, select, textarea, a'));
      }

      function canUse() {
        return typeof canSwipeFn === 'function' ? Boolean(canSwipeFn()) : true;
      }

      function onStart(x, y, target) {
        if (isInteractive(target) || !canUse()) return;
        if (slideEl._slideTimer) {
          clearTimeout(slideEl._slideTimer);
          slideEl._slideTimer = null;
        }
        tracking = true;
        axis = null;
        startX = x;
        startY = y;
        curDx = 0;
        slideEl.style.transition = 'none';
      }

      function onMove(x, y, preventFn) {
        if (!tracking) return;
        var dx = x - startX;
        var dy = y - startY;
        if (!axis) {
          if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
          if (Math.abs(dx) > Math.abs(dy) * 1.15) {
            axis = 'x';
            areaEl.classList.add('is-dragging');
          } else {
            axis = 'y';
            tracking = false;
            return;
          }
        }
        if (axis === 'x') {
          if (preventFn) preventFn();
          curDx = dx;
          var clamped = Math.max(-92, Math.min(92, dx * 0.72));
          var op = Math.max(0.45, 1 - Math.abs(clamped) / 140);
          slideEl.style.transform = 'translateX(' + clamped + 'px)';
          slideEl.style.opacity = String(op);
        }
      }

      function onEnd() {
        if (!tracking) return;
        tracking = false;
        areaEl.classList.remove('is-dragging');
        if (axis === 'x' && Math.abs(curDx) >= 44 && canUse()) {
          var dir = curDx > 0 ? -1 : 1;
          if (navigator.vibrate) {
            try { navigator.vibrate(12); } catch (e) {}
          }
          animateSlideTransition(slideEl, dir, function () {
            onSwipe(dir);
          });
        } else {
          slideEl.style.transition = 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease-out';
          slideEl.style.transform = 'translateX(0)';
          slideEl.style.opacity = '1';
        }
        axis = null;
        curDx = 0;
      }

      areaEl.addEventListener('touchstart', function (e) {
        if (!e.touches || e.touches.length !== 1) return;
        onStart(e.touches[0].clientX, e.touches[0].clientY, e.target);
      }, { passive: true });

      areaEl.addEventListener('touchmove', function (e) {
        if (!tracking || !e.touches || e.touches.length !== 1) return;
        onMove(e.touches[0].clientX, e.touches[0].clientY, function () {
          if (e.cancelable) e.preventDefault();
        });
      }, { passive: false });

      areaEl.addEventListener('touchend', onEnd);
      areaEl.addEventListener('touchcancel', onEnd);

      areaEl.addEventListener('mousedown', function (e) {
        if (e.button !== 0) return;
        onStart(e.clientX, e.clientY, e.target);
      });

      window.addEventListener('mousemove', function (e) {
        if (!tracking) return;
        onMove(e.clientX, e.clientY);
      });

      window.addEventListener('mouseup', function () {
        if (tracking) onEnd();
      });
    }

    function shiftOrdersDayWithSlide(dir) {
      animateSlideTransition(document.getElementById('orders-hero-slide'), dir, function () {
        ordersDayMode = 'day';
        ordersDateStr = shiftDateStr(ordersDateStr, dir);
        renderOrdersTab();
      });
    }

    document.getElementById('orders-prev-day').addEventListener('click', function () {
      shiftOrdersDayWithSlide(-1);
    });

    document.getElementById('orders-next-day').addEventListener('click', function () {
      shiftOrdersDayWithSlide(1);
    });

    bindHorizontalSwipe(
      document.getElementById('orders-hero-card'),
      document.getElementById('orders-hero-slide'),
      function (dir) {
        ordersDayMode = 'day';
        ordersDateStr = shiftDateStr(ordersDateStr, dir);
        renderOrdersTab();
      }
    );

    document.getElementById('orders-search').addEventListener('input', renderOrdersTab);
    document.getElementById('orders-search-clear').addEventListener('click', function () {
      var inp = document.getElementById('orders-search');
      inp.value = '';
      renderOrdersTab();
      inp.focus();
    });

    document.getElementById('orders-filter-chips').addEventListener('click', function (e) {
      var chip = e.target.closest('[data-order-chip]');
      if (!chip) return;
      var mode = chip.getAttribute('data-order-chip');
      if (mode === 'today') {
        ordersDayMode = 'day';
        ordersDateStr = getLocalDateStr(new Date());
        statusFilter = 'all';
      } else if (mode === 'all') {
        ordersDayMode = 'all';
        statusFilter = 'all';
      } else {
        statusFilter = mode;
      }
      renderOrdersTab();
    });

    document.getElementById('orders-list').addEventListener('click', function (e) {
      var allDaysBtn = e.target.closest('[data-show-all-days]');
      if (allDaysBtn) {
        ordersDayMode = 'all';
        statusFilter = 'all';
        renderOrdersTab();
        return;
      }

      var docBtn = e.target.closest('[data-open-doc]');
      if (docBtn) { openDocModal(docBtn.getAttribute('data-open-doc')); return; }

      var shareBtn = e.target.closest('[data-share-order]');
      if (shareBtn) {
        currentDocType = state.settings.defaultDocType || 'estimate';
        shareOrderToClient(shareBtn.getAttribute('data-share-order'));
        return;
      }

      var editBtn = e.target.closest('[data-edit-order]');
      if (editBtn) { openOrderModal(editBtn.getAttribute('data-edit-order')); return; }

      var doneBtn = e.target.closest('[data-mark-done]');
      if (doneBtn) {
        var o = findOrderById(doneBtn.getAttribute('data-mark-done'));
        if (!o) return;
        o.status = 'done';
        saveState();
        renderOrdersTab();
        updateHeader();
        showToast('Заказ № ' + o.num + ' выполнен!');
      }
    });

    // Конструктор заказа
    document.getElementById('btn-add-from-price').addEventListener('click', function () {
      var id = document.getElementById('ord-price-select').value;
      if (!id) return;
      for (var i = 0; i < state.priceList.length; i++) {
        if (state.priceList[i].id === id) {
          var p = state.priceList[i];
          editingWorks.push({ name: p.name, qty: 1, unit: p.unit || 'шт', price: p.price });
          renderOrderWorks();
          break;
        }
      }
    });

    document.getElementById('btn-add-custom-work').addEventListener('click', function () {
      editingWorks.push({ name: '', qty: 1, unit: 'шт', price: 0 });
      renderOrderWorks();
    });

    document.getElementById('btn-order-voice-works').addEventListener('click', function () {
      openVoiceModal('append');
    });

    document.getElementById('btn-add-material').addEventListener('click', function () {
      editingMaterials.push({ name: '', cost: 0, billClient: true });
      renderOrderMaterials();
    });

    document.getElementById('ord-works-list').addEventListener('input', function (e) {
      var idx = parseInt(e.target.getAttribute('data-idx'), 10);
      var field = e.target.getAttribute('data-work-field');
      if (isNaN(idx) || !field || !editingWorks[idx]) return;
      editingWorks[idx][field] = (field === 'qty' || field === 'price')
        ? Number(e.target.value) || 0
        : e.target.value;
      var sumEl = document.querySelector('[data-work-sum="' + idx + '"]');
      if (sumEl) {
        sumEl.textContent = formatMoney((Number(editingWorks[idx].qty) || 0) * (Number(editingWorks[idx].price) || 0));
      }
      updateOrderLiveTotals();
    });

    document.getElementById('ord-works-list').addEventListener('click', function (e) {
      var rm = e.target.closest('[data-del-work]');
      if (!rm) return;
      editingWorks.splice(parseInt(rm.getAttribute('data-del-work'), 10), 1);
      renderOrderWorks();
    });

    document.getElementById('ord-materials-list').addEventListener('input', function (e) {
      var idx = parseInt(e.target.getAttribute('data-idx'), 10);
      var field = e.target.getAttribute('data-mat-field');
      if (isNaN(idx) || !field || !editingMaterials[idx]) return;
      if (field === 'cost') editingMaterials[idx].cost = Number(e.target.value) || 0;
      else if (field === 'billClient') editingMaterials[idx].billClient = e.target.value === '1';
      else editingMaterials[idx].name = e.target.value;
      updateOrderLiveTotals();
    });

    document.getElementById('ord-materials-list').addEventListener('change', function (e) {
      var idx = parseInt(e.target.getAttribute('data-idx'), 10);
      if (isNaN(idx) || e.target.getAttribute('data-mat-field') !== 'billClient') return;
      editingMaterials[idx].billClient = e.target.value === '1';
      updateOrderLiveTotals();
    });

    document.getElementById('ord-materials-list').addEventListener('click', function (e) {
      var rm = e.target.closest('[data-del-mat]');
      if (!rm) return;
      editingMaterials.splice(parseInt(rm.getAttribute('data-del-mat'), 10), 1);
      renderOrderMaterials();
    });

    document.getElementById('ord-discount-val').addEventListener('input', updateOrderLiveTotals);
    document.getElementById('ord-discount-type').addEventListener('change', updateOrderLiveTotals);
    document.getElementById('ord-firm-pct').addEventListener('input', function () {
      syncFirmChips(this.value);
      updateOrderLiveTotals();
    });
    document.getElementById('ord-firm-chips').addEventListener('click', function (e) {
      var chip = e.target.closest('[data-firm-pct]');
      if (!chip) return;
      var pct = Number(chip.getAttribute('data-firm-pct')) || 0;
      document.getElementById('ord-firm-pct').value = pct;
      syncFirmChips(pct);
      updateOrderLiveTotals();
    });

    document.getElementById('order-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var errEl = document.getElementById('ord-form-error');
      errEl.hidden = true;

      var clientName = document.getElementById('ord-client-name').value.trim();

      var cleanWorks = editingWorks.filter(function (w) { return String(w.name || '').trim() !== ''; });
      var cleanMats = editingMaterials.filter(function (m) { return String(m.name || '').trim() !== '' || m.cost > 0; });

      var id = document.getElementById('ord-id').value;
      var dataObj = {
        clientName: clientName,
        clientPhone: document.getElementById('ord-client-phone').value.trim(),
        address: document.getElementById('ord-address').value.trim(),
        date: document.getElementById('ord-date').value || getLocalDateStr(new Date()),
        time: document.getElementById('ord-time').value || '',
        status: document.getElementById('ord-status').value,
        firmPercent: Math.max(0, Math.min(100, Number(document.getElementById('ord-firm-pct').value) || 0)),
        discountValue: Number(document.getElementById('ord-discount-val').value) || 0,
        discountType: document.getElementById('ord-discount-type').value,
        note: document.getElementById('ord-note').value.trim(),
        works: cleanWorks,
        materials: cleanMats
      };

      if (id) {
        var existing = findOrderById(id);
        if (existing) Object.assign(existing, dataObj);
        showToast('Заказ обновлён');
      } else {
        dataObj.id = makeId('ord');
        dataObj.num = state.nextOrderNum;
        state.nextOrderNum += 1;
        state.orders.push(dataObj);
        showToast('Заказ № ' + dataObj.num + ' сохранён');
      }

      if (ordersDayMode === 'day' && dataObj.date) {
        ordersDateStr = dataObj.date;
      }

      saveState();
      closeModalSmooth('order-modal');
      renderOrdersTab();
      updateHeader();
    });

    document.getElementById('btn-delete-order').addEventListener('click', function () {
      var id = document.getElementById('ord-id').value;
      if (!id || !confirm('Удалить этот заказ безвозвратно?')) return;
      state.orders = state.orders.filter(function (o) { return o.id !== id; });
      saveState();
      closeModalSmooth('order-modal');
      renderOrdersTab();
      updateHeader();
      showToast('Заказ удалён');
    });

    // Документ и печать
    document.getElementById('doc-type-switch').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-doc-type]');
      if (!btn) return;
      currentDocType = btn.getAttribute('data-doc-type');
      var btns = document.querySelectorAll('#doc-type-switch .seg-btn');
      for (var i = 0; i < btns.length; i++) btns[i].classList.toggle('active', btns[i] === btn);
      renderPrintableDocument();
    });

    document.getElementById('btn-doc-print').addEventListener('click', function () {
      document.body.classList.remove('print-mode-money');
      document.body.classList.add('print-mode-doc');
      window.print();
    });

    document.getElementById('btn-doc-share').addEventListener('click', function () {
      shareOrderToClient(currentDocOrderId);
    });

    document.getElementById('btn-share-whatsapp').addEventListener('click', function () {
      var text = document.getElementById('share-client-textarea').value;
      var ord = findOrderById(currentShareOrderId);
      var phone = ord ? normalizeRuPhone(ord.clientPhone) : '';
      var url = 'https://wa.me/' + phone + '?text=' + encodeURIComponent(text);
      window.open(url, '_blank', 'noopener');
    });

    document.getElementById('btn-share-telegram').addEventListener('click', function () {
      var text = document.getElementById('share-client-textarea').value;
      var url = 'https://t.me/share/url?url=%20&text=' + encodeURIComponent(text);
      window.open(url, '_blank', 'noopener');
    });

    document.getElementById('btn-share-email').addEventListener('click', function () {
      var text = document.getElementById('share-client-textarea').value;
      var email = document.getElementById('share-client-email').value.trim();
      var ord = findOrderById(currentShareOrderId);
      var subj = 'Расчёт стоимости работ' + (ord ? ' № ' + (ord.num || 1) : '');
      location.href = 'mailto:' + encodeURIComponent(email) + '?subject=' + encodeURIComponent(subj) + '&body=' + encodeURIComponent(text);
    });

    document.getElementById('btn-share-sms').addEventListener('click', function () {
      var text = document.getElementById('share-client-textarea').value;
      var ord = findOrderById(currentShareOrderId);
      var phone = ord ? normalizeRuPhone(ord.clientPhone) : '';
      var tel = phone ? '+' + phone : '';
      location.href = 'sms:' + tel + '?body=' + encodeURIComponent(text);
    });

    document.getElementById('btn-share-native').addEventListener('click', function () {
      var text = document.getElementById('share-client-textarea').value;
      if (navigator.share) {
        navigator.share({ title: 'Расчёт стоимости работ', text: text }).catch(function (err) {
          if (err && err.name === 'AbortError') return;
          copyText(text).then(function () {
            showToast('Текст скопирован — вставьте в МАКС, ВК или другой мессенджер');
          });
        });
      } else {
        copyText(text).then(function () {
          showToast('Текст скопирован — вставьте в МАКС, ВК или другой мессенджер');
        });
      }
    });

    document.getElementById('btn-copy-client-text').addEventListener('click', function () {
      copyText(document.getElementById('share-client-textarea').value).then(function () {
        showToast('Текст скопирован');
      });
    });

    // Прайс
    document.getElementById('profession-chips').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-load-prof]');
      if (!btn) return;
      var profId = btn.getAttribute('data-load-prof');
      var prof = null;
      for (var i = 0; i < PRESETS.PROFESSIONS.length; i++) {
        if (PRESETS.PROFESSIONS[i].id === profId) { prof = PRESETS.PROFESSIONS[i]; break; }
      }
      if (!prof) return;
      if (state.priceList.length > 0 && !confirm('Добавить услуги из набора «' + prof.title + '» в ваш прайс?')) {
        return;
      }
      var existingNames = {};
      for (var j = 0; j < state.priceList.length; j++) {
        existingNames[state.priceList[j].name.toLowerCase()] = true;
      }
      var added = 0;
      for (var k = 0; k < prof.items.length; k++) {
        var it = prof.items[k];
        if (existingNames[it.name.toLowerCase()]) continue;
        state.priceList.push({
          id: makeId('pr'),
          name: it.name,
          category: it.category,
          unit: it.unit,
          price: it.price
        });
        added += 1;
      }
      saveState();
      renderPriceTab();
      updateHeader();
      showToast(added > 0 ? 'Добавлено услуг: ' + added : 'Эти услуги уже есть в вашем прайсе');
    });

    document.getElementById('btn-add-price').addEventListener('click', function () { openPriceModal(null); });
    document.getElementById('price-search').addEventListener('input', renderPriceTab);

    document.getElementById('btn-clear-price').addEventListener('click', function () {
      if (state.priceList.length === 0) return;
      if (!confirm('Удалить все услуги (' + state.priceList.length + ' шт.) из вашего прайса?')) return;
      state.priceList = [];
      saveState();
      renderPriceTab();
      updateHeader();
      showToast('Весь прайс очищен');
    });

    document.getElementById('btn-hide-professions').addEventListener('click', function () {
      state.settings.hideQuickStart = true;
      saveState();
      renderPriceTab();
      showToast('Блок «Быстрый старт» скрыт');
    });

    document.getElementById('btn-show-professions').addEventListener('click', function () {
      state.settings.hideQuickStart = false;
      saveState();
      renderPriceTab();
    });

    document.getElementById('price-list').addEventListener('click', function (e) {
      var editBtn = e.target.closest('[data-edit-price]');
      if (editBtn) { openPriceModal(editBtn.getAttribute('data-edit-price')); return; }

      var delBtn = e.target.closest('[data-del-price]');
      if (delBtn) {
        var id = delBtn.getAttribute('data-del-price');
        if (!confirm('Удалить эту услугу из прайса?')) return;
        state.priceList = state.priceList.filter(function (p) { return p.id !== id; });
        saveState();
        renderPriceTab();
        updateHeader();
        showToast('Услуга удалена');
      }
    });

    document.getElementById('price-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var errEl = document.getElementById('pr-form-error');
      errEl.hidden = true;
      var id = document.getElementById('pr-id').value;
      var name = document.getElementById('pr-name').value.trim();
      var category = document.getElementById('pr-category').value.trim() || 'Услуга';
      var unit = document.getElementById('pr-unit').value;
      var price = Number(document.getElementById('pr-price').value);

      if (!name || isNaN(price) || price < 0) {
        errEl.textContent = 'Укажите название услуги и цену.';
        errEl.hidden = false;
        return;
      }

      if (id) {
        for (var i = 0; i < state.priceList.length; i++) {
          if (state.priceList[i].id === id) {
            Object.assign(state.priceList[i], { name: name, category: category, unit: unit, price: Math.round(price) });
            break;
          }
        }
        showToast('Услуга обновлена');
      } else {
        state.priceList.push({ id: makeId('pr'), name: name, category: category, unit: unit, price: Math.round(price) });
        showToast('Услуга добавлена в прайс');
      }
      saveState();
      closeModalSmooth('price-modal');
      renderPriceTab();
      updateHeader();
    });

    // Доходы и расходы
    document.getElementById('money-period-switch').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-money-mode]');
      if (!btn) return;
      moneyPeriodMode = btn.getAttribute('data-money-mode') || 'day';
      renderMoneyTab();
      updateHeader();
    });

    function shiftMoneyPeriodWithSlide(dir) {
      if (moneyPeriodMode === 'all') return;
      animateSlideTransition(document.getElementById('money-summary-slide'), dir, function () {
        if (moneyPeriodMode === 'day') moneyDateStr = shiftDateStr(moneyDateStr, dir);
        else if (moneyPeriodMode === 'month') moneyMonthStr = shiftMonthStr(moneyMonthStr, dir);
        renderMoneyTab();
        updateHeader();
      });
    }

    document.getElementById('money-prev-period').addEventListener('click', function () {
      shiftMoneyPeriodWithSlide(-1);
    });

    document.getElementById('money-next-period').addEventListener('click', function () {
      shiftMoneyPeriodWithSlide(1);
    });

    bindHorizontalSwipe(
      document.getElementById('money-summary-card'),
      document.getElementById('money-summary-slide'),
      function (dir) {
        if (moneyPeriodMode === 'day') moneyDateStr = shiftDateStr(moneyDateStr, dir);
        else if (moneyPeriodMode === 'month') moneyMonthStr = shiftMonthStr(moneyMonthStr, dir);
        renderMoneyTab();
        updateHeader();
      },
      function () {
        return moneyPeriodMode !== 'all';
      }
    );

    bindHorizontalSwipe(
      document.getElementById('money-period-nav'),
      document.getElementById('money-summary-slide'),
      function (dir) {
        if (moneyPeriodMode === 'day') moneyDateStr = shiftDateStr(moneyDateStr, dir);
        else if (moneyPeriodMode === 'month') moneyMonthStr = shiftMonthStr(moneyMonthStr, dir);
        renderMoneyTab();
        updateHeader();
      },
      function () {
        return moneyPeriodMode !== 'all';
      }
    );

    document.getElementById('money-go-today').addEventListener('click', function () {
      moneyDateStr = getLocalDateStr(new Date());
      moneyMonthStr = getLocalMonthStr(new Date());
      renderMoneyTab();
      updateHeader();
    });

    document.getElementById('money-daily-list').addEventListener('click', function (e) {
      var row = e.target.closest('[data-open-money-day]');
      if (!row) return;
      moneyDateStr = row.getAttribute('data-open-money-day');
      moneyPeriodMode = 'day';
      renderMoneyTab();
      updateHeader();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    document.getElementById('exp-category').addEventListener('change', function () {
      var customEl = document.getElementById('exp-custom-category');
      var isCustom = this.value === '__custom__';
      customEl.hidden = !isCustom;
      if (isCustom) customEl.focus();
    });

    document.getElementById('exp-list-mode').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-exp-mode]');
      if (!btn) return;
      expenseListMode = btn.getAttribute('data-exp-mode') || 'month';
      renderMoneyTab();
    });

    document.getElementById('exp-filter-date').addEventListener('change', function () {
      if (!this.value) return;
      expenseFilterDate = this.value;
      expenseListMode = 'day';
      renderMoneyTab();
    });

    document.getElementById('expenses-cat-chips').addEventListener('click', function (e) {
      var chip = e.target.closest('[data-exp-cat]');
      if (!chip) return;
      expenseCatFilter = chip.getAttribute('data-exp-cat');
      renderMoneyTab();
    });

    document.getElementById('expense-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var catSel = document.getElementById('exp-category');
      var customEl = document.getElementById('exp-custom-category');
      var cat = catSel.value === '__custom__' ? customEl.value.trim() : catSel.value;
      if (!cat) {
        showToast('Введите название категории');
        customEl.focus();
        return;
      }
      var title = document.getElementById('exp-title').value.trim() || cat;
      var amount = Number(document.getElementById('exp-amount').value);
      var date = document.getElementById('exp-date').value || getLocalDateStr(new Date());
      if (!amount || amount <= 0) return;

      var targetKey = normalizeExpenseKey(cat, title);
      var merged = null;
      for (var ei = 0; ei < state.expenses.length; ei++) {
        var existingExp = state.expenses[ei];
        var exKey = normalizeExpenseKey(existingExp.category || 'Прочее', existingExp.title || existingExp.category || 'Прочее');
        if (existingExp.date === date && exKey === targetKey) {
          existingExp.amount = Math.round((Number(existingExp.amount) || 0) + amount);
          merged = existingExp;
          break;
        }
      }

      if (!merged) {
        state.expenses.push({ id: makeId('exp'), category: cat, title: title, amount: Math.round(amount), date: date });
      }
      if (expenseListMode === 'day') {
        expenseFilterDate = date;
      }
      saveState();
      document.getElementById('exp-title').value = '';
      document.getElementById('exp-amount').value = '';
      customEl.value = '';
      customEl.hidden = true;
      populateExpenseCategorySelect();
      document.getElementById('exp-category').value = cat;
      renderMoneyTab();
      updateHeader();
      showToast(merged ? 'Суммировано с «' + (merged.title || cat) + '» — ' + formatMoney(merged.amount) : 'Расход записан');
    });

    document.getElementById('expenses-list').addEventListener('click', function (e) {
      var rm = e.target.closest('[data-del-expense-ids]');
      if (!rm) return;
      var rawIds = rm.getAttribute('data-del-expense-ids') || '';
      var ids = rawIds.split(',').filter(Boolean);
      if (ids.length === 0) return;
      if (ids.length > 1) {
        var lbl = rm.getAttribute('data-del-expense-label') || 'расход';
        var sumTxt = rm.getAttribute('data-del-expense-sum') || '';
        if (!confirm('Удалить объединённый расход «' + lbl + '» (' + ids.length + ' зап. на ' + sumTxt + ')?')) return;
      }
      state.expenses = state.expenses.filter(function (ex) { return ids.indexOf(ex.id) === -1; });
      saveState();
      renderMoneyTab();
      updateHeader();
      showToast(ids.length > 1 ? 'Объединённый расход удалён' : 'Расход удалён');
    });

    document.getElementById('btn-print-money').addEventListener('click', function () {
      document.body.classList.remove('print-mode-doc');
      document.body.classList.add('print-mode-money');
      window.print();
    });

    window.addEventListener('afterprint', function () {
      document.body.classList.remove('print-mode-doc');
      document.body.classList.remove('print-mode-money');
    });

    // Настройки и резервная копия
    document.getElementById('settings-form').addEventListener('submit', function (e) {
      e.preventDefault();
      state.settings.masterName = document.getElementById('set-master-name').value.trim();
      state.settings.masterPhone = document.getElementById('set-master-phone').value.trim();
      state.settings.masterCity = document.getElementById('set-master-city').value.trim();
      state.settings.warranty = document.getElementById('set-warranty').value.trim();
      state.settings.defaultDocType = document.getElementById('set-default-doc').value;
      saveState();
      syncMonogramUI();
      updateHeader();
      showToast('Реквизиты сохранены');
    });

    document.getElementById('set-master-name').addEventListener('input', function () {
      syncMonogramUI(this.value);
    });

    document.getElementById('btn-font-quick').addEventListener('click', function () {
      state.settings.largeFont = !state.settings.largeFont;
      saveState();
      applySettingsToDom();
      showToast(state.settings.largeFont ? 'Крупный шрифт включён' : 'Обычный шрифт');
    });

    document.getElementById('btn-theme-quick').addEventListener('click', function () {
      state.settings.darkTheme = !state.settings.darkTheme;
      saveState();
      applySettingsToDom();
      updateHeader();
      if (activeTab === 'money') renderMoneyChart();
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
    });

    document.getElementById('toggle-dark-theme').addEventListener('change', function () {
      state.settings.darkTheme = this.checked;
      saveState();
      applySettingsToDom();
      updateHeader();
      if (activeTab === 'money') renderMoneyChart();
    });

    // Подсказки городов с первой буквы
    function renderCitySuggestions(query) {
      var box = document.getElementById('city-suggestions');
      var allCities = Array.isArray(PRESETS.CITIES) ? PRESETS.CITIES : [];
      var q = String(query || '').toLowerCase().replace(/ё/g, 'е').trim();
      var matches = [];

      if (!q) {
        matches = allCities.slice(0, 8);
      } else {
        var starts = [];
        var contains = [];
        for (var i = 0; i < allCities.length; i++) {
          var c = allCities[i];
          var norm = c.toLowerCase().replace(/ё/g, 'е');
          if (norm.indexOf(q) === 0) starts.push(c);
          else if (norm.indexOf(q) > 0) contains.push(c);
        }
        matches = starts.concat(contains).slice(0, 10);
      }

      box.innerHTML = '';
      if (matches.length === 0) {
        box.hidden = true;
        return;
      }
      for (var k = 0; k < matches.length; k++) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'city-sugg-item';
        btn.textContent = matches[k];
        btn.setAttribute('data-pick-city', matches[k]);
        box.appendChild(btn);
      }
      box.hidden = false;
    }

    var cityInput = document.getElementById('set-master-city');
    cityInput.addEventListener('input', function () {
      renderCitySuggestions(this.value);
    });
    cityInput.addEventListener('focus', function () {
      renderCitySuggestions(this.value);
    });

    document.getElementById('city-suggestions').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-pick-city]');
      if (!btn) return;
      var city = btn.getAttribute('data-pick-city');
      cityInput.value = city;
      state.settings.masterCity = city;
      saveState();
      this.hidden = true;
    });

    document.addEventListener('click', function (e) {
      if (!e.target.closest('.city-search-wrap')) {
        document.getElementById('city-suggestions').hidden = true;
      }
    });

    document.getElementById('btn-export-backup').addEventListener('click', function () {
      var payload = { app: 'СметаМастера', version: 1, exportedAt: new Date().toISOString(), data: state };
      var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'smeta-mastera-' + getLocalDateStr(new Date()) + '.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('Резервная копия сохранена');
    });

    document.getElementById('btn-import-backup').addEventListener('click', function () {
      document.getElementById('input-import-file').click();
    });

    document.getElementById('input-import-file').addEventListener('change', function () {
      var file = this.files && this.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var parsed = JSON.parse(String(reader.result || ''));
          var data = parsed && parsed.data ? parsed.data : parsed;
          if (!data || !Array.isArray(data.orders) || !Array.isArray(data.priceList)) {
            showToast('Файл не похож на копию «СметаМастера»');
            return;
          }
          if (!confirm('Заменить текущие заказы и прайс данными из копии?')) return;
          localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
          state = loadState();
          applySettingsToDom();
          renderOrdersTab();
          renderPriceTab();
          renderMoneyTab();
          updateHeader();
          showToast('База восстановлена');
        } catch (err) {
          showToast('Не удалось прочитать файл копии');
        }
      };
      reader.readAsText(file, 'utf-8');
      this.value = '';
    });

    document.getElementById('btn-share-app').addEventListener('click', function () {
      var txt = 'Удобное приложение «Смета и заказы для мастера» — быстрые сметы и акты в PDF для клиентов, свой прайс и учёт чистой прибыли.';
      var url = location.protocol.indexOf('http') === 0 ? location.href : '';
      if (navigator.share) {
        var obj = { title: 'СметаМастера', text: txt };
        if (url) obj.url = url;
        navigator.share(obj).catch(function (err) {
          if (err && err.name === 'AbortError') return;
          copyText(url ? txt + '\n' + url : txt).then(function () { showToast('Скопировано'); });
        });
      } else {
        copyText(url ? txt + '\n' + url : txt).then(function () { showToast('Текст скопирован'); });
      }
    });

    document.getElementById('btn-clear-all').addEventListener('click', function () {
      if (!confirm('Удалить все заказы, прайс и расходы?')) return;
      if (!confirm('Точно уверены? Сначала лучше сохранить копию в файл.')) return;
      state = createDefaultState();
      saveState();
      applySettingsToDom();
      renderOrdersTab();
      renderPriceTab();
      renderMoneyTab();
      updateHeader();
      showToast('Все данные очищены');
    });

    // Голосовой ввод заказа и сметы (по позициям: имя, телефон, адрес, что сделал, сумма)
    var voiceParsedSnapshot = { workText: '', sumVal: '' };
    var voiceSilenceTimer = null;
    var voiceRestartTimer = null;
    var voiceUserStopped = false;
    var voiceAccumulatedText = '';
    var voiceRestartCount = 0;
    var VOICE_PAUSE_ALL_MS = 6000;
    var VOICE_INITIAL_ALL_MS = 10000;
    var VOICE_PAUSE_FIELD_MS = 4000;
    var VOICE_INITIAL_FIELD_MS = 8000;

    function clearVoiceTimers() {
      if (voiceSilenceTimer) {
        clearTimeout(voiceSilenceTimer);
        voiceSilenceTimer = null;
      }
      if (voiceRestartTimer) {
        clearTimeout(voiceRestartTimer);
        voiceRestartTimer = null;
      }
    }

    function setVoiceUiRecording(recording, fieldKey) {
      isVoiceRecording = recording;
      var activeKey = fieldKey || voiceActiveField || 'all';
      var micBtn = document.getElementById('voice-mic-btn');
      var textEl = document.getElementById('voice-text-input');
      var hasExistingText = Boolean(textEl && textEl.value.trim());
      micBtn.classList.toggle('recording', recording && activeKey === 'all');
      micBtn.textContent = (recording && activeKey === 'all')
        ? '⏹ Нажмите, чтобы остановить запись'
        : (hasExistingText ? '🎤 Продолжить диктовку (дополнить)' : '🎤 Нажмите и продиктуйте весь заказ');

      var fieldMics = document.querySelectorAll('[data-voice-field]');
      for (var i = 0; i < fieldMics.length; i++) {
        var key = fieldMics[i].getAttribute('data-voice-field');
        fieldMics[i].classList.toggle('recording', Boolean(recording && activeKey === key));
      }
    }

    function stopVoiceRecording() {
      voiceUserStopped = true;
      clearVoiceTimers();
      if (voiceRecognition && isVoiceRecording) {
        try { voiceRecognition.stop(); } catch (e) {}
      }
      setVoiceUiRecording(false, 'all');
    }

    function collectVoiceOrderData() {
      var nameVal = document.getElementById('voice-field-name').value.trim();
      var phoneVal = document.getElementById('voice-field-phone').value.trim();
      var addrVal = document.getElementById('voice-field-address').value.trim();
      var workVal = document.getElementById('voice-field-work').value.trim();
      var sumRaw = document.getElementById('voice-field-sum').value.trim();
      var sumNum = sumRaw !== '' ? Math.max(0, Math.round(Number(sumRaw) || 0)) : 0;

      var baseWorks = (voiceResult && Array.isArray(voiceResult.works)) ? JSON.parse(JSON.stringify(voiceResult.works)) : [];
      var materials = (voiceResult && Array.isArray(voiceResult.materials)) ? JSON.parse(JSON.stringify(voiceResult.materials)) : [];

      var works = [];
      var sameMulti =
        baseWorks.length > 1 &&
        workVal === voiceParsedSnapshot.workText &&
        sumRaw === voiceParsedSnapshot.sumVal;

      if (sameMulti) {
        works = baseWorks;
      } else if (baseWorks.length === 1 && workVal === voiceParsedSnapshot.workText && sumRaw === voiceParsedSnapshot.sumVal) {
        works = baseWorks;
      } else if (workVal || sumNum > 0) {
        works = [{
          name: workVal || 'Выполненная работа',
          qty: 1,
          unit: 'услуга',
          price: sumNum
        }];
      }

      return {
        clientName: nameVal,
        clientPhone: phoneVal,
        address: addrVal,
        works: works,
        materials: materials
      };
    }

    function syncVoiceTotalsAndButtons() {
      var data = collectVoiceOrderData();
      var box = document.getElementById('voice-preview-box');
      var listEl = document.getElementById('voice-preview-list');
      var totalsEl = document.getElementById('voice-preview-totals');
      var unmEl = document.getElementById('voice-unmatched');

      var liHtml = [];
      for (var i = 0; i < data.works.length; i++) {
        var w = data.works[i];
        var sum = Math.round((Number(w.qty) || 0) * (Number(w.price) || 0));
        liHtml.push(
          '<li><span><strong>Работа:</strong> ' + escapeHtml(w.name) + ' (' + escapeHtml(w.qty + ' ' + w.unit) + ')</span><strong>' + escapeHtml(formatMoney(sum)) + '</strong></li>'
        );
      }
      for (var j = 0; j < data.materials.length; j++) {
        var m = data.materials[j];
        var lbl = m.billClient ? 'Материал клиенту' : 'Личный расход';
        liHtml.push(
          '<li><span><strong>' + lbl + ':</strong> ' + escapeHtml(m.name) + '</span><strong>' + escapeHtml(formatMoney(m.cost)) + '</strong></li>'
        );
      }
      listEl.innerHTML = liHtml.join('');

      var t = calcOrderTotals({
        works: data.works,
        materials: data.materials,
        discountType: 'rub',
        discountValue: 0
      });
      totalsEl.innerHTML =
        '<span>Клиенту: <strong>' + escapeHtml(formatMoney(t.clientTotal)) + '</strong></span>' +
        '<span>Чистая прибыль: <strong style="color:var(--ok);">' + escapeHtml(formatMoney(t.netProfit)) + '</strong></span>';

      var hasUnmatched = Boolean(voiceResult && voiceResult.unmatched && voiceResult.unmatched.length > 0);
      if (hasUnmatched) {
        unmEl.textContent = 'Не удалось автоматически разобрать: «' + voiceResult.unmatched.join('», «') + '» — поправьте вручную.';
        unmEl.hidden = false;
      } else {
        unmEl.hidden = true;
      }

      var hasAny = Boolean(liHtml.length > 0 || hasUnmatched || data.clientName || data.clientPhone || data.address);
      box.hidden = !hasAny;
    }

    function openVoiceModal(mode) {
      stopVoiceRecording();
      voiceTargetMode = mode === 'append' ? 'append' : 'new';
      voiceActiveField = 'all';
      voiceResult = null;
      voiceParsedSnapshot = { workText: '', sumVal: '' };
      document.getElementById('voice-text-input').value = '';
      document.getElementById('voice-field-name').value = '';
      document.getElementById('voice-field-phone').value = '';
      document.getElementById('voice-field-address').value = '';
      document.getElementById('voice-field-work').value = '';
      document.getElementById('voice-field-sum').value = '';
      document.getElementById('voice-preview-box').hidden = true;
      setVoiceUiRecording(false, 'all');

      var hideClient =
        voiceTargetMode === 'append' &&
        Boolean(
          document.getElementById('ord-client-name').value.trim() ||
          document.getElementById('ord-client-phone').value.trim() ||
          document.getElementById('ord-address').value.trim()
        );
      document.getElementById('voice-client-fields').hidden = hideClient;

      document.getElementById('voice-status').textContent =
        voiceTargetMode === 'append'
          ? 'Назовите выполненную работу и сумму — добавим в текущий заказ.'
          : 'Можно диктовать с паузами до 6 сек: имя, телефон, адрес, услугу и сумму — или нажать микрофон напротив нужной строки.';
      document.getElementById('voice-new-actions').hidden = voiceTargetMode === 'append';
      document.getElementById('btn-voice-append-now').hidden = voiceTargetMode !== 'append';
      document.getElementById('voice-modal').hidden = false;
    }

    function runMasterVoiceParse(silent) {
      var txt = document.getElementById('voice-text-input').value.trim();
      if (!txt) {
        if (!silent) showToast('Сначала скажите или напишите текст заказа');
        return;
      }

      voiceResult = VOICE.parseMasterSpeech(txt, state.priceList);
      document.getElementById('voice-field-name').value = voiceResult.clientName || '';
      document.getElementById('voice-field-phone').value = voiceResult.clientPhone || '';
      document.getElementById('voice-field-address').value = voiceResult.address || '';

      var workNames = [];
      for (var i = 0; i < voiceResult.works.length; i++) {
        workNames.push(voiceResult.works[i].name);
      }
      var joinedWorks = workNames.join(', ');
      var totalSumStr = (voiceResult.totalSum && voiceResult.totalSum > 0) ? String(voiceResult.totalSum) : '';

      document.getElementById('voice-field-work').value = joinedWorks;
      document.getElementById('voice-field-sum').value = totalSumStr;
      voiceParsedSnapshot = { workText: joinedWorks, sumVal: totalSumStr };

      syncVoiceTotalsAndButtons();
    }

    function applySingleFieldSpeech(fieldKey, rawSpoken) {
      if (!VOICE.parseSingleFieldValue) return;
      var parsed = VOICE.parseSingleFieldValue(fieldKey, rawSpoken);
      if (fieldKey === 'name') {
        document.getElementById('voice-field-name').value = parsed || '';
      } else if (fieldKey === 'phone') {
        document.getElementById('voice-field-phone').value = parsed || '';
      } else if (fieldKey === 'address') {
        document.getElementById('voice-field-address').value = parsed || '';
      } else if (fieldKey === 'sum') {
        document.getElementById('voice-field-sum').value = parsed || '';
      } else if (fieldKey === 'work') {
        document.getElementById('voice-field-work').value = parsed.work || '';
        if (parsed.price !== null && parsed.price !== undefined) {
          document.getElementById('voice-field-sum').value = String(parsed.price);
        }
      }
      syncVoiceTotalsAndButtons();
    }

    function startVoiceCapture(fieldKey) {
      var targetField = fieldKey || 'all';
      if (isVoiceRecording) {
        var wasSame = voiceActiveField === targetField;
        stopVoiceRecording();
        if (wasSame) {
          var stEl = document.getElementById('voice-status');
          if (targetField === 'all' && document.getElementById('voice-text-input').value.trim()) {
            runMasterVoiceParse(true);
            stEl.textContent = 'Готово! Проверьте поля ниже и поправьте при необходимости:';
          } else if (targetField !== 'all') {
            stEl.textContent = 'Поле заполнено. Можете продиктовать следующее или сохранить заказ.';
            syncVoiceTotalsAndButtons();
          }
          return;
        }
      }

      var statusEl = document.getElementById('voice-status');
      var SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
      var fieldFocusMap = {
        all: 'voice-text-input',
        name: 'voice-field-name',
        phone: 'voice-field-phone',
        address: 'voice-field-address',
        work: 'voice-field-work',
        sum: 'voice-field-sum'
      };
      var fieldHints = {
        all: '🔴 Слушаю... Говорите с паузами до 6 сек: имя, телефон, адрес, услугу и сумму.',
        name: 'Слушаю имя клиента...',
        phone: 'Слушаю номер телефона (можно с паузами по цифрам)...',
        address: 'Слушаю адрес (улица, дом, квартира)...',
        work: 'Слушаю услугу / что сделали (можно сразу с ценой)...',
        sum: 'Слушаю сумму заказа в рублях...'
      };

      if (!SpeechRec || location.protocol === 'file:') {
        statusEl.textContent =
          'Микрофон работает при запуске через «Запустить_на_телефоне.bat» (http://localhost), на сайте (https://) или на телефоне. Можно заполнить поля вручную или нажать на пример ниже.';
        var focusEl = document.getElementById(fieldFocusMap[targetField] || 'voice-text-input');
        if (focusEl) focusEl.focus();
        return;
      }

      voiceActiveField = targetField;
      voiceUserStopped = false;
      voiceAccumulatedText = targetField === 'all' ? document.getElementById('voice-text-input').value.trim() : '';
      voiceRestartCount = 0;
      clearVoiceTimers();

      function finishVoiceSession(endedField, customMsg) {
        voiceUserStopped = true;
        clearVoiceTimers();
        setVoiceUiRecording(false, 'all');
        if (customMsg) {
          statusEl.textContent = customMsg;
          if (endedField === 'all' && document.getElementById('voice-text-input').value.trim()) {
            runMasterVoiceParse(true);
          } else {
            syncVoiceTotalsAndButtons();
          }
          return;
        }
        if (endedField === 'all') {
          if (document.getElementById('voice-text-input').value.trim()) {
            statusEl.textContent = 'Готово! Проверьте поля ниже и поправьте при необходимости:';
            runMasterVoiceParse(true);
          } else {
            statusEl.textContent = 'Речь не расслышана. Нажмите на микрофон и продиктуйте заказ ещё раз.';
          }
        } else {
          statusEl.textContent = 'Поле заполнено. Можете продиктовать следующее или сохранить заказ.';
          syncVoiceTotalsAndButtons();
        }
      }

      function armSilenceTimer(delayMs) {
        if (voiceSilenceTimer) clearTimeout(voiceSilenceTimer);
        voiceSilenceTimer = setTimeout(function () {
          if (voiceUserStopped || !isVoiceRecording) return;
          voiceUserStopped = true;
          clearVoiceTimers();
          var rec = voiceRecognition;
          finishVoiceSession(targetField);
          if (rec) {
            try { rec.stop(); } catch (e) {}
          }
        }, delayMs);
      }

      function launchRecognitionCycle() {
        if (voiceUserStopped) return;
        try {
          var isAndroid = /Android/i.test(navigator.userAgent || '');
          var rec = new SpeechRec();
          voiceRecognition = rec;
          rec.lang = 'ru-RU';
          rec.interimResults = true;
          rec.continuous = !isAndroid;

          var cycleFinal = '';
          var cycleInterim = '';
          var cycleClosedByFatalError = false;

          rec.onstart = function () {
            if (voiceUserStopped) return;
            setVoiceUiRecording(true, targetField);
            statusEl.textContent = fieldHints[targetField] || fieldHints.all;
            if (voiceRestartCount === 0 && !voiceSilenceTimer) {
              armSilenceTimer(targetField === 'all' ? VOICE_INITIAL_ALL_MS : VOICE_INITIAL_FIELD_MS);
            }
          };

          rec.onresult = function (ev) {
            if (voiceUserStopped) return;
            var finalParts = [];
            cycleInterim = '';
            for (var i = 0; i < ev.results.length; i++) {
              var segTxt = String(ev.results[i][0].transcript || '').trim();
              if (!segTxt) continue;
              if (ev.results[i].isFinal) {
                if (finalParts.length > 0) {
                  var prev = finalParts[finalParts.length - 1];
                  var prevLow = prev.toLowerCase();
                  var segLow = segTxt.toLowerCase();
                  if (segLow === prevLow || segLow.indexOf(prevLow) === 0) {
                    finalParts[finalParts.length - 1] = segTxt;
                  } else if (prevLow.indexOf(segLow) === 0) {
                    continue;
                  } else {
                    finalParts.push(segTxt);
                  }
                } else {
                  finalParts.push(segTxt);
                }
              } else {
                cycleInterim = segTxt;
              }
            }
            cycleFinal = finalParts.join(' ');
            var cycleAll = (cycleFinal && cycleInterim)
              ? (cycleFinal + ' ' + cycleInterim)
              : (cycleFinal || cycleInterim);
            var cycleClean = cycleAll.replace(/\s+/g, ' ').trim();
            var accClean = voiceAccumulatedText.replace(/\s+/g, ' ').trim();
            var full = accClean;
            if (cycleClean) {
              var accLow = accClean.toLowerCase();
              var cycLow = cycleClean.toLowerCase();
              if (!accClean) {
                full = cycleClean;
              } else if (accLow !== cycLow && accLow.slice(-cycLow.length) !== cycLow) {
                full = accClean + ' ' + cycleClean;
              }
            }
            if (!full) return;

            armSilenceTimer(targetField === 'all' ? VOICE_PAUSE_ALL_MS : VOICE_PAUSE_FIELD_MS);
            if (targetField === 'all') {
              document.getElementById('voice-text-input').value = full;
              runMasterVoiceParse(true);
            } else {
              applySingleFieldSpeech(targetField, full);
            }
          };

          rec.onerror = function (ev) {
            if (voiceUserStopped) return;
            var errCode = ev && ev.error ? ev.error : '';
            if (errCode === 'no-speech' || errCode === 'aborted') {
              return;
            }
            cycleClosedByFatalError = true;
            if (voiceRestartCount > 0 && (errCode === 'not-allowed' || errCode === 'service-not-allowed' || errCode === 'audio-capture')) {
              finishVoiceSession(targetField, 'Записано! Если не успели договорить — нажмите «🎤 Продолжить диктовку», допишем дальше.');
              return;
            }
            if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
              finishVoiceSession(targetField, 'Нет доступа к микрофону. Разрешите микрофон в браузере или впишите данные в строки ниже.');
            } else if (errCode === 'audio-capture') {
              finishVoiceSession(targetField, 'Микрофон не найден или занят другим приложением.');
            } else {
              finishVoiceSession(targetField, 'Не удалось записать голос. Попробуйте ещё раз или впишите вручную.');
            }
          };

          rec.onend = function () {
            if (cycleClosedByFatalError) return;
            var chunk = (cycleFinal.trim() || cycleInterim.trim());
            if (chunk) {
              var accLow = voiceAccumulatedText.toLowerCase();
              var chLow = chunk.toLowerCase();
              if (accLow !== chLow && accLow.slice(-chLow.length) !== chLow) {
                voiceAccumulatedText = voiceAccumulatedText ? (voiceAccumulatedText + ' ' + chunk) : chunk;
              }
            }
            var modalHidden = document.getElementById('voice-modal').hidden;
            if (!voiceUserStopped && isVoiceRecording && !modalHidden && voiceRestartCount < 15) {
              voiceRestartCount += 1;
              voiceRestartTimer = setTimeout(launchRecognitionCycle, 350);
              return;
            }
            if (!voiceUserStopped) {
              finishVoiceSession(targetField);
            }
          };

          rec.start();
        } catch (err) {
          finishVoiceSession(targetField, 'Не удалось включить микрофон. Заполните поля вручную или нажмите на пример ниже.');
        }
      }

      launchRecognitionCycle();
    }

    document.getElementById('btn-voice-order').addEventListener('click', function () {
      openVoiceModal('new');
    });

    document.getElementById('voice-examples').addEventListener('click', function (e) {
      var chip = e.target.closest('[data-voice-sample]');
      if (!chip) return;
      document.getElementById('voice-text-input').value = chip.getAttribute('data-voice-sample');
      runMasterVoiceParse();
    });

    var voiceInputTimer = null;
    function handleVoiceTextBoxInput() {
      if (voiceInputTimer) clearTimeout(voiceInputTimer);
      voiceInputTimer = setTimeout(function () {
        var txt = document.getElementById('voice-text-input').value.trim();
        if (!isVoiceRecording) {
          setVoiceUiRecording(false, 'all');
        }
        if (txt) {
          runMasterVoiceParse(true);
        } else {
          voiceResult = null;
          voiceParsedSnapshot = { workText: '', sumVal: '' };
          document.getElementById('voice-field-name').value = '';
          document.getElementById('voice-field-phone').value = '';
          document.getElementById('voice-field-address').value = '';
          document.getElementById('voice-field-work').value = '';
          document.getElementById('voice-field-sum').value = '';
          document.getElementById('voice-preview-box').hidden = true;
        }
      }, 120);
    }

    document.getElementById('voice-text-input').addEventListener('input', handleVoiceTextBoxInput);
    document.getElementById('voice-text-input').addEventListener('change', handleVoiceTextBoxInput);

    document.getElementById('voice-parse-btn').addEventListener('click', function () {
      runMasterVoiceParse(false);
    });
    document.getElementById('voice-clear-btn').addEventListener('click', function () {
      stopVoiceRecording();
      voiceResult = null;
      voiceParsedSnapshot = { workText: '', sumVal: '' };
      voiceAccumulatedText = '';
      document.getElementById('voice-text-input').value = '';
      document.getElementById('voice-field-name').value = '';
      document.getElementById('voice-field-phone').value = '';
      document.getElementById('voice-field-address').value = '';
      document.getElementById('voice-field-work').value = '';
      document.getElementById('voice-field-sum').value = '';
      document.getElementById('voice-preview-box').hidden = true;
      document.getElementById('voice-status').textContent = 'Очищено. Нажмите на микрофон и продиктуйте заказ.';
      setVoiceUiRecording(false, 'all');
    });
    document.getElementById('voice-mic-btn').addEventListener('click', function () {
      startVoiceCapture('all');
    });

    document.getElementById('voice-fields-box').addEventListener('click', function (e) {
      var micBtn = e.target.closest('[data-voice-field]');
      if (!micBtn) return;
      startVoiceCapture(micBtn.getAttribute('data-voice-field'));
    });

    document.getElementById('voice-fields-box').addEventListener('input', syncVoiceTotalsAndButtons);

    document.getElementById('btn-voice-to-editor').addEventListener('click', function () {
      if (!voiceResult && document.getElementById('voice-text-input').value.trim()) {
        runMasterVoiceParse();
      }
      var data = collectVoiceOrderData();
      stopVoiceRecording();
      document.getElementById('voice-modal').hidden = true;
      openOrderModal(null);
      if (data.clientName) document.getElementById('ord-client-name').value = data.clientName;
      if (data.clientPhone) document.getElementById('ord-client-phone').value = data.clientPhone;
      if (data.address) document.getElementById('ord-address').value = data.address;
      editingWorks = data.works;
      editingMaterials = data.materials;
      renderOrderWorks();
      renderOrderMaterials();
    });

    document.getElementById('btn-voice-save-now').addEventListener('click', function () {
      if (!voiceResult && document.getElementById('voice-text-input').value.trim()) {
        runMasterVoiceParse();
      }
      var data = collectVoiceOrderData();
      if (data.works.length === 0 && data.materials.length === 0 && !data.clientName && !data.clientPhone && !data.address) {
        showToast('Продиктуйте или заполните хотя бы работу, сумму или данные клиента');
        return;
      }

      var newOrder = {
        id: makeId('ord'),
        num: state.nextOrderNum,
        date: getLocalDateStr(new Date()),
        time: getLocalTimeStr(new Date()),
        status: 'work',
        firmPercent: 0,
        clientName: data.clientName || '',
        clientPhone: data.clientPhone || '',
        address: data.address || '',
        note: '',
        discountType: 'rub',
        discountValue: 0,
        works: data.works,
        materials: data.materials
      };
      state.nextOrderNum += 1;
      state.orders.push(newOrder);
      if (ordersDayMode === 'day' && newOrder.date) {
        ordersDateStr = newOrder.date;
      }
      saveState();
      stopVoiceRecording();
      closeModalSmooth('voice-modal');
      renderOrdersTab();
      updateHeader();
      var tot = calcOrderTotals(newOrder);
      showToast('Заказ № ' + newOrder.num + ' сохранён (' + formatMoney(tot.clientTotal) + ')');
    });

    document.getElementById('btn-voice-append-now').addEventListener('click', function () {
      if (!voiceResult && document.getElementById('voice-text-input').value.trim()) {
        runMasterVoiceParse();
      }
      var data = collectVoiceOrderData();
      if (data.works.length === 0 && data.materials.length === 0 && !data.clientName && !data.clientPhone && !data.address) {
        showToast('Заполните работу, сумму или данные по заказу');
        return;
      }
      if (!document.getElementById('ord-client-name').value.trim() && data.clientName) {
        document.getElementById('ord-client-name').value = data.clientName;
      }
      if (!document.getElementById('ord-client-phone').value.trim() && data.clientPhone) {
        document.getElementById('ord-client-phone').value = data.clientPhone;
      }
      if (!document.getElementById('ord-address').value.trim() && data.address) {
        document.getElementById('ord-address').value = data.address;
      }
      editingWorks = editingWorks.concat(data.works);
      editingMaterials = editingMaterials.concat(data.materials);
      renderOrderWorks();
      renderOrderMaterials();
      stopVoiceRecording();
      closeModalSmooth('voice-modal');
      showToast('Добавлено в заказ');
    });

    // Закрытие модальных окон
    var backdrops = document.querySelectorAll('.modal-backdrop');
    for (var b = 0; b < backdrops.length; b++) {
      backdrops[b].addEventListener('click', function (e) {
        if (e.target === this) {
          if (this.id === 'voice-modal') stopVoiceRecording();
          closeModalSmooth(this);
        }
      });
    }
    var closeBtns = document.querySelectorAll('[data-close-modal]');
    for (var c = 0; c < closeBtns.length; c++) {
      closeBtns[c].addEventListener('click', function () {
        var mId = this.getAttribute('data-close-modal');
        if (mId === 'voice-modal') stopVoiceRecording();
        closeModalSmooth(mId);
      });
    }
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && (location.protocol === 'http:' || location.protocol === 'https:')) {
      var hadController = Boolean(navigator.serviceWorker.controller);
      var swReloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (!hadController || swReloaded) return;
        swReloaded = true;
        window.location.reload();
      });
      navigator.serviceWorker.register('./sw.js').then(function (reg) {
        if (reg && reg.update) reg.update();
      }).catch(function () {});
    }
  }

  function init() {
    applySettingsToDom();
    renderProfessionsChips();
    bindEvents();
    renderOrdersTab();
    updateHeader();
    registerServiceWorker();
  }

  init();
})();
