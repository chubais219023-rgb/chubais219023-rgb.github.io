(function (global) {
  'use strict';

  var HUNDREDS = {
    'сто': 100, 'двести': 200, 'триста': 300, 'четыреста': 400,
    'пятьсот': 500, 'шестьсот': 600, 'семьсот': 700, 'восемьсот': 800, 'девятьсот': 900
  };
  var TENS = {
    'двадцать': 20, 'тридцать': 30, 'сорок': 40, 'пятьдесят': 50,
    'шестьдесят': 60, 'семьдесят': 70, 'восемьдесят': 80, 'девяносто': 90
  };
  var TEENS = {
    'десять': 10, 'одиннадцать': 11, 'двенадцать': 12, 'тринадцать': 13,
    'четырнадцать': 14, 'пятнадцать': 15, 'шестнадцать': 16,
    'семнадцать': 17, 'восемнадцать': 18, 'девятнадцать': 19
  };
  var UNITS = {
    'один': 1, 'одна': 1, 'одну': 1, 'одно': 1,
    'два': 2, 'две': 2, 'пару': 2, 'пара': 2,
    'три': 3, 'четыре': 4, 'пять': 5, 'шесть': 6,
    'семь': 7, 'восемь': 8, 'девять': 9,
    'полтора': 1.5, 'полторы': 1.5,
    'половина': 0.5, 'половинка': 0.5, 'пол': 0.5
  };

  var FILLER_PHRASES = [
    'я сегодня', 'сегодня', 'я только что', 'только что',
    'я съел', 'я съела', 'съел', 'съела',
    'я выпил', 'я выпила', 'выпил', 'выпила',
    'я поел', 'я поела', 'поел', 'поела',
    'добавь пожалуйста', 'добавь', 'запиши пожалуйста', 'запиши',
    'посчитай пожалуйста', 'посчитай',
    'на завтрак', 'на обед', 'на ужин', 'на перекус', 'к чаю', 'примерно', 'около'
  ];

  var SYNONYMS = [
    ['картошк', 'картофель'],
    ['курочк', 'куриная грудка'],
    ['куриц', 'куриная грудка'],
    ['грудк', 'куриная грудка'],
    ['филе куриц', 'куриная грудка'],
    ['индейк', 'индейка'],
    ['яичк', 'яйцо куриное'],
    ['яйц', 'яйцо куриное'],
    ['яиц', 'яйцо куриное'],
    ['яичниц', 'яичница'],
    ['омлетик', 'омлет'],
    ['творож', 'творог'],
    ['кефирчик', 'кефир'],
    ['селедк', 'сельдь'],
    ['селедочк', 'сельдь'],
    ['семг', 'лосось'],
    ['лосос', 'лосось'],
    ['шоколадк', 'шоколад'],
    ['печеньк', 'печенье'],
    ['печенюш', 'печенье'],
    ['хлебуш', 'хлеб'],
    ['черный хлеб', 'хлеб ржаной'],
    ['черного хлеб', 'хлеб ржаной'],
    ['белый хлеб', 'хлеб белый'],
    ['белого хлеб', 'хлеб белый'],
    ['бутер', 'бутерброд'],
    ['помидорк', 'помидор'],
    ['томат', 'помидор'],
    ['огурчик', 'огурец'],
    ['яблочк', 'яблоко'],
    ['бананчик', 'банан'],
    ['сосиск', 'сосиски'],
    ['котлетк', 'котлета'],
    ['котлет', 'котлета'],
    ['сырник', 'сырники'],
    ['блинчик', 'блины'],
    ['блин', 'блины'],
    ['оладуш', 'оладьи'],
    ['пельмеш', 'пельмени'],
    ['оливье', 'салат оливье'],
    ['цезарь', 'салат цезарь'],
    ['орех', 'грецкий орех'],
    ['орешк', 'грецкий орех'],
    ['семеч', 'семечки'],
    ['гречк', 'гречка'],
    ['овсянк', 'овсянка'],
    ['макарош', 'макароны'],
    ['кофеек', 'кофе'],
    ['чаек', 'чай'],
    ['чаи', 'чай'],
    ['молочк', 'молоко'],
    ['сметанк', 'сметана'],
    ['маслиц', 'масло']
  ];

  var STOP_WORDS = {
    'и': 1, 'в': 1, 'во': 1, 'на': 1, 'с': 1, 'со': 1, 'к': 1, 'по': 1,
    'без': 1, 'из': 1, 'от': 1, 'для': 1, 'под': 1, 'над': 1, 'о': 1,
    'г': 1, 'гр': 1, 'грамм': 1, 'грамма': 1, 'граммов': 1,
    'мл': 1, 'шт': 1, 'штук': 1, 'штуки': 1, 'штучка': 1, 'штучку': 1,
    'кусок': 1, 'куска': 1, 'кусков': 1, 'кусочек': 1, 'кусочка': 1,
    'ломтик': 1, 'ломтика': 1, 'ломтиков': 1,
    'тарелка': 1, 'тарелку': 1, 'тарелки': 1,
    'стакан': 1, 'стакана': 1, 'стаканчик': 1,
    'кружка': 1, 'кружку': 1, 'кружки': 1,
    'чашка': 1, 'чашку': 1, 'чашки': 1,
    'бокал': 1, 'бокала': 1,
    'ложка': 1, 'ложку': 1, 'ложки': 1, 'ложек': 1,
    'чайная': 1, 'чайную': 1, 'столовая': 1, 'столовую': 1, 'ч': 1, 'ст': 1, 'л': 1,
    'горсть': 1, 'горсти': 1, 'пачка': 1, 'пачку': 1, 'пачки': 1, 'порция': 1, 'порции': 1
  };

  function normalizeText(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/[«»"'()]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function replaceSpokenNumbers(str) {
    var tokens = str.split(' ');
    var out = [];
    var i = 0;

    while (i < tokens.length) {
      var w = tokens[i];
      if (w === 'пол' && i + 1 < tokens.length && !/^\d/.test(tokens[i + 1])) {
        out.push('0.5');
        i += 1;
        continue;
      }

      if (HUNDREDS[w] !== undefined || TENS[w] !== undefined || TEENS[w] !== undefined || UNITS[w] !== undefined) {
        var total = 0;
        var consumed = false;

        if (HUNDREDS[w] !== undefined) {
          total += HUNDREDS[w];
          consumed = true;
          i += 1;
          w = tokens[i];
        }
        if (i < tokens.length && TENS[w] !== undefined) {
          total += TENS[w];
          consumed = true;
          i += 1;
          w = tokens[i];
        } else if (i < tokens.length && TEENS[w] !== undefined) {
          total += TEENS[w];
          consumed = true;
          i += 1;
          w = tokens[i];
        }
        if (i < tokens.length && UNITS[w] !== undefined && TEENS[tokens[i - 1]] === undefined) {
          total += UNITS[w];
          consumed = true;
          i += 1;
        }
        if (consumed) {
          out.push(String(total));
          continue;
        }
      }

      out.push(w);
      i += 1;
    }

    return out.join(' ');
  }

  function stripFillers(str) {
    var res = ' ' + str + ' ';
    for (var i = 0; i < FILLER_PHRASES.length; i++) {
      var phrase = FILLER_PHRASES[i];
      res = res.replace(new RegExp('(?:^|\\s)' + phrase + '(?=\\s|$)', 'g'), ' ');
    }
    return res.replace(/\s+/g, ' ').trim();
  }

  function splitIntoChunks(str) {
    var prepared = str
      .replace(/[;\n\r]+/g, ',')
      .replace(/\s+(?:а также|плюс|еще|также)\s+/g, ',')
      .replace(/\s+и\s+/g, ',');

    var rawParts = prepared.split(',');
    var chunks = [];
    for (var i = 0; i < rawParts.length; i++) {
      var part = rawParts[i].replace(/^[.\s-]+|[.\s-]+$/g, '').trim();
      if (part) chunks.push(part);
    }
    return chunks;
  }

  function stemRu(word) {
    if (word.length <= 3) return word;
    return word.replace(/(ами|ями|ого|его|ому|ему|ими|ыми|ою|ею|ой|ей|ий|ый|ая|яя|ое|ее|ые|ие|ов|ев|ей|ам|ям|ах|ях|ом|ем|ую|юю|у|ю|а|я|о|е|ы|и)$/i, '');
  }

  function expandSynonyms(str) {
    var res = str;
    for (var i = 0; i < SYNONYMS.length; i++) {
      if (res.indexOf(SYNONYMS[i][0]) >= 0) {
        res += ' ' + SYNONYMS[i][1];
      }
    }
    return res;
  }

  function tokenizeMeaningful(str) {
    var expanded = expandSynonyms(str);
    var parts = expanded.replace(/[^а-яa-z0-9\s]/g, ' ').split(/\s+/);
    var tokens = [];
    var seen = {};
    for (var i = 0; i < parts.length; i++) {
      var w = parts[i];
      if (!w || /^\d+(?:[.,]\d+)?$/.test(w) || STOP_WORDS[w]) continue;
      var st = stemRu(w);
      if (st.length < 2) st = w;
      if (!seen[st]) {
        seen[st] = true;
        tokens.push({ raw: w, stem: st });
      }
    }
    return tokens;
  }

  function matchFood(chunk, allFoods) {
    var tokens = tokenizeMeaningful(chunk);
    if (tokens.length === 0) return null;

    var cleanChunk = normalizeText(chunk.replace(/\d+(?:[.,]\d+)?/g, ' '));
    var bestFood = null;
    var bestScore = 0;

    for (var i = 0; i < allFoods.length; i++) {
      var food = allFoods[i];
      var normName = normalizeText(food.name);
      var normTags = normalizeText(food.tags || '');
      var foodWords = normName.replace(/[^а-яa-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
      var foodStems = [];
      for (var fw = 0; fw < foodWords.length; fw++) {
        if (!STOP_WORDS[foodWords[fw]]) {
          foodStems.push(stemRu(foodWords[fw]));
        }
      }

      var score = 0;
      var matchedTokens = 0;

      if (cleanChunk === normName) {
        score += 120;
      }

      for (var t = 0; t < tokens.length; t++) {
        var tok = tokens[t];
        var hit = false;
        for (var fs = 0; fs < foodStems.length; fs++) {
          var fst = foodStems[fs];
          if (fst === tok.stem) {
            score += (fs === 0 ? 42 : 30);
            hit = true;
            break;
          }
          if (fst.length >= 3 && tok.stem.length >= 3 && (fst.indexOf(tok.stem) === 0 || tok.stem.indexOf(fst) === 0)) {
            score += (fs === 0 ? 28 : 20);
            hit = true;
            break;
          }
        }
        if (!hit && normTags && normTags.indexOf(tok.stem) >= 0) {
          score += 8;
          hit = true;
        }
        if (hit) matchedTokens += 1;
      }

      if (matchedTokens === 0 || score < 20) continue;

      // Бонус, если все ключевые слова названия совпали, и небольшой штраф за лишние слова в длинном названии
      if (foodStems.length > 0) {
        score += Math.round((matchedTokens / foodStems.length) * 18);
        score -= Math.max(0, foodStems.length - matchedTokens) * 5;
      }

      // Если пользователь ввёл слово "с ...", поощряем совпадения с этим составом (напр. "кофе с молоком")
      if (normName.indexOf(' с ') >= 0 && cleanChunk.indexOf(' с ') >= 0) {
        score += 15;
      }

      if (score > bestScore) {
        bestScore = score;
        bestFood = food;
      }
    }

    return bestFood;
  }

  function extractGrams(chunk, food) {
    var portion = (food && Number(food.portion)) || 100;
    var norm = chunk.replace(/,/g, '.');

    // 1. Явные граммы или миллилитры
    var mGrams = norm.match(/(\d+(?:\.\d+)?)\s*(?:г|гр|грамм|грамма|граммов|мл)\b/i);
    if (mGrams) {
      return Math.max(1, Math.round(parseFloat(mGrams[1])));
    }

    // 2. Явные штуки / куски / порции
    var mPieces = norm.match(/(\d+(?:\.\d+)?)\s*(?:шт|штук|штуки|штучка|штучку|кусок|куска|кусков|кусочек|кусочка|ломтик|ломтика|ломтиков|порц(?:ия|ии|ий))\b/i);
    if (mPieces) {
      return Math.max(1, Math.round(parseFloat(mPieces[1]) * portion));
    }

    // 3. Бытовые меры (с числом перед ними или без числа = 1)
    var measureRules = [
      { re: /(?:(\d+(?:\.\d+)?)\s*)?тарел(?:ка|ку|ки|ок)\b/i, base: 300 },
      { re: /(?:(\d+(?:\.\d+)?)\s*)?(?:стакан(?:а|ов|чик)?|круж(?:ка|ку|ки|ек)|чаш(?:ка|ку|ки|ек)|бокал(?:а|ов)?)\b/i, base: food && food.portion ? food.portion : 250 },
      { re: /(?:(\d+(?:\.\d+)?)\s*)?(?:ч\.?\s*л\.?|чайная\s+ложка|чайную\s+ложку|чайных\s+ложки|чайных\s+ложек)\b/i, base: 10 },
      { re: /(?:(\d+(?:\.\d+)?)\s*)?(?:ст\.?\s*л\.?|столовая\s+ложка|столовую\s+ложку|лож(?:ка|ку|ки|ек))\b/i, base: 20 },
      { re: /(?:(\d+(?:\.\d+)?)\s*)?горст(?:ь|и|ей)\b/i, base: 25 },
      { re: /(?:(\d+(?:\.\d+)?)\s*)?пач(?:ка|ку|ки|ек)\b/i, base: food && food.portion ? food.portion : 180 }
    ];
    for (var i = 0; i < measureRules.length; i++) {
      var mm = norm.match(measureRules[i].re);
      if (mm) {
        var mult = mm[1] ? parseFloat(mm[1]) : 1;
        return Math.max(1, Math.round(mult * measureRules[i].base));
      }
    }

    // 4. Просто число без единицы (если <= 10 — это штуки/порции, если > 10 — граммы)
    var mNum = norm.match(/\b(\d+(?:\.\d+)?)\b/);
    if (mNum) {
      var val = parseFloat(mNum[1]);
      if (val > 0 && val <= 10) {
        return Math.max(1, Math.round(val * portion));
      }
      if (val > 10) {
        return Math.max(1, Math.round(val));
      }
    }

    return portion;
  }

  function calcItemNutrients(food, grams) {
    return {
      food: food,
      grams: grams,
      kcal: Math.round((food.k * grams) / 100),
      protein: Math.round(((food.p * grams) / 100) * 10) / 10,
      fat: Math.round(((food.f * grams) / 100) * 10) / 10,
      carbs: Math.round(((food.c * grams) / 100) * 10) / 10
    };
  }

  function parsePhrase(text, allFoods) {
    var norm = normalizeText(text);
    if (!norm) return { items: [], unmatched: [] };

    var withNums = replaceSpokenNumbers(norm);
    var cleaned = stripFillers(withNums);
    var chunks = splitIntoChunks(cleaned);

    var items = [];
    var unmatched = [];

    for (var i = 0; i < chunks.length; i++) {
      var chunk = chunks[i];
      var food = matchFood(chunk, allFoods || []);
      if (!food) {
        unmatched.push(chunk);
        continue;
      }
      var grams = extractGrams(chunk, food);
      var item = calcItemNutrients(food, grams);
      item.rawChunk = chunk;
      items.push(item);
    }

    return { items: items, unmatched: unmatched };
  }

  global.NUTRITION_VOICE = {
    parsePhrase: parsePhrase,
    calcItemNutrients: calcItemNutrients
  };
})(window);
