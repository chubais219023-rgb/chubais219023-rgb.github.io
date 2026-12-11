(function (global) {
  'use strict';

  var DETECT_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'];
  var detectorPromise = null;
  var hiddenCanvas = null;
  var zxingReader = null;
  var zxingChecked = false;
  var zbarConfigured = false;
  var frameCounter = 0;

  // Ширины полос (сумма каждой цифры = 7) для L, G и R таблиц EAN
  var L_PATTERNS = [
    [3, 2, 1, 1], // 0
    [2, 2, 2, 1], // 1
    [2, 1, 2, 2], // 2
    [1, 4, 1, 1], // 3
    [1, 1, 3, 2], // 4
    [1, 2, 3, 1], // 5
    [1, 1, 1, 4], // 6
    [1, 3, 1, 2], // 7
    [1, 2, 1, 3], // 8
    [3, 1, 1, 2]  // 9
  ];

  var G_PATTERNS = [
    [1, 1, 2, 3], // 0
    [1, 2, 2, 2], // 1
    [2, 2, 1, 2], // 2
    [1, 1, 4, 1], // 3
    [2, 3, 1, 1], // 4
    [1, 3, 2, 1], // 5
    [4, 1, 1, 1], // 6
    [2, 1, 3, 1], // 7
    [3, 1, 2, 1], // 8
    [2, 1, 1, 3]  // 9
  ];

  var R_PATTERNS = L_PATTERNS; // по ширинам полос R совпадает с L (инверсия цветов)

  var FIRST_DIGIT_BY_PARITY = {
    'LLLLLL': 0,
    'LLGLGG': 1,
    'LLGGLG': 2,
    'LLGGGL': 3,
    'LGLLGG': 4,
    'LGGLLG': 5,
    'LGGGLL': 6,
    'LGLGLG': 7,
    'LGLGGL': 8,
    'LGGLGL': 9
  };

  function normalizeCode(raw) {
    var digits = String(raw || '').replace(/\D+/g, '');
    if (digits.length < 8 || digits.length > 14) return '';
    return digits;
  }

  function isValidEAN13(code) {
    if (!/^\d{13}$/.test(code)) return false;
    var sum = 0;
    for (var i = 0; i < 12; i++) {
      var d = code.charCodeAt(i) - 48;
      sum += i % 2 === 0 ? d : d * 3;
    }
    var check = (10 - (sum % 10)) % 10;
    return check === (code.charCodeAt(12) - 48);
  }

  function isValidEAN8(code) {
    if (!/^\d{8}$/.test(code)) return false;
    var sum = 0;
    for (var i = 0; i < 7; i++) {
      var d = code.charCodeAt(i) - 48;
      sum += i % 2 === 0 ? d * 3 : d;
    }
    var check = (10 - (sum % 10)) % 10;
    return check === (code.charCodeAt(7) - 48);
  }

  function matchDigit(w0, w1, w2, w3, patterns) {
    var total = w0 + w1 + w2 + w3;
    if (total <= 0) return null;
    var s0 = (w0 * 7) / total;
    var s1 = (w1 * 7) / total;
    var s2 = (w2 * 7) / total;
    var s3 = (w3 * 7) / total;

    var bestIdx = -1;
    var bestErr = 999;
    for (var d = 0; d < patterns.length; d++) {
      var p = patterns[d];
      var err =
        Math.abs(s0 - p[0]) +
        Math.abs(s1 - p[1]) +
        Math.abs(s2 - p[2]) +
        Math.abs(s3 - p[3]);
      if (err < bestErr) {
        bestErr = err;
        bestIdx = d;
      }
    }
    if (bestIdx < 0 || bestErr > 1.85) return null;
    return { digit: bestIdx, err: bestErr };
  }

  function extractRunLengths(grayRow, threshold) {
    var runs = [];
    var currentBlack = grayRow[0] < threshold;
    var len = 1;
    for (var x = 1; x < grayRow.length; x++) {
      var isBlack = grayRow[x] < threshold;
      if (isBlack === currentBlack) {
        len++;
      } else {
        runs.push({ black: currentBlack, len: len });
        currentBlack = isBlack;
        len = 1;
      }
    }
    runs.push({ black: currentBlack, len: len });
    return runs;
  }

  function extractRunLengthsAdaptive(grayRow, radius, factor) {
    var n = grayRow.length;
    var prefix = new Array(n + 1);
    prefix[0] = 0;
    for (var i = 0; i < n; i++) {
      prefix[i + 1] = prefix[i] + grayRow[i];
    }

    var runs = [];
    var currentBlack = false;
    var len = 0;

    for (var x = 0; x < n; x++) {
      var l = x - radius;
      if (l < 0) l = 0;
      var r = x + radius;
      if (r >= n) r = n - 1;
      var localMean = (prefix[r + 1] - prefix[l]) / (r - l + 1);
      var isBlack = grayRow[x] < localMean * factor && (localMean - grayRow[x]) > 6;

      if (x === 0) {
        currentBlack = isBlack;
        len = 1;
      } else if (isBlack === currentBlack) {
        len++;
      } else {
        runs.push({ black: currentBlack, len: len });
        currentBlack = isBlack;
        len = 1;
      }
    }
    if (len > 0) {
      runs.push({ black: currentBlack, len: len });
    }
    return runs;
  }

  function tryDecodeRunsEAN13(runs) {
    // Нужно минимум 59 полос: 3 старт + 24 лево + 5 центр + 24 право + 3 стоп
    if (runs.length < 59) return null;

    for (var i = 0; i <= runs.length - 59; i++) {
      if (!runs[i].black) continue;
      // Стартовый маркер 1-0-1: чёрная, белая, чёрная близкой ширины
      var a = runs[i].len;
      var b = runs[i + 1].len;
      var c = runs[i + 2].len;
      var unit = (a + b + c) / 3;
      if (unit < 1) continue;
      if (
        Math.abs(a - unit) > unit * 0.6 ||
        Math.abs(b - unit) > unit * 0.6 ||
        Math.abs(c - unit) > unit * 0.6
      ) {
        continue;
      }

      // Проверяем тихую зону слева если есть пробел перед стартом
      if (i > 0 && runs[i - 1].len < unit * 2) continue;

      var pos = i + 3;
      var parityStr = '';
      var leftDigits = [];
      var ok = true;

      for (var l = 0; l < 6; l++) {
        var r0 = runs[pos].len;
        var r1 = runs[pos + 1].len;
        var r2 = runs[pos + 2].len;
        var r3 = runs[pos + 3].len;
        var mL = matchDigit(r0, r1, r2, r3, L_PATTERNS);
        var mG = matchDigit(r0, r1, r2, r3, G_PATTERNS);
        if (!mL && !mG) {
          ok = false;
          break;
        }
        if (mL && (!mG || mL.err <= mG.err)) {
          parityStr += 'L';
          leftDigits.push(mL.digit);
        } else {
          parityStr += 'G';
          leftDigits.push(mG.digit);
        }
        pos += 4;
      }

      if (!ok || FIRST_DIGIT_BY_PARITY[parityStr] === undefined) continue;

      // Центральный разделитель 0-1-0-1-0 (5 полос)
      var midSum =
        runs[pos].len +
        runs[pos + 1].len +
        runs[pos + 2].len +
        runs[pos + 3].len +
        runs[pos + 4].len;
      var midUnit = midSum / 5;
      var midOk = true;
      for (var k = 0; k < 5; k++) {
        if (Math.abs(runs[pos + k].len - midUnit) > midUnit * 0.65) {
          midOk = false;
          break;
        }
      }
      if (!midOk) continue;
      pos += 5;

      var rightDigits = [];
      for (var r = 0; r < 6; r++) {
        var mR = matchDigit(
          runs[pos].len,
          runs[pos + 1].len,
          runs[pos + 2].len,
          runs[pos + 3].len,
          R_PATTERNS
        );
        if (!mR) {
          ok = false;
          break;
        }
        rightDigits.push(mR.digit);
        pos += 4;
      }
      if (!ok) continue;

      // Конечный маркер 1-0-1
      var eUnit = (runs[pos].len + runs[pos + 1].len + runs[pos + 2].len) / 3;
      if (
        Math.abs(runs[pos].len - eUnit) > eUnit * 0.65 ||
        Math.abs(runs[pos + 1].len - eUnit) > eUnit * 0.65 ||
        Math.abs(runs[pos + 2].len - eUnit) > eUnit * 0.65
      ) {
        continue;
      }

      var code =
        String(FIRST_DIGIT_BY_PARITY[parityStr]) +
        leftDigits.join('') +
        rightDigits.join('');
      if (isValidEAN13(code)) return code;
    }
    return null;
  }

  function tryDecodeRunsEAN8(runs) {
    // 3 старт + 16 лево + 5 центр + 16 право + 3 стоп = 43 полосы
    if (runs.length < 43) return null;
    for (var i = 0; i <= runs.length - 43; i++) {
      if (!runs[i].black) continue;
      var unit = (runs[i].len + runs[i + 1].len + runs[i + 2].len) / 3;
      if (unit < 1) continue;
      if (
        Math.abs(runs[i].len - unit) > unit * 0.6 ||
        Math.abs(runs[i + 1].len - unit) > unit * 0.6 ||
        Math.abs(runs[i + 2].len - unit) > unit * 0.6
      ) {
        continue;
      }
      if (i > 0 && runs[i - 1].len < unit * 2) continue;

      var pos = i + 3;
      var digits = [];
      var ok = true;
      for (var l = 0; l < 4; l++) {
        var mL = matchDigit(runs[pos].len, runs[pos + 1].len, runs[pos + 2].len, runs[pos + 3].len, L_PATTERNS);
        if (!mL) {
          ok = false;
          break;
        }
        digits.push(mL.digit);
        pos += 4;
      }
      if (!ok) continue;

      var midUnit =
        (runs[pos].len + runs[pos + 1].len + runs[pos + 2].len + runs[pos + 3].len + runs[pos + 4].len) / 5;
      var midOk = true;
      for (var k = 0; k < 5; k++) {
        if (Math.abs(runs[pos + k].len - midUnit) > midUnit * 0.65) {
          midOk = false;
          break;
        }
      }
      if (!midOk) continue;
      pos += 5;

      for (var r = 0; r < 4; r++) {
        var mR = matchDigit(runs[pos].len, runs[pos + 1].len, runs[pos + 2].len, runs[pos + 3].len, R_PATTERNS);
        if (!mR) {
          ok = false;
          break;
        }
        digits.push(mR.digit);
        pos += 4;
      }
      if (!ok) continue;

      var code = digits.join('');
      if (isValidEAN8(code)) return code;
    }
    return null;
  }

  function tryDecodeWithReversed(runs) {
    var found = tryDecodeRunsEAN13(runs) || tryDecodeRunsEAN8(runs);
    if (found) return found;
    var reversed = runs.slice().reverse();
    return tryDecodeRunsEAN13(reversed) || tryDecodeRunsEAN8(reversed);
  }

  function decodeGrayBand(grayRow) {
    var min = 255;
    var max = 0;
    var sum = 0;
    for (var i = 0; i < grayRow.length; i++) {
      var v = grayRow[i];
      if (v < min) min = v;
      if (v > max) max = v;
      sum += v;
    }
    if (max - min < 28) return null;

    var radius = Math.max(12, Math.min(48, Math.round(grayRow.length * 0.045)));
    var adaptiveRuns1 = extractRunLengthsAdaptive(grayRow, radius, 0.96);
    var found = tryDecodeWithReversed(adaptiveRuns1);
    if (found) return found;

    var adaptiveRuns2 = extractRunLengthsAdaptive(grayRow, radius, 0.88);
    found = tryDecodeWithReversed(adaptiveRuns2);
    if (found) return found;

    var avg = sum / grayRow.length;
    var thresholds = [(min + max) * 0.5, avg * 0.92];

    for (var t = 0; t < thresholds.length; t++) {
      var runs = extractRunLengths(grayRow, thresholds[t]);
      found = tryDecodeWithReversed(runs);
      if (found) return found;
    }
    return null;
  }

  function decodeFromCanvas(canvas, isPhoto) {
    var w = canvas.width;
    var h = canvas.height;
    if (w < 60 || h < 20) return null;
    var ctx = canvas.getContext('2d');
    if (!ctx) return null;

    var imgData = ctx.getImageData(0, 0, w, h).data;
    var hRatios = isPhoto
      ? [0.5, 0.44, 0.56, 0.38, 0.62, 0.32, 0.68, 0.25, 0.75, 0.18, 0.82, 0.12, 0.88]
      : [0.5, 0.44, 0.56, 0.38, 0.62, 0.32, 0.68, 0.24, 0.76];

    for (var r = 0; r < hRatios.length; r++) {
      var yCenter = Math.max(2, Math.min(h - 3, Math.floor(h * hRatios[r])));
      var grayRow = new Array(w);
      for (var x = 0; x < w; x++) {
        var total = 0;
        for (var dy = -1; dy <= 1; dy++) {
          var idx = ((yCenter + dy) * w + x) * 4;
          total += imgData[idx] * 0.299 + imgData[idx + 1] * 0.587 + imgData[idx + 2] * 0.114;
        }
        grayRow[x] = total / 3;
      }
      var code = decodeGrayBand(grayRow);
      if (code) return code;
    }

    // Вертикальные полосы (если штрих-код расположен вертикально на бутылке или фото)
    var vRatios = isPhoto
      ? [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82]
      : [0.5, 0.4, 0.6, 0.3, 0.7];

    for (var vr = 0; vr < vRatios.length; vr++) {
      var xCenter = Math.max(2, Math.min(w - 3, Math.floor(w * vRatios[vr])));
      var grayCol = new Array(h);
      for (var y = 0; y < h; y++) {
        var totalV = 0;
        for (var dx = -1; dx <= 1; dx++) {
          var idxV = (y * w + (xCenter + dx)) * 4;
          totalV += imgData[idxV] * 0.299 + imgData[idxV + 1] * 0.587 + imgData[idxV + 2] * 0.114;
        }
        grayCol[y] = totalV / 3;
      }
      var codeV = decodeGrayBand(grayCol);
      if (codeV) return codeV;
    }
    return null;
  }

  function getNativeDetector() {
    if (detectorPromise) return detectorPromise;
    if (!global.BarcodeDetector) {
      detectorPromise = Promise.resolve(null);
      return detectorPromise;
    }

    if (typeof global.BarcodeDetector.getSupportedFormats === 'function') {
      detectorPromise = global.BarcodeDetector.getSupportedFormats()
        .then(function (supported) {
          var formats = DETECT_FORMATS.filter(function (f) {
            return supported.indexOf(f) >= 0;
          });
          return new global.BarcodeDetector({
            formats: formats.length > 0 ? formats : undefined
          });
        })
        .catch(function () {
          try {
            return new global.BarcodeDetector({ formats: DETECT_FORMATS });
          } catch (e) {
            return null;
          }
        });
      return detectorPromise;
    }

    try {
      detectorPromise = Promise.resolve(new global.BarcodeDetector({ formats: DETECT_FORMATS }));
    } catch (e) {
      detectorPromise = Promise.resolve(null);
    }
    return detectorPromise;
  }

  function drawToCanvas(source, maxDim, cropRatio) {
    var srcW = source.videoWidth || source.naturalWidth || source.width || 0;
    var srcH = source.videoHeight || source.naturalHeight || source.height || 0;
    if (!srcW || !srcH) return null;

    var sx = 0;
    var sy = 0;
    var sw = srcW;
    var sh = srcH;
    if (cropRatio && cropRatio < 1) {
      sw = Math.round(srcW * cropRatio);
      sh = Math.round(srcH * cropRatio);
      sx = Math.round((srcW - sw) * 0.5);
      sy = Math.round((srcH - sh) * 0.5);
    }

    var longest = Math.max(sw, sh);
    var scale = longest > maxDim ? maxDim / longest : 1;
    var w = Math.max(1, Math.round(sw * scale));
    var h = Math.max(1, Math.round(sh * scale));

    if (!hiddenCanvas) hiddenCanvas = document.createElement('canvas');
    hiddenCanvas.width = w;
    hiddenCanvas.height = h;
    var ctx = hiddenCanvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, w, h);
    return hiddenCanvas;
  }

  function drawRotated90(srcCanvas) {
    var rotCanvas = document.createElement('canvas');
    rotCanvas.width = srcCanvas.height;
    rotCanvas.height = srcCanvas.width;
    var rctx = rotCanvas.getContext('2d');
    if (!rctx) return null;
    rctx.translate(rotCanvas.width * 0.5, rotCanvas.height * 0.5);
    rctx.rotate(Math.PI * 0.5);
    rctx.drawImage(srcCanvas, -srcCanvas.width * 0.5, -srcCanvas.height * 0.5);
    return rotCanvas;
  }

  function detectWithDetector(detector, target) {
    if (!detector || !target) return Promise.resolve(null);
    return detector
      .detect(target)
      .then(function (results) {
        if (Array.isArray(results)) {
          for (var i = 0; i < results.length; i++) {
            var clean = normalizeCode(results[i] && results[i].rawValue);
            if (clean) return clean;
          }
        }
        return null;
      })
      .catch(function () {
        return null;
      });
  }

  function getZXingReader() {
    if (zxingChecked) return zxingReader;
    zxingChecked = true;
    var ZX = global.ZXing;
    if (!ZX || !ZX.MultiFormatReader || !ZX.DecodeHintType || !ZX.BarcodeFormat) {
      return null;
    }
    try {
      var hints = new Map();
      var formats = [
        ZX.BarcodeFormat.EAN_13,
        ZX.BarcodeFormat.EAN_8,
        ZX.BarcodeFormat.UPC_A,
        ZX.BarcodeFormat.UPC_E,
        ZX.BarcodeFormat.CODE_128,
        ZX.BarcodeFormat.ITF
      ].filter(Boolean);
      if (formats.length > 0) {
        hints.set(ZX.DecodeHintType.POSSIBLE_FORMATS, formats);
      }
      hints.set(ZX.DecodeHintType.TRY_HARDER, true);
      var reader = new ZX.MultiFormatReader();
      reader.setHints(hints);
      zxingReader = reader;
    } catch (e) {
      zxingReader = null;
    }
    return zxingReader;
  }

  function decodeCanvasWithZXing(canvas, tryInverted) {
    if (!canvas) return null;
    var ZX = global.ZXing;
    var reader = getZXingReader();
    if (!ZX || !reader || !ZX.HTMLCanvasElementLuminanceSource || !ZX.BinaryBitmap) {
      return null;
    }
    try {
      var lum = new ZX.HTMLCanvasElementLuminanceSource(canvas, false);
      if (ZX.HybridBinarizer) {
        try {
          var resH = reader.decodeWithState(new ZX.BinaryBitmap(new ZX.HybridBinarizer(lum)));
          var codeH = normalizeCode(resH && resH.getText ? resH.getText() : '');
          if (codeH) return codeH;
        } catch (e1) {}
      }
      if (ZX.GlobalHistogramBinarizer) {
        try {
          var resG = reader.decodeWithState(new ZX.BinaryBitmap(new ZX.GlobalHistogramBinarizer(lum)));
          var codeG = normalizeCode(resG && resG.getText ? resG.getText() : '');
          if (codeG) return codeG;
        } catch (e2) {}
      }
      if (tryInverted && ZX.InvertedLuminanceSource && ZX.HybridBinarizer) {
        try {
          var inv = new ZX.InvertedLuminanceSource(lum);
          var resI = reader.decodeWithState(new ZX.BinaryBitmap(new ZX.HybridBinarizer(inv)));
          var codeI = normalizeCode(resI && resI.getText ? resI.getText() : '');
          if (codeI) return codeI;
        } catch (e3) {}
      }
    } catch (eOuter) {}
    return null;
  }

  function ensureZBarConfig() {
    var zb = global.zbarWasm;
    if (!zb || zbarConfigured) return;
    zbarConfigured = true;
    if (typeof zb.setModuleArgs === 'function') {
      try {
        zb.setModuleArgs({
          locateFile: function (file) {
            if (file && file.indexOf('.wasm') >= 0) return './zbar.wasm';
            return './' + (file || 'zbar.wasm');
          }
        });
      } catch (e) {}
    }
  }

  function warmupScanner() {
    ensureZBarConfig();
    var zb = global.zbarWasm;
    if (zb && typeof zb.getInstance === 'function') {
      try {
        zb.getInstance().catch(function () {});
      } catch (e) {}
    }
    getNativeDetector().catch(function () {});
  }

  function decodeCanvasWithZBar(canvas) {
    var zb = global.zbarWasm;
    if (!zb || typeof zb.scanImageData !== 'function' || !canvas) {
      return Promise.resolve(null);
    }
    ensureZBarConfig();
    try {
      var ctx = canvas.getContext('2d');
      if (!ctx) return Promise.resolve(null);
      var imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      return zb.scanImageData(imgData)
        .then(function (symbols) {
          if (Array.isArray(symbols)) {
            for (var i = 0; i < symbols.length; i++) {
              var raw = symbols[i] && typeof symbols[i].decode === 'function' ? symbols[i].decode() : '';
              var clean = normalizeCode(raw);
              if (clean) return clean;
            }
          }
          return null;
        })
        .catch(function () {
          return null;
        });
    } catch (e) {
      return Promise.resolve(null);
    }
  }

  function boostCanvasContrast(srcCanvas) {
    if (!srcCanvas) return null;
    var w = srcCanvas.width;
    var h = srcCanvas.height;
    var sCtx = srcCanvas.getContext('2d');
    if (!sCtx || w < 20 || h < 20) return null;

    var out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    var oCtx = out.getContext('2d');
    if (!oCtx) return null;

    var imgData = sCtx.getImageData(0, 0, w, h);
    var d = imgData.data;
    var hist = new Array(256);
    for (var z = 0; z < 256; z++) hist[z] = 0;

    var totalPx = w * h;
    for (var i = 0; i < d.length; i += 4) {
      var lum = Math.round(d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114);
      hist[lum] += 1;
    }

    var lowCut = Math.floor(totalPx * 0.05);
    var highCut = Math.floor(totalPx * 0.95);
    var cum = 0;
    var minL = 0;
    var maxL = 255;
    var foundMin = false;
    for (var g = 0; g < 256; g++) {
      cum += hist[g];
      if (!foundMin && cum >= lowCut) {
        minL = g;
        foundMin = true;
      }
      if (cum >= highCut) {
        maxL = g;
        break;
      }
    }
    var span = Math.max(24, maxL - minL);
    for (var j = 0; j < d.length; j += 4) {
      var luma = d[j] * 0.299 + d[j + 1] * 0.587 + d[j + 2] * 0.114;
      var stretched = Math.max(0, Math.min(255, Math.round(((luma - minL) * 255) / span)));
      d[j] = stretched;
      d[j + 1] = stretched;
      d[j + 2] = stretched;
    }
    oCtx.putImageData(imgData, 0, 0);
    return out;
  }

  function decodeCanvasWithQuagga(canvas, patchSize) {
    var Q = global.Quagga;
    if (!Q || typeof Q.decodeSingle !== 'function' || !canvas) {
      return Promise.resolve(null);
    }
    return new Promise(function (resolve) {
      try {
        var maxDim = Math.min(1200, Math.max(canvas.width, canvas.height));
        Q.decodeSingle(
          {
            src: canvas.toDataURL('image/jpeg', 0.92),
            numOfWorkers: 0,
            locate: true,
            inputStream: { size: maxDim },
            locator: { patchSize: patchSize || 'medium', halfSample: true },
            decoder: {
              readers: ['ean_reader', 'ean_8_reader', 'upc_reader', 'upc_e_reader', 'code_128_reader']
            }
          },
          function (res) {
            var code = normalizeCode(res && res.codeResult && res.codeResult.code);
            resolve(code || null);
          }
        );
      } catch (e) {
        resolve(null);
      }
    });
  }

  function detectOnCanvasPipeline(canvas, detector, isPhoto) {
    if (!canvas) return Promise.resolve(null);
    return detectWithDetector(detector, canvas).then(function (nativeCode) {
      if (nativeCode) return nativeCode;
      return decodeCanvasWithZBar(canvas).then(function (zbCode) {
        if (zbCode) return zbCode;
        var zxCode = decodeCanvasWithZXing(canvas, Boolean(isPhoto));
        if (zxCode) return zxCode;
        return decodeFromCanvas(canvas, isPhoto);
      });
    });
  }

  function detectInSource(source) {
    if (!source) return Promise.resolve(null);
    frameCounter += 1;
    var count = frameCounter;

    return getNativeDetector().then(function (detector) {
      return detectWithDetector(detector, source).then(function (nativeCode) {
        if (nativeCode) return nativeCode;

        var cropCanvas = drawToCanvas(source, 960, 0.78);
        return decodeCanvasWithZBar(cropCanvas).then(function (zbCropCode) {
          if (zbCropCode) return zbCropCode;

          var step2 = (count % 2 === 0)
            ? decodeCanvasWithZBar(drawToCanvas(source, 1024, 1))
            : Promise.resolve(null);

          return step2.then(function (zbFullCode) {
            if (zbFullCode) return zbFullCode;

            if (count % 3 === 0) {
              var cropRes = drawToCanvas(source, 960, 0.78);
              var zxCode = decodeCanvasWithZXing(cropRes, false);
              if (zxCode) return zxCode;
              var jsCode = cropRes ? decodeFromCanvas(cropRes, false) : null;
              if (jsCode) return jsCode;
            }
            return null;
          });
        });
      });
    });
  }

  function detectInSnapshot(source) {
    if (!source) return Promise.resolve(null);

    return getNativeDetector().then(function (detector) {
      var fullCanvas = drawToCanvas(source, 1400, 1);
      return decodeCanvasWithZBar(fullCanvas)
        .then(function (code) {
          if (code) return code;
          var cropCanvas = drawToCanvas(source, 1100, 0.68);
          return decodeCanvasWithZBar(cropCanvas);
        })
        .then(function (code) {
          if (code) return code;
          var cropBase = drawToCanvas(source, 1100, 0.68);
          var boosted = boostCanvasContrast(cropBase);
          return decodeCanvasWithZBar(boosted);
        })
        .then(function (code) {
          if (code) return code;
          var qCanvas = drawToCanvas(source, 1200, 0.78);
          return decodeCanvasWithQuagga(qCanvas, 'medium');
        })
        .then(function (code) {
          if (code) return code;
          var cropFinal = drawToCanvas(source, 1200, 0.72);
          return detectOnCanvasPipeline(cropFinal, detector, true);
        })
        .then(function (code) {
          if (code) return code;
          var rotBase = drawToCanvas(source, 1100, 0.72);
          var rotCanvas = rotBase ? drawRotated90(rotBase) : null;
          return decodeCanvasWithZXing(rotCanvas, true);
        });
    });
  }

  function loadImageFromFile(file) {
    if (typeof global.createImageBitmap === 'function') {
      return global.createImageBitmap(file)
        .then(function (bmp) {
          return {
            source: bmp,
            cleanup: function () {
              if (bmp && typeof bmp.close === 'function') {
                try { bmp.close(); } catch (e) {}
              }
            }
          };
        })
        .catch(function () {
          return loadImageViaTag(file);
        });
    }
    return loadImageViaTag(file);
  }

  function loadImageViaTag(file) {
    return new Promise(function (resolve, reject) {
      var objUrl = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        resolve({
          source: img,
          cleanup: function () {
            try { URL.revokeObjectURL(objUrl); } catch (e) {}
          }
        });
      };
      img.onerror = function () {
        try { URL.revokeObjectURL(objUrl); } catch (e) {}
        reject(new Error('image-load-failed'));
      };
      img.src = objUrl;
    });
  }

  function detectInPhoto(file) {
    if (!file) return Promise.resolve(null);

    return Promise.all([loadImageFromFile(file), getNativeDetector()]).then(function (pair) {
      var loaded = pair[0];
      var detector = pair[1];
      var source = loaded.source;

      function finish(res) {
        loaded.cleanup();
        return res;
      }

      var fullCanvas = drawToCanvas(source, 1600, 1);
      return decodeCanvasWithZBar(fullCanvas)
        .then(function (code) {
          if (code) return code;
          var cropCanvas = drawToCanvas(source, 1200, 0.65);
          return decodeCanvasWithZBar(cropCanvas);
        })
        .then(function (code) {
          if (code) return code;
          var cropForBoost = drawToCanvas(source, 1200, 0.65);
          var boosted = boostCanvasContrast(cropForBoost);
          return decodeCanvasWithZBar(boosted);
        })
        .then(function (code) {
          if (code) return code;
          var qCanvas = drawToCanvas(source, 1200, 1);
          return decodeCanvasWithQuagga(qCanvas, 'medium');
        })
        .then(function (code) {
          if (code) return code;
          var qCrop = drawToCanvas(source, 1100, 0.7);
          return decodeCanvasWithQuagga(qCrop, 'large');
        })
        .then(function (code) {
          if (code) return code;
          var fullCanvas2 = drawToCanvas(source, 1500, 1);
          return detectOnCanvasPipeline(fullCanvas2, detector, true);
        })
        .then(function (code) {
          if (code) return code;
          var cropCanvas2 = drawToCanvas(source, 1200, 0.65);
          return detectOnCanvasPipeline(cropCanvas2, detector, true);
        })
        .then(function (code) {
          if (code) return code;
          var rotSrc = drawToCanvas(source, 1400, 1);
          var rotCanvas = rotSrc ? drawRotated90(rotSrc) : null;
          return detectOnCanvasPipeline(rotCanvas, detector, true);
        })
        .then(function (code) {
          if (code) return code;
          var rotCropSrc = drawToCanvas(source, 1000, 0.65);
          var rotCropCanvas = rotCropSrc ? drawRotated90(rotCropSrc) : null;
          return decodeCanvasWithZXing(rotCropCanvas, true);
        })
        .then(finish, function (err) {
          loaded.cleanup();
          throw err;
        });
    });
  }

  function toFiniteNumber(val) {
    if (val === undefined || val === null || val === '') return NaN;
    var n = Number(String(val).replace(',', '.'));
    return isFinite(n) && n >= 0 ? n : NaN;
  }

  function parseDefaultGrams(product) {
    var srv = toFiniteNumber(product.serving_quantity);
    if (!isNaN(srv) && srv >= 5 && srv <= 1500) {
      return Math.round(srv);
    }
    var q = String(product.quantity || '').toLowerCase();
    var match = q.match(/(\d+(?:[.,]\d+)?)\s*(г|гр|g|мл|ml)(?=$|[^а-яёa-z0-9])/i);
    if (match) {
      var qVal = toFiniteNumber(match[1]);
      if (!isNaN(qVal) && qVal >= 15 && qVal <= 400) {
        return Math.round(qVal);
      }
    }
    return 100;
  }

  // Проверенные штрих-коды популярных товаров (доступны сразу без интернета)
  var BUILTIN_RU_BARCODES = {
    '4600605029312': { code: '4600605029312', name: 'Творог Простоквашино 5%', brand: 'Простоквашино', k: 117, p: 15, f: 5, c: 3, defaultGrams: 200 },
    '4600605029343': { code: '4600605029343', name: 'Творог Простоквашино 2%', brand: 'Простоквашино', k: 99, p: 18, f: 2, c: 3.3, defaultGrams: 200 },
    '4690228010347': { code: '4690228010347', name: 'Молоко отборное', brand: 'Домик в деревне', k: 67, p: 3, f: 4, c: 4.7, defaultGrams: 250 },
    '4810268028847': { code: '4810268028847', name: 'Творог рассыпчатый 5%', brand: 'Савушкин', k: 120, p: 16, f: 5, c: 2.7, defaultGrams: 180 },
    '4810268016806': { code: '4810268016806', name: 'Творог мягкий Нежный 0,1%', brand: 'Савушкин', k: 45, p: 8, f: 0.1, c: 3, defaultGrams: 125 },
    '4607004890215': { code: '4607004890215', name: 'Сыр плавленый', brand: 'Hochland', k: 196, p: 11, f: 13.8, c: 7, defaultGrams: 50 },
    '5449000000996': { code: '5449000000996', name: 'Coca-Cola Классическая', brand: 'Coca-Cola', k: 44, p: 0, f: 0, c: 10.9, defaultGrams: 330 },
    '5449000054227': { code: '5449000054227', name: 'Coca-Cola Original 1 л', brand: 'Coca-Cola', k: 42, p: 0, f: 0, c: 10.6, defaultGrams: 250 },
    '5449000131805': { code: '5449000131805', name: 'Coca-Cola без сахара', brand: 'Coca-Cola', k: 0, p: 0, f: 0, c: 0, defaultGrams: 330 }
  };

  function isZeroCalorieDrinkName(nameStr) {
    var s = String(nameStr || '').toLowerCase();
    return /(?:^|[^а-яёa-z0-9])(?:вода|water|чай|tea|кофе|coffee|без\s+сахара|zero|sans\s+sucre|лайт|light)(?=$|[^а-яёa-z0-9])/i.test(s);
  }

  function tokenizeFoodText(str) {
    var norm = String(str || '').toLowerCase().replace(/ё/g, 'е').replace(/[^а-яa-z0-9%]+/g, ' ').trim();
    if (!norm) return [];
    var parts = norm.split(/\s+/);
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].length >= 2) out.push(parts[i]);
    }
    return out;
  }

  function matchFoodNutritionByName(nameStr) {
    var list = global.NUTRITION_FOODS;
    if (!Array.isArray(list) || list.length === 0) return null;
    var queryTokens = tokenizeFoodText(nameStr);
    if (queryTokens.length === 0) return null;

    var best = null;
    var bestScore = 0;

    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      var itemText = (item.name || '') + ' ' + (item.tags || '');
      var itemTokens = tokenizeFoodText(itemText);
      var score = 0;
      for (var q = 0; q < queryTokens.length; q++) {
        var qt = queryTokens[q];
        if (qt.length < 3 && qt.indexOf('%') < 0) continue;
        for (var it = 0; it < itemTokens.length; it++) {
          var cand = itemTokens[it];
          if (qt === cand) {
            score += (qt.length >= 5 ? 12 : 8);
            break;
          } else if (qt.length >= 4 && cand.length >= 4 && (cand.indexOf(qt) === 0 || qt.indexOf(cand) === 0)) {
            score += 6;
            break;
          }
        }
      }
      if (score > bestScore) {
        bestScore = score;
        best = item;
      }
    }

    if (!best || bestScore < 8) return null;
    return {
      k: Math.max(0, Math.round(Number(best.k) || 0)),
      p: Math.round((Number(best.p) || 0) * 10) / 10,
      f: Math.round((Number(best.f) || 0) * 10) / 10,
      c: Math.round((Number(best.c) || 0) * 10) / 10,
      defaultGrams: Number(best.portion) || 100
    };
  }

  function parseRoskachestvoNutrition(text) {
    var str = String(text || '').replace(/\u00a0/g, ' ');
    if (!str) return null;

    var mK = str.match(/(\d+(?:[.,]\d+)?)\s*ккал(?=$|[^а-яёa-z0-9])/i);
    var mP = str.match(/белк[аоив]*[^0-9]{0,12}(\d+(?:[.,]\d+)?)/i);
    var mF = str.match(/жир[аоыв]*[^0-9]{0,12}(\d+(?:[.,]\d+)?)/i);
    var mC = str.match(/углевод[аоыв]*[^0-9]{0,12}(\d+(?:[.,]\d+)?)/i);

    if (!mK && !mP && !mF && !mC) return null;

    var p = mP ? Math.round(parseFloat(mP[1].replace(',', '.')) * 10) / 10 : 0;
    var f = mF ? Math.round(parseFloat(mF[1].replace(',', '.')) * 10) / 10 : 0;
    var c = mC ? Math.round(parseFloat(mC[1].replace(',', '.')) * 10) / 10 : 0;
    var k = mK ? Math.round(parseFloat(mK[1].replace(',', '.'))) : 0;

    if (!isFinite(p) || p < 0) p = 0;
    if (!isFinite(f) || f < 0) f = 0;
    if (!isFinite(c) || c < 0) c = 0;
    if (!isFinite(k) || k < 0) k = 0;

    if (k === 0 && (p > 0 || f > 0 || c > 0)) {
      k = Math.round(p * 4 + f * 9 + c * 4);
    }
    if (k === 0 && p === 0 && f === 0 && c === 0) return null;

    return { k: k, p: p, f: f, c: c };
  }

  function extractOpenFoodProduct(code, raw) {
    var nutr = (raw && raw.nutriments) || {};
    var p = toFiniteNumber(nutr.proteins_100g);
    var f = toFiniteNumber(nutr.fat_100g);
    var c = toFiniteNumber(nutr.carbohydrates_100g);
    if (isNaN(p)) p = 0;
    if (isNaN(f)) f = 0;
    if (isNaN(c)) c = 0;

    p = Math.round(p * 10) / 10;
    f = Math.round(f * 10) / 10;
    c = Math.round(c * 10) / 10;

    var k = toFiniteNumber(nutr['energy-kcal_100g']);
    if (isNaN(k)) {
      var kj = toFiniteNumber(nutr['energy-kj_100g']);
      if (!isNaN(kj)) {
        k = kj / 4.184;
      }
    }
    if (isNaN(k)) {
      var en = toFiniteNumber(nutr.energy_100g);
      if (!isNaN(en)) {
        var unit = String(nutr.energy_unit || '').toLowerCase();
        k = unit === 'kj' || en > 900 ? en / 4.184 : en;
      }
    }
    if (isNaN(k)) {
      k = p * 4 + f * 9 + c * 4;
    }
    k = Math.max(0, Math.round(k));

    var rawName = String(raw.product_name_ru || raw.product_name || '').trim();
    var brandsRaw = String(raw.brands || '').trim();
    var brand = brandsRaw ? brandsRaw.split(',')[0].trim() : '';
    var name = rawName || brand || 'Товар ' + code;

    if (brand && name.toLowerCase().indexOf(brand.toLowerCase()) >= 0) {
      brand = '';
    }

    var estimated = false;
    var defaultGrams = parseDefaultGrams(raw);
    if (k === 0 && p === 0 && f === 0 && c === 0 && !isZeroCalorieDrinkName(name)) {
      var est = matchFoodNutritionByName(name + ' ' + brand);
      if (est) {
        k = est.k;
        p = est.p;
        f = est.f;
        c = est.c;
        if (defaultGrams === 100 && est.defaultGrams) {
          defaultGrams = est.defaultGrams;
        }
        estimated = true;
      }
    }

    return {
      code: code,
      name: name,
      brand: brand,
      k: k,
      p: p,
      f: f,
      c: c,
      defaultGrams: defaultGrams,
      estimated: estimated,
      updatedAt: Date.now()
    };
  }

  function fetchWithTimeout(url, timeoutMs) {
    var controller = typeof global.AbortController === 'function' ? new global.AbortController() : null;
    var timer = null;
    if (controller) {
      timer = setTimeout(function () {
        controller.abort();
      }, timeoutMs);
    }

    var opts = {
      method: 'GET',
      cache: 'no-store'
    };
    if (controller) opts.signal = controller.signal;

    return fetch(url, opts)
      .then(function (resp) {
        if (timer) clearTimeout(timer);
        if (resp.status === 404) return { status: 0 };
        if (!resp.ok) throw new Error('http-' + resp.status);
        return resp.json();
      })
      .catch(function (err) {
        if (timer) clearTimeout(timer);
        throw err;
      });
  }

  function queryOpenFoodFacts(baseUrl, code) {
    var fields = 'product_name,product_name_ru,brands,quantity,serving_size,serving_quantity,nutriments';
    var url = baseUrl + '/api/v2/product/' + encodeURIComponent(code) + '.json?fields=' + fields;
    return fetchWithTimeout(url, 8000).then(function (data) {
      if (data && data.status === 1 && data.product) {
        var parsed = extractOpenFoodProduct(code, data.product);
        if (parsed.name || parsed.k > 0) {
          return { found: true, product: parsed, estimated: Boolean(parsed.estimated) };
        }
      }
      return { found: false };
    });
  }

  function getCodeVariants(code) {
    var list = [code];
    if (/^0\d{12}$/.test(code)) {
      list.push(code.slice(1));
    } else if (/^\d{12}$/.test(code)) {
      list.push('0' + code);
    }
    return list;
  }

  function lookupBuiltinRuDb(code) {
    var ruDb = global.BARCODE_RU_DB;
    var variants = getCodeVariants(code);
    for (var v = 0; v < variants.length; v++) {
      var key = variants[v];
      if (ruDb && Array.isArray(ruDb[key])) {
        var row = ruDb[key];
        var name = String(row[0] || '').trim() || ('Товар ' + code);
        var brand = String(row[1] || '').trim();
        var k = Math.max(0, Math.round(Number(row[2]) || 0));
        var p = Math.round((Number(row[3]) || 0) * 10) / 10;
        var f = Math.round((Number(row[4]) || 0) * 10) / 10;
        var c = Math.round((Number(row[5]) || 0) * 10) / 10;
        var defGrams = Number(row[6]) || 100;
        var rating = Number(row[7]) > 0 ? Math.round(Number(row[7]) * 10) / 10 : null;
        var estimated = false;

        if (k === 0 && p === 0 && f === 0 && c === 0 && !isZeroCalorieDrinkName(name)) {
          var est = matchFoodNutritionByName(name + ' ' + brand);
          if (est) {
            k = est.k;
            p = est.p;
            f = est.f;
            c = est.c;
            if (defGrams === 100 && est.defaultGrams) defGrams = est.defaultGrams;
            estimated = true;
          }
        }

        return {
          status: 'ok',
          source: estimated ? 'ru_db_est' : 'ru_db',
          product: {
            code: code,
            name: name,
            brand: brand,
            k: k,
            p: p,
            f: f,
            c: c,
            defaultGrams: defGrams,
            qualityRating: rating,
            estimated: estimated,
            updatedAt: Date.now()
          }
        };
      }
      if (BUILTIN_RU_BARCODES[key]) {
        var built = BUILTIN_RU_BARCODES[key];
        return {
          status: 'ok',
          source: 'ru_db',
          product: {
            code: code,
            name: built.name,
            brand: built.brand,
            k: built.k,
            p: built.p,
            f: built.f,
            c: built.c,
            defaultGrams: built.defaultGrams || 100,
            updatedAt: Date.now()
          }
        };
      }
    }
    return null;
  }

  function extractRoskachestvoItem(item, code) {
    var title = String(item.title || '').trim();
    var brand = String(item.manufacturer || '').trim();
    if (brand && title.toLowerCase().indexOf(brand.toLowerCase()) >= 0) {
      brand = '';
    }

    var infoArr = Array.isArray(item.product_info) ? item.product_info : [];
    var infoText = '';
    var weightQty = '';
    for (var i = 0; i < infoArr.length; i++) {
      var row = infoArr[i] || {};
      var rName = String(row.name || '');
      var rInfo = String(row.info || '');
      if (/вес|масса|объем|объём/i.test(rName)) {
        weightQty = rInfo;
      }
      infoText += ' ' + rName + ' ' + rInfo;
    }

    var nutr = parseRoskachestvoNutrition(infoText) || parseRoskachestvoNutrition(item.description || '');
    var estimated = false;
    var defGrams = parseDefaultGrams({ quantity: weightQty });

    if (!nutr) {
      if (isZeroCalorieDrinkName(title)) {
        nutr = { k: 0, p: 0, f: 0, c: 0 };
      } else {
        var est = matchFoodNutritionByName(title + ' ' + (item.category_name || ''));
        if (est) {
          nutr = { k: est.k, p: est.p, f: est.f, c: est.c };
          if (defGrams === 100 && est.defaultGrams) {
            defGrams = est.defaultGrams;
          }
          estimated = true;
        } else {
          nutr = { k: 0, p: 0, f: 0, c: 0 };
          estimated = true;
        }
      }
    }

    var ratingNum = Number(item.total_rating);
    var qualityRating = isFinite(ratingNum) && ratingNum > 0
      ? Math.round(ratingNum * 10) / 10
      : null;

    return {
      found: true,
      estimated: estimated,
      product: {
        code: code || '',
        name: title,
        brand: brand,
        k: nutr.k,
        p: nutr.p,
        f: nutr.f,
        c: nutr.c,
        defaultGrams: defGrams,
        qualityRating: qualityRating,
        estimated: estimated,
        updatedAt: Date.now()
      }
    };
  }

  function queryRoskachestvo(code) {
    var url = 'https://rskrf.ru/rest/1/search/barcode?barcode=' + encodeURIComponent(code);
    return fetchWithTimeout(url, 8000).then(function (data) {
      var item = data && data.response;
      if (!item || Array.isArray(item) || !item.title) {
        return { found: false };
      }
      return extractRoskachestvoItem(item, code);
    });
  }

  function searchRoskachestvoByName(query) {
    var q = String(query || '').trim();
    if (q.length < 2) return Promise.resolve([]);
    var url = 'https://rskrf.ru/rest/1/search/product?query=' + encodeURIComponent(q);
    return fetchWithTimeout(url, 8000)
      .then(function (data) {
        var arr = data && data.response && data.response.products;
        if (!Array.isArray(arr)) return [];
        var out = [];
        for (var i = 0; i < arr.length && out.length < 8; i++) {
          var it = arr[i];
          if (!it || !it.id || !it.title) continue;
          var rNum = Number(it.total_rating);
          out.push({
            id: String(it.id),
            title: String(it.title).trim(),
            manufacturer: String(it.manufacturer || '').trim(),
            rating: isFinite(rNum) && rNum > 0 ? Math.round(rNum * 10) / 10 : null
          });
        }
        return out;
      })
      .catch(function () {
        return [];
      });
  }

  function fetchRoskachestvoById(id, targetBarcode) {
    if (!id) return Promise.resolve(null);
    var url = 'https://rskrf.ru/rest/1/product/' + encodeURIComponent(String(id));
    return fetchWithTimeout(url, 8000)
      .then(function (data) {
        var item = data && data.response;
        if (!item || Array.isArray(item) || !item.title) return null;
        return extractRoskachestvoItem(item, targetBarcode || '').product;
      })
      .catch(function () {
        return null;
      });
  }

  function queryUSDA(code) {
    var variants = getCodeVariants(code);
    var queryCode = variants[0];
    var url = 'https://api.nal.usda.gov/fdc/v1/foods/search?api_key=DEMO_KEY&query=' +
      encodeURIComponent(queryCode) + '&dataType=Branded&pageSize=3';
    return fetchWithTimeout(url, 7000).then(function (data) {
      var foods = data && data.foods;
      if (!Array.isArray(foods) || foods.length === 0) {
        return { found: false };
      }
      var matchFood = null;
      for (var i = 0; i < foods.length; i++) {
        var gtin = normalizeCode(foods[i] && foods[i].gtinUpc);
        if (gtin && variants.indexOf(gtin) >= 0) {
          matchFood = foods[i];
          break;
        }
      }
      if (!matchFood) return { found: false };

      var nutrients = Array.isArray(matchFood.foodNutrients) ? matchFood.foodNutrients : [];
      var k = NaN;
      var p = 0;
      var f = 0;
      var c = 0;
      for (var n = 0; n < nutrients.length; n++) {
        var nut = nutrients[n] || {};
        var num = String(nut.nutrientNumber || '');
        var val = toFiniteNumber(nut.value);
        if (isNaN(val)) continue;
        if (num === '208') k = val;
        else if (num === '203') p = Math.round(val * 10) / 10;
        else if (num === '204') f = Math.round(val * 10) / 10;
        else if (num === '205') c = Math.round(val * 10) / 10;
      }
      if (isNaN(k)) k = p * 4 + f * 9 + c * 4;
      k = Math.max(0, Math.round(k));

      var defGrams = 100;
      var srv = toFiniteNumber(matchFood.servingSize);
      var srvUnit = String(matchFood.servingSizeUnit || '').toLowerCase();
      if (!isNaN(srv) && (srvUnit === 'g' || srvUnit === 'ml' || srvUnit === 'г' || srvUnit === 'мл') && srv >= 10 && srv <= 500) {
        defGrams = Math.round(srv);
      }

      var rawTitle = String(matchFood.description || '').trim();
      var brand = String(matchFood.brandOwner || matchFood.brandName || '').trim();
      var name = rawTitle || brand || ('Товар ' + code);

      return {
        found: true,
        estimated: false,
        product: {
          code: code,
          name: name,
          brand: brand,
          k: k,
          p: p,
          f: f,
          c: c,
          defaultGrams: defGrams,
          estimated: false,
          updatedAt: Date.now()
        }
      };
    });
  }

  function runParallelWave(tasks, stateTrack) {
    return new Promise(function (resolve) {
      var remaining = tasks.length;
      if (remaining === 0) {
        resolve(null);
        return;
      }
      var candidates = new Array(tasks.length);
      var finished = false;

      function checkDone() {
        if (finished) return;
        for (var i = 0; i < candidates.length; i++) {
          var cand = candidates[i];
          if (cand && cand.status === 'ok' && cand.source.indexOf('_est') < 0) {
            finished = true;
            resolve(cand);
            return;
          }
        }
        if (remaining <= 0) {
          for (var j = 0; j < candidates.length; j++) {
            if (candidates[j] && candidates[j].status === 'ok') {
              finished = true;
              resolve(candidates[j]);
              return;
            }
          }
          finished = true;
          resolve(null);
        }
      }

      tasks.forEach(function (t, idx) {
        t.run()
          .then(function (res) {
            stateTrack.anySuccess = true;
            if (res && res.found && res.product) {
              candidates[idx] = {
                status: 'ok',
                source: res.estimated ? t.srcEst : t.src,
                product: res.product
              };
            }
          })
          .catch(function () {})
          .then(function () {
            remaining -= 1;
            checkDone();
          });
      });
    });
  }

  function lookupProduct(rawCode, localCache) {
    var code = normalizeCode(rawCode);
    if (!code) {
      return Promise.resolve({ status: 'invalid', code: String(rawCode || '') });
    }

    if (localCache && localCache[code]) {
      return Promise.resolve({
        status: 'ok',
        source: 'local',
        product: localCache[code]
      });
    }

    var builtRes = lookupBuiltinRuDb(code);
    if (builtRes) {
      return Promise.resolve(builtRes);
    }

    var stateTrack = { anySuccess: false };
    var variants = getCodeVariants(code);
    var altCode = variants.length > 1 ? variants[1] : code;

    var wave1 = [
      {
        run: function () { return queryOpenFoodFacts('https://ru.openfoodfacts.org', code); },
        src: 'online',
        srcEst: 'online_est'
      },
      {
        run: function () { return queryRoskachestvo(code); },
        src: 'roskachestvo',
        srcEst: 'roskachestvo_est'
      }
    ];

    var wave2 = [
      {
        run: function () { return queryOpenFoodFacts('https://world.openfoodfacts.org', code); },
        src: 'online',
        srcEst: 'online_est'
      },
      {
        run: function () { return queryOpenFoodFacts('https://world.openproductsfacts.org', code); },
        src: 'online',
        srcEst: 'online_est'
      },
      {
        run: function () { return queryUSDA(code); },
        src: 'usda',
        srcEst: 'usda'
      }
    ];

    if (altCode !== code) {
      wave2.push({
        run: function () { return queryOpenFoodFacts('https://world.openfoodfacts.org', altCode); },
        src: 'online',
        srcEst: 'online_est'
      });
    }

    return runParallelWave(wave1, stateTrack).then(function (w1Res) {
      if (w1Res) return w1Res;
      return runParallelWave(wave2, stateTrack).then(function (w2Res) {
        if (w2Res) return w2Res;
        return { status: 'not_found', code: code, offline: !stateTrack.anySuccess };
      });
    });
  }

  function calcPortion(product, grams) {
    var g = Math.max(1, Math.round(Number(grams) || 100));
    var factor = g / 100;
    return {
      grams: g,
      kcal: Math.round((Number(product.k) || 0) * factor),
      protein: Math.round((Number(product.p) || 0) * factor * 10) / 10,
      fat: Math.round((Number(product.f) || 0) * factor * 10) / 10,
      carbs: Math.round((Number(product.c) || 0) * factor * 10) / 10
    };
  }

  global.BARCODE_SCANNER = {
    normalizeCode: normalizeCode,
    isValidEAN13: isValidEAN13,
    isValidEAN8: isValidEAN8,
    decodeGrayBand: decodeGrayBand,
    decodeFromCanvas: decodeFromCanvas,
    warmupScanner: warmupScanner,
    detectInSource: detectInSource,
    detectInSnapshot: detectInSnapshot,
    detectInPhoto: detectInPhoto,
    hasZBar: function () {
      return Boolean(global.zbarWasm);
    },
    hasZXing: function () {
      return Boolean(global.ZXing);
    },
    getRuDbCount: function () {
      return global.BARCODE_RU_DB ? Object.keys(global.BARCODE_RU_DB).length : 0;
    },
    parseRoskachestvoNutrition: parseRoskachestvoNutrition,
    matchFoodNutritionByName: matchFoodNutritionByName,
    searchRoskachestvoByName: searchRoskachestvoByName,
    fetchRoskachestvoById: fetchRoskachestvoById,
    lookupProduct: lookupProduct,
    calcPortion: calcPortion
  };
})(window);
