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
    var preparedHalf = String(str || '').replace(/\s+с\s+половиной(?=$|[^а-яёa-z0-9])/gi, ' половина');
    var tokens = preparedHalf.split(' ');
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

    // Дополнительно: «две с половиной тысячи», «2.5 тысячи» или «2 тыс»
    return out.join(' ')
      .replace(/(\d+)\s+с\s+половиной(?=$|[^а-яёa-z0-9])/gi, '$1.5')
      .replace(/(\d+(?:[.,]\d+)?)\s*(?:тысяч[иау]?|тыс\.?)(?=$|[^а-яёa-z0-9])/gi, function (_, n) {
        return String(Math.round(parseFloat(String(n).replace(',', '.')) * 1000));
      });
  }

  var MAX_REASONABLE_PRICE = 9999999;

  function mergeSpacedThousands(str) {
    return String(str || '').replace(/(^|[^\d\-])(\d{1,3})\s(\d{3})(?=$|[^\d\-])/g, '$1$2$3');
  }

  function capitalizeFirst(str) {
    var s = String(str || '').trim();
    if (!s) return '';
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function capitalizeName(str) {
    var s = String(str || '').trim();
    if (!s) return '';
    var parts = s.split(/\s+/);
    for (var i = 0; i < parts.length; i++) {
      parts[i] = capitalizeFirst(parts[i]);
    }
    return parts.join(' ');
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
    var re = /(?:(?:номер\s+телефона|телефон|тел\.?|номер)\s*[:\-]?\s*)?((?:(?:плюс\s*|\+?)7|8)(?:[\s\-(),]*\d){10}|9(?:[\s\-(),]*\d){9})(?!\d)/i;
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
        .replace(/^(?:сделал|сделано|выполнил|делал|работа|работы|услуга|услуги|надо|нужно|требуется|задача)\s*[:\-]?\s*/i, '')
        .replace(/(^|[^а-яёa-z0-9])(?:рублей|рубля|рубль|руб|р\.?|стоимостью|ценой|на сумму|сумма|вышло|итого)(?=$|[^а-яёa-z0-9])/gi, '$1 ')
        .replace(/\s+/g, ' ')
        .replace(/^[,\s.\-:]+|[,\s.\-:]+$/g, '')
    );
  }

  function parseSingleFieldValue(field, rawText) {
    var norm = normalizeText(rawText);
    if (!norm) return field === 'work' ? { work: '', price: null } : '';

    if (field === 'name') {
      var n = norm.replace(/^(?:имя|клиент|заказчик|зовут)\s*[:\-]?\s*/i, '').replace(/^[,\s.\-]+|[,\s.\-]+$/g, '');
      return capitalizeName(n);
    }

    if (field === 'phone') {
      var withDigits = replaceSpokenNumbers(norm);
      var ext = extractPhoneFromText(withDigits);
      if (ext.phone) return ext.phone;
      var digits = withDigits.replace(/[^\d]/g, '');
      return digits ? formatRuPhone(digits) : norm;
    }

    if (field === 'address') {
      var aDigits = replaceSpokenNumbers(norm);
      var addr = aDigits.replace(/^(?:адрес|объект)\s*[:\-]?\s*/i, '').replace(/^[,\s.\-]+|[,\s.\-]+$/g, '');
      return capitalizeFirst(addr);
    }

    if (field === 'sum') {
      var sDigits = mergeSpacedThousands(replaceSpokenNumbers(norm));
      var m = sDigits.match(/(\d+(?:[.,]\d+)?)/);
      if (!m) return '';
      var sVal = Math.round(parseFloat(m[1].replace(',', '.')));
      return (sVal >= 0 && sVal <= MAX_REASONABLE_PRICE) ? String(sVal) : '';
    }

    if (field === 'work') {
      var wDigits = mergeSpacedThousands(replaceSpokenNumbers(norm));
      var wClean = wDigits.replace(/^(?:сделал|сделано|выполнил|делал|работа|работы|услуга|услуги|надо|нужно|требуется|задача)\s*[:\-]?\s*/i, '');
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
      if (!/^[а-яёa-z-]{2,}$/i.test(words[i])) return false;
    }
    var stopRe = /(?:^|[^а-яёa-z0-9])(?:адрес|объект|улица|проспект|переулок|бульвар|шоссе|дом|корпус|строение|квартира|подъезд|этаж|сделал|сделано|выполнил|работа|работы|услуга|замена|установка|монтаж|ремонт|вскрытие|врезка|регулировка|поменял|заменил|установил|починил|материал|запчасть|бензин|дорога|проезд|парковка|сумма|итого|руб|рублей)(?=$|[^а-яёa-z0-9])/i;
    return !stopRe.test(seg);
  }

  function isAddressSegment(seg) {
    if (/^(?:адрес|объект)(?=$|[^а-яёa-z0-9])/i.test(seg)) return true;
    var addrWordRe = /(?:^|[^а-яёa-z0-9])(?:улица|ул\.?|проспект|пр-т|пр\.|переулок|пер\.?|бульвар|бул\.?|б-р|шоссе|микрорайон|мкр\.?|площадь|пл\.?|набережная|наб\.?|аллея|тракт|тупик|дом|д\.\s*\d|корпус|корп\.?|к\.\s*\d|строение|стр\.?|квартира|кв\.?|подъезд|этаж|офис|оф\.?|литера|лит\.?|город|г\.\s*[а-яё]|поселок|пос\.?|деревня|дер\.?|село)(?=$|[^а-яёa-z0-9])/i;
    if (addrWordRe.test(seg)) return true;
    if (/(?:[а-яё-]+\s+проезд|проезд\s+[а-яё-]+)/i.test(seg) && !/^проезд\s+\d+(?:[.,]\d+)?\s*(?:руб|р\.?|$)/i.test(seg)) {
      return true;
    }
    return false;
  }

  function isLikelyImplicitAddress(seg, result, priceList) {
    if (result.address) return false;
    if (/(?:^|[^а-яёa-z0-9])(?:руб(?:лей|ля|ль)?|р\.|тыс|сумм|итого|стоимост|цен|оплат|взял|чек)(?=$|[^а-яёa-z0-9])/i.test(seg)) {
      return false;
    }
    if (/(?:^|[^а-яёa-z0-9])(?:сделал|сделано|выполнил|делал|работа|работы|услуга|услуги|надо|нужно|требуется|задача|поменял|поменять|заменил|заменить|установил|установить|поставил|поставить|починил|починить|отремонтировал|отремонтировать|отрегулировал|отрегулировать|вскрыл|вскрыть|открыл|открыть|открытие|врезал|врезать|собрал|собрать|уложил|уложить|поклеил|поклеить|подключил|подключить|покрасил|покрасить|смазал|смазать|смазка|снял|снять|снятие|подтянул|подтянуть|перекодировал|перекодировка|проверил|проверить|замена|установка|монтаж|демонтаж|врезка|вскрытие|ремонт|регулировка|сборка|укладка|поклейка|покраска|диагностика|чистка|прочистка|навеска|подключение|выезд|вызов|консультация|дубликат|замок|личинка|цилиндр|ручка|доводчик|петли|смеситель|розетка|кран|унитаз|раковина|материал|запчасть|деталь|купил|бензин|дорога|проезд|парковка|расходник|расход)(?=$|[^а-яёa-z0-9])/i.test(seg)) {
      return false;
    }
    if (findBestPriceMatch(seg, priceList)) return false;

    var m = seg.match(/^([а-яёa-z0-9][а-яёa-z0-9\s\-]{1,40})\s+(\d{1,3}(?:[\/\-]\d{1,3})?[а-яёa-z]?)(?:\s+(?:кв\.?|квартира|подъезд|этаж|корп\.?|корпус|стр\.?|строение)\s*\d+[а-яёa-z]?)?$/i);
    if (!m) return false;
    var streetPart = m[1];
    if (!/[а-яёa-z]{2,}/i.test(streetPart)) return false;
    var houseStr = m[2];
    var leadNum = parseInt(houseStr, 10);
    var hasModifier = /[а-яёa-z\/\-]/i.test(houseStr);
    return hasModifier || (leadNum >= 1 && leadNum <= 350);
  }

  function parseMasterSpeech(text, priceList) {
    var norm = normalizeText(text);
    if (!norm) {
      return { clientName: '', clientPhone: '', address: '', works: [], materials: [], unmatched: [], totalSum: 0 };
    }

    var prepared = replaceSpokenNumbers(norm);
    var phoneRes = extractPhoneFromText(prepared);
    prepared = mergeSpacedThousands(phoneRes.rest)
      .replace(/((?:дом|д\.?|квартира|кв\.?|корпус|корп\.?|строение|стр\.?|подъезд|этаж|офис|оф\.?))\s+(?:номер|№)\s*(\d)/gi, '$1 $2');

    var abbrDotRe = /^(?:ул|пр|пер|бул|мкр|пл|наб|д|к|кв|корп|стр|оф|лит|г|пос|дер|тел|тыс|руб|р|м|шт)$/i;
    prepared = prepared.replace(/([а-яёa-z0-9-]+)\.\s+(?=[а-яёa-z0-9])/gi, function (full, word) {
      if (abbrDotRe.test(word)) return full;
      return word + ', ';
    });

    // Умные разделители для слитной речи без запятых
    prepared = prepared
      .replace(/[;\n\r]+/g, ',')
      .replace(/\s+(?:а также|плюс|еще|также)\s+/g, ',')
      .replace(/((?:квартира|кв\.?|подъезд|этаж|дом|корпус|корп\.?|строение|стр\.?|офис|оф\.?)\s*\d+(?:[\/\-]\d+)?[а-яёa-z]?)\s+(?!(?:дом|д\.|корпус|корп\.?|строение|стр\.?|квартира|кв\.?|подъезд|этаж|офис|оф\.?|литера|лит\.?)(?=$|[^а-яёa-z0-9]))(?=[а-яёa-z])/gi, '$1, ')
      .replace(/(\d+(?:[.,]\d+)?\s*(?:руб(?:лей|ля|ль)?|р\.?))\s+(?=[а-яёa-z])/gi, '$1, ')
      .replace(/\s+(?=(?:имя|клиент|заказчик|зовут)(?=$|[^а-яёa-z0-9]))/gi, ', ')
      .replace(/\s+(?=(?:адрес|объект)(?=$|[^а-яёa-z0-9]))/gi, ', ')
      .replace(/\s+(?=(?:сделал|сделано|выполнил|делал|работа|работы|услуга|услуги|надо|нужно|требуется|задача)(?=$|[^а-яёa-z0-9]))/gi, ', ')
      .replace(/\s+(?=(?:сумма|итого|стоимость|вышло|взял|оплата|чек)(?=$|[^а-яёa-z0-9]))/gi, ', ')
      .replace(/\s+(?=(?:материал(?:ы)?|запчасть|деталь|купил|бензин|дорога|проезд|парковка|расходник|личный расход|мой расход|расход мастера)(?=$|[^а-яёa-z0-9]))/gi, ', ')
      .replace(/\s+и\s+(?=(?:клиент|заказчик|имя|адрес|улица|ул\.|проспект|материал|бензин|дорога|проезд|парковка|расход|установка|замена|монтаж|врезка|вскрытие|ремонт|сборка|укладка|поклейка|покраска|\d))/gi, ', ');

    // Если после имени сразу пошла улица/проспект без слова «адрес»
    prepared = prepared.replace(/([^,])\s+(?=(?:улица|ул\.?|проспект|пр-т|переулок|пер\.?|бульвар|шоссе|микрорайон|мкр\.?|площадь|пл\.?|набережная|наб\.?)\s+[а-яёa-z])/gi, '$1, ');
    // Если после имени/адреса сразу пошло слово работы (напр. «замена замка...» или «поменял смеситель...»)
    prepared = prepared.replace(/([^,])\s+(?=(?:поменял|поменять|заменил|заменить|установил|установить|поставил|поставить|починил|починить|отремонтировал|отремонтировать|отрегулировал|отрегулировать|вскрыл|вскрыть|открыл|открыть|открытие|врезал|врезать|собрал|собрать|уложил|уложить|поклеил|поклеить|подключил|подключить|покрасил|покрасить|смазал|смазать|смазка|снял|снять|снятие|подтянул|подтянуть|перекодировал|перекодировка|проверил|проверить|замена|установка|монтаж|демонтаж|врезка|вскрытие|ремонт|регулировка|сборка|укладка|поклейка|покраска|диагностика|чистка|прочистка|навеска|подключение|выезд|вызов|консультация|дубликат)(?=$|[^а-яёa-z0-9]))/gi, '$1, ');
    // Если в неявном адресе (без слова «улица/дом») после номера дома сразу пошла услуга с ценой («Ленина 14 переделка кармана 1800»)
    prepared = prepared.replace(/((?:^|,)\s*[а-яёa-z0-9][а-яёa-z0-9\s\-]{1,40}\s+\d{1,3}(?:[\/\-]\d{1,3})?[а-яёa-z]?(?:\s+(?:дом|д\.?|корпус|корп\.?|строение|стр\.?|квартира|кв\.?|подъезд|этаж|офис|оф\.?)\s*\d+[а-яёa-z]?)*)\s+(?!(?:дом|д\.|корп|корпус|стр|строение|кв|квартира|подъезд|этаж|офис|оф\.|лит|литера|руб|р\.|сумма|итого|тыс|шт|штук|по|м2|кв\.?\s*м|час|услуг)(?=$|[^а-яёa-z0-9]))([а-яёa-z][а-яёa-z\s\-]{2,}?\s+\d{2,7}(?:\s*(?:руб(?:лей|ля|ль)?|р\.?))?)(?=$|,)/gi, '$1, $2');
    // Если после неявного адреса без слова «улица/дом» сразу идёт сумма без названия услуги («Пушкина 12 3500»)
    prepared = prepared.replace(/((?:^|,)\s*[а-яёa-z][а-яёa-z\s\-]{1,35}\s+\d{1,3}(?:[\/\-]\d{1,3})?[а-яёa-z]?)\s+(\d{3,7}(?:\s*(?:руб(?:лей|ля|ль)?|р\.?))?)(?=$|,)/gi, function (full, left, right) {
      var num = parseInt(right, 10);
      if (num >= 500 && !/(?:дом|д\.?|кв\.?|квартира|корп\.?|корпус|стр\.?|строение|оф\.?|офис|подъезд|этаж)\s*$/i.test(left)) {
        return left + ', ' + right;
      }
      return full;
    });

    // Если после обрывка цифр (телефона без кода/одной цифры) сразу идёт имя или услуга («Андрей 9306-50-05 вскрытие замка 2500»)
    prepared = prepared
      .replace(/([^\d,\s-])\s+(?=\d{2,6}(?:-\d{2,4}){1,3}(?=$|\s|,))/g, '$1, ')
      .replace(/(\d{2,6}(?:-\d{2,4}){1,3})\s+(?=[а-яёa-z])/gi, '$1, ');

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
    var prevWasAddress = false;

    for (var i = 0; i < rawSegments.length; i++) {
      var seg = rawSegments[i].replace(/^[.\s\-:]+|[.\s\-:]+$/g, '').trim();
      if (!seg) continue;

      // Если в предыдущем сегменте была улица без номера дома, а в этом — сразу номер дома («улица Ленина, 15»)
      if (prevWasAddress && result.address && !/\d/.test(result.address) && /^\d{1,3}(?:[\/\-]\d{1,3})?[а-яёa-z]?$/i.test(seg)) {
        result.address = result.address + ', ' + seg;
        prevWasAddress = true;
        continue;
      }

      // 1. Телефон (резервная проверка, если не вырезали на первом шаге)
      var digitsOnly = seg.replace(/[^\d]/g, '');
      if (!result.clientPhone && digitsOnly.length >= 10 && digitsOnly.length <= 11 && /^(?:\+?7|8|9)/.test(seg.replace(/^(?:телефон|тел\.?|номер)\s*[:\-]?\s*/i, ''))) {
        result.clientPhone = formatRuPhone(digitsOnly);
        prevWasAddress = false;
        continue;
      }

      // 2. Имя / Клиент / Заказчик
      var mClient = seg.match(/^(?:имя|клиент|заказчик|зовут)\s*[:\-]?\s*(.+)$/i);
      if (mClient) {
        result.clientName = capitalizeName(mClient[1]);
        prevWasAddress = false;
        continue;
      }

      // 3. Адрес (явный с адресным словом или неявный вида «Ленина 14»)
      if (isAddressSegment(seg) || isLikelyImplicitAddress(seg, result, priceList)) {
        var addr = seg.replace(/^(?:адрес|объект)\s*[:\-]?\s*/i, '').trim();
        var mAddrWorkTail = addr.match(/^(.+?\s+\d{1,3}(?:[\/\-]\d{1,3})?[а-яёa-z]?(?:\s+(?:дом|д\.?|корпус|корп\.?|строение|стр\.?|квартира|кв\.?|подъезд|этаж|офис|оф\.?)\s*\d+[а-яёa-z]?)*)\s+([а-яёa-z][а-яёa-z0-9\s\-]{2,}?)\s+(\d{2,7})(?:\s*(?:руб(?:лей|ля|ль)?|р\.?))?$/i);
        var addrWorkExcluded = mAddrWorkTail && /^(?:дом|д\.|корп|стр|кв|квартира|подъезд|этаж|офис|лит|лет|января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря|года|линия|квартал|микрорайон)(?=$|[^а-яёa-z0-9])/i.test(mAddrWorkTail[2]);
        if (mAddrWorkTail && !addrWorkExcluded) {
          addr = mAddrWorkTail[1].trim();
          var workPartTitle = cleanWorkName(mAddrWorkTail[2]);
          var workPartPrice = Math.round(parseFloat(mAddrWorkTail[3]));
          if (workPartPrice <= MAX_REASONABLE_PRICE) {
            if (workPartTitle) {
              result.works.push({ name: workPartTitle, qty: 1, unit: 'услуга', price: workPartPrice });
            } else {
              standaloneSum = workPartPrice;
            }
          }
        } else {
          var mAddrRubSum = addr.match(/(?:^|\s)(?:сумма|итого|цена|стоимость|вышло|взял|оплата|за)?\s*(\d+(?:[.,]\d+)?)\s*(?:руб(?:лей|ля|ль)?|р\.?)\s*$/i);
          if (mAddrRubSum && addr.replace(mAddrRubSum[0], '').trim().length >= 3) {
            var parsedAddrRub = Math.round(parseFloat(mAddrRubSum[1].replace(',', '.')));
            if (parsedAddrRub <= MAX_REASONABLE_PRICE) standaloneSum = parsedAddrRub;
            addr = addr.replace(mAddrRubSum[0], '').trim();
          } else {
            var mAddrTailNum = addr.match(/^(.+\s\d{1,3}(?:[\/\-]\d{1,3})?[а-яёa-z]?)\s+(\d{3,7})$/i);
            if (mAddrTailNum) {
              var beforeTail = mAddrTailNum[1];
              var tailNum = parseInt(mAddrTailNum[2], 10);
              var tailPrecededByAddrWord = /(?:дом|д\.?|кв\.?|квартира|корп\.?|корпус|стр\.?|строение|оф\.?|офис|подъезд|этаж)\s*$/i.test(beforeTail);
              if (!tailPrecededByAddrWord && tailNum >= 500 && tailNum <= MAX_REASONABLE_PRICE) {
                standaloneSum = tailNum;
                addr = beforeTail.trim();
              }
            }
          }
        }
        addr = addr.replace(/^[,\s.\-:]+|[,\s.\-:]+$/g, '');
        if (addr) {
          result.address = result.address ? (result.address + ', ' + addr) : capitalizeFirst(addr);
        }
        prevWasAddress = true;
        continue;
      }

      prevWasAddress = false;

      // 4. Отдельно продиктованная сумма («сумма 2800 рублей», «итого: 3500»)
      var mStandSum = seg.match(/^(?:(?:сумма|итого|всего|стоимость|цена|вышло|взял|оплата|чек)\s*[:\-]?\s*)?(?:на\s+)?(\d+(?:[.,]\d+)?)\s*(?:руб(?:лей|ля|ль)?|р\.?)?$/i);
      if (mStandSum) {
        var standVal = Math.round(parseFloat(mStandSum[1].replace(',', '.')));
        if (standVal <= MAX_REASONABLE_PRICE) {
          standaloneSum = standVal;
        }
        continue;
      }

      // 5. Личный расход мастера (бензин, дорога, парковка, расходники)
      if (/(?:^|[^а-яёa-z0-9])(?:бензин|дорога|проезд|парковка|расходник|личный расход|мой расход|расход мастера)(?=$|[^а-яёa-z0-9])/i.test(seg)) {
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

      // 7. Если первый короткий сегмент похож просто на имя (напр. «Алексей, 8910...» или «Ленина 14, Андрей»)
      if (!result.clientName && result.works.length === 0 && pendingWorks.length === 0 && isLikelyStandaloneName(seg)) {
        result.clientName = capitalizeName(seg);
        continue;
      }

      var workSeg = seg.replace(/^(?:сделал|сделано|выполнил|делал|работа|работы|услуга|услуги|надо|нужно|требуется|задача)\s*[:\-]?\s*/i, '').trim();
      if (!workSeg) continue;

      // 8. Работа: «кол-во [ед.] по цена»
      var mQtyPrice = workSeg.match(/(\d+(?:[.,]\d+)?)\s*(шт(?:ук[иа]?)?|м2|кв\.?\s*м\.?|квадрат\w*|м\.?\s*п\.?|метр\w*|м|час(?:а|ов)?|услуг\w*)?\s+по\s+(\d+(?:[.,]\d+)?)\s*(?:руб(?:лей|ля|ль)?|р\.?)?/i);
      if (mQtyPrice) {
        var qty = parseFloat(mQtyPrice[1].replace(',', '.'));
        var unit = mapUnit(mQtyPrice[2] || 'шт');
        var price = Math.round(parseFloat(mQtyPrice[3].replace(',', '.')));
        if (price <= MAX_REASONABLE_PRICE) {
          var wName = cleanWorkName(workSeg.replace(mQtyPrice[0], ''));
          if (!wName) {
            var matchedP = findBestPriceMatch(workSeg, priceList);
            wName = matchedP ? matchedP.name : 'Работа мастера';
          }
          result.works.push({ name: wName, qty: qty, unit: unit, price: price });
          continue;
        }
      }

      // 9. Работа: «название + цена»
      var mSimplePrice = workSeg.match(/(?:^|\s)(\d+(?:[.,]\d+)?)\s*(?:руб(?:лей|ля|ль)?|р\.?)?\s*$/i);
      if (mSimplePrice && workSeg.replace(mSimplePrice[0], '').trim().length >= 3) {
        var sPrice = Math.round(parseFloat(mSimplePrice[1].replace(',', '.')));
        if (sPrice <= MAX_REASONABLE_PRICE) {
          var sName = cleanWorkName(workSeg.replace(mSimplePrice[0], ''));
          result.works.push({ name: sName, qty: 1, unit: 'услуга', price: sPrice });
          continue;
        }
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
