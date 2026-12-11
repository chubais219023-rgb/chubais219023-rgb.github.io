(function () {
  'use strict';

  var STORAGE_KEY = 'plan_pitaniya_plus_v1';
  var DATA = window.NUTRITION_DATA;
  var PROGRAMS = window.NUTRITION_PROGRAMS;
  var FOODS = window.NUTRITION_FOODS || [];
  var VOICE = window.NUTRITION_VOICE || {
    parsePhrase: function () { return { items: [], unmatched: [] }; },
    calcItemNutrients: function (food, grams) {
      return {
        food: food,
        grams: grams,
        kcal: Math.round((food.k * grams) / 100),
        protein: Math.round(((food.p * grams) / 100) * 10) / 10,
        fat: Math.round(((food.f * grams) / 100) * 10) / 10,
        carbs: Math.round(((food.c * grams) / 100) * 10) / 10
      };
    }
  };
  var BASE_MENU_KCAL = 1900;
  var BARCODE = window.BARCODE_SCANNER || null;
  var RING_CIRCUMFERENCE = 2 * Math.PI * 50; // 314.159
  var MONOGRAM_THEMES = {
    gold: { frameDark: '#EAB308', textDark: '#FEF08A', frameLight: '#B45309', textLight: '#78350F' },
    copper: { frameDark: '#F97316', textDark: '#FED7AA', frameLight: '#C2410C', textLight: '#7C2D12' },
    teal: { frameDark: '#14B8A6', textDark: '#99F6E4', frameLight: '#0F766E', textLight: '#134E4A' },
    violet: { frameDark: '#A855F7', textDark: '#E9D5FF', frameLight: '#7E22CE', textLight: '#581C87' },
    ruby: { frameDark: '#F43F5E', textDark: '#FECDD3', frameLight: '#BE123C', textLight: '#881337' }
  };
  var lastMedicalProgramId = null;
  var programModalTab = 'general';

  function toLocalDateStr(date) {
    var y = date.getFullYear();
    var m = String(date.getMonth() + 1).padStart(2, '0');
    var d = String(date.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
  }

  function getTodayWeekdayIndex() {
    var jsDay = new Date().getDay(); // 0 = Вс, 1 = Пн ... 6 = Сб
    return jsDay === 0 ? 6 : jsDay - 1;
  }

  function formatShortDate(dateStr) {
    if (!dateStr || dateStr.length < 10) return dateStr || '';
    return dateStr.slice(8, 10) + '.' + dateStr.slice(5, 7);
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function createInitialState() {
    var today = toLocalDateStr(new Date());
    var profile = clone(DATA.DEFAULT_PROFILE);
    return {
      profile: profile,
      onboardingDone: false,
      activeProgram: 'base',
      darkTheme: true,
      largeFont: false,
      showMonogram: true,
      monogramTheme: 'gold',
      monogramIntensity: 'medium',
      monogramText: '',
      cockpitDesignV1: true,
      swaps: {}, // { [dayIndex]: { [slot]: altId } } - старый формат
      swapsByProgram: {}, // { [programId]: { [dayIndex]: { [slot]: altId } } }
      customMeals: [], // [{ id, slot, title, details, kcal, protein, fat, carbs, cookTime, steps }]
      customFoods: [], // [{ name, k, p, f, c, portion, unit }]
      eatenByDate: {}, // { [dateStr]: { breakfast: true, ... } }
      extrasByDate: {}, // { [dateStr]: [{ id, name, kcal, protein, fat, carbs }] }
      shoppingChecked: {}, // { [itemId]: true }
      customShopping: [], // [{ id, name, amount }]
      waterByDate: {}, // { [dateStr]: ml }
      barcodeCache: {}, // { [code]: { code, name, brand, k, p, f, c, defaultGrams, updatedAt } }
      weights: [
        {
          id: 'w-init',
          date: today,
          weight: profile.weight,
          waist: null
        }
      ]
    };
  }

  function loadState() {
    var fallback = createInitialState();
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return fallback;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return fallback;

      var merged = createInitialState();
      merged.profile = Object.assign({}, merged.profile, parsed.profile || {});
      merged.onboardingDone = parsed.onboardingDone === undefined ? true : Boolean(parsed.onboardingDone);
      var progIds = PROGRAMS.LIST.map(function (p) { return p.id; });
      merged.activeProgram = progIds.indexOf(parsed.activeProgram) >= 0 ? parsed.activeProgram : 'base';
      merged.darkTheme = parsed.cockpitDesignV1 ? Boolean(parsed.darkTheme) : true;
      merged.largeFont = Boolean(parsed.largeFont);
      merged.showMonogram = parsed.showMonogram !== false;
      merged.monogramTheme = parsed.monogramTheme || 'gold';
      merged.monogramIntensity = parsed.monogramIntensity || 'medium';
      merged.monogramText = typeof parsed.monogramText === 'string' ? parsed.monogramText : '';
      merged.cockpitDesignV1 = true;
      merged.swaps = parsed.swaps && typeof parsed.swaps === 'object' ? parsed.swaps : {};
      merged.swapsByProgram =
        parsed.swapsByProgram && typeof parsed.swapsByProgram === 'object' ? parsed.swapsByProgram : {};
      if (Object.keys(merged.swaps).length > 0 && !merged.swapsByProgram.base) {
        merged.swapsByProgram.base = merged.swaps;
      }
      merged.customMeals = Array.isArray(parsed.customMeals) ? parsed.customMeals : [];
      merged.customFoods = Array.isArray(parsed.customFoods) ? parsed.customFoods : [];
      merged.eatenByDate = parsed.eatenByDate && typeof parsed.eatenByDate === 'object' ? parsed.eatenByDate : {};
      merged.extrasByDate = parsed.extrasByDate && typeof parsed.extrasByDate === 'object' ? parsed.extrasByDate : {};
      merged.shoppingChecked = parsed.shoppingChecked && typeof parsed.shoppingChecked === 'object' ? parsed.shoppingChecked : {};
      merged.customShopping = Array.isArray(parsed.customShopping) ? parsed.customShopping : [];
      merged.waterByDate = parsed.waterByDate && typeof parsed.waterByDate === 'object' ? parsed.waterByDate : {};
      merged.barcodeCache = parsed.barcodeCache && typeof parsed.barcodeCache === 'object' ? parsed.barcodeCache : {};
      merged.weights = Array.isArray(parsed.weights) && parsed.weights.length > 0 ? parsed.weights : merged.weights;
      return merged;
    } catch (e) {
      return fallback;
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      showToast('Не удалось сохранить данные в память браузера');
    }
  }

  var state = loadState();
  var activeTab = 'menu';
  var selectedDayIndex = getTodayWeekdayIndex();
  var chartMode = 'weight';
  var reportDays = 30;
  var swapContext = null;
  var customMealApplyToSwap = false;
  var selectedExtraFood = null;
  var cmSelectedFood = null;
  var cmIngredients = [];
  var voiceParsedItems = [];
  var voiceLastUnmatched = [];
  var voiceRecognition = null;
  var isVoiceRecording = false;
  var toastTimer = null;

  function normalizeFoodSearch(str) {
    return String(str || '').toLowerCase().replace(/ё/g, 'е').trim();
  }

  function findExactFoodByName(name) {
    var q = normalizeFoodSearch(name);
    if (!q) return null;
    for (var i = 0; i < state.customFoods.length; i++) {
      if (normalizeFoodSearch(state.customFoods[i].name) === q) {
        return Object.assign({ custom: true }, state.customFoods[i]);
      }
    }
    for (var j = 0; j < FOODS.length; j++) {
      if (normalizeFoodSearch(FOODS[j].name) === q) {
        return FOODS[j];
      }
    }
    return null;
  }

  function searchFoods(query) {
    var q = normalizeFoodSearch(query);
    if (!q) return [];
    var matches = [];

    function checkList(list, isCustom) {
      for (var i = 0; i < list.length; i++) {
        var item = list[i];
        var normName = normalizeFoodSearch(item.name);
        var normTags = normalizeFoodSearch(item.tags || '');
        var rank = -1;
        if (normName.indexOf(q) === 0) rank = 0;
        else if (normName.indexOf(' ' + q) >= 0) rank = 1;
        else if (normName.indexOf(q) >= 0) rank = 2;
        else if (normTags.indexOf(q) >= 0) rank = 3;

        if (rank >= 0) {
          matches.push({
            food: isCustom ? Object.assign({ custom: true }, item) : item,
            rank: rank,
            isCustom: isCustom
          });
        }
      }
    }

    checkList(state.customFoods, true);
    checkList(FOODS, false);

    matches.sort(function (a, b) {
      if (a.rank !== b.rank) return a.rank - b.rank;
      if (a.isCustom !== b.isCustom) return a.isCustom ? -1 : 1;
      return a.food.name.localeCompare(b.food.name, 'ru');
    });

    return matches.slice(0, 10).map(function (m) { return m.food; });
  }

  function renderFoodSuggestionsTo(boxId, query, onPick) {
    var box = document.getElementById(boxId);
    var list = searchFoods(query);
    box.innerHTML = '';
    if (list.length === 0) {
      box.hidden = true;
      return;
    }
    list.forEach(function (food) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'food-sugg-item';

      var left = document.createElement('span');
      var nameSpan = document.createElement('span');
      nameSpan.className = 'food-sugg-name';
      nameSpan.textContent = food.name;
      var metaSpan = document.createElement('span');
      metaSpan.className = 'food-sugg-meta';
      if (food.custom) {
        metaSpan.textContent = 'Ваш продукт · порция ' + (food.portion || 100) + ' г';
      } else if (food.portion && food.unit) {
        metaSpan.textContent = 'Обычная порция: ' + food.unit + ' (' + food.portion + ' г)';
      } else {
        metaSpan.textContent = 'Б ' + food.p + ' · Ж ' + food.f + ' · У ' + food.c + ' на 100 г';
      }
      left.appendChild(nameSpan);
      left.appendChild(metaSpan);

      var right = document.createElement('span');
      right.className = 'food-sugg-kcal';
      right.textContent = Math.round(food.k) + ' ккал / 100 г';

      btn.appendChild(left);
      btn.appendChild(right);
      btn.addEventListener('click', function () {
        onPick(food);
      });
      box.appendChild(btn);
    });
    box.hidden = false;
  }

  function updateCmIngPreview() {
    var prev = document.getElementById('cm-ing-preview');
    var grams = Math.round(Number(document.getElementById('cm-ing-grams').value) || 0);
    if (!cmSelectedFood || grams <= 0) {
      prev.hidden = true;
      prev.textContent = '';
      return;
    }
    var k = Math.round((cmSelectedFood.k * grams) / 100);
    var p = Math.round((cmSelectedFood.p * grams) / 10) / 10;
    var f = Math.round((cmSelectedFood.f * grams) / 10) / 10;
    var c = Math.round((cmSelectedFood.c * grams) / 10) / 10;
    prev.textContent =
      'Выбрано: ' + cmSelectedFood.name + ' (' + grams + ' г) — ' +
      k + ' ккал (Б ' + p + ' · Ж ' + f + ' · У ' + c + ')';
    prev.hidden = false;

    if (cmIngredients.length === 0) {
      document.getElementById('cm-kcal').value = k;
      document.getElementById('cm-protein').value = Math.round(p);
      document.getElementById('cm-fat').value = Math.round(f);
      document.getElementById('cm-carbs').value = Math.round(c);
      document.getElementById('cm-details').value = cmSelectedFood.name + ' ' + grams + ' г';
    }
  }

  function renderCmIngredientsAndFillForm() {
    var listEl = document.getElementById('cm-ing-list');
    listEl.innerHTML = '';

    var totalK = 0;
    var totalP = 0;
    var totalF = 0;
    var totalC = 0;
    var detailParts = [];

    for (var i = 0; i < cmIngredients.length; i++) {
      var ing = cmIngredients[i];
      totalK += ing.kcal;
      totalP += ing.protein;
      totalF += ing.fat;
      totalC += ing.carbs;
      detailParts.push(ing.name + ' ' + ing.grams + ' г');

      var li = document.createElement('li');
      li.className = 'cm-ing-item';
      var info = document.createElement('span');
      info.className = 'cm-ing-info';
      info.textContent = ing.name + ' · ' + ing.grams + ' г — ' + Math.round(ing.kcal) + ' ккал';

      var rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'cm-ing-remove';
      rmBtn.setAttribute('data-remove-cm-ing', String(i));
      rmBtn.setAttribute('aria-label', 'Убрать продукт');
      rmBtn.textContent = '✕';

      li.appendChild(info);
      li.appendChild(rmBtn);
      listEl.appendChild(li);
    }

    if (cmIngredients.length > 0) {
      document.getElementById('cm-kcal').value = Math.round(totalK);
      document.getElementById('cm-protein').value = Math.round(totalP);
      document.getElementById('cm-fat').value = Math.round(totalF);
      document.getElementById('cm-carbs').value = Math.round(totalC);
      document.getElementById('cm-details').value = detailParts.join(', ');
    } else {
      document.getElementById('cm-kcal').value = '';
      document.getElementById('cm-protein').value = '';
      document.getElementById('cm-fat').value = '';
      document.getElementById('cm-carbs').value = '';
      document.getElementById('cm-details').value = '';
    }
  }

  function addCurrentCmIngredient() {
    var searchInput = document.getElementById('cm-ing-search');
    var food = cmSelectedFood || findExactFoodByName(searchInput.value);
    var grams = Math.round(Number(document.getElementById('cm-ing-grams').value) || 0);
    if (!food || grams <= 0) return false;

    cmIngredients.push({
      name: food.name,
      grams: grams,
      kcal: (food.k * grams) / 100,
      protein: (food.p * grams) / 100,
      fat: (food.f * grams) / 100,
      carbs: (food.c * grams) / 100
    });

    cmSelectedFood = null;
    searchInput.value = '';
    document.getElementById('cm-ing-grams').value = 100;
    document.getElementById('cm-ing-suggestions').hidden = true;
    updateCmIngPreview();
    renderCmIngredientsAndFillForm();
    return true;
  }

  function resetCustomMealBuilder() {
    cmSelectedFood = null;
    cmIngredients = [];
    document.getElementById('cm-ing-search').value = '';
    document.getElementById('cm-ing-grams').value = 100;
    document.getElementById('cm-ing-suggestions').hidden = true;
    document.getElementById('cm-ing-preview').hidden = true;
    document.getElementById('cm-ing-list').innerHTML = '';
  }

  function getActiveProgram() {
    for (var i = 0; i < PROGRAMS.LIST.length; i++) {
      if (PROGRAMS.LIST[i].id === state.activeProgram) return PROGRAMS.LIST[i];
    }
    return PROGRAMS.LIST[0];
  }

  function getProgramSwaps(programId) {
    return state.swapsByProgram[programId] || {};
  }

  function calcNorms(profile) {
    var w = Number(profile.weight) || 106;
    var h = Number(profile.height) || 175;
    var a = Number(profile.age) || 41;
    var act = Number(profile.activity) || 1.2;
    var def = Number(profile.deficit) || 450;
    var base = 10 * w + 6.25 * h - 5 * a + (profile.gender === 'female' ? -161 : 5);
    var maintenance = Math.round(base * act);
    var targetKcal = Math.max(1400, Math.round(maintenance - def));
    var protein = Math.round(Math.min(165, Math.max(95, (h - 100) * 1.8)));
    var fat = Math.round((targetKcal * 0.28) / 9);
    var carbs = Math.max(80, Math.round((targetKcal - protein * 4 - fat * 9) / 4));
    var weeklyLossMin = ((def * 7) / 7700).toFixed(1);
    return {
      maintenance: maintenance,
      targetKcal: targetKcal,
      protein: protein,
      fat: fat,
      carbs: carbs,
      weeklyLoss: weeklyLossMin
    };
  }

  function getEffectiveNorms(dayIdx) {
    var personal = calcNorms(state.profile);
    var program = getActiveProgram();
    if (!program || program.category !== 'medical') {
      return Object.assign({}, personal, {
        isMedicalMode: false,
        personalKcal: personal.targetKcal
      });
    }

    var idx = typeof dayIdx === 'number' ? dayIdx : getTodayWeekdayIndex();
    var dayData = (program.days && (program.days[idx] || program.days[0])) || { meals: [] };
    var sumKcal = 0;
    var sumP = 0;
    var sumF = 0;
    var sumC = 0;
    for (var i = 0; i < dayData.meals.length; i++) {
      var meal = getMealForDay(idx, dayData.meals[i], 1);
      sumKcal += meal.kcal;
      sumP += meal.protein;
      sumF += meal.fat;
      sumC += meal.carbs;
    }

    return {
      maintenance: personal.maintenance,
      targetKcal: Math.max(1, sumKcal),
      protein: Math.max(1, sumP),
      fat: Math.max(1, sumF),
      carbs: Math.max(1, sumC),
      weeklyLoss: personal.weeklyLoss,
      isMedicalMode: true,
      personalKcal: personal.targetKcal
    };
  }

  function getPortionScale(norms) {
    if (getActiveProgram().category === 'medical') return 1;
    if (!state.profile.scalePortions) return 1;
    var baseKcal = getActiveProgram().baseKcal || BASE_MENU_KCAL;
    return norms.targetKcal / baseKcal;
  }

  function findRecipeMeta(mealId, fallbackSource) {
    if (fallbackSource && Array.isArray(fallbackSource.steps) && fallbackSource.steps.length > 0) {
      return {
        cookTime: fallbackSource.cookTime || '15 мин',
        steps: fallbackSource.steps
      };
    }
    var fromBase = PROGRAMS.BASE_RECIPES[mealId];
    if (fromBase) return fromBase;
    return {
      cookTime: '15 мин',
      steps: ['Подготовьте указанные продукты и подайте блюдо к столу.']
    };
  }

  function getMealForDay(dayIndex, baseMeal, scale) {
    var program = getActiveProgram();
    var progSwaps = getProgramSwaps(program.id);
    var daySwaps = progSwaps[dayIndex] || {};
    var swapId = daySwaps[baseMeal.slot];
    var source = baseMeal;
    var isCustom = false;
    if (swapId) {
      var list = DATA.MEAL_ALTERNATIVES[baseMeal.slot] || [];
      var found = null;
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === swapId) {
          found = list[i];
          break;
        }
      }
      if (!found) {
        for (var c = 0; c < state.customMeals.length; c++) {
          if (state.customMeals[c].id === swapId) {
            found = state.customMeals[c];
            isCustom = true;
            break;
          }
        }
      }
      if (found) {
        source = {
          id: found.id,
          slot: baseMeal.slot,
          slotLabel: baseMeal.slotLabel,
          time: baseMeal.time,
          title: found.title,
          details: found.details,
          kcal: found.kcal,
          protein: found.protein,
          fat: found.fat,
          carbs: found.carbs,
          tip: found.tip || 'Собственное сохранённое блюдо.',
          cookTime: found.cookTime,
          steps: found.steps,
          isSwapped: true
        };
      }
    }
    var recipeMeta = findRecipeMeta(source.id, source);
    return {
      id: source.id,
      slot: baseMeal.slot,
      slotLabel: baseMeal.slotLabel,
      time: baseMeal.time,
      title: source.title,
      details: source.details,
      kcal: Math.round(source.kcal * scale),
      protein: Math.round(source.protein * scale),
      fat: Math.round(source.fat * scale),
      carbs: Math.round(source.carbs * scale),
      tip: source.tip,
      cookTime: recipeMeta.cookTime,
      steps: recipeMeta.steps,
      isSwapped: Boolean(source.isSwapped),
      isCustom: isCustom
    };
  }

  function showToast(text) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = text;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.hidden = true;
    }, 2400);
  }

  function getMonogramInitials(raw) {
    var parts = String(raw || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'П+';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
  }

  function getMonogramOpacity() {
    if (state.showMonogram === false) return 0;
    var isDark = Boolean(state.darkTheme);
    var level = state.monogramIntensity || 'medium';
    if (level === 'subtle') return isDark ? 0.34 : 0.28;
    if (level === 'bold') return isDark ? 0.78 : 0.66;
    return isDark ? 0.56 : 0.46;
  }

  function syncMonogramUI(liveOverride) {
    var rawText = typeof liveOverride === 'string' ? liveOverride : state.monogramText;
    var initials = getMonogramInitials(rawText);
    var isDark = Boolean(state.darkTheme);
    var themeId = state.monogramTheme || 'gold';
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
    if (toggleMono) toggleMono.checked = state.showMonogram !== false;

    var textInp = document.getElementById('monogram-text-input');
    if (textInp && typeof liveOverride !== 'string' && textInp.value !== (state.monogramText || '')) {
      textInp.value = state.monogramText || '';
    }

    var swatches = document.querySelectorAll('[data-monogram-theme]');
    for (var i = 0; i < swatches.length; i++) {
      swatches[i].classList.toggle('active', swatches[i].getAttribute('data-monogram-theme') === themeId);
    }

    var intensity = state.monogramIntensity || 'medium';
    var intBtns = document.querySelectorAll('[data-monogram-intensity]');
    for (var j = 0; j < intBtns.length; j++) {
      intBtns[j].classList.toggle('active', intBtns[j].getAttribute('data-monogram-intensity') === intensity);
    }
  }

  function applyTheme() {
    var dark = Boolean(state.darkTheme);
    var large = Boolean(state.largeFont);
    document.documentElement.classList.toggle('large-font', large);
    document.body.classList.toggle('large-font', large);
    document.body.classList.toggle('dark-theme', dark);

    var metaTheme = document.getElementById('meta-theme-color');
    if (metaTheme) metaTheme.setAttribute('content', dark ? '#070B14' : '#D8E2F0');

    var toggle = document.getElementById('dark-theme-toggle');
    if (toggle) toggle.checked = dark;
    var largeToggle = document.getElementById('large-font-toggle');
    if (largeToggle) largeToggle.checked = large;

    var fontQuick = document.getElementById('btn-font-quick');
    if (fontQuick) fontQuick.classList.toggle('active', large);

    var themeQuick = document.getElementById('btn-theme-quick');
    if (themeQuick) {
      themeQuick.innerHTML = dark
        ? '<svg width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 3v2.25m6.364.386l-1.591 1.591M21 12h-2.25m-.386 6.364l-1.591-1.591M12 18.75V21m-4.773-4.227l-1.591 1.591M5.25 12H3m4.227-4.773L5.636 5.636M15.75 12a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0z" /></svg>'
        : '<svg width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M21.752 15.002A9.718 9.718 0 0118 15.75c-5.385 0-9.75-4.365-9.75-9.75 0-1.33.266-2.597.748-3.752A9.753 9.753 0 003 11.25C3 16.635 7.365 21 12.75 21a9.753 9.753 0 009.002-5.998z" /></svg>';
    }

    syncMonogramUI();
  }

  function updateHeader() {
    var todayIdx = getTodayWeekdayIndex();
    var norms = getEffectiveNorms(todayIdx);
    var titles = {
      menu: 'Меню на день',
      shopping: 'Список покупок',
      water: 'Учёт воды',
      weight: 'Вес и замеры',
      settings: 'Настройки'
    };
    document.getElementById('header-title').textContent = titles[activeTab] || 'План питания';
    var subtitleLabel = norms.isMedicalMode ? ' · Лечебный стол ' : ' · Цель ';
    document.getElementById('header-subtitle').textContent =
      DATA.DAYS[todayIdx].name + subtitleLabel + norms.targetKcal + ' ккал';
    document.getElementById('header-pill').textContent = Number(state.profile.weight).toFixed(1).replace('.0', '') + ' кг';
  }

  function switchTab(tabName) {
    activeTab = tabName;
    var views = document.querySelectorAll('.tab-view');
    for (var i = 0; i < views.length; i++) {
      var isTarget = views[i].id === 'tab-' + tabName;
      views[i].hidden = !isTarget;
      views[i].classList.toggle('active', isTarget);
    }
    var navBtns = document.querySelectorAll('.nav-btn');
    for (var j = 0; j < navBtns.length; j++) {
      navBtns[j].classList.toggle('active', navBtns[j].getAttribute('data-tab') === tabName);
    }
    updateHeader();
    renderActiveTab();
  }

  function renderActiveTab() {
    if (activeTab === 'menu') renderMenuTab();
    else if (activeTab === 'shopping') renderShoppingTab();
    else if (activeTab === 'water') renderWaterTab();
    else if (activeTab === 'weight') renderWeightTab();
    else if (activeTab === 'settings') renderSettingsTab();
  }

  // ---- ВКЛАДКА: МЕНЮ ----
  function renderDayStrip() {
    var strip = document.getElementById('day-strip');
    var todayIdx = getTodayWeekdayIndex();
    strip.innerHTML = '';
    for (var i = 0; i < DATA.DAYS.length; i++) {
      var day = DATA.DAYS[i];
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'day-btn';
      if (i === selectedDayIndex) btn.classList.add('active');
      if (i === todayIdx) btn.classList.add('is-today');
      btn.textContent = day.short;
      btn.setAttribute('aria-label', day.name);
      btn.setAttribute('data-day-index', String(i));
      strip.appendChild(btn);
    }
  }

  function fillMedicalList(listId, items) {
    var ul = document.getElementById(listId);
    if (!ul) return;
    ul.innerHTML = '';
    var list = Array.isArray(items) ? items : [];
    for (var i = 0; i < list.length; i++) {
      var li = document.createElement('li');
      li.textContent = list[i];
      ul.appendChild(li);
    }
  }

  function renderMenuTab() {
    renderDayStrip();
    var program = getActiveProgram();
    var isMedical = program.category === 'medical';
    document.getElementById('current-program-name').textContent = isMedical
      ? program.title + (program.medicalTable ? ' (' + program.medicalTable + ')' : '')
      : program.title + ' (~' + program.baseKcal + ' ккал)';

    var medShortcut = document.getElementById('medical-diets-btn');
    var guideCard = document.getElementById('medical-guide-card');
    if (medShortcut) medShortcut.hidden = isMedical;
    if (guideCard) {
      if (isMedical && program.medicalGuide) {
        guideCard.hidden = false;
        document.getElementById('medical-guide-badge').textContent = program.medicalTable || 'Лечебная';
        document.getElementById('medical-guide-title').textContent = 'Памятка: ' + program.title;
        document.getElementById('medical-guide-disclaimer').textContent = program.medicalGuide.disclaimer || '';
        fillMedicalList('medical-guide-allowed', program.medicalGuide.allowed);
        fillMedicalList('medical-guide-avoid', program.medicalGuide.avoid);
        fillMedicalList('medical-guide-rules', program.medicalGuide.rules);
        if (lastMedicalProgramId !== program.id) {
          lastMedicalProgramId = program.id;
          document.getElementById('medical-guide-body').hidden = true;
          document.getElementById('medical-guide-toggle').textContent = 'Памятка ▾';
        }
      } else {
        guideCard.hidden = true;
        lastMedicalProgramId = null;
      }
    }

    var todayStr = toLocalDateStr(new Date());
    var todayIdx = getTodayWeekdayIndex();
    var isToday = selectedDayIndex === todayIdx;
    var norms = getEffectiveNorms(todayIdx);
    var scale = getPortionScale(norms);
    var dayData = program.days[selectedDayIndex];

    var eatenMap = state.eatenByDate[todayStr] || {};
    var extras = state.extrasByDate[todayStr] || [];

    var plannedKcal = 0;
    var meals = [];
    for (var i = 0; i < dayData.meals.length; i++) {
      var m = getMealForDay(selectedDayIndex, dayData.meals[i], scale);
      plannedKcal += m.kcal;
      meals.push(m);
    }

    // Считаем реально съеденное за сегодня
    var todayDayData = program.days[todayIdx];
    var eatenKcal = 0;
    var eatenP = 0;
    var eatenF = 0;
    var eatenC = 0;
    for (var j = 0; j < todayDayData.meals.length; j++) {
      var tm = getMealForDay(todayIdx, todayDayData.meals[j], scale);
      if (eatenMap[tm.slot]) {
        eatenKcal += tm.kcal;
        eatenP += tm.protein;
        eatenF += tm.fat;
        eatenC += tm.carbs;
      }
    }
    for (var k = 0; k < extras.length; k++) {
      eatenKcal += Number(extras[k].kcal) || 0;
      eatenP += Number(extras[k].protein) || 0;
      eatenF += Number(extras[k].fat) || 0;
      eatenC += Number(extras[k].carbs) || 0;
    }

    // Кольцо и показатели
    document.getElementById('eaten-kcal').textContent = String(eatenKcal);
    document.getElementById('goal-kcal').textContent = String(norms.targetKcal);
    document.getElementById('selected-day-name').textContent = dayData.name + (isToday ? ' (сегодня)' : '');
    document.getElementById('planned-day-kcal').textContent = plannedKcal + ' ккал';

    var diff = norms.targetKcal - eatenKcal;
    var remainLabel = document.getElementById('remaining-label');
    var remainVal = document.getElementById('remaining-kcal');
    if (diff >= 0) {
      remainLabel.textContent = 'Осталось на день:';
      remainVal.textContent = diff + ' ккал';
      remainVal.style.color = '';
    } else {
      remainLabel.textContent = 'Превышение нормы:';
      remainVal.textContent = '+' + Math.abs(diff) + ' ккал';
      remainVal.style.color = 'var(--warn)';
    }

    var ratio = Math.min(1, eatenKcal / Math.max(1, norms.targetKcal));
    var ring = document.getElementById('kcal-ring-fg');
    ring.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - ratio));
    ring.classList.toggle('over', eatenKcal > norms.targetKcal);

    var baseProgKcal = program.baseKcal || BASE_MENU_KCAL;
    var hintEl = document.getElementById('portion-hint');
    if (isMedical) {
      hintEl.hidden = false;
      hintEl.textContent =
        'Действует норма лечебного стола (' +
        norms.targetKcal +
        ' ккал). Ваша цель по весу (' +
        norms.personalKcal +
        ' ккал) временно на паузе.';
    } else if (Math.abs(norms.targetKcal - baseProgKcal) >= 60) {
      var pct = Math.round((norms.targetKcal / baseProgKcal) * 100);
      hintEl.hidden = false;
      hintEl.textContent = state.profile.scalePortions
        ? 'Калории блюд подстроены под норму: примерно ' + pct + '% от базовых порций.'
        : 'Ваша цель отличается от меню программы (' + baseProgKcal + ' ккал, ~' + pct + '%). Подстройку можно включить в Настройках.';
    } else {
      hintEl.hidden = true;
    }

    // Макросы
    document.getElementById('macro-protein-text').textContent = eatenP + ' / ' + norms.protein + ' г';
    document.getElementById('macro-fat-text').textContent = eatenF + ' / ' + norms.fat + ' г';
    document.getElementById('macro-carbs-text').textContent = eatenC + ' / ' + norms.carbs + ' г';
    document.getElementById('macro-protein-bar').style.width = Math.min(100, (eatenP / norms.protein) * 100) + '%';
    document.getElementById('macro-fat-bar').style.width = Math.min(100, (eatenF / norms.fat) * 100) + '%';
    document.getElementById('macro-carbs-bar').style.width = Math.min(100, (eatenC / norms.carbs) * 100) + '%';

    document.getElementById('non-today-notice').hidden = isToday;

    // Карточки приёмов пищи
    var listEl = document.getElementById('meals-list');
    listEl.innerHTML = '';
    for (var mIdx = 0; mIdx < meals.length; mIdx++) {
      var meal = meals[mIdx];
      var isDone = isToday && Boolean(eatenMap[meal.slot]);

      var card = document.createElement('article');
      card.className = 'meal-card' + (isDone ? ' done' : '');

      var top = document.createElement('div');
      top.className = 'meal-top';

      if (isToday) {
        var checkBtn = document.createElement('button');
        checkBtn.type = 'button';
        checkBtn.className = 'meal-check' + (isDone ? ' checked' : '');
        checkBtn.textContent = isDone ? '✓' : '';
        checkBtn.setAttribute('aria-label', (isDone ? 'Снять отметку: ' : 'Отметить съеденным: ') + meal.slotLabel);
        checkBtn.setAttribute('data-toggle-meal', meal.slot);
        top.appendChild(checkBtn);
      }

      var body = document.createElement('div');
      body.className = 'meal-body';

      var meta = document.createElement('div');
      meta.className = 'meal-meta';
      var slotSpan = document.createElement('span');
      slotSpan.className = 'meal-slot-badge';
      slotSpan.textContent = meal.slotLabel + (meal.isSwapped ? ' · заменено' : '');
      var timeSpan = document.createElement('span');
      timeSpan.textContent = meal.time;
      meta.appendChild(slotSpan);
      meta.appendChild(timeSpan);

      var title = document.createElement('h3');
      title.className = 'meal-title';
      title.textContent = meal.title;

      var details = document.createElement('p');
      details.className = 'meal-details';
      details.textContent = meal.details;

      var tip = document.createElement('p');
      tip.className = 'meal-tip';
      tip.textContent = 'Совет: ' + meal.tip;

      body.appendChild(meta);
      body.appendChild(title);
      body.appendChild(details);
      body.appendChild(tip);
      top.appendChild(body);
      card.appendChild(top);

      var foot = document.createElement('div');
      foot.className = 'meal-foot';

      var macros = document.createElement('div');
      macros.className = 'meal-macros';
      macros.innerHTML =
        '<strong>' + meal.kcal + ' ккал</strong> · Б ' + meal.protein + ' · Ж ' + meal.fat + ' · У ' + meal.carbs + ' г';

      var actions = document.createElement('div');
      actions.className = 'meal-actions';

      var recipeBtn = document.createElement('button');
      recipeBtn.type = 'button';
      recipeBtn.className = 'btn btn-outline btn-sm';
      recipeBtn.textContent = 'Рецепт';
      recipeBtn.setAttribute('data-recipe-slot', meal.slot);

      var swapBtn = document.createElement('button');
      swapBtn.type = 'button';
      swapBtn.className = 'btn btn-soft btn-sm';
      swapBtn.textContent = 'Заменить';
      swapBtn.setAttribute('data-swap-slot', meal.slot);

      actions.appendChild(recipeBtn);
      actions.appendChild(swapBtn);
      foot.appendChild(macros);
      foot.appendChild(actions);
      card.appendChild(foot);
      listEl.appendChild(card);
    }

    // Дополнительно съедено сегодня
    var extraEmpty = document.getElementById('extra-empty-text');
    var extraList = document.getElementById('extra-list');
    extraEmpty.hidden = extras.length > 0;
    extraList.innerHTML = '';
    for (var eIdx = 0; eIdx < extras.length; eIdx++) {
      var ex = extras[eIdx];
      var li = document.createElement('li');
      li.className = 'extra-item';
      var info = document.createElement('div');
      var strong = document.createElement('strong');
      strong.textContent = ex.name;
      var sub = document.createElement('div');
      sub.className = 'muted small-text';
      sub.textContent = ex.kcal + ' ккал · Б ' + (ex.protein || 0) + ' · Ж ' + (ex.fat || 0) + ' · У ' + (ex.carbs || 0) + ' г';
      info.appendChild(strong);
      info.appendChild(sub);

      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn-danger-text';
      del.textContent = 'Удалить';
      del.setAttribute('data-remove-extra', ex.id);

      li.appendChild(info);
      li.appendChild(del);
      extraList.appendChild(li);
    }

    renderTips();
  }

  var tipsRendered = false;
  function renderTips() {
    if (tipsRendered) return;
    tipsRendered = true;
    var container = document.getElementById('tips-body');
    container.innerHTML = '';
    for (var i = 0; i < DATA.QUICK_SWAPS.length; i++) {
      var grp = DATA.QUICK_SWAPS[i];
      var wrap = document.createElement('div');
      wrap.className = 'tips-group';
      var h = document.createElement('h3');
      h.textContent = grp.title;
      var ul = document.createElement('ul');
      for (var j = 0; j < grp.items.length; j++) {
        var li = document.createElement('li');
        li.textContent = grp.items[j];
        ul.appendChild(li);
      }
      wrap.appendChild(h);
      wrap.appendChild(ul);
      container.appendChild(wrap);
    }
  }

  function renderProgramModalList(tab) {
    programModalTab = tab === 'medical' ? 'medical' : 'general';
    var body = document.getElementById('program-modal-body');
    body.innerHTML = '';

    var generalProgs = [];
    var medicalProgs = [];
    for (var i = 0; i < PROGRAMS.LIST.length; i++) {
      if (PROGRAMS.LIST[i].category === 'medical') {
        medicalProgs.push(PROGRAMS.LIST[i]);
      } else {
        generalProgs.push(PROGRAMS.LIST[i]);
      }
    }

    var tabs = document.createElement('div');
    tabs.className = 'program-cat-tabs';

    var btnGen = document.createElement('button');
    btnGen.type = 'button';
    btnGen.className = 'program-cat-tab' + (programModalTab === 'general' ? ' active' : '');
    btnGen.textContent = 'Обычные (' + generalProgs.length + ')';
    btnGen.setAttribute('data-program-tab', 'general');

    var btnMed = document.createElement('button');
    btnMed.type = 'button';
    btnMed.className = 'program-cat-tab' + (programModalTab === 'medical' ? ' active' : '');
    btnMed.textContent = '🩺 Лечебные (' + medicalProgs.length + ')';
    btnMed.setAttribute('data-program-tab', 'medical');

    tabs.appendChild(btnGen);
    tabs.appendChild(btnMed);
    body.appendChild(tabs);

    if (programModalTab === 'medical') {
      var noteBox = document.createElement('p');
      noteBox.className = 'medical-disclaimer small-text';
      noteBox.textContent =
        'Готовые 7-дневные меню по лечебным столам носят справочный характер. При обострении или подборе терапии ориентируйтесь на рекомендации врача.';
      body.appendChild(noteBox);
    }

    var targetList = programModalTab === 'medical' ? medicalProgs : generalProgs;
    var list = document.createElement('div');
    list.className = 'alt-list';

    for (var j = 0; j < targetList.length; j++) {
      var prog = targetList[j];
      var isCurrent = prog.id === state.activeProgram;
      var card = document.createElement('div');
      card.className = 'program-option' + (isCurrent ? ' is-current' : '');

      var head = document.createElement('div');
      head.className = 'program-option-head';
      var title = document.createElement('strong');
      title.textContent = prog.title + ' (~' + prog.baseKcal + ' ккал)';
      var tag = document.createElement('span');
      tag.className = prog.category === 'medical' ? 'medical-badge' : 'program-tag';
      tag.textContent = prog.medicalTable || prog.tag;
      head.appendChild(title);
      head.appendChild(tag);

      var desc = document.createElement('div');
      desc.className = 'small-text';
      desc.textContent = prog.description;

      card.appendChild(head);
      card.appendChild(desc);

      if (prog.medicalGuide && Array.isArray(prog.medicalGuide.rules) && prog.medicalGuide.rules[0]) {
        var ruleHint = document.createElement('div');
        ruleHint.className = 'muted small-text';
        ruleHint.textContent = 'Правило: ' + prog.medicalGuide.rules[0];
        card.appendChild(ruleHint);
      }

      var foot = document.createElement('div');
      foot.className = 'meal-foot';
      var note = document.createElement('span');
      note.className = 'muted small-text';
      note.textContent = '7 дней · свой список покупок';
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = isCurrent ? 'btn btn-outline btn-sm' : 'btn btn-primary btn-sm';
      btn.textContent = isCurrent ? 'Выбрана' : 'Выбрать';
      btn.disabled = isCurrent;
      btn.setAttribute('data-pick-program', prog.id);

      foot.appendChild(note);
      foot.appendChild(btn);
      card.appendChild(foot);
      list.appendChild(card);
    }

    body.appendChild(list);
  }

  function openProgramModal(initialCategory) {
    var active = getActiveProgram();
    var startTab = initialCategory || (active.category === 'medical' ? 'medical' : 'general');
    renderProgramModalList(startTab);
    document.getElementById('program-modal').hidden = false;
  }

  function openRecipeModal(dayIndex, slot) {
    var program = getActiveProgram();
    var norms = calcNorms(state.profile);
    var scale = getPortionScale(norms);
    var dayMeals = program.days[dayIndex].meals;
    var baseMeal = null;
    for (var i = 0; i < dayMeals.length; i++) {
      if (dayMeals[i].slot === slot) {
        baseMeal = dayMeals[i];
        break;
      }
    }
    if (!baseMeal) return;

    var meal = getMealForDay(dayIndex, baseMeal, scale);
    document.getElementById('recipe-modal-title').textContent = meal.title;
    var body = document.getElementById('recipe-modal-body');
    body.innerHTML = '';

    var meta = document.createElement('div');
    meta.className = 'recipe-meta-bar';
    [
      'Время: ' + meal.cookTime,
      meal.kcal + ' ккал',
      'Б ' + meal.protein + ' · Ж ' + meal.fat + ' · У ' + meal.carbs + ' г'
    ].forEach(function (txt) {
      var b = document.createElement('span');
      b.className = 'recipe-badge';
      b.textContent = txt;
      meta.appendChild(b);
    });
    body.appendChild(meta);

    var hIng = document.createElement('h4');
    hIng.className = 'recipe-section-title';
    hIng.textContent = 'Что понадобится';
    body.appendChild(hIng);

    var ingList = document.createElement('ul');
    ingList.className = 'recipe-ingredients';
    var parts = String(meal.details || '')
      .replace(/\.$/, '')
      .split(/,\s*(?![^(]*\))/);
    for (var p = 0; p < parts.length; p++) {
      var txtPart = parts[p].trim();
      if (!txtPart) continue;
      var li = document.createElement('li');
      li.textContent = txtPart.charAt(0).toUpperCase() + txtPart.slice(1);
      ingList.appendChild(li);
    }
    body.appendChild(ingList);

    var hSteps = document.createElement('h4');
    hSteps.className = 'recipe-section-title';
    hSteps.textContent = 'Как приготовить';
    body.appendChild(hSteps);

    var stepsOl = document.createElement('ol');
    stepsOl.className = 'recipe-steps';
    for (var s = 0; s < meal.steps.length; s++) {
      var stepLi = document.createElement('li');
      stepLi.className = 'recipe-step';
      var num = document.createElement('span');
      num.className = 'recipe-step-num';
      num.textContent = String(s + 1);
      var txtSpan = document.createElement('span');
      txtSpan.textContent = meal.steps[s];
      stepLi.appendChild(num);
      stepLi.appendChild(txtSpan);
      stepsOl.appendChild(stepLi);
    }
    body.appendChild(stepsOl);

    if (meal.tip) {
      var tipEl = document.createElement('p');
      tipEl.className = 'portion-hint';
      tipEl.style.marginTop = '14px';
      tipEl.textContent = 'Совет: ' + meal.tip;
      body.appendChild(tipEl);
    }

    document.getElementById('recipe-modal').hidden = false;
  }

  function renderCustomMealsList() {
    var listEl = document.getElementById('custom-meals-list');
    var emptyEl = document.getElementById('custom-meals-empty');
    var slotNames = { breakfast: 'Завтрак', lunch: 'Обед', snack: 'Перекус', dinner: 'Ужин' };
    emptyEl.hidden = state.customMeals.length > 0;
    listEl.innerHTML = '';

    for (var i = state.customMeals.length - 1; i >= 0; i--) {
      var cm = state.customMeals[i];
      var li = document.createElement('li');
      li.className = 'history-item';
      var info = document.createElement('div');
      var strong = document.createElement('strong');
      strong.textContent = cm.title;
      var sub = document.createElement('div');
      sub.className = 'muted small-text';
      sub.textContent = (slotNames[cm.slot] || '') + ' · ' + cm.kcal + ' ккал · ' + cm.details;
      info.appendChild(strong);
      info.appendChild(sub);

      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn-danger-text';
      del.textContent = 'Удалить';
      del.setAttribute('data-delete-custom-meal', cm.id);

      li.appendChild(info);
      li.appendChild(del);
      listEl.appendChild(li);
    }
  }

  function openCustomMealModal(prefillSlot, applyToSwap) {
    customMealApplyToSwap = Boolean(applyToSwap);
    document.getElementById('custom-meal-form').reset();
    resetCustomMealBuilder();
    if (prefillSlot) {
      document.getElementById('cm-slot').value = prefillSlot;
    }
    renderCustomMealsList();
    document.getElementById('custom-meal-modal').hidden = false;
  }

  function openSwapModal(dayIndex, slot) {
    swapContext = { dayIndex: dayIndex, slot: slot };
    var program = getActiveProgram();
    var norms = calcNorms(state.profile);
    var scale = getPortionScale(norms);
    var baseMeal = null;
    var dayMeals = program.days[dayIndex].meals;
    for (var i = 0; i < dayMeals.length; i++) {
      if (dayMeals[i].slot === slot) {
        baseMeal = dayMeals[i];
        break;
      }
    }
    if (!baseMeal) return;

    var progSwaps = getProgramSwaps(program.id);
    var currentSwapId = (progSwaps[dayIndex] && progSwaps[dayIndex][slot]) || null;
    var alts = DATA.MEAL_ALTERNATIVES[slot] || [];
    var customAlts = state.customMeals.filter(function (cm) {
      return cm.slot === slot;
    });

    var body = document.getElementById('swap-modal-body');
    body.innerHTML = '';
    document.getElementById('swap-modal-title').textContent = 'Замена: ' + baseMeal.slotLabel;

    if (program.category === 'medical') {
      var medWarn = document.createElement('p');
      medWarn.className = 'medical-disclaimer small-text';
      medWarn.textContent =
        'Вы на лечебной диете («' + program.title + '»). При выборе замены сверяйтесь с памяткой разрешённых продуктов.';
      body.appendChild(medWarn);
    }

    var createBtn = document.createElement('button');
    createBtn.type = 'button';
    createBtn.className = 'btn btn-soft btn-full';
    createBtn.style.marginBottom = '10px';
    createBtn.id = 'open-custom-from-swap-btn';
    createBtn.textContent = '+ Создать своё блюдо';
    body.appendChild(createBtn);

    var list = document.createElement('div');
    list.className = 'alt-list';

    function makeAltCard(item, isBase, labelSuffix) {
      var isCurrent = isBase ? !currentSwapId : currentSwapId === item.id;
      var card = document.createElement('div');
      card.className = 'alt-card' + (isCurrent ? ' is-current' : '');

      var h = document.createElement('strong');
      h.textContent = item.title + (labelSuffix || '');

      var desc = document.createElement('div');
      desc.className = 'small-text';
      desc.textContent = item.details;

      var foot = document.createElement('div');
      foot.className = 'meal-foot';
      var macro = document.createElement('span');
      macro.className = 'meal-macros';
      macro.innerHTML =
        '<strong>' + Math.round(item.kcal * scale) + ' ккал</strong> · Б ' + Math.round(item.protein * scale) + ' г';

      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = isCurrent ? 'btn btn-outline btn-sm' : 'btn btn-primary btn-sm';
      btn.textContent = isCurrent ? 'Выбрано' : 'Выбрать';
      btn.disabled = isCurrent;
      btn.setAttribute('data-pick-swap', isBase ? '__base__' : item.id);

      foot.appendChild(macro);
      foot.appendChild(btn);
      card.appendChild(h);
      card.appendChild(desc);
      card.appendChild(foot);
      return card;
    }

    list.appendChild(makeAltCard(baseMeal, true, ' (по плану)'));
    for (var c = 0; c < customAlts.length; c++) {
      list.appendChild(makeAltCard(customAlts[c], false, ' (моё блюдо)'));
    }
    for (var j = 0; j < alts.length; j++) {
      list.appendChild(makeAltCard(alts[j], false, ''));
    }

    body.appendChild(list);
    document.getElementById('swap-modal').hidden = false;
  }

  // ---- ВКЛАДКА: ПОКУПКИ ----
  function renderShoppingTab() {
    var program = getActiveProgram();
    document.getElementById('shopping-program-name').textContent = 'Для программы: ' + program.title;
    var groupsWrap = document.getElementById('shopping-groups');
    groupsWrap.innerHTML = '';

    var groups = program.shoppingCategories.slice();
    if (state.customShopping.length > 0) {
      groups.push({
        id: 'custom',
        title: 'Мои дополнительные покупки',
        isCustom: true,
        items: state.customShopping
      });
    }

    var totalCount = 0;
    var checkedCount = 0;

    for (var g = 0; g < groups.length; g++) {
      var group = groups[g];
      var card = document.createElement('div');
      card.className = 'card shop-group';

      var h = document.createElement('h2');
      h.textContent = group.title;
      card.appendChild(h);

      var ul = document.createElement('ul');
      ul.className = 'shop-list';

      for (var i = 0; i < group.items.length; i++) {
        var item = group.items[i];
        var isChecked = Boolean(state.shoppingChecked[item.id]);
        totalCount++;
        if (isChecked) checkedCount++;

        var li = document.createElement('li');
        li.className = 'shop-item' + (isChecked ? ' checked' : '');

        var label = document.createElement('label');
        label.className = 'shop-label';

        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = isChecked;
        cb.setAttribute('data-shop-id', item.id);

        var textWrap = document.createElement('div');
        textWrap.className = 'shop-text';

        var nameSpan = document.createElement('span');
        nameSpan.className = 'shop-name';
        nameSpan.textContent = item.name;
        textWrap.appendChild(nameSpan);

        if (item.amount) {
          var amtSpan = document.createElement('span');
          amtSpan.className = 'shop-amount';
          amtSpan.textContent = item.amount;
          textWrap.appendChild(amtSpan);
        }

        label.appendChild(cb);
        label.appendChild(textWrap);
        li.appendChild(label);

        if (group.isCustom) {
          var delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'btn-danger-text';
          delBtn.textContent = '✕';
          delBtn.setAttribute('aria-label', 'Удалить пункт');
          delBtn.setAttribute('data-delete-custom-shop', item.id);
          li.appendChild(delBtn);
        }

        ul.appendChild(li);
      }

      card.appendChild(ul);
      groupsWrap.appendChild(card);
    }

    document.getElementById('shopping-counter').textContent = 'Куплено ' + checkedCount + ' из ' + totalCount;
  }

  // ---- ВКЛАДКА: ВОДА ----
  function renderWaterTab() {
    var todayStr = toLocalDateStr(new Date());
    var current = Number(state.waterByDate[todayStr]) || 0;
    var goal = Number(state.profile.waterGoalMl) || 2250;

    document.getElementById('water-current').textContent = String(current);
    document.getElementById('water-goal-label').textContent = String(goal);

    var remainEl = document.getElementById('water-remain-text');
    if (current >= goal) {
      remainEl.textContent = 'Отлично! Дневная норма воды выполнена.';
      remainEl.style.color = 'var(--primary)';
    } else {
      var glassesLeft = Math.ceil((goal - current) / 250);
      remainEl.textContent = 'Осталось ' + (goal - current) + ' мл (примерно ' + glassesLeft + ' стак.)';
      remainEl.style.color = '';
    }

    var ratio = Math.min(1, current / Math.max(1, goal));
    var waterRect = document.getElementById('glass-water-rect');
    // Стакан занимает высоту по y от 18 до 144 (высота 126)
    var y = 144 - ratio * 126;
    waterRect.setAttribute('y', String(y.toFixed(1)));

    var goalChips = document.querySelectorAll('#water-goal-chips .chip');
    for (var i = 0; i < goalChips.length; i++) {
      var gVal = Number(goalChips[i].getAttribute('data-water-goal'));
      goalChips[i].classList.toggle('active', gVal === goal);
    }

    // График за последние 7 дней
    var barsWrap = document.getElementById('water-week-bars');
    barsWrap.innerHTML = '';
    var shortNames = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
    for (var offset = 6; offset >= 0; offset--) {
      var d = new Date();
      d.setDate(d.getDate() - offset);
      var key = toLocalDateStr(d);
      var ml = Number(state.waterByDate[key]) || 0;
      var pct = Math.min(100, Math.round((ml / Math.max(1, goal)) * 100));

      var col = document.createElement('div');
      col.className = 'water-bar-col';

      var track = document.createElement('div');
      track.className = 'water-bar-track';
      track.title = formatShortDate(key) + ': ' + ml + ' мл';

      var fill = document.createElement('div');
      fill.className = 'water-bar-fill' + (ml >= goal ? ' goal-met' : '');
      fill.style.height = pct + '%';

      var lbl = document.createElement('span');
      lbl.className = 'water-bar-day';
      lbl.textContent = offset === 0 ? 'Сег' : shortNames[d.getDay()];

      track.appendChild(fill);
      col.appendChild(track);
      col.appendChild(lbl);
      barsWrap.appendChild(col);
    }
  }

  // ---- ВКЛАДКА: ВЕС ----
  function getSortedWeights() {
    return state.weights.slice().sort(function (a, b) {
      return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
    });
  }

  function renderWeightChart(sorted) {
    var wrap = document.getElementById('weight-chart-wrap');
    var points = [];
    for (var i = 0; i < sorted.length; i++) {
      var val = chartMode === 'weight' ? Number(sorted[i].weight) : Number(sorted[i].waist);
      if (val && !isNaN(val)) {
        points.push({ date: sorted[i].date, val: val });
      }
    }

    if (points.length === 0) {
      wrap.innerHTML = '<p class="muted small-text">Пока нет замеров для этого графика. Добавьте первый замер ниже.</p>';
      return;
    }

    var w = 360;
    var h = 180;
    var padL = 38;
    var padR = 16;
    var padT = 18;
    var padB = 28;
    var plotW = w - padL - padR;
    var plotH = h - padT - padB;

    var vals = points.map(function (p) { return p.val; });
    var targetLineVal = chartMode === 'weight' ? Number(state.profile.targetWeight) : null;
    var minV = Math.min.apply(null, vals);
    var maxV = Math.max.apply(null, vals);
    if (targetLineVal && targetLineVal < minV) minV = targetLineVal;
    if (targetLineVal && targetLineVal > maxV) maxV = targetLineVal;
    if (maxV - minV < 2) {
      minV -= 1;
      maxV += 1;
    } else {
      var margin = (maxV - minV) * 0.12;
      minV -= margin;
      maxV += margin;
    }

    function getX(idx) {
      if (points.length === 1) return padL + plotW / 2;
      return padL + (idx / (points.length - 1)) * plotW;
    }

    function getY(v) {
      return padT + ((maxV - v) / (maxV - minV)) * plotH;
    }

    var svgParts = [
      '<svg class="chart-svg" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="График изменений">'
    ];

    // Горизонтальные направляющие
    var midV = (minV + maxV) / 2;
    [maxV, midV, minV].forEach(function (tick) {
      var ty = getY(tick).toFixed(1);
      svgParts.push('<line x1="' + padL + '" y1="' + ty + '" x2="' + (w - padR) + '" y2="' + ty + '" stroke="var(--border)" stroke-width="1"/>');
      svgParts.push('<text x="' + (padL - 6) + '" y="' + (Number(ty) + 4) + '" text-anchor="end" font-size="10" fill="var(--muted)">' + tick.toFixed(0) + '</text>');
    });

    // Линия цели
    if (targetLineVal) {
      var goalY = getY(targetLineVal).toFixed(1);
      svgParts.push('<line x1="' + padL + '" y1="' + goalY + '" x2="' + (w - padR) + '" y2="' + goalY + '" stroke="var(--primary)" stroke-dasharray="4 4" stroke-width="1.5"/>');
      svgParts.push('<text x="' + (w - padR) + '" y="' + (Number(goalY) - 4) + '" text-anchor="end" font-size="10" fill="var(--primary)">Цель ' + targetLineVal + '</text>');
    }

    // Линия и точки
    if (points.length > 1) {
      var pathD = points
        .map(function (p, idx) {
          return (idx === 0 ? 'M' : 'L') + getX(idx).toFixed(1) + ' ' + getY(p.val).toFixed(1);
        })
        .join(' ');
      svgParts.push('<path d="' + pathD + '" fill="none" stroke="var(--primary)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>');
    }

    for (var j = 0; j < points.length; j++) {
      var px = getX(j).toFixed(1);
      var py = getY(points[j].val).toFixed(1);
      svgParts.push('<circle cx="' + px + '" cy="' + py + '" r="4.5" fill="var(--surface)" stroke="var(--primary)" stroke-width="2.5"/>');
      if (points.length <= 7 || j === 0 || j === points.length - 1) {
        svgParts.push('<text x="' + px + '" y="' + (Number(py) - 8) + '" text-anchor="middle" font-size="10" font-weight="700" fill="var(--text)">' + points[j].val + '</text>');
        svgParts.push('<text x="' + px + '" y="' + (h - 8) + '" text-anchor="middle" font-size="10" fill="var(--muted)">' + formatShortDate(points[j].date) + '</text>');
      }
    }

    svgParts.push('</svg>');
    wrap.innerHTML = svgParts.join('');
  }

  function renderWeightTab() {
    var sorted = getSortedWeights();
    var firstWeight = sorted.length > 0 ? Number(sorted[0].weight) : Number(state.profile.weight);
    var latest = sorted.length > 0 ? sorted[sorted.length - 1] : { weight: state.profile.weight, waist: null };
    var currentWeight = Number(latest.weight);
    var diff = currentWeight - firstWeight;
    var toGoal = Math.max(0, currentWeight - Number(state.profile.targetWeight));

    var latestWaist = null;
    for (var i = sorted.length - 1; i >= 0; i--) {
      if (sorted[i].waist) {
        latestWaist = Number(sorted[i].waist);
        break;
      }
    }

    document.getElementById('stat-current-weight').textContent = currentWeight.toFixed(1).replace('.0', '') + ' кг';
    var diffEl = document.getElementById('stat-diff-weight');
    if (Math.abs(diff) < 0.05) {
      diffEl.textContent = '0 кг';
      diffEl.style.color = '';
    } else if (diff < 0) {
      diffEl.textContent = diff.toFixed(1).replace('.0', '') + ' кг';
      diffEl.style.color = 'var(--primary)';
    } else {
      diffEl.textContent = '+' + diff.toFixed(1).replace('.0', '') + ' кг';
      diffEl.style.color = 'var(--warn)';
    }
    document.getElementById('stat-to-goal').textContent = toGoal.toFixed(1).replace('.0', '') + ' кг';
    document.getElementById('stat-waist').textContent = latestWaist ? latestWaist + ' см' : '—';

    var dateInput = document.getElementById('weight-date-input');
    if (!dateInput.value) dateInput.value = toLocalDateStr(new Date());

    var segBtns = document.querySelectorAll('#chart-mode-toggle .seg-btn');
    for (var b = 0; b < segBtns.length; b++) {
      segBtns[b].classList.toggle('active', segBtns[b].getAttribute('data-chart-mode') === chartMode);
    }

    renderWeightChart(sorted);
    renderGoalForecast(sorted, calcNorms(state.profile));
    renderMonthReport(calcNorms(state.profile));

    // История от новых к старым
    var histEl = document.getElementById('weight-history-list');
    histEl.innerHTML = '';
    for (var k = sorted.length - 1; k >= 0; k--) {
      var row = sorted[k];
      var li = document.createElement('li');
      li.className = 'history-item';

      var info = document.createElement('div');
      var strong = document.createElement('strong');
      var extraParts = [];
      if (row.waist) extraParts.push('талия ' + row.waist + ' см');
      if (row.chest) extraParts.push('грудь ' + row.chest + ' см');
      if (row.hips) extraParts.push('бёдра ' + row.hips + ' см');
      strong.textContent =
        Number(row.weight).toFixed(1).replace('.0', '') + ' кг' +
        (extraParts.length ? ' · ' + extraParts.join(' · ') : '');
      var sub = document.createElement('div');
      sub.className = 'muted small-text';
      sub.textContent = formatShortDate(row.date) + ' (' + row.date.slice(0, 4) + ')';
      info.appendChild(strong);
      info.appendChild(sub);

      li.appendChild(info);
      if (sorted.length > 1) {
        var del = document.createElement('button');
        del.type = 'button';
        del.className = 'btn-danger-text';
        del.textContent = 'Удалить';
        del.setAttribute('data-delete-weight', row.id);
        li.appendChild(del);
      }
      histEl.appendChild(li);
    }
  }

  function renderGoalForecast(sorted, norms) {
    var el = document.getElementById('goal-forecast-text');
    var latest = sorted.length > 0 ? Number(sorted[sorted.length - 1].weight) : Number(state.profile.weight);
    var target = Number(state.profile.targetWeight);
    var leftKg = latest - target;

    if (leftKg <= 0) {
      el.textContent = 'Поздравляем! Вы уже достигли желаемого веса ' + target + ' кг.';
      return;
    }

    var weeklyRate = Number(norms.weeklyLoss) || 0.5;
    var rateSource = 'по выбранному темпу (~' + weeklyRate + ' кг в неделю)';

    if (sorted.length >= 2) {
      var first = sorted[0];
      var last = sorted[sorted.length - 1];
      var d1 = new Date(first.date + 'T00:00:00');
      var d2 = new Date(last.date + 'T00:00:00');
      var diffDays = Math.round((d2 - d1) / 86400000);
      var lost = Number(first.weight) - Number(last.weight);
      if (diffDays >= 3 && lost > 0.1) {
        var realWeekly = (lost / diffDays) * 7;
        weeklyRate = Math.max(0.2, Math.min(1.5, realWeekly));
        rateSource = 'по вашим реальным замерам (~' + weeklyRate.toFixed(1) + ' кг в неделю)';
      }
    }

    var weeksLeft = Math.ceil(leftKg / Math.max(0.15, weeklyRate));
    var etaDate = new Date();
    etaDate.setDate(etaDate.getDate() + weeksLeft * 7);
    var months = [
      'январе', 'феврале', 'марте', 'апреле', 'мае', 'июне',
      'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'
    ];
    el.textContent =
      'До цели осталось ' + leftKg.toFixed(1).replace('.0', '') + ' кг. Ориентир ' + rateSource +
      ': около ' + weeksLeft + ' нед., примерно в ' + months[etaDate.getMonth()] + ' ' + etaDate.getFullYear() + ' года.';
  }

  function calcDayEatenKcal(dateStr, scale) {
    var eatenMap = state.eatenByDate[dateStr];
    var extras = state.extrasByDate[dateStr] || [];
    var hasAny = false;
    var total = 0;
    var protein = 0;
    var fat = 0;
    var carbs = 0;

    if (eatenMap) {
      var parts = dateStr.split('-');
      var dObj = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
      var jsDay = dObj.getDay();
      var idx = jsDay === 0 ? 6 : jsDay - 1;
      var dayMeals = getActiveProgram().days[idx].meals;
      for (var i = 0; i < dayMeals.length; i++) {
        if (eatenMap[dayMeals[i].slot]) {
          hasAny = true;
          var meal = getMealForDay(idx, dayMeals[i], scale);
          total += Number(meal.kcal) || 0;
          protein += Number(meal.protein) || 0;
          fat += Number(meal.fat) || 0;
          carbs += Number(meal.carbs) || 0;
        }
      }
    }
    for (var e = 0; e < extras.length; e++) {
      hasAny = true;
      total += Number(extras[e].kcal) || 0;
      protein += Number(extras[e].protein) || 0;
      fat += Number(extras[e].fat) || 0;
      carbs += Number(extras[e].carbs) || 0;
    }
    return {
      hasAny: hasAny,
      kcal: total,
      protein: protein,
      fat: fat,
      carbs: carbs
    };
  }

  function renderMonthReport(norms) {
    var scale = getPortionScale(norms);
    var waterGoal = Number(state.profile.waterGoalMl) || 2250;
    var foodDays = 0;
    var waterDays = 0;
    var waterGoalDays = 0;
    var sumKcal = 0;
    var sumP = 0;
    var sumF = 0;
    var sumC = 0;
    var sumWater = 0;
    var last14 = [];

    var loopStart = Math.max(reportDays - 1, 13);
    var todayStr = toLocalDateStr(new Date());
    var fromDate = new Date();
    fromDate.setDate(fromDate.getDate() - (reportDays - 1));
    var fromStr = toLocalDateStr(fromDate);

    for (var offset = loopStart; offset >= 0; offset--) {
      var d = new Date();
      d.setDate(d.getDate() - offset);
      var key = toLocalDateStr(d);
      var dayInfo = calcDayEatenKcal(key, scale);
      var dayWater = Number(state.waterByDate[key]) || 0;

      if (offset < reportDays) {
        if (dayInfo.hasAny) {
          foodDays++;
          sumKcal += dayInfo.kcal;
          sumP += dayInfo.protein;
          sumF += dayInfo.fat;
          sumC += dayInfo.carbs;
        }
        if (dayWater > 0) {
          waterDays++;
          sumWater += dayWater;
        }
        if (dayWater >= waterGoal) {
          waterGoalDays++;
        }
      }

      if (offset < 14) {
        last14.push({
          dayNum: d.getDate(),
          hasAny: dayInfo.hasAny,
          over: dayInfo.kcal > norms.targetKcal + 100
        });
      }
    }

    var sortedWeights = getSortedWeights();
    var periodWeights = sortedWeights.filter(function (w) {
      return w.date >= fromStr && w.date <= todayStr;
    });
    var weightDeltaText = '—';
    if (periodWeights.length >= 2) {
      var wDiff = Number(periodWeights[periodWeights.length - 1].weight) - Number(periodWeights[0].weight);
      weightDeltaText = (wDiff > 0 ? '+' : '') + wDiff.toFixed(1).replace('.0', '') + ' кг';
    } else if (periodWeights.length === 1) {
      weightDeltaText = Number(periodWeights[0].weight).toFixed(1).replace('.0', '') + ' кг';
    }

    var avgKcal = foodDays > 0 ? Math.round(sumKcal / foodDays) : 0;
    var avgP = foodDays > 0 ? Math.round(sumP / foodDays) : 0;
    var avgF = foodDays > 0 ? Math.round(sumF / foodDays) : 0;
    var avgC = foodDays > 0 ? Math.round(sumC / foodDays) : 0;
    var avgWater = waterDays > 0 ? Math.round(sumWater / waterDays) : 0;

    document.getElementById('report-card-title').textContent = 'Отчёт прогресса за ' + reportDays + ' дней';
    document.getElementById('report-print-header').innerHTML =
      '<h1>План питания Плюс — отчёт прогресса</h1>' +
      '<div>Период: ' + formatShortDate(fromStr) + '.' + fromStr.slice(0, 4) +
      ' — ' + formatShortDate(todayStr) + '.' + todayStr.slice(0, 4) +
      ' (' + reportDays + ' дн.) · Программа: ' + getActiveProgram().title +
      ' · Цель: ' + norms.targetKcal + ' ккал</div>';

    document.getElementById('month-report-stats').innerHTML =
      '<div class="report-stat-box"><strong>' + weightDeltaText + '</strong><span>вес за период</span></div>' +
      '<div class="report-stat-box"><strong>' + (avgKcal ? avgKcal + ' ккал' : '—') + '</strong><span>среднее в день</span></div>' +
      '<div class="report-stat-box"><strong>' + foodDays + '</strong><span>дней с питанием</span></div>' +
      '<div class="report-stat-box"><strong>' + (foodDays ? avgP + '/' + avgF + '/' + avgC : '—') + '</strong><span>Б / Ж / У (г)</span></div>' +
      '<div class="report-stat-box"><strong>' + (avgWater ? avgWater + ' мл' : '—') + '</strong><span>вода в среднем</span></div>' +
      '<div class="report-stat-box"><strong>' + waterGoalDays + '</strong><span>дней норма воды</span></div>';

    var grid = document.getElementById('streak-grid');
    grid.innerHTML = '';
    for (var g = 0; g < last14.length; g++) {
      var cell = document.createElement('div');
      var cls = 'streak-cell';
      if (last14[g].hasAny) cls += last14[g].over ? ' over' : ' ok';
      cell.className = cls;
      cell.textContent = String(last14[g].dayNum);
      grid.appendChild(cell);
    }

    var tbody = document.getElementById('report-weights-body');
    var tableWrap = document.getElementById('report-weights-wrap');
    tbody.innerHTML = '';
    var showWeights = periodWeights.length > 0 ? periodWeights.slice().reverse() : sortedWeights.slice(-5).reverse();
    if (showWeights.length === 0) {
      tableWrap.hidden = true;
    } else {
      tableWrap.hidden = false;
      for (var wIdx = 0; wIdx < showWeights.length; wIdx++) {
        var row = showWeights[wIdx];
        var tr = document.createElement('tr');
        var tdDate = document.createElement('td');
        tdDate.textContent = formatShortDate(row.date) + '.' + row.date.slice(0, 4);
        var tdWeight = document.createElement('td');
        tdWeight.textContent = Number(row.weight).toFixed(1).replace('.0', '') + ' кг';
        var tdWaist = document.createElement('td');
        tdWaist.textContent = row.waist ? row.waist + ' см' : '—';
        var tdExtra = document.createElement('td');
        var extrasTxt = [];
        if (row.chest) extrasTxt.push('грудь ' + row.chest);
        if (row.hips) extrasTxt.push('бёдра ' + row.hips);
        tdExtra.textContent = extrasTxt.length ? extrasTxt.join(', ') + ' см' : '—';
        tr.appendChild(tdDate);
        tr.appendChild(tdWeight);
        tr.appendChild(tdWaist);
        tr.appendChild(tdExtra);
        tbody.appendChild(tr);
      }
    }
  }

  // ---- ВКЛАДКА: НАСТРОЙКИ ----
  function updateCalcPreview() {
    var previewProfile = {
      gender: document.getElementById('set-gender').value,
      age: Number(document.getElementById('set-age').value),
      height: Number(document.getElementById('set-height').value),
      weight: Number(document.getElementById('set-weight').value),
      activity: Number(document.getElementById('set-activity').value),
      deficit: Number(document.getElementById('set-deficit').value)
    };
    var norms = calcNorms(previewProfile);
    document.getElementById('calc-preview').innerHTML =
      '<div><strong>Поддержание веса:</strong> ' + norms.maintenance + ' ккал в день</div>' +
      '<div><strong>Ваша цель для похудения:</strong> ' + norms.targetKcal + ' ккал (минус ~' + norms.weeklyLoss + ' кг/нед)</div>' +
      '<div class="small-text muted">Белки ' + norms.protein + ' г · Жиры ' + norms.fat + ' г · Углеводы ' + norms.carbs + ' г</div>';
  }

  function renderSettingsTab() {
    var p = state.profile;
    document.getElementById('set-gender').value = p.gender;
    document.getElementById('set-age').value = p.age;
    document.getElementById('set-height').value = p.height;
    document.getElementById('set-weight').value = p.weight;
    document.getElementById('set-target-weight').value = p.targetWeight;
    document.getElementById('set-activity').value = String(p.activity);
    document.getElementById('set-deficit').value = String(p.deficit);
    document.getElementById('set-scale-portions').checked = Boolean(p.scalePortions);
    updateCalcPreview();
  }

  // ---- ЗНАКОМСТВО И ПОДЕЛИТЬСЯ ----
  function pickWaterGoalForWeight(weight) {
    var desired = Number(weight) * 25;
    var options = [2000, 2250, 2500, 3000];
    var best = options[0];
    var bestDiff = Math.abs(desired - best);
    for (var i = 1; i < options.length; i++) {
      var d = Math.abs(desired - options[i]);
      if (d < bestDiff) {
        bestDiff = d;
        best = options[i];
      }
    }
    return best;
  }

  function updateOnboardingPreview() {
    var previewEl = document.getElementById('ob-preview');
    var age = Number(document.getElementById('ob-age').value);
    var height = Number(document.getElementById('ob-height').value);
    var weight = Number(document.getElementById('ob-weight').value);
    if (!age || !height || !weight || age < 18 || height < 130 || weight < 40) {
      previewEl.textContent = 'Заполните поля выше, чтобы увидеть расчёт дневной нормы.';
      return;
    }
    var norms = calcNorms({
      gender: document.getElementById('ob-gender').value,
      age: age,
      height: height,
      weight: weight,
      activity: Number(document.getElementById('ob-activity').value) || 1.2,
      deficit: Number(document.getElementById('ob-deficit').value) || 450
    });
    previewEl.innerHTML =
      '<div><strong>Ваша цель:</strong> ' + norms.targetKcal + ' ккал в день (минус ~' + norms.weeklyLoss + ' кг/нед)</div>' +
      '<div class="small-text muted">Белки ' + norms.protein + ' г · Жиры ' + norms.fat + ' г · Углеводы ' + norms.carbs + ' г</div>';
  }

  function openOnboardingIfNeeded() {
    var overlay = document.getElementById('onboarding-overlay');
    if (!overlay) return;
    if (state.onboardingDone) {
      overlay.hidden = true;
      return;
    }
    overlay.hidden = false;
    updateOnboardingPreview();
  }

  function copyTextFallback(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (e) {
      ok = false;
    }
    document.body.removeChild(ta);
    return ok;
  }

  function shareApp() {
    if (location.protocol === 'file:') {
      showToast('Чтобы поделиться ссылкой, откройте приложение по интернет-адресу');
      return;
    }
    var shareUrl = location.origin + location.pathname;
    if (navigator.share) {
      navigator
        .share({
          title: 'План питания Плюс',
          text: 'Удобный план питания Плюс: 6 программ меню, голосовой подсчёт БЖУ, база 250+ продуктов и отчёт прогресса:',
          url: shareUrl
        })
        .catch(function (err) {
          if (err && err.name === 'AbortError') return;
          if (copyTextFallback(shareUrl)) {
            showToast('Ссылка скопирована — отправьте её другу!');
          }
        });
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(shareUrl)
        .then(function () {
          showToast('Ссылка скопирована — отправьте её другу!');
        })
        .catch(function () {
          if (copyTextFallback(shareUrl)) showToast('Ссылка скопирована — отправьте её другу!');
          else showToast('Скопируйте адрес из строки браузера');
        });
      return;
    }
    if (copyTextFallback(shareUrl)) {
      showToast('Ссылка скопирована — отправьте её другу!');
    } else {
      showToast('Скопируйте адрес из строки браузера');
    }
  }

  // ---- ОБРАБОТЧИКИ СОБЫТИЙ ----
  function bindEvents() {
    // Нижняя навигация
    var navBtns = document.querySelectorAll('.nav-btn');
    for (var i = 0; i < navBtns.length; i++) {
      navBtns[i].addEventListener('click', function () {
        switchTab(this.getAttribute('data-tab'));
      });
    }

    // Дни недели и программа
    document.getElementById('program-banner-btn').addEventListener('click', function () {
      openProgramModal();
    });

    document.getElementById('medical-diets-btn').addEventListener('click', function () {
      openProgramModal('medical');
    });

    document.getElementById('medical-change-btn').addEventListener('click', function () {
      openProgramModal('medical');
    });

    document.getElementById('medical-guide-toggle').addEventListener('click', function () {
      var bodyEl = document.getElementById('medical-guide-body');
      var willShow = bodyEl.hidden;
      bodyEl.hidden = !willShow;
      this.textContent = willShow ? 'Скрыть ▴' : 'Памятка ▾';
    });

    document.getElementById('program-modal-body').addEventListener('click', function (e) {
      var tabBtn = e.target.closest('[data-program-tab]');
      if (tabBtn) {
        renderProgramModalList(tabBtn.getAttribute('data-program-tab'));
        return;
      }

      var pick = e.target.closest('[data-pick-program]');
      if (!pick) return;
      state.activeProgram = pick.getAttribute('data-pick-program');
      saveState();
      document.getElementById('program-modal').hidden = true;
      updateHeader();
      renderMenuTab();
      showToast('Выбрана программа: ' + getActiveProgram().title);
    });

    document.getElementById('day-strip').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-day-index]');
      if (!btn) return;
      selectedDayIndex = Number(btn.getAttribute('data-day-index'));
      renderMenuTab();
    });

    document.getElementById('jump-today-btn').addEventListener('click', function () {
      selectedDayIndex = getTodayWeekdayIndex();
      renderMenuTab();
    });

    // Блюда: отметить съеденным, рецепт или заменить
    document.getElementById('meals-list').addEventListener('click', function (e) {
      var toggleBtn = e.target.closest('[data-toggle-meal]');
      if (toggleBtn) {
        var slot = toggleBtn.getAttribute('data-toggle-meal');
        var todayStr = toLocalDateStr(new Date());
        if (!state.eatenByDate[todayStr]) state.eatenByDate[todayStr] = {};
        state.eatenByDate[todayStr][slot] = !state.eatenByDate[todayStr][slot];
        saveState();
        renderMenuTab();
        return;
      }

      var recipeBtn = e.target.closest('[data-recipe-slot]');
      if (recipeBtn) {
        openRecipeModal(selectedDayIndex, recipeBtn.getAttribute('data-recipe-slot'));
        return;
      }

      var swapBtn = e.target.closest('[data-swap-slot]');
      if (swapBtn) {
        openSwapModal(selectedDayIndex, swapBtn.getAttribute('data-swap-slot'));
      }
    });

    // Выбор замены блюда и создание своего блюда
    document.getElementById('swap-modal-body').addEventListener('click', function (e) {
      var customBtn = e.target.closest('#open-custom-from-swap-btn');
      if (customBtn && swapContext) {
        openCustomMealModal(swapContext.slot, true);
        return;
      }

      var pick = e.target.closest('[data-pick-swap]');
      if (!pick || !swapContext) return;
      var val = pick.getAttribute('data-pick-swap');
      var progId = getActiveProgram().id;
      if (!state.swapsByProgram[progId]) state.swapsByProgram[progId] = {};
      if (!state.swapsByProgram[progId][swapContext.dayIndex]) state.swapsByProgram[progId][swapContext.dayIndex] = {};
      if (val === '__base__') {
        delete state.swapsByProgram[progId][swapContext.dayIndex][swapContext.slot];
      } else {
        state.swapsByProgram[progId][swapContext.dayIndex][swapContext.slot] = val;
      }
      saveState();
      document.getElementById('swap-modal').hidden = true;
      renderMenuTab();
      showToast('Блюдо заменено');
    });

    document.getElementById('open-custom-meals-btn').addEventListener('click', function () {
      openCustomMealModal('breakfast', false);
    });

    document.getElementById('cm-ing-search').addEventListener('input', function () {
      var val = this.value;
      if (cmSelectedFood && normalizeFoodSearch(val) !== normalizeFoodSearch(cmSelectedFood.name)) {
        cmSelectedFood = null;
        updateCmIngPreview();
      }
      renderFoodSuggestionsTo('cm-ing-suggestions', val, function (food) {
        cmSelectedFood = food;
        document.getElementById('cm-ing-search').value = food.name;
        document.getElementById('cm-ing-grams').value = food.portion || 100;
        document.getElementById('cm-ing-suggestions').hidden = true;
        updateCmIngPreview();
      });
    });

    document.getElementById('cm-ing-grams').addEventListener('input', updateCmIngPreview);

    document.getElementById('cm-ing-add-btn').addEventListener('click', function () {
      if (!addCurrentCmIngredient()) {
        showToast('Выберите продукт из подсказок и укажите вес');
      }
    });

    document.getElementById('cm-ing-list').addEventListener('click', function (e) {
      var rm = e.target.closest('[data-remove-cm-ing]');
      if (!rm) return;
      var idx = parseInt(rm.getAttribute('data-remove-cm-ing'), 10);
      if (isNaN(idx)) return;
      cmIngredients.splice(idx, 1);
      renderCmIngredientsAndFillForm();
    });

    document.getElementById('custom-meal-form').addEventListener('submit', function (e) {
      e.preventDefault();
      if (cmIngredients.length === 0 && cmSelectedFood) {
        addCurrentCmIngredient();
      }
      var title = document.getElementById('cm-title').value.trim();
      var details = document.getElementById('cm-details').value.trim();
      var kcal = Number(document.getElementById('cm-kcal').value);
      if (!title || !details || !kcal) return;

      var slot = document.getElementById('cm-slot').value;
      var rawSteps = document.getElementById('cm-steps').value.trim();
      var steps = rawSteps
        ? rawSteps.split(/\r?\n/).map(function (s) { return s.replace(/^\d+[.)]\s*/, '').trim(); }).filter(Boolean)
        : ['Подготовьте указанные продукты и подайте блюдо к столу.'];

      var newMeal = {
        id: 'cm-' + Date.now(),
        slot: slot,
        title: title,
        details: details,
        kcal: Math.round(kcal),
        protein: Math.round(Number(document.getElementById('cm-protein').value) || 0),
        fat: Math.round(Number(document.getElementById('cm-fat').value) || 0),
        carbs: Math.round(Number(document.getElementById('cm-carbs').value) || 0),
        cookTime: 'По вашему рецепту',
        steps: steps
      };

      state.customMeals.push(newMeal);

      if (customMealApplyToSwap && swapContext && slot === swapContext.slot) {
        var progId = getActiveProgram().id;
        if (!state.swapsByProgram[progId]) state.swapsByProgram[progId] = {};
        if (!state.swapsByProgram[progId][swapContext.dayIndex]) state.swapsByProgram[progId][swapContext.dayIndex] = {};
        state.swapsByProgram[progId][swapContext.dayIndex][swapContext.slot] = newMeal.id;
        saveState();
        document.getElementById('custom-meal-modal').hidden = true;
        document.getElementById('swap-modal').hidden = true;
        renderMenuTab();
        showToast('Своё блюдо создано и поставлено в меню');
        return;
      }

      saveState();
      document.getElementById('custom-meal-form').reset();
      resetCustomMealBuilder();
      document.getElementById('cm-slot').value = slot;
      renderCustomMealsList();
      showToast('Блюдо сохранено');
    });

    document.getElementById('custom-meals-list').addEventListener('click', function (e) {
      var del = e.target.closest('[data-delete-custom-meal]');
      if (!del) return;
      var id = del.getAttribute('data-delete-custom-meal');
      state.customMeals = state.customMeals.filter(function (item) {
        return item.id !== id;
      });
      Object.keys(state.swapsByProgram).forEach(function (pid) {
        var daysObj = state.swapsByProgram[pid] || {};
        Object.keys(daysObj).forEach(function (dKey) {
          var slotsObj = daysObj[dKey] || {};
          Object.keys(slotsObj).forEach(function (sKey) {
            if (slotsObj[sKey] === id) delete slotsObj[sKey];
          });
        });
      });
      saveState();
      renderCustomMealsList();
      if (activeTab === 'menu') renderMenuTab();
      showToast('Блюдо удалено');
    });

    // Дополнительная еда с поиском по базе продуктов и мгновенным расчётом калорий
    function updateExtraCalcBanner() {
      var banner = document.getElementById('extra-calc-banner');
      var kcal = Math.round(Number(document.getElementById('extra-kcal-input').value) || 0);
      var p = Math.round((Number(document.getElementById('extra-protein-input').value) || 0) * 10) / 10;
      var f = Math.round((Number(document.getElementById('extra-fat-input').value) || 0) * 10) / 10;
      var c = Math.round((Number(document.getElementById('extra-carbs-input').value) || 0) * 10) / 10;
      var grams = Math.round(Number(document.getElementById('extra-grams-input').value) || 0);

      banner.innerHTML = '';
      if (kcal > 0) {
        var line1 = document.createElement('div');
        line1.appendChild(document.createTextNode('Итого: '));
        var strong = document.createElement('strong');
        strong.textContent = kcal + ' ккал';
        line1.appendChild(strong);
        if (grams > 0) {
          line1.appendChild(document.createTextNode(' (за ' + grams + ' г)'));
        }
        var line2 = document.createElement('div');
        line2.className = 'muted small-text';
        line2.textContent = 'Белки: ' + p + ' г · Жиры: ' + f + ' г · Углеводы: ' + c + ' г';
        banner.appendChild(line1);
        banner.appendChild(line2);
      } else {
        banner.textContent = 'Выберите продукт из подсказок или введите калории вручную — итог покажем сразу.';
      }
    }

    function renderGramChips(food) {
      var wrap = document.getElementById('extra-gram-chips');
      wrap.innerHTML = '';
      var currentGrams = Number(document.getElementById('extra-grams-input').value) || 0;
      var presets = [];
      var used = {};

      if (food && food.portion) {
        var pGrams = Number(food.portion);
        presets.push({
          grams: pGrams,
          label: (food.unit ? food.unit + ' (' + pGrams + ' г)' : pGrams + ' г')
        });
        used[pGrams] = true;
      }
      [50, 100, 150, 200, 300].forEach(function (g) {
        if (!used[g]) {
          presets.push({ grams: g, label: g + ' г' });
          used[g] = true;
        }
      });

      presets.forEach(function (item) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chip' + (currentGrams === item.grams ? ' active' : '');
        btn.setAttribute('data-gram-preset', String(item.grams));
        btn.textContent = item.label;
        wrap.appendChild(btn);
      });
    }

    function applyFoodCalculation() {
      var grams = Number(document.getElementById('extra-grams-input').value) || 0;
      if (selectedExtraFood && grams > 0) {
        document.getElementById('extra-kcal-input').value = Math.round((selectedExtraFood.k * grams) / 100);
        document.getElementById('extra-protein-input').value = Math.round((selectedExtraFood.p * grams) / 10) / 10;
        document.getElementById('extra-fat-input').value = Math.round((selectedExtraFood.f * grams) / 10) / 10;
        document.getElementById('extra-carbs-input').value = Math.round((selectedExtraFood.c * grams) / 10) / 10;
      }
      renderGramChips(selectedExtraFood);
      updateExtraCalcBanner();
    }

    function renderFoodSuggestions(query) {
      renderFoodSuggestionsTo('food-suggestions', query, function (food) {
        selectFoodItem(food, food.portion || 100);
      });
    }

    function selectFoodItem(food, overrideGrams) {
      selectedExtraFood = food;
      document.getElementById('extra-name-input').value = food.name;
      document.getElementById('extra-grams-input').value = overrideGrams || food.portion || 100;
      document.getElementById('food-suggestions').hidden = true;
      applyFoodCalculation();
    }

    function openExtraFoodModal() {
      selectedExtraFood = null;
      document.getElementById('extra-food-form').reset();
      document.getElementById('extra-grams-input').value = 100;
      document.getElementById('food-suggestions').hidden = true;
      renderGramChips(null);
      updateExtraCalcBanner();
      document.getElementById('extra-modal').hidden = false;
      document.getElementById('extra-name-input').focus();
    }

    document.getElementById('open-extra-modal-btn').addEventListener('click', openExtraFoodModal);
    document.getElementById('quick-add-food-btn').addEventListener('click', openExtraFoodModal);

    document.getElementById('extra-name-input').addEventListener('input', function () {
      var val = this.value;
      if (selectedExtraFood && normalizeFoodSearch(val) !== normalizeFoodSearch(selectedExtraFood.name)) {
        selectedExtraFood = null;
      }
      renderFoodSuggestions(val);
    });

    document.getElementById('extra-grams-input').addEventListener('input', function () {
      applyFoodCalculation();
    });

    document.getElementById('extra-gram-chips').addEventListener('click', function (e) {
      var chip = e.target.closest('[data-gram-preset]');
      if (!chip) return;
      document.getElementById('extra-grams-input').value = chip.getAttribute('data-gram-preset');
      applyFoodCalculation();
    });

    ['extra-kcal-input', 'extra-protein-input', 'extra-fat-input', 'extra-carbs-input'].forEach(function (id) {
      document.getElementById(id).addEventListener('input', function () {
        updateExtraCalcBanner();
      });
    });

    document.getElementById('quick-extras').addEventListener('click', function (e) {
      var chip = e.target.closest('[data-extra-name]');
      if (!chip) return;
      var name = chip.getAttribute('data-extra-name');
      var grams = Number(chip.getAttribute('data-extra-grams')) || 100;
      var found = findExactFoodByName(name);
      if (found) {
        selectFoodItem(found, grams);
      }
    });

    document.getElementById('extra-food-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var rawName = document.getElementById('extra-name-input').value.trim();
      var grams = Math.round(Number(document.getElementById('extra-grams-input').value) || 0);
      var kcal = Number(document.getElementById('extra-kcal-input').value);
      if (!rawName || !kcal || kcal <= 0) return;

      var protein = Math.round(Number(document.getElementById('extra-protein-input').value) || 0);
      var fat = Math.round(Number(document.getElementById('extra-fat-input').value) || 0);
      var carbs = Math.round(Number(document.getElementById('extra-carbs-input').value) || 0);

      // Если пользователь ввёл свой новый продукт — сохраним его в личный справочник на 100 г
      if (!selectedExtraFood && !findExactFoodByName(rawName)) {
        var baseGrams = grams > 0 ? grams : 100;
        var factor = 100 / baseGrams;
        state.customFoods.unshift({
          name: rawName,
          k: Math.round(kcal * factor),
          p: Math.round(protein * factor * 10) / 10,
          f: Math.round(fat * factor * 10) / 10,
          c: Math.round(carbs * factor * 10) / 10,
          portion: baseGrams,
          unit: 'порция'
        });
        if (state.customFoods.length > 100) {
          state.customFoods = state.customFoods.slice(0, 100);
        }
      }

      var displayName = grams > 0 && !/\d+\s*г\b/i.test(rawName)
        ? rawName + ' (' + grams + ' г)'
        : rawName;

      var todayStr = toLocalDateStr(new Date());
      if (!state.extrasByDate[todayStr]) state.extrasByDate[todayStr] = [];
      state.extrasByDate[todayStr].push({
        id: 'ex-' + Date.now(),
        name: displayName,
        kcal: Math.round(kcal),
        protein: protein,
        fat: fat,
        carbs: carbs
      });
      saveState();
      document.getElementById('extra-modal').hidden = true;
      renderMenuTab();
      showToast('Добавлено: ' + displayName + ' — ' + Math.round(kcal) + ' ккал');
    });

    document.getElementById('extra-list').addEventListener('click', function (e) {
      var del = e.target.closest('[data-remove-extra]');
      if (!del) return;
      var id = del.getAttribute('data-remove-extra');
      var todayStr = toLocalDateStr(new Date());
      var arr = state.extrasByDate[todayStr] || [];
      state.extrasByDate[todayStr] = arr.filter(function (item) {
        return item.id !== id;
      });
      saveState();
      renderMenuTab();
    });

    // Голосовой ввод еды и расчёт КБЖУ
    function setVoiceUiRecording(recording) {
      isVoiceRecording = recording;
      var micBtn = document.getElementById('voice-mic-btn');
      micBtn.classList.toggle('recording', recording);
      micBtn.textContent = recording
        ? '⏹ Нажмите, чтобы остановить запись'
        : '🎤 Нажмите и скажите, что съели';
    }

    function stopVoiceRecording() {
      if (voiceRecognition && isVoiceRecording) {
        try {
          voiceRecognition.stop();
        } catch (e) {}
      }
      setVoiceUiRecording(false);
    }

    function updateVoiceTotalBanner() {
      var banner = document.getElementById('voice-total-banner');
      var addBtn = document.getElementById('voice-add-all-btn');
      var totalK = 0;
      var totalP = 0;
      var totalF = 0;
      var totalC = 0;

      for (var i = 0; i < voiceParsedItems.length; i++) {
        totalK += voiceParsedItems[i].kcal;
        totalP += voiceParsedItems[i].protein;
        totalF += voiceParsedItems[i].fat;
        totalC += voiceParsedItems[i].carbs;
      }

      totalP = Math.round(totalP * 10) / 10;
      totalF = Math.round(totalF * 10) / 10;
      totalC = Math.round(totalC * 10) / 10;

      banner.innerHTML = '';
      if (voiceParsedItems.length > 0) {
        var line1 = document.createElement('div');
        line1.appendChild(document.createTextNode('Итого: '));
        var strong = document.createElement('strong');
        strong.textContent = Math.round(totalK) + ' ккал';
        line1.appendChild(strong);
        var line2 = document.createElement('div');
        line2.className = 'muted small-text';
        line2.textContent = 'Белки: ' + totalP + ' г · Жиры: ' + totalF + ' г · Углеводы: ' + totalC + ' г';
        banner.appendChild(line1);
        banner.appendChild(line2);
        addBtn.hidden = false;
      } else {
        banner.textContent = 'Продукты не распознаны. Попробуйте назвать проще, например: «яблоко 150 г» или «борщ 300 г».';
        addBtn.hidden = true;
      }
    }

    function formatVoiceItemMacros(item) {
      return Math.round(item.kcal) + ' ккал · Б ' + item.protein + ' · Ж ' + item.fat + ' · У ' + item.carbs;
    }

    function renderVoiceResults(unmatchedList) {
      voiceLastUnmatched = Array.isArray(unmatchedList) ? unmatchedList : [];
      var box = document.getElementById('voice-result-box');
      var listEl = document.getElementById('voice-items-list');
      var unmEl = document.getElementById('voice-unmatched');

      if (voiceParsedItems.length === 0 && voiceLastUnmatched.length === 0) {
        box.hidden = true;
        return;
      }

      box.hidden = false;
      listEl.innerHTML = '';

      for (var i = 0; i < voiceParsedItems.length; i++) {
        var item = voiceParsedItems[i];
        var li = document.createElement('li');
        li.className = 'voice-item-row';

        var info = document.createElement('div');
        info.className = 'voice-item-info';

        var title = document.createElement('div');
        title.className = 'voice-item-title';
        title.textContent = item.food.name;

        var macros = document.createElement('div');
        macros.className = 'voice-item-macros';
        macros.setAttribute('data-voice-macros-idx', String(i));
        macros.textContent = formatVoiceItemMacros(item);

        info.appendChild(title);
        info.appendChild(macros);

        var controls = document.createElement('div');
        controls.className = 'voice-item-controls';

        var gramInput = document.createElement('input');
        gramInput.type = 'number';
        gramInput.min = '1';
        gramInput.max = '3000';
        gramInput.className = 'input voice-gram-input';
        gramInput.value = String(item.grams);
        gramInput.setAttribute('data-voice-grams-idx', String(i));
        gramInput.setAttribute('aria-label', 'Вес в граммах для ' + item.food.name);

        var unitLbl = document.createElement('span');
        unitLbl.className = 'muted small-text';
        unitLbl.textContent = 'г';

        var rmBtn = document.createElement('button');
        rmBtn.type = 'button';
        rmBtn.className = 'cm-ing-remove';
        rmBtn.setAttribute('data-voice-remove-idx', String(i));
        rmBtn.setAttribute('aria-label', 'Убрать продукт');
        rmBtn.textContent = '✕';

        controls.appendChild(gramInput);
        controls.appendChild(unitLbl);
        controls.appendChild(rmBtn);

        li.appendChild(info);
        li.appendChild(controls);
        listEl.appendChild(li);
      }

      if (voiceLastUnmatched.length > 0) {
        unmEl.textContent =
          'Не нашлось в базе: «' + voiceLastUnmatched.join('», «') +
          '» — при желании добавьте вручную через «+ Добавить продукт».';
        unmEl.hidden = false;
      } else {
        unmEl.hidden = true;
      }

      updateVoiceTotalBanner();
    }

    function runVoiceParse() {
      var text = document.getElementById('voice-text-input').value.trim();
      if (!text) {
        showToast('Сначала скажите или напишите, что съели');
        return;
      }
      var allFoods = state.customFoods.concat(FOODS);
      var parsed = VOICE.parsePhrase(text, allFoods);
      voiceParsedItems = parsed.items;
      renderVoiceResults(parsed.unmatched);
    }

    document.getElementById('quick-voice-food-btn').addEventListener('click', function () {
      stopVoiceRecording();
      voiceParsedItems = [];
      voiceLastUnmatched = [];
      document.getElementById('voice-text-input').value = '';
      document.getElementById('voice-result-box').hidden = true;
      document.getElementById('voice-status').textContent =
        'Например: «Гречка 150 грамм, куриная грудка 120 грамм и огурец»';
      document.getElementById('voice-modal').hidden = false;
    });

    document.getElementById('voice-examples').addEventListener('click', function (e) {
      var chip = e.target.closest('[data-voice-sample]');
      if (!chip) return;
      document.getElementById('voice-text-input').value = chip.getAttribute('data-voice-sample');
      runVoiceParse();
    });

    document.getElementById('voice-parse-btn').addEventListener('click', runVoiceParse);

    document.getElementById('voice-items-list').addEventListener('input', function (e) {
      var inp = e.target.closest('[data-voice-grams-idx]');
      if (!inp) return;
      var idx = parseInt(inp.getAttribute('data-voice-grams-idx'), 10);
      var grams = Math.round(Number(inp.value) || 0);
      if (isNaN(idx) || !voiceParsedItems[idx] || grams <= 0) return;

      var updated = VOICE.calcItemNutrients(voiceParsedItems[idx].food, grams);
      voiceParsedItems[idx] = updated;
      var macrosEl = document.querySelector('[data-voice-macros-idx="' + idx + '"]');
      if (macrosEl) macrosEl.textContent = formatVoiceItemMacros(updated);
      updateVoiceTotalBanner();
    });

    document.getElementById('voice-items-list').addEventListener('click', function (e) {
      var rm = e.target.closest('[data-voice-remove-idx]');
      if (!rm) return;
      var idx = parseInt(rm.getAttribute('data-voice-remove-idx'), 10);
      if (isNaN(idx)) return;
      voiceParsedItems.splice(idx, 1);
      renderVoiceResults(voiceLastUnmatched);
    });

    document.getElementById('voice-add-all-btn').addEventListener('click', function () {
      if (voiceParsedItems.length === 0) return;
      var todayStr = toLocalDateStr(new Date());
      if (!state.extrasByDate[todayStr]) state.extrasByDate[todayStr] = [];

      var addedKcal = 0;
      for (var i = 0; i < voiceParsedItems.length; i++) {
        var it = voiceParsedItems[i];
        addedKcal += it.kcal;
        state.extrasByDate[todayStr].push({
          id: 'ex-' + Date.now() + '-' + i,
          name: it.food.name + ' (' + it.grams + ' г)',
          kcal: Math.round(it.kcal),
          protein: Math.round(it.protein),
          fat: Math.round(it.fat),
          carbs: Math.round(it.carbs)
        });
      }

      saveState();
      document.getElementById('voice-modal').hidden = true;
      renderMenuTab();
      showToast('Добавлено продуктов: ' + voiceParsedItems.length + ' (' + Math.round(addedKcal) + ' ккал)');
    });

    document.getElementById('voice-mic-btn').addEventListener('click', function () {
      if (isVoiceRecording) {
        stopVoiceRecording();
        return;
      }

      var statusEl = document.getElementById('voice-status');
      var SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;

      if (!SpeechRec || location.protocol === 'file:') {
        statusEl.textContent =
          'Запись с микрофона работает на сайте (https://) и в приложении на телефоне. Сейчас можно нажать на готовый пример ниже или надиктовать текст в поле через микрофон на клавиатуре.';
        document.getElementById('voice-text-input').focus();
        return;
      }

      try {
        voiceRecognition = new SpeechRec();
        voiceRecognition.lang = 'ru-RU';
        voiceRecognition.interimResults = true;
        voiceRecognition.continuous = false;

        var finalTranscript = '';

        voiceRecognition.onstart = function () {
          setVoiceUiRecording(true);
          statusEl.textContent = 'Слушаю... Говорите чётко, например: «гречка 150 грамм и котлета»';
        };

        voiceRecognition.onresult = function (event) {
          var interim = '';
          for (var i = event.resultIndex; i < event.results.length; i++) {
            var part = event.results[i][0].transcript;
            if (event.results[i].isFinal) {
              finalTranscript += part + ' ';
            } else {
              interim += part;
            }
          }
          var combined = (finalTranscript + interim).trim();
          if (combined) {
            document.getElementById('voice-text-input').value = combined;
          }
        };

        voiceRecognition.onerror = function (event) {
          setVoiceUiRecording(false);
          if (event && (event.error === 'not-allowed' || event.error === 'service-not-allowed')) {
            statusEl.textContent = 'Нет доступа к микрофону. Разрешите микрофон в настройках браузера или надиктуйте текст через клавиатуру.';
          } else if (event && event.error === 'no-speech') {
            statusEl.textContent = 'Речь не расслышана. Попробуйте ещё раз поближе к микрофону.';
          } else {
            statusEl.textContent = 'Не удалось записать голос. Вы можете надиктовать текст через микрофон на клавиатуре или написать вручную.';
          }
        };

        voiceRecognition.onend = function () {
          setVoiceUiRecording(false);
          var textNow = document.getElementById('voice-text-input').value.trim();
          if (textNow) {
            statusEl.textContent = 'Готово! Проверьте продукты и вес ниже:';
            runVoiceParse();
          }
        };

        voiceRecognition.start();
      } catch (err) {
        setVoiceUiRecording(false);
        statusEl.textContent = 'Не удалось включить микрофон. Напишите текст или нажмите на пример ниже.';
      }
    });

    // ---- СКАНЕР ШТРИХ-КОДА И БЖУ ----
    var barcodeStream = null;
    var barcodeScanTimer = null;
    var barcodeScanning = false;
    var barcodeBusy = false;
    var barcodeCurrentProduct = null;
    var barcodeCustomCode = '';
    var barcodeZoomed = false;
    var barcodeTorchOn = false;
    var barcodeBackDevices = [];
    var barcodeBackIdx = 0;

    function stopBarcodeCamera() {
      barcodeScanning = false;
      barcodeZoomed = false;
      barcodeTorchOn = false;
      if (barcodeScanTimer) {
        clearTimeout(barcodeScanTimer);
        barcodeScanTimer = null;
      }
      if (barcodeStream) {
        var tracks = barcodeStream.getTracks();
        for (var i = 0; i < tracks.length; i++) {
          tracks[i].stop();
        }
        barcodeStream = null;
      }
      var video = document.getElementById('barcode-video');
      if (video) video.srcObject = null;
      var wrap = document.getElementById('barcode-camera-wrap');
      if (wrap) wrap.hidden = true;
      var zoomBtn = document.getElementById('barcode-zoom-btn');
      if (zoomBtn) {
        zoomBtn.hidden = true;
        zoomBtn.classList.remove('is-on');
        zoomBtn.textContent = '🔍 2×';
      }
      var torchBtn = document.getElementById('barcode-torch-btn');
      if (torchBtn) {
        torchBtn.hidden = true;
        torchBtn.classList.remove('is-on');
      }
      var switchBtn = document.getElementById('barcode-switch-cam-btn');
      if (switchBtn) switchBtn.hidden = true;
      var startBtn = document.getElementById('barcode-start-btn');
      if (startBtn) {
        startBtn.disabled = false;
        startBtn.textContent = '📷 Включить камеру';
      }
    }

    function renderBarcodeRecentList() {
      var wrap = document.getElementById('barcode-recent-wrap');
      var listEl = document.getElementById('barcode-recent-list');
      listEl.innerHTML = '';

      var keys = Object.keys(state.barcodeCache || {});
      if (keys.length === 0) {
        wrap.hidden = true;
        return;
      }

      keys.sort(function (a, b) {
        return (Number(state.barcodeCache[b].updatedAt) || 0) - (Number(state.barcodeCache[a].updatedAt) || 0);
      });

      var limit = Math.min(6, keys.length);
      for (var i = 0; i < limit; i++) {
        var item = state.barcodeCache[keys[i]];
        var li = document.createElement('li');
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'barcode-recent-item';
        btn.setAttribute('data-recent-barcode', item.code);

        var title = document.createElement('strong');
        title.textContent = item.name;
        var sub = document.createElement('span');
        sub.className = 'muted small-text';
        sub.textContent =
          item.k + ' ккал · Б ' + item.p + ' · Ж ' + item.f + ' · У ' + item.c + ' (на 100 г)';

        btn.appendChild(title);
        btn.appendChild(sub);
        li.appendChild(btn);
        listEl.appendChild(li);
      }

      wrap.hidden = false;
    }

    function updateBarcodePortionBanner() {
      if (!barcodeCurrentProduct || !BARCODE) return;
      var grams = Math.max(1, Math.round(Number(document.getElementById('barcode-grams-input').value) || 100));
      var res = BARCODE.calcPortion(barcodeCurrentProduct, grams);
      var banner = document.getElementById('barcode-portion-banner');
      banner.innerHTML =
        'За <b>' + res.grams + ' г</b>: <b>' + res.kcal + ' ккал</b> · Белки <b>' +
        res.protein + ' г</b> · Жиры <b>' + res.fat + ' г</b> · Углеводы <b>' + res.carbs + ' г</b>';
    }

    function renderBarcodeGramChips(defaultGrams) {
      var wrap = document.getElementById('barcode-gram-chips');
      wrap.innerHTML = '';
      var presets = [50, 100, 150, 200];
      if (defaultGrams && defaultGrams !== 100 && presets.indexOf(defaultGrams) < 0) {
        presets.unshift(defaultGrams);
      }
      for (var i = 0; i < presets.length; i++) {
        var g = presets[i];
        var chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'chip' + (g === defaultGrams ? ' active' : '');
        chip.textContent = g + ' г';
        chip.setAttribute('data-barcode-grams', String(g));
        wrap.appendChild(chip);
      }
    }

    function showBarcodeResult(product, source) {
      barcodeCurrentProduct = product;
      document.getElementById('barcode-loading').hidden = true;
      document.getElementById('barcode-custom-form').hidden = true;
      document.getElementById('barcode-result-box').hidden = false;

      document.getElementById('barcode-res-name').textContent = product.name;
      var metaParts = [];
      if (product.brand) metaParts.push(product.brand);
      if (product.qualityRating) metaParts.push('Роскачество ' + product.qualityRating + ' ★');
      if (product.code) metaParts.push('код ' + product.code);
      document.getElementById('barcode-res-meta').textContent = metaParts.join(' · ');

      var sourceLabels = {
        local: 'Из памяти',
        ru_db: 'База РФ (офлайн)',
        ru_db_est: 'База РФ · БЖУ по аналогу',
        roskachestvo: 'База Роскачества',
        roskachestvo_est: 'Роскачество · БЖУ по аналогу',
        usda: 'Международная база',
        online_est: 'Из базы · БЖУ по аналогу'
      };
      document.getElementById('barcode-res-source').textContent = sourceLabels[source] || 'Из базы продуктов';

      document.getElementById('barcode-per100-kcal').textContent = String(product.k || 0);
      document.getElementById('barcode-per100-p').textContent = (product.p || 0) + ' г';
      document.getElementById('barcode-per100-f').textContent = (product.f || 0) + ' г';
      document.getElementById('barcode-per100-c').textContent = (product.c || 0) + ' г';

      var startGrams = product.defaultGrams || 100;
      document.getElementById('barcode-grams-input').value = startGrams;
      renderBarcodeGramChips(startGrams);
      updateBarcodePortionBanner();
    }

    function showBarcodeCustomForm(code, existingProduct, isOffline) {
      barcodeCustomCode = code || '';
      barcodeCurrentProduct = existingProduct || null;
      document.getElementById('barcode-loading').hidden = true;
      document.getElementById('barcode-result-box').hidden = true;
      document.getElementById('barcode-custom-form').hidden = false;

      var quickPickInp = document.getElementById('barcode-quick-pick-input');
      var quickPickList = document.getElementById('barcode-quick-pick-list');
      if (quickPickInp) quickPickInp.value = '';
      if (quickPickList) {
        quickPickList.innerHTML = '';
        quickPickList.hidden = true;
      }

      var hint = document.getElementById('barcode-custom-hint');
      if (existingProduct) {
        hint.textContent =
          'Проверьте или исправьте данные с этикетки — изменения сохранятся для этого штрих-кода.';
        document.getElementById('barcode-custom-name').value = existingProduct.name || '';
        document.getElementById('barcode-custom-kcal').value = existingProduct.k || 0;
        document.getElementById('barcode-custom-p').value = existingProduct.p || 0;
        document.getElementById('barcode-custom-f').value = existingProduct.f || 0;
        document.getElementById('barcode-custom-c').value = existingProduct.c || 0;
        document.getElementById('barcode-custom-grams').value =
          document.getElementById('barcode-grams-input').value || existingProduct.defaultGrams || 100;
      } else {
        hint.textContent = isOffline
          ? 'Нет подключения к базе продуктов. Введите БЖУ с упаковки — приложение запомнит товар в телефоне.'
          : 'Товар со штрих-кодом ' + code + ' не найден в базе. Введите данные с упаковки один раз — приложение запомнит его.';
        document.getElementById('barcode-custom-form').reset();
        document.getElementById('barcode-custom-grams').value = 100;
      }
    }

    function lookupAndShowBarcode(rawCode) {
      if (!BARCODE) {
        showToast('Модуль сканера недоступен');
        return;
      }
      var clean = BARCODE.normalizeCode(rawCode);
      if (!clean) {
        document.getElementById('barcode-status').textContent =
          'Введите от 8 до 14 цифр штрих-кода (обычно указаны под полосками).';
        return;
      }

      document.getElementById('barcode-code-input').value = clean;
      document.getElementById('barcode-result-box').hidden = true;
      document.getElementById('barcode-custom-form').hidden = true;
      document.getElementById('barcode-loading').hidden = false;
      document.getElementById('barcode-status').textContent = 'Код считан: ' + clean;

      BARCODE.lookupProduct(clean, state.barcodeCache).then(function (res) {
        document.getElementById('barcode-loading').hidden = true;
        if (res.status === 'ok' && res.product) {
          if (res.source !== 'local' && res.source !== 'ru_db' && res.source !== 'ru_db_est') {
            res.product.updatedAt = Date.now();
            state.barcodeCache[res.product.code] = res.product;
            saveState();
            renderBarcodeRecentList();
          }
          showBarcodeResult(res.product, res.source);
          return;
        }
        showBarcodeCustomForm(res.code || clean, null, Boolean(res.offline));
      });
    }

    function scheduleNextBarcodeFrame() {
      if (!barcodeScanning || !BARCODE) return;
      barcodeScanTimer = setTimeout(function () {
        if (!barcodeScanning) return;
        var video = document.getElementById('barcode-video');
        if (!video || video.readyState < 2 || barcodeBusy) {
          scheduleNextBarcodeFrame();
          return;
        }
        barcodeBusy = true;
        BARCODE.detectInSource(video)
          .then(function (code) {
            barcodeBusy = false;
            if (code && barcodeScanning) {
              if (navigator.vibrate) {
                try { navigator.vibrate(60); } catch (e) {}
              }
              stopBarcodeCamera();
              lookupAndShowBarcode(code);
              return;
            }
            scheduleNextBarcodeFrame();
          })
          .catch(function () {
            barcodeBusy = false;
            scheduleNextBarcodeFrame();
          });
      }, 200);
    }

    function startBarcodeCamera(preferredDeviceId) {
      var statusEl = document.getElementById('barcode-status');
      if (location.protocol === 'file:' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        statusEl.textContent =
          'Камера в окне работает на сайте (https://) и в приложении на телефоне. Сейчас можно выбрать «По фото» или ввести цифры штрих-кода ниже.';
        document.getElementById('barcode-code-input').focus();
        return;
      }

      stopBarcodeCamera();
      statusEl.textContent = 'Включаем камеру... Наведите её на штрих-код при хорошем освещении.';
      var startBtn = document.getElementById('barcode-start-btn');
      startBtn.disabled = true;
      startBtn.textContent = 'Запуск камеры...';

      var videoConstraints = preferredDeviceId
        ? { deviceId: { exact: preferredDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
        : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } };

      navigator.mediaDevices
        .getUserMedia({
          video: videoConstraints,
          audio: false
        })
        .then(function (stream) {
          barcodeStream = stream;
          var zoomBtn = document.getElementById('barcode-zoom-btn');
          var torchBtn = document.getElementById('barcode-torch-btn');
          var switchBtn = document.getElementById('barcode-switch-cam-btn');
          try {
            var vTrack = stream.getVideoTracks && stream.getVideoTracks()[0];
            if (vTrack) {
              if (typeof vTrack.applyConstraints === 'function') {
                vTrack.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(function () {});
              }
              var caps = typeof vTrack.getCapabilities === 'function' ? vTrack.getCapabilities() : null;
              if (caps && caps.zoom && Number(caps.zoom.max) >= 1.5 && zoomBtn) {
                zoomBtn.hidden = false;
              }
              if (caps && caps.torch && torchBtn) {
                torchBtn.hidden = false;
              }
            }
          } catch (e) {}

          if (navigator.mediaDevices && typeof navigator.mediaDevices.enumerateDevices === 'function') {
            navigator.mediaDevices.enumerateDevices().then(function (devs) {
              var backs = [];
              for (var d = 0; d < devs.length; d++) {
                if (devs[d].kind !== 'videoinput') continue;
                var lbl = String(devs[d].label || '').toLowerCase();
                if (/front|передн|user|selfie/i.test(lbl)) continue;
                backs.push(devs[d].deviceId);
              }
              barcodeBackDevices = backs;
              if (preferredDeviceId) {
                var idxNow = backs.indexOf(preferredDeviceId);
                if (idxNow >= 0) barcodeBackIdx = idxNow;
              }
              if (switchBtn) switchBtn.hidden = backs.length < 2;
            }).catch(function () {});
          }

          var video = document.getElementById('barcode-video');
          video.srcObject = stream;
          document.getElementById('barcode-camera-wrap').hidden = false;
          startBtn.textContent = 'Камера работает';

          var playRes = video.play();
          if (playRes && typeof playRes.then === 'function') {
            playRes.catch(function () {});
          }
          barcodeScanning = true;
          barcodeBusy = false;
          statusEl.textContent = 'Наведите на штрих-код (10–20 см) или нажмите 📸 для точного снимка (v12 · ' + (BARCODE && BARCODE.getRuDbCount ? BARCODE.getRuDbCount() : 0) + ' офлайн).';
          scheduleNextBarcodeFrame();
        })
        .catch(function () {
          stopBarcodeCamera();
          statusEl.textContent =
            'Не удалось открыть камеру. Разрешите доступ к камере в настройках или воспользуйтесь кнопкой «По фото» / ручным вводом цифр.';
        });
    }

    function openBarcodeModal(autoStart) {
      stopBarcodeCamera();
      if (BARCODE && BARCODE.warmupScanner) BARCODE.warmupScanner();
      barcodeCurrentProduct = null;
      barcodeCustomCode = '';
      document.getElementById('barcode-code-input').value = '';
      document.getElementById('barcode-loading').hidden = true;
      document.getElementById('barcode-result-box').hidden = true;
      document.getElementById('barcode-custom-form').hidden = true;
      var ruCount = BARCODE && BARCODE.getRuDbCount ? BARCODE.getRuDbCount() : 0;
      document.getElementById('barcode-status').textContent =
        'Наведите камеру на штрих-код или выберите «По фото» (сканер v12 · ' + ruCount + ' офлайн + 5 баз).';
      renderBarcodeRecentList();
      document.getElementById('barcode-modal').hidden = false;
      if (autoStart !== false && location.protocol !== 'file:' && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        startBarcodeCamera();
      }
    }

    document.getElementById('quick-barcode-food-btn').addEventListener('click', function () {
      openBarcodeModal(true);
    });

    document.getElementById('extra-open-barcode-btn').addEventListener('click', function () {
      document.getElementById('extra-modal').hidden = true;
      openBarcodeModal(true);
    });

    document.getElementById('barcode-start-btn').addEventListener('click', function () {
      startBarcodeCamera();
    });
    document.getElementById('barcode-stop-btn').addEventListener('click', function () {
      stopBarcodeCamera();
      document.getElementById('barcode-status').textContent = 'Камера остановлена. Можно ввести код вручную.';
    });
    document.getElementById('barcode-switch-cam-btn').addEventListener('click', function () {
      if (!barcodeBackDevices || barcodeBackDevices.length < 2) return;
      barcodeBackIdx = (barcodeBackIdx + 1) % barcodeBackDevices.length;
      startBarcodeCamera(barcodeBackDevices[barcodeBackIdx]);
    });
    document.getElementById('barcode-snap-btn').addEventListener('click', function () {
      if (!BARCODE || barcodeBusy) return;
      var video = document.getElementById('barcode-video');
      var statusEl = document.getElementById('barcode-status');
      if (!video || !barcodeStream) return;

      barcodeBusy = true;
      statusEl.textContent = 'Делаем чёткий снимок и распознаём полосы...';

      var vTrack = barcodeStream.getVideoTracks && barcodeStream.getVideoTracks()[0];
      var snapPromise;
      if (vTrack && typeof window.ImageCapture === 'function' && typeof BARCODE.detectInPhoto === 'function') {
        try {
          var ic = new window.ImageCapture(vTrack);
          snapPromise = ic.takePhoto()
            .then(function (blob) { return BARCODE.detectInPhoto(blob); })
            .catch(function () {
              return BARCODE.detectInSnapshot ? BARCODE.detectInSnapshot(video) : BARCODE.detectInSource(video);
            });
        } catch (e) {
          snapPromise = BARCODE.detectInSnapshot ? BARCODE.detectInSnapshot(video) : BARCODE.detectInSource(video);
        }
      } else {
        snapPromise = BARCODE.detectInSnapshot ? BARCODE.detectInSnapshot(video) : BARCODE.detectInSource(video);
      }

      snapPromise
        .then(function (code) {
          barcodeBusy = false;
          if (code) {
            if (navigator.vibrate) {
              try { navigator.vibrate(60); } catch (e) {}
            }
            stopBarcodeCamera();
            lookupAndShowBarcode(code);
          } else {
            statusEl.textContent = 'Не удалось считать на снимке. Нажмите 🔍 2× или 🔄 (другой объектив) или 🖼 По фото.';
          }
        })
        .catch(function () {
          barcodeBusy = false;
          statusEl.textContent = 'Ошибка при обработке снимка. Попробуйте снова или нажмите «По фото».';
        });
    });
    document.getElementById('barcode-zoom-btn').addEventListener('click', function () {
      var vTrack = barcodeStream && barcodeStream.getVideoTracks && barcodeStream.getVideoTracks()[0];
      if (!vTrack || typeof vTrack.applyConstraints !== 'function') return;
      var caps = typeof vTrack.getCapabilities === 'function' ? vTrack.getCapabilities() : null;
      if (!caps || !caps.zoom) return;
      barcodeZoomed = !barcodeZoomed;
      var targetZoom = barcodeZoomed
        ? Math.min(2, Number(caps.zoom.max) || 2)
        : Math.max(1, Number(caps.zoom.min) || 1);
      var btn = this;
      vTrack.applyConstraints({ advanced: [{ zoom: targetZoom }] })
        .then(function () {
          btn.classList.toggle('is-on', barcodeZoomed);
          btn.textContent = barcodeZoomed ? '🔍 1×' : '🔍 2×';
        })
        .catch(function () {});
    });
    document.getElementById('barcode-torch-btn').addEventListener('click', function () {
      var vTrack = barcodeStream && barcodeStream.getVideoTracks && barcodeStream.getVideoTracks()[0];
      if (!vTrack || typeof vTrack.applyConstraints !== 'function') return;
      barcodeTorchOn = !barcodeTorchOn;
      var btn = this;
      vTrack.applyConstraints({ advanced: [{ torch: barcodeTorchOn }] })
        .then(function () {
          btn.classList.toggle('is-on', barcodeTorchOn);
        })
        .catch(function () {
          barcodeTorchOn = !barcodeTorchOn;
        });
    });

    document.getElementById('barcode-photo-input').addEventListener('change', function () {
      var inputEl = this;
      var file = inputEl.files && inputEl.files[0];
      if (!file || !BARCODE) {
        inputEl.value = '';
        return;
      }
      stopBarcodeCamera();

      var statusEl = document.getElementById('barcode-status');
      statusEl.textContent = 'Читаем штрих-код с фотографии...';

      function handlePhotoResult(code) {
        inputEl.value = '';
        if (code) {
          lookupAndShowBarcode(code);
        } else {
          statusEl.textContent =
            'Штрих-код на фото не удалось разобрать. Сфотографируйте полоски ближе и ровнее (при хорошем свете) или введите цифры под полосками ниже.';
          document.getElementById('barcode-code-input').focus();
        }
      }

      if (typeof BARCODE.detectInPhoto === 'function') {
        BARCODE.detectInPhoto(file)
          .then(handlePhotoResult)
          .catch(function () {
            inputEl.value = '';
            statusEl.textContent = 'Не удалось открыть или обработать фото. Введите цифры штрих-кода вручную.';
          });
        return;
      }

      var objUrl = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        BARCODE.detectInSource(img)
          .then(function (code) {
            URL.revokeObjectURL(objUrl);
            handlePhotoResult(code);
          })
          .catch(function () {
            URL.revokeObjectURL(objUrl);
            inputEl.value = '';
            statusEl.textContent = 'Не удалось обработать фото. Введите цифры штрих-кода вручную.';
          });
      };
      img.onerror = function () {
        URL.revokeObjectURL(objUrl);
        inputEl.value = '';
        statusEl.textContent = 'Не удалось открыть фотографию.';
      };
      img.src = objUrl;
    });

    document.getElementById('barcode-manual-form').addEventListener('submit', function (e) {
      e.preventDefault();
      stopBarcodeCamera();
      lookupAndShowBarcode(document.getElementById('barcode-code-input').value);
    });

    document.getElementById('barcode-grams-input').addEventListener('input', function () {
      var val = Math.round(Number(this.value) || 0);
      var chips = document.querySelectorAll('#barcode-gram-chips [data-barcode-grams]');
      for (var i = 0; i < chips.length; i++) {
        chips[i].classList.toggle('active', Number(chips[i].getAttribute('data-barcode-grams')) === val);
      }
      updateBarcodePortionBanner();
    });

    document.getElementById('barcode-gram-chips').addEventListener('click', function (e) {
      var chip = e.target.closest('[data-barcode-grams]');
      if (!chip) return;
      var g = Number(chip.getAttribute('data-barcode-grams')) || 100;
      document.getElementById('barcode-grams-input').value = g;
      var all = document.querySelectorAll('#barcode-gram-chips [data-barcode-grams]');
      for (var i = 0; i < all.length; i++) {
        all[i].classList.toggle('active', all[i] === chip);
      }
      updateBarcodePortionBanner();
    });

    document.getElementById('barcode-add-btn').addEventListener('click', function () {
      if (!barcodeCurrentProduct || !BARCODE) return;
      var grams = Math.max(1, Math.round(Number(document.getElementById('barcode-grams-input').value) || 100));
      var portion = BARCODE.calcPortion(barcodeCurrentProduct, grams);
      var todayStr = toLocalDateStr(new Date());
      if (!state.extrasByDate[todayStr]) state.extrasByDate[todayStr] = [];

      state.extrasByDate[todayStr].push({
        id: 'ex-' + Date.now(),
        name: barcodeCurrentProduct.name + ' (' + portion.grams + ' г)',
        kcal: portion.kcal,
        protein: Math.round(portion.protein),
        fat: Math.round(portion.fat),
        carbs: Math.round(portion.carbs)
      });

      if (barcodeCurrentProduct.code) {
        barcodeCurrentProduct.updatedAt = Date.now();
        state.barcodeCache[barcodeCurrentProduct.code] = barcodeCurrentProduct;
      }

      saveState();
      stopBarcodeCamera();
      document.getElementById('barcode-modal').hidden = true;
      renderMenuTab();
      showToast('Добавлено: ' + barcodeCurrentProduct.name + ' (' + portion.kcal + ' ккал)');
    });

    document.getElementById('barcode-rescan-btn').addEventListener('click', function () {
      barcodeCurrentProduct = null;
      document.getElementById('barcode-result-box').hidden = true;
      startBarcodeCamera();
    });

    document.getElementById('barcode-edit-btn').addEventListener('click', function () {
      if (!barcodeCurrentProduct) return;
      showBarcodeCustomForm(barcodeCurrentProduct.code, barcodeCurrentProduct, false);
    });

    document.getElementById('barcode-quick-pick-input').addEventListener('input', function () {
      var listEl = document.getElementById('barcode-quick-pick-list');
      var q = normText(this.value);
      listEl.innerHTML = '';
      if (!q || q.length < 2) {
        listEl.hidden = true;
        return;
      }
      var hits = [];
      for (var i = 0; i < FOODS.length; i++) {
        var f = FOODS[i];
        var hay = normText(f.name + ' ' + (f.tags || ''));
        if (hay.indexOf(q) >= 0) {
          hits.push(f);
          if (hits.length >= 6) break;
        }
      }
      if (hits.length === 0) {
        listEl.hidden = true;
        return;
      }
      for (var j = 0; j < hits.length; j++) {
        var item = hits[j];
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'food-sugg-item';
        btn.setAttribute('data-quick-food-name', item.name);
        btn.innerHTML =
          '<span>' + escapeHtml(item.name) + '</span>' +
          '<small>' + item.k + ' ккал · Б ' + item.p + ' · Ж ' + item.f + ' · У ' + item.c + '</small>';
        listEl.appendChild(btn);
      }
      listEl.hidden = false;
    });

    document.getElementById('barcode-rsk-search-btn').addEventListener('click', function () {
      if (!BARCODE || typeof BARCODE.searchRoskachestvoByName !== 'function') return;
      var qInp = document.getElementById('barcode-quick-pick-input');
      var nameInp = document.getElementById('barcode-custom-name');
      var q = (qInp && qInp.value.trim()) || (nameInp && nameInp.value.trim()) || '';
      if (q.length < 2) {
        showToast('Введите хотя бы 2 буквы названия товара');
        if (qInp) qInp.focus();
        return;
      }
      var listEl = document.getElementById('barcode-quick-pick-list');
      var btn = this;
      btn.disabled = true;
      btn.textContent = 'Ищем...';
      BARCODE.searchRoskachestvoByName(q)
        .then(function (items) {
          btn.disabled = false;
          btn.textContent = 'Найти в РФ';
          listEl.innerHTML = '';
          if (!items || items.length === 0) {
            listEl.hidden = true;
            showToast('В Роскачестве по этому запросу ничего не найдено');
            return;
          }
          for (var i = 0; i < items.length; i++) {
            var it = items[i];
            var rowBtn = document.createElement('button');
            rowBtn.type = 'button';
            rowBtn.className = 'food-sugg-item';
            rowBtn.setAttribute('data-rsk-id', it.id);
            var sub = it.manufacturer ? it.manufacturer : 'Роскачество';
            if (it.rating) sub += ' · ★ ' + it.rating;
            rowBtn.innerHTML =
              '<span>' + escapeHtml(it.title) + '</span>' +
              '<small>' + escapeHtml(sub) + '</small>';
            listEl.appendChild(rowBtn);
          }
          listEl.hidden = false;
        })
        .catch(function () {
          btn.disabled = false;
          btn.textContent = 'Найти в РФ';
          showToast('Не удалось связаться с базой Роскачества');
        });
    });

    document.getElementById('barcode-quick-pick-list').addEventListener('click', function (e) {
      var listEl = this;
      var rskBtn = e.target.closest('[data-rsk-id]');
      if (rskBtn && BARCODE && typeof BARCODE.fetchRoskachestvoById === 'function') {
        var rskId = rskBtn.getAttribute('data-rsk-id');
        listEl.hidden = true;
        showToast('Загружаем карточку из Роскачества...');
        BARCODE.fetchRoskachestvoById(rskId, barcodeCustomCode).then(function (prod) {
          if (!prod) {
            showToast('Не удалось загрузить карточку товара');
            return;
          }
          document.getElementById('barcode-custom-name').value = prod.name || '';
          document.getElementById('barcode-custom-kcal').value = prod.k || 0;
          document.getElementById('barcode-custom-p').value = prod.p || 0;
          document.getElementById('barcode-custom-f').value = prod.f || 0;
          document.getElementById('barcode-custom-c').value = prod.c || 0;
          document.getElementById('barcode-custom-grams').value = prod.defaultGrams || 100;
          document.getElementById('barcode-quick-pick-input').value = prod.name || '';
          showToast('БЖУ загружены из Роскачества — нажмите «Сохранить»');
        });
        return;
      }

      var btn = e.target.closest('[data-quick-food-name]');
      if (!btn) return;
      var targetName = btn.getAttribute('data-quick-food-name');
      for (var i = 0; i < FOODS.length; i++) {
        if (FOODS[i].name === targetName) {
          var f = FOODS[i];
          document.getElementById('barcode-custom-name').value = f.name;
          document.getElementById('barcode-custom-kcal').value = f.k;
          document.getElementById('barcode-custom-p').value = f.p;
          document.getElementById('barcode-custom-f').value = f.f;
          document.getElementById('barcode-custom-c').value = f.c;
          document.getElementById('barcode-custom-grams').value = f.portion || 100;
          document.getElementById('barcode-quick-pick-input').value = f.name;
          listEl.hidden = true;
          showToast('Данные подставлены — нажмите «Сохранить»');
          break;
        }
      }
    });

    document.getElementById('barcode-custom-cancel-btn').addEventListener('click', function () {
      document.getElementById('barcode-custom-form').hidden = true;
      if (barcodeCurrentProduct) {
        document.getElementById('barcode-result-box').hidden = false;
      }
    });

    document.getElementById('barcode-custom-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var name = document.getElementById('barcode-custom-name').value.trim();
      var k = Math.max(0, Math.round(Number(document.getElementById('barcode-custom-kcal').value) || 0));
      var p = Math.max(0, Math.round((Number(document.getElementById('barcode-custom-p').value) || 0) * 10) / 10);
      var f = Math.max(0, Math.round((Number(document.getElementById('barcode-custom-f').value) || 0) * 10) / 10);
      var c = Math.max(0, Math.round((Number(document.getElementById('barcode-custom-c').value) || 0) * 10) / 10);
      var grams = Math.max(1, Math.round(Number(document.getElementById('barcode-custom-grams').value) || 100));
      if (!name) return;

      var cleanCode = BARCODE ? BARCODE.normalizeCode(barcodeCustomCode) : '';
      var productObj = {
        code: cleanCode,
        name: name,
        brand: '',
        k: k,
        p: p,
        f: f,
        c: c,
        defaultGrams: grams,
        updatedAt: Date.now()
      };

      if (cleanCode) {
        state.barcodeCache[cleanCode] = productObj;
      }

      var portion = BARCODE
        ? BARCODE.calcPortion(productObj, grams)
        : {
            grams: grams,
            kcal: Math.round((k * grams) / 100),
            protein: Math.round((p * grams) / 100),
            fat: Math.round((f * grams) / 100),
            carbs: Math.round((c * grams) / 100)
          };

      var todayStr = toLocalDateStr(new Date());
      if (!state.extrasByDate[todayStr]) state.extrasByDate[todayStr] = [];
      state.extrasByDate[todayStr].push({
        id: 'ex-' + Date.now(),
        name: name + ' (' + portion.grams + ' г)',
        kcal: portion.kcal,
        protein: Math.round(portion.protein),
        fat: Math.round(portion.fat),
        carbs: Math.round(portion.carbs)
      });

      saveState();
      stopBarcodeCamera();
      document.getElementById('barcode-modal').hidden = true;
      renderMenuTab();
      showToast('Сохранено и добавлено: ' + name + ' (' + portion.kcal + ' ккал)');
    });

    document.getElementById('barcode-recent-list').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-recent-barcode]');
      if (!btn) return;
      var code = btn.getAttribute('data-recent-barcode');
      var item = state.barcodeCache && state.barcodeCache[code];
      if (!item) return;
      stopBarcodeCamera();
      document.getElementById('barcode-code-input').value = code;
      showBarcodeResult(item, 'local');
    });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) stopBarcodeCamera();
    });

    // Закрытие модальных шторок
    var backdrops = document.querySelectorAll('.sheet-backdrop');
    for (var b = 0; b < backdrops.length; b++) {
      backdrops[b].addEventListener('click', function (e) {
        if (e.target === this) {
          if (this.id === 'voice-modal') stopVoiceRecording();
          if (this.id === 'barcode-modal') stopBarcodeCamera();
          this.hidden = true;
        }
      });
    }
    var closeBtns = document.querySelectorAll('[data-close-modal]');
    for (var c = 0; c < closeBtns.length; c++) {
      closeBtns[c].addEventListener('click', function () {
        var modalId = this.getAttribute('data-close-modal');
        if (modalId === 'voice-modal') stopVoiceRecording();
        if (modalId === 'barcode-modal') stopBarcodeCamera();
        document.getElementById(modalId).hidden = true;
      });
    }

    // Покупки
    document.getElementById('shopping-groups').addEventListener('change', function (e) {
      var cb = e.target.closest('[data-shop-id]');
      if (!cb) return;
      var id = cb.getAttribute('data-shop-id');
      if (cb.checked) state.shoppingChecked[id] = true;
      else delete state.shoppingChecked[id];
      saveState();
      renderShoppingTab();
    });

    document.getElementById('shopping-groups').addEventListener('click', function (e) {
      var del = e.target.closest('[data-delete-custom-shop]');
      if (!del) return;
      var id = del.getAttribute('data-delete-custom-shop');
      state.customShopping = state.customShopping.filter(function (item) {
        return item.id !== id;
      });
      delete state.shoppingChecked[id];
      saveState();
      renderShoppingTab();
    });

    document.getElementById('add-shopping-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var input = document.getElementById('custom-shopping-input');
      var name = input.value.trim();
      if (!name) return;
      state.customShopping.push({
        id: 'cshop-' + Date.now(),
        name: name,
        amount: ''
      });
      input.value = '';
      saveState();
      renderShoppingTab();
      showToast('Продукт добавлен в список');
    });

    document.getElementById('reset-shopping-btn').addEventListener('click', function () {
      state.shoppingChecked = {};
      saveState();
      renderShoppingTab();
      showToast('Отметки покупок сброшены');
    });

    // Вода
    document.getElementById('tab-water').addEventListener('click', function (e) {
      var deltaBtn = e.target.closest('[data-water-delta]');
      if (deltaBtn) {
        var delta = Number(deltaBtn.getAttribute('data-water-delta'));
        var todayStr = toLocalDateStr(new Date());
        var cur = Number(state.waterByDate[todayStr]) || 0;
        state.waterByDate[todayStr] = Math.max(0, Math.min(8000, cur + delta));
        saveState();
        renderWaterTab();
        return;
      }

      var goalBtn = e.target.closest('[data-water-goal]');
      if (goalBtn) {
        state.profile.waterGoalMl = Number(goalBtn.getAttribute('data-water-goal'));
        saveState();
        renderWaterTab();
        showToast('Цель по воде обновлена');
      }
    });

    // Вес и замеры
    document.getElementById('chart-mode-toggle').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-chart-mode]');
      if (!btn) return;
      chartMode = btn.getAttribute('data-chart-mode');
      renderWeightTab();
    });

    document.getElementById('weight-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var dateVal = document.getElementById('weight-date-input').value;
      var weightVal = Number(document.getElementById('weight-value-input').value);
      var waistRaw = document.getElementById('waist-value-input').value.trim();
      var chestRaw = document.getElementById('chest-value-input').value.trim();
      var hipsRaw = document.getElementById('hips-value-input').value.trim();
      var waistVal = waistRaw ? Number(waistRaw) : null;
      var chestVal = chestRaw ? Number(chestRaw) : null;
      var hipsVal = hipsRaw ? Number(hipsRaw) : null;
      var syncProfile = document.getElementById('sync-weight-checkbox').checked;

      if (!dateVal || !weightVal || weightVal < 40) return;

      var existingIdx = -1;
      for (var w = 0; w < state.weights.length; w++) {
        if (state.weights[w].date === dateVal) {
          existingIdx = w;
          break;
        }
      }
      var entry = {
        id: existingIdx >= 0 ? state.weights[existingIdx].id : 'w-' + Date.now(),
        date: dateVal,
        weight: Math.round(weightVal * 10) / 10,
        waist: waistVal ? Math.round(waistVal * 10) / 10 : null,
        chest: chestVal ? Math.round(chestVal * 10) / 10 : null,
        hips: hipsVal ? Math.round(hipsVal * 10) / 10 : null
      };
      if (existingIdx >= 0) state.weights[existingIdx] = entry;
      else state.weights.push(entry);

      if (syncProfile) {
        state.profile.weight = entry.weight;
      }

      saveState();
      updateHeader();
      renderWeightTab();
      document.getElementById('weight-value-input').value = '';
      document.getElementById('waist-value-input').value = '';
      document.getElementById('chest-value-input').value = '';
      document.getElementById('hips-value-input').value = '';
      showToast(syncProfile ? 'Замер сохранён и норма пересчитана' : 'Замер сохранён');
    });

    document.getElementById('weight-history-list').addEventListener('click', function (e) {
      var del = e.target.closest('[data-delete-weight]');
      if (!del || state.weights.length <= 1) return;
      var id = del.getAttribute('data-delete-weight');
      state.weights = state.weights.filter(function (item) {
        return item.id !== id;
      });
      saveState();
      renderWeightTab();
    });

    // Настройки
    var profileInputs = ['set-gender', 'set-age', 'set-height', 'set-weight', 'set-activity', 'set-deficit'];
    profileInputs.forEach(function (id) {
      document.getElementById(id).addEventListener('input', updateCalcPreview);
      document.getElementById(id).addEventListener('change', updateCalcPreview);
    });

    document.getElementById('profile-form').addEventListener('submit', function (e) {
      e.preventDefault();
      state.profile.gender = document.getElementById('set-gender').value;
      state.profile.age = Math.max(18, Math.min(90, Number(document.getElementById('set-age').value) || 41));
      state.profile.height = Math.max(130, Math.min(230, Number(document.getElementById('set-height').value) || 175));
      state.profile.weight = Math.max(40, Math.min(250, Number(document.getElementById('set-weight').value) || 106));
      state.profile.targetWeight = Math.max(40, Math.min(200, Number(document.getElementById('set-target-weight').value) || 85));
      state.profile.activity = Number(document.getElementById('set-activity').value) || 1.2;
      state.profile.deficit = Number(document.getElementById('set-deficit').value) || 450;
      state.profile.scalePortions = document.getElementById('set-scale-portions').checked;
      saveState();
      updateHeader();
      updateCalcPreview();
      showToast('Параметры сохранены, норма обновлена');
    });

    document.getElementById('btn-font-quick').addEventListener('click', function () {
      state.largeFont = !state.largeFont;
      saveState();
      applyTheme();
      showToast(state.largeFont ? 'Крупный шрифт включён' : 'Обычный шрифт включён');
    });

    document.getElementById('btn-theme-quick').addEventListener('click', function () {
      state.darkTheme = !state.darkTheme;
      saveState();
      applyTheme();
      showToast(state.darkTheme ? 'Включена тёмная тема' : 'Включена светлая тема');
    });

    document.getElementById('large-font-toggle').addEventListener('change', function () {
      state.largeFont = this.checked;
      saveState();
      applyTheme();
      showToast(this.checked ? 'Крупный шрифт включён' : 'Обычный шрифт включён');
    });

    document.getElementById('toggle-monogram').addEventListener('change', function () {
      state.showMonogram = this.checked;
      saveState();
      syncMonogramUI();
    });

    document.getElementById('monogram-text-input').addEventListener('input', function () {
      state.monogramText = this.value;
      saveState();
      syncMonogramUI(this.value);
    });

    document.getElementById('monogram-theme-swatches').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-monogram-theme]');
      if (!btn) return;
      state.monogramTheme = btn.getAttribute('data-monogram-theme');
      saveState();
      syncMonogramUI();
    });

    document.getElementById('monogram-intensity-row').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-monogram-intensity]');
      if (!btn) return;
      state.monogramIntensity = btn.getAttribute('data-monogram-intensity');
      saveState();
      syncMonogramUI();
    });

    document.getElementById('dark-theme-toggle').addEventListener('change', function () {
      state.darkTheme = this.checked;
      saveState();
      applyTheme();
    });

    document.getElementById('export-data-btn').addEventListener('click', function () {
      var blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'plan-pitaniya-plus-' + toLocalDateStr(new Date()) + '.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      document.getElementById('backup-status').textContent = 'Копия сохранена в папку «Загрузки».';
    });

    document.getElementById('import-data-input').addEventListener('change', function () {
      var file = this.files && this.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var imported = JSON.parse(String(reader.result));
          if (!imported || typeof imported !== 'object' || !imported.profile || !Array.isArray(imported.weights)) {
            throw new Error('bad format');
          }
          localStorage.setItem(STORAGE_KEY, JSON.stringify(imported));
          state = loadState();
          applyTheme();
          updateHeader();
          renderActiveTab();
          document.getElementById('backup-status').textContent = 'Данные успешно загружены из файла.';
          showToast('Копия восстановлена');
        } catch (err) {
          document.getElementById('backup-status').textContent = 'Не удалось прочитать файл. Выберите копию, созданную этим приложением.';
        }
      };
      reader.readAsText(file, 'utf-8');
      this.value = '';
    });

    // Знакомство при первом запуске
    var obInputs = ['ob-gender', 'ob-age', 'ob-height', 'ob-weight', 'ob-activity', 'ob-deficit'];
    obInputs.forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', updateOnboardingPreview);
      el.addEventListener('change', updateOnboardingPreview);
    });

    document.getElementById('onboarding-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var age = Number(document.getElementById('ob-age').value);
      var height = Number(document.getElementById('ob-height').value);
      var weight = Number(document.getElementById('ob-weight').value);
      var targetWeight = Number(document.getElementById('ob-target-weight').value);
      if (!age || !height || !weight || !targetWeight) return;

      state.profile.gender = document.getElementById('ob-gender').value;
      state.profile.age = Math.max(18, Math.min(90, Math.round(age)));
      state.profile.height = Math.max(130, Math.min(230, Math.round(height)));
      state.profile.weight = Math.max(40, Math.min(250, Math.round(weight * 10) / 10));
      state.profile.targetWeight = Math.max(40, Math.min(200, Math.round(targetWeight * 10) / 10));
      state.profile.activity = Number(document.getElementById('ob-activity').value) || 1.2;
      state.profile.deficit = Number(document.getElementById('ob-deficit').value) || 450;

      var norms = calcNorms(state.profile);
      state.profile.scalePortions = Math.abs(norms.targetKcal - BASE_MENU_KCAL) >= 80;
      state.profile.waterGoalMl = pickWaterGoalForWeight(state.profile.weight);

      if (state.weights.length === 1 && state.weights[0].id === 'w-init') {
        state.weights[0].date = toLocalDateStr(new Date());
        state.weights[0].weight = state.profile.weight;
      }

      state.onboardingDone = true;
      saveState();
      document.getElementById('onboarding-overlay').hidden = true;
      updateHeader();
      renderActiveTab();
      showToast('План настроен под вас!');
    });

    // Переключатель 7 / 30 дней и печать отчёта прогресса
    document.getElementById('report-period-toggle').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-report-days]');
      if (!btn) return;
      reportDays = parseInt(btn.getAttribute('data-report-days'), 10) || 30;
      var btns = document.querySelectorAll('#report-period-toggle .seg-btn');
      for (var i = 0; i < btns.length; i++) {
        btns[i].classList.toggle('active', btns[i] === btn);
      }
      renderMonthReport(calcNorms(state.profile));
    });

    document.getElementById('print-progress-btn').addEventListener('click', function () {
      renderMonthReport(calcNorms(state.profile));
      window.print();
    });

    // Кнопки «Поделиться»
    var shareBtns = document.querySelectorAll('[data-share-app]');
    for (var s = 0; s < shareBtns.length; s++) {
      shareBtns[s].addEventListener('click', shareApp);
    }
  }

  function registerServiceWorker() {
    if (
      'serviceWorker' in navigator &&
      (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')
    ) {
      var hadController = Boolean(navigator.serviceWorker.controller);
      var swReloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (!hadController || swReloaded) return;
        swReloaded = true;
        window.location.reload();
      });
      navigator.serviceWorker.register('./sw.js').then(function (reg) {
        if (reg && reg.update) reg.update();
      }).catch(function () {
        // Тихо игнорируем, если запуск идёт без поддержки автономного режима
      });
    }
  }

  applyTheme();
  bindEvents();
  updateHeader();
  renderMenuTab();
  openOnboardingIfNeeded();
  registerServiceWorker();
})();
