(function (global) {
  'use strict';

  var THOUSANDS = {
    'тысяча': 1000, 'тысячу': 1000, 'тысячи': 1000, 'тысяч': 1000, 'тыс': 1000
  };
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
    'ноль': 0, 'нуль': 0,
    'один': 1, 'одна': 1, 'одну': 1, 'одно': 1,
    'два': 2, 'две': 2, 'пару': 2, 'пара': 2,
    'три': 3, 'четыре': 4, 'пять': 5, 'шесть': 6,
    'семь': 7, 'восемь': 8, 'девять': 9,
    'полтора': 1.5, 'полторы': 1.5,
    'половина': 0.5, 'половинка': 0.5
  };

  function normalizeText(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function replaceSpokenNumbers(str) {
    var tokens = str.split(' ');
    var out = [];
    var i = 0;

    function getNumInfo(w) {
      if (!w) return null;
      if (THOUSANDS[w] !== undefined) return { kind: 'thousand', val: THOUSANDS[w], level: 4 };
      if (HUNDREDS[w] !== undefined) return { kind: 'hundred', val: HUNDREDS[w], level: 3 };
      if (TENS[w] !== undefined) return { kind: 'ten', val: TENS[w], level: 2 };
      if (TEENS[w] !== undefined) return { kind: 'teen', val: TEENS[w], level: 1 };
      if (UNITS[w] !== undefined) return { kind: 'unit', val: UNITS[w], level: 1 };
      return null;
    }

    while (i < tokens.length) {
      var info = getNumInfo(tokens[i]);
      if (!info) {
        out.push(tokens[i]);
        i += 1;
        continue;
      }

      var total = 0;
      var part = 0;
      var lastLevel = 99;
      var hasAny = false;

      while (i < tokens.length) {
        var cur = getNumInfo(tokens[i]);
        if (!cur) break;

        if (cur.kind === 'thousand') {
          if (hasAny && total > 0 && part === 0) break;
          if (part === 0) part = 1;
          total += part * 1000;
          part = 0;
          lastLevel = 4;
          hasAny = true;
          i += 1;
          continue;
        }

        if (hasAny && cur.level >= lastLevel) {
          break;
        }

        part += cur.val;
        lastLevel = cur.level;
        hasAny = true;
        i += 1;
      }

      var finalVal = total + part;
      // Если сразу за цифровым числом идёт «тысячи» (напр. «1.5 тысячи»)
      if (i < tokens.length && THOUSANDS[tokens[i]] !== undefined) {
        finalVal *= 1000;
        i += 1;
      }
      out.push(String(finalVal));
    }

    // Дополнительно: «2.5 тысячи» или «2 тыс»
    return out.join(' ').replace(/(\d+(?:\.\d+)?)\s*(?:тысяч[иау]?|тыс\.?)\b/gi, function (_, n) {
      return String(Math.round(parseFloat(n) * 1000));
    });
  }

  function capitalizeFirst(str) {
    var s = String(str || '').trim();
    if (!s) return '';
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function formatRuPhone(raw) {
    var d = String(raw || '').replace(/[^\d]/g, '');
    if (d.length === 11 && (d.charAt(0) === '8' || d.charAt(0) === '7')) {
      d = '7' + d.slice(1);
    } else if (d.length === 10 && d.charAt(0) === '9') {
      d = '7' + d;
    } else {
      return String(raw || '').trim();
    }
    return '+7 (' + d.slice(1, 4) + ') ' + d.slice(4, 7) + '-' + d.slice(7, 9) + '-' + d.slice(9, 11);
  }

  function extractPhoneFromText(str) {
    var re = /(?:(?:номер\s+телефона|телефон|тел\.?|номер)\s*[:\-]?\s*)?((?:\+?7|8)(?:[\s\-()]*\d){10}|9(?:[\s\-()]*\d){9})(?!\d)/i;
    var m = str.match(re);
    if (!m) return { phone: '', rest: str };
    var formatted = formatRuPhone(m[1]);
    var rest = str.replace(m[0], ', ');
    return { phone: formatted, rest: rest };
  }

  function stemRu(word) {
    if (word.length <= 3) return word;
    return word.replace(/(ами|ями|ого|его|ому|ему|ими|ыми|ою|ею|ой|ей|ий|ый|ая|яя|ое|ее|ые|ие|ов|ев|ей|ам|ям|ах|ях|ом|ем|ую|юю|у|ю|а|я|о|е|ы|и)$/i, '');
  }

  function mapUnit(rawUnit) {
    var u = normalizeText(rawUnit);
    if (!u) return 'шт';
    if (/^(м2|кв|квадрат)/i.test(u)) return 'м²';
    if (/^(м|метр|мп|погон)/i.test(u)) return 'м.п.';
    if (/^(час)/i.test(u)) return 'час';
    if (/^(услуг)/i.test(u)) return 'услуга';
    return 'шт';
  }

  function findBestPriceMatch(chunk, priceList) {
    if (!Array.isArray(priceList) || priceList.length === 0) return null;
    var clean = normalizeText(chunk).replace(/\d+(?:[.,]\d+)?/g, ' ');
    var words = clean.replace(/[^а-яa-z0-9\s]/g, ' ').split(/\s+/).filter(function (w) {
      return w.length >= 3;
    });
    if (words.length === 0) return null;

    var best = null;
    var bestScore = 0;

    for (var i = 0; i < priceList.length; i++) {
      var item = priceList[i];
      var pWords = normalizeText(item.name).replace(/[^а-яa-z0-9\s]/g, ' ').split(/\s+/).filter(function (w) {
        return w.length >= 3;
      });
      var score = 0;
      var hits = 0;

      for (var w = 0; w < words.length; w++) {
        var ws = stemRu(words[w]);
        for (var pw = 0; pw < pWords.length; pw++) {
          var pws = stemRu(pWords[pw]);
          if (ws === pws) {
            score += 30;
            hits += 1;
            break;
          } else if (ws.length >= 3 && pws.length >= 3 && (ws.indexOf(pws) === 0 || pws.indexOf(ws) === 0)) {
            score += 20;
            hits += 1;
            break;
          }
        }
      }

      if (hits > 0 && score >= 25 && score > bestScore) {
        bestScore = score;
        best = item;
      }
    }

    return best;
  }

  function cleanWorkName(str) {
    return capitalizeFirst(
      str
        .replace(/^(?:сделал|сделано|выполнил|работа|работы|услуга)\s*[:\-]?\s*/i, '')
        .replace(/\b(?:рублей|рубля|рубль|руб|р\.?|стоимостью|ценой|на сумму|сумма|вышло|итого)\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .replace(/^[,\s.\-:]+|[,\s.\-:]+$/g, '')
    );
  }

  function parseSingleFieldValue(field, rawText) {
    var norm = normalizeText(rawText);
    if (!norm) return field === 'work' ? { work: '', price: null } : '';

    if (field === 'name') {
      var n = norm.replace(/^(?:имя|клиент|заказчик|зовут)\s*[:\-]?\s*/i, '').replace(/^[,\s.\-]+|[,\s.\-]+$/g, '');
      return capitalizeFirst(n);
    }

    if (field === 'phone') {
      var withDigits = replaceSpokenNumbers(norm);
      var ext = extractPhoneFromText(withDigits);
      if (ext.phone) return ext.phone;
      var digits = withDigits.replace(/[^\d]/g, '');
      return digits ? formatRuPhone(digits) : norm;
    }

    if (field === 'address') {
      var addr = norm.replace(/^(?:адрес|объект)\s*[:\-]?\s*/i, '').replace(/^[,\s.\-]+|[,\s.\-]+$/g, '');
      return capitalizeFirst(addr);
    }

    if (field === 'sum') {
      var sDigits = replaceSpokenNumbers(norm);
      var m = sDigits.match(/(\d+(?:[.,]\d+)?)/);
      return m ? String(Math.round(parseFloat(m[1].replace(',', '.')))) : '';
    }

    if (field === 'work') {
      var wDigits = replaceSpokenNumbers(norm);
      var wClean = wDigits.replace(/^(?:сделал|сделано|выполнил|работа|работы|услуга)\s*[:\-]?\s*/i, '');
      var mPrice = wClean.match(/(?:на\s+сумму|сумма|стоимостью|ценой|за)?\s*(\d+(?:[.,]\d+)?)\s*(?:руб(?:лей|ля|ль)?|р\.?)?\s*$/i);
      if (mPrice && wClean.replace(mPrice[0], '').trim().length >= 3) {
        return {
          work: cleanWorkName(wClean.replace(mPrice[0], '')),
          price: Math.round(parseFloat(mPrice[1].replace(',', '.')))
        };
      }
      return { work: cleanWorkName(wClean), price: null };
    }

    return norm;
  }

  function isLikelyStandaloneName(seg) {
    if (/\d/.test(seg)) return false;
    var words = seg.split(/\s+/).filter(Boolean);
    if (words.length === 0 || words.length > 2) return false;
    for (var i = 0; i < words.length; i++) {
      if (!/^[а-яa-z-]{2,}$/i.test(words[i])) return false;
    }
    var stopRe = /\b(?:адрес|объект|улица|проспект|переулок|бульвар|шоссе|сделал|сделано|выполнил|работа|работы|услуга|замена|установка|монтаж|ремонт|вскрытие|врезка|регулировка|поменял|заменил|установил|починил|материал|запчасть|бензин|дорога|проезд|парковка|сумма|итого|руб|рублей)\b/i;
    return !stopRe.test(seg);
  }

  function parseMasterSpeech(text, priceList) {
    var norm = normalizeText(text);
    if (!norm) {
      return { clientName: '', clientPhone: '', address: '', works: [], materials: [], unmatched: [], totalSum: 0 };
    }

    var prepared = replaceSpokenNumbers(norm);
    var phoneRes = extractPhoneFromText(prepared);
    prepared = phoneRes.rest;

    // Умные разделители для слитной речи без запятых
    prepared = prepared
      .replace(/[;\n\r]+/g, ',')
      .replace(/\s+(?:а также|плюс|еще|также)\s+/g, ',')
      .replace(/((?:квартира|кв\.?|подъезд|этаж|дом)\s*\d+[а-яa-z]?)\s+(?=[а-яa-z])/gi, '$1, ')
      .replace(/(\d+(?:[.,]\d+)?\s*(?:руб(?:лей|ля|ль)?|р\.?))\s+(?=[а-яa-z])/gi, '$1, ')
      .replace(/\s+(?=(?:имя|клиент|заказчик|зовут)\b)/gi, ', ')
      .replace(/\s+(?=(?:адрес|объект)\b)/gi, ', ')
      .replace(/\s+(?=(?:сделал|сделано|выполнил|работа|работы|услуга)\b)/gi, ', ')
      .replace(/\s+(?=(?:сумма|итого|стоимость|вышло|взял|оплата|чек)\b)/gi, ', ')
      .replace(/\s+(?=(?:материал(?:ы)?|запчасть|деталь|купил|бензин|дорога|проезд|парковка|расходник|личный расход|мой расход|расход мастера)\b)/gi, ', ')
      .replace(/\s+и\s+(?=(?:клиент|заказчик|имя|адрес|улица|ул\.|проспект|материал|бензин|дорога|проезд|парковка|расход|установка|замена|монтаж|врезка|вскрытие|ремонт|сборка|укладка|поклейка|покраска|\d))/gi, ', ');

    // Если после имени сразу пошла улица/проспект без слова «адрес»
    prepared = prepared.replace(/([^,])\s+(?=(?:улица|ул\.?|проспект|пр-т|переулок|пер\.?|бульвар|шоссе|проезд|микрорайон|мкр\.?|площадь|пл\.?)\s+[а-яa-z])/gi, '$1, ');
    // Если после имени/адреса сразу пошло слово работы (напр. «замена замка...» или «поменял смеситель...»)
    prepared = prepared.replace(/([^,])\s+(?=(?:поменял|заменил|установил|починил|отремонтировал|вскрыл|врезал|собрал|уложил|поклеил|подключил|покрасил|замена|установка|монтаж|демонтаж|врезка|вскрытие|ремонт|регулировка|сборка|укладка|поклейка|покраска|диагностика|чистка|прочистка|навеска|подключение)\b)/gi, '$1, ');

    var rawSegments = prepared.split(',');
    var result = {
      clientName: '',
      clientPhone: phoneRes.phone || '',
      address: '',
      works: [],
      materials: [],
      unmatched: [],
      totalSum: 0
    };
    var standaloneSum = null;
    var pendingWorks = [];

    for (var i = 0; i < rawSegments.length; i++) {
      var seg = rawSegments[i].replace(/^[.\s\-:]+|[.\s\-:]+$/g, '').trim();
      if (!seg) continue;

      // 1. Телефон (резервная проверка, если не вырезали на первом шаге)
      var digitsOnly = seg.replace(/[^\d]/g, '');
      if (!result.clientPhone && digitsOnly.length >= 10 && digitsOnly.length <= 11 && /^(?:\+?7|8|9)/.test(seg.replace(/^(?:телефон|тел\.?|номер)\s*[:\-]?\s*/i, ''))) {
        result.clientPhone = formatRuPhone(digitsOnly);
        continue;
      }

      // 2. Имя / Клиент / Заказчик
      var mClient = seg.match(/^(?:имя|клиент|заказчик|зовут)\s*[:\-]?\s*(.+)$/i);
      if (mClient) {
        result.clientName = capitalizeFirst(mClient[1]);
        continue;
      }

      // 3. Адрес
      if (/^(?:адрес|объект)\b/i.test(seg) || /\b(?:улица|ул\.?|проспект|пр-т|переулок|пер\.?|бульвар|шоссе|проезд|микрорайон|мкр\.?|площадь|пл\.?|квартира|кв\.?)\b/i.test(seg)) {
        var addr = seg.replace(/^(?:адрес|объект)\s*[:\-]?\s*/i, '').trim();
        result.address = result.address ? (result.address + ', ' + capitalizeFirst(addr)) : capitalizeFirst(addr);
        continue;
      }

      // 4. Отдельно продиктованная сумма («сумма 2800 рублей», «итого 3500»)
      var mStandSum = seg.match(/^(?:сумма|итого|всего|стоимость|цена|вышло|взял|оплата|чек)?\s*(?:на\s+)?(\d+(?:[.,]\d+)?)\s*(?:руб(?:лей|ля|ль)?|р\.?)?$/i);
      if (mStandSum) {
        standaloneSum = Math.round(parseFloat(mStandSum[1].replace(',', '.')));
        continue;
      }

      // 5. Личный расход мастера (бензин, дорога, парковка, расходники)
      if (/\b(?:бензин|дорога|проезд|парковка|расходник|личный расход|мой расход|расход мастера)\b/i.test(seg)) {
        var mCost = seg.match(/(\d+(?:[.,]\d+)?)\s*(?:руб(?:лей|ля|ль)?|р\.?)?\s*$/i);
        var mCostAny = mCost || seg.match(/(\d+(?:[.,]\d+)?)/);
        if (mCostAny) {
          var costVal = Math.round(parseFloat(mCostAny[1].replace(',', '.')));
          var titleExp = cleanWorkName(seg.replace(mCostAny[0], ''));
          result.materials.push({
            name: titleExp || 'Дорога / расход мастера',
            cost: costVal,
            billClient: false
          });
          continue;
        }
      }

      // 6. Материал (в счёт клиенту)
      var mMat = seg.match(/^(?:материал(?:ы)?|запчасть|запчасти|деталь|купил)\s+(.+)$/i);
      if (mMat) {
        var matBody = mMat[1];
        var mMatCost = matBody.match(/(\d+(?:[.,]\d+)?)\s*(?:руб(?:лей|ля|ль)?|р\.?)?\s*$/i) || matBody.match(/(\d+(?:[.,]\d+)?)/);
        if (mMatCost) {
          var matSum = Math.round(parseFloat(mMatCost[1].replace(',', '.')));
          var matName = cleanWorkName(matBody.replace(mMatCost[0], ''));
          result.materials.push({
            name: matName || 'Материалы',
            cost: matSum,
            billClient: true
          });
          continue;
        }
      }

      // 7. Если первый короткий сегмент похож просто на имя (напр. «Алексей, 8910...»)
      if (!result.clientName && !result.address && result.works.length === 0 && pendingWorks.length === 0 && isLikelyStandaloneName(seg)) {
        result.clientName = capitalizeFirst(seg);
        continue;
      }

      var workSeg = seg.replace(/^(?:сделал|сделано|выполнил|работа|работы|услуга)\s*[:\-]?\s*/i, '').trim();
      if (!workSeg) continue;

      // 8. Работа: «кол-во [ед.] по цена»
      var mQtyPrice = workSeg.match(/(\d+(?:[.,]\d+)?)\s*(шт(?:ук[иа]?)?|м2|кв\.?\s*м\.?|квадрат\w*|м\.?\s*п\.?|метр\w*|м|час(?:а|ов)?|услуг\w*)?\s+по\s+(\d+(?:[.,]\d+)?)\s*(?:руб(?:лей|ля|ль)?|р\.?)?/i);
      if (mQtyPrice) {
        var qty = parseFloat(mQtyPrice[1].replace(',', '.'));
        var unit = mapUnit(mQtyPrice[2] || 'шт');
        var price = Math.round(parseFloat(mQtyPrice[3].replace(',', '.')));
        var wName = cleanWorkName(workSeg.replace(mQtyPrice[0], ''));
        if (!wName) {
          var matchedP = findBestPriceMatch(workSeg, priceList);
          wName = matchedP ? matchedP.name : 'Работа мастера';
        }
        result.works.push({ name: wName, qty: qty, unit: unit, price: price });
        continue;
      }

      // 9. Работа: «название + цена»
      var mSimplePrice = workSeg.match(/(\d+(?:[.,]\d+)?)\s*(?:руб(?:лей|ля|ль)?|р\.?)?\s*$/i);
      if (mSimplePrice && workSeg.replace(mSimplePrice[0], '').trim().length >= 3) {
        var sPrice = Math.round(parseFloat(mSimplePrice[1].replace(',', '.')));
        var sName = cleanWorkName(workSeg.replace(mSimplePrice[0], ''));
        result.works.push({ name: sName, qty: 1, unit: 'услуга', price: sPrice });
        continue;
      }

      // 10. Описание работы без указанной цены (позже привяжем к отдельной сумме или к прайсу)
      pendingWorks.push(workSeg);
    }

    // Распределяем pendingWorks и standaloneSum
    if (standaloneSum !== null && standaloneSum >= 0) {
      if (pendingWorks.length > 0) {
        var firstWorkName = cleanWorkName(pendingWorks.shift());
        result.works.push({ name: firstWorkName || 'Выполненная работа', qty: 1, unit: 'услуга', price: standaloneSum });
      } else if (result.works.length > 0) {
        var attached = false;
        for (var wIdx = 0; wIdx < result.works.length; wIdx++) {
          if (!result.works[wIdx].price) {
            result.works[wIdx].price = standaloneSum;
            attached = true;
            break;
          }
        }
        if (!attached && result.works.length === 1 && standaloneSum > 0) {
          result.works[0].qty = 1;
          result.works[0].price = standaloneSum;
        }
      } else {
        result.works.push({ name: 'Выполненная работа', qty: 1, unit: 'услуга', price: standaloneSum });
      }
    }

    for (var pw = 0; pw < pendingWorks.length; pw++) {
      var segW = pendingWorks[pw];
      var priceItem = findBestPriceMatch(segW, priceList);
      if (priceItem) {
        var mCount = segW.match(/\b(\d+(?:[.,]\d+)?)\b/);
        var pQty = mCount ? parseFloat(mCount[1].replace(',', '.')) : 1;
        result.works.push({
          name: priceItem.name,
          qty: pQty,
          unit: priceItem.unit || 'шт',
          price: Number(priceItem.price) || 0
        });
      } else {
        var cleanedOnly = cleanWorkName(segW);
        if (cleanedOnly.length >= 2) {
          result.works.push({ name: cleanedOnly, qty: 1, unit: 'услуга', price: 0 });
        } else {
          result.unmatched.push(segW);
        }
      }
    }

    var sumWorks = 0;
    for (var s = 0; s < result.works.length; s++) {
      sumWorks += Math.round((Number(result.works[s].qty) || 0) * (Number(result.works[s].price) || 0));
    }
    result.totalSum = sumWorks;

    return result;
  }

  global.MASTER_VOICE = {
    parseMasterSpeech: parseMasterSpeech,
    parseSingleFieldValue: parseSingleFieldValue,
    formatRuPhone: formatRuPhone
  };
})(window);
