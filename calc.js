/* ------------------------------------------------------------------
   Arved — pure calculation logic, shared by index.html and the tests
   in test/calc.test.js. No DOM, no storage, no dependencies: every
   function takes plain values and returns plain values, so the money
   math can be verified with `npm test` (plain Node, node:test).

   Loaded in the browser as a classic script before the app script in
   index.html (exposes window.ArvedCalc) and required from Node tests
   via module.exports. Keep it next to sw.js / index.html and listed
   in the service worker precache so the app still works offline.
   ------------------------------------------------------------------ */
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
    root.ArvedCalc = api;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    // Форматирование чисел
    function fmtWater(num) {
        return Number(num).toFixed(3);
    }

    function fmtMoney(num) {
        return Number(num).toFixed(2);
    }

    /* Основной расчёт: расход и суммы по счётчикам (холодная вода,
       горячая вода, электричество). Hot water is optional for
       backwards compatibility: both readings empty/absent means no
       hot meter and contributes 0; exactly one filled is incomplete.
       Inputs are the raw field values (strings or numbers), exactly as
       calculate() in index.html read them: tariffs are clamped to >= 0,
       an unparsable tariff counts as 0, water diff is rounded to 3
       decimals, electricity diff to whole kWh, costs and total to
       cents. A current reading below the previous one is an error and
       contributes 0; missing readings contribute 0 and make the result
       incomplete. */
    function computeReadings(input) {
        const wTariff = Math.max(0, parseFloat(input.waterTariff) || 0);
        const hTariff = Math.max(0, parseFloat(input.hotTariff) || 0);
        // Electricity: fixed package tariff, or exchange (Nord Pool spot)
        // entered manually as the period average plus seller margin and
        // network fee, all in €/kWh. Offline app: no live price fetch.
        const elecTariffMode = input.elecTariffMode === 'exchange' ? 'exchange' : 'fixed';
        const spotPrice = Math.max(0, parseFloat(input.spotPrice) || 0);
        const sellerMargin = Math.max(0, parseFloat(input.sellerMargin) || 0);
        const networkFee = Math.max(0, parseFloat(input.networkFee) || 0);
        const eTariff = elecTariffMode === 'exchange'
            ? +(spotPrice + sellerMargin + networkFee).toFixed(6)
            : Math.max(0, parseFloat(input.elecTariff) || 0);

        const pWater = parseFloat(input.prevWater);
        const cWater = parseFloat(input.currWater);
        const pHot = parseFloat(input.prevHot);
        const cHot = parseFloat(input.currHot);
        const pElec = parseFloat(input.prevElec);
        const cElec = parseFloat(input.currElec);

        let waterDiff = 0;
        let waterCost = 0;
        let hasWaterError = false;

        if (!isNaN(pWater) && !isNaN(cWater)) {
            if (cWater < pWater) {
                hasWaterError = true;
            } else {
                waterDiff = +(cWater - pWater).toFixed(3);
                waterCost = +(waterDiff * wTariff).toFixed(2);
            }
        }

        let hotDiff = 0;
        let hotCost = 0;
        let hasHotError = false;

        if (!isNaN(pHot) && !isNaN(cHot)) {
            if (cHot < pHot) {
                hasHotError = true;
            } else {
                hotDiff = +(cHot - pHot).toFixed(3);
                hotCost = +(hotDiff * hTariff).toFixed(2);
            }
        }

        let elecDiff = 0;
        let elecCost = 0;
        let hasElecError = false;

        if (!isNaN(pElec) && !isNaN(cElec)) {
            if (cElec < pElec) {
                hasElecError = true;
            } else {
                elecDiff = Math.round(cElec - pElec);
                elecCost = +(elecDiff * eTariff).toFixed(2);
            }
        }

        const total = +(waterCost + hotCost + elecCost).toFixed(2);
        const hotComplete = (isNaN(pHot) && isNaN(cHot)) || (!isNaN(pHot) && !isNaN(cHot));
        const hasHot = !isNaN(pHot) && !isNaN(cHot);

        return {
            hasError: hasWaterError || hasHotError || hasElecError,
            hasWaterError,
            hasHotError,
            hasElecError,
            isComplete: !isNaN(pWater) && !isNaN(cWater) && !isNaN(pElec) && !isNaN(cElec) && hotComplete,
            hasHot,
            pWater, cWater, waterDiff, waterCost, wTariff,
            pHot, cHot, hotDiff, hotCost, hTariff,
            pElec, cElec, elecDiff, elecCost, eTariff,
            elecTariffMode, spotPrice, sellerMargin, networkFee,
            total
        };
    }

    /* Сравнение расхода с предыдущим сохранённым периодом.
       Returns null when there is nothing to compare (either side 0 or
       missing), otherwise the percent change and how renderTrend
       presents it. */
    function trendInfo(currentDiff, previousDiff) {
        if (!previousDiff || !currentDiff) return null;

        const pct = ((currentDiff - previousDiff) / previousDiff) * 100;
        return {
            pct,
            arrow: pct > 0 ? '▲' : '▼',
            isUp: pct > 0,
            rounded: Math.round(Math.abs(pct))
        };
    }

    /* Предупреждение о подозрительно большом расходе.
       Compared against the most recent history entry with a positive
       water diff (history is newest-first). A reading at least 3x the
       previous period is a 'jump'; otherwise a diff at or above the
       hard threshold (200 m³ water, 5000 kWh electricity) is 'huge'.
       Jump takes precedence when both apply. */
    function sanityIssues(waterDiff, elecDiff, historyData, hotDiff) {
        const last = (historyData || []).find(x => x.waterDiff > 0);
        const lastHot = (historyData || []).find(x => x.hotDiff > 0);
        const issues = [];

        const rules = [
            { kind: 'water', diff: waterDiff, prev: last ? Number(last.waterDiff) : 0, hard: 200 },
            { kind: 'hot', diff: hotDiff, prev: lastHot ? Number(lastHot.hotDiff) : 0, hard: 200 },
            { kind: 'elec', diff: elecDiff, prev: last ? Number(last.elecDiff) : 0, hard: 5000 }
        ];

        rules.forEach(rule => {
            if (!rule.diff || rule.diff <= 0) return;

            const factor = rule.prev > 0 ? rule.diff / rule.prev : 0;
            const jumped = rule.prev > 0 && factor >= 3;
            const huge = rule.diff >= rule.hard;

            if (jumped) {
                issues.push({ kind: rule.kind, type: 'jump', diff: rule.diff, prev: rule.prev, factor });
            } else if (huge) {
                issues.push({ kind: rule.kind, type: 'huge', diff: rule.diff, prev: rule.prev, hard: rule.hard });
            }
        });

        return issues;
    }

    // Показания при заселении: unparsable fields fall back to defaults.
    function parseBase(waterValue, elecValue, defaults, hotValue) {
        const w = parseFloat(waterValue);
        const e = parseFloat(elecValue);
        const h = parseFloat(hotValue);
        const d = defaults || {};
        return {
            water: isNaN(w) ? (d.water || 0) : w,
            elec: isNaN(e) ? (d.elec || 0) : e,
            hot: isNaN(h) ? (d.hot || 0) : h
        };
    }

    /* Расход с момента заселения. Uses the current reading when present,
       otherwise the previous one. A side is null (shown as "—") when the
       base is not positive or the result would be negative/missing. */
    function sinceMoveIn(base, pWater, cWater, pElec, cElec, pHot, cHot) {
        const waterNow = !isNaN(cWater) ? cWater : pWater;
        const elecNow = !isNaN(cElec) ? cElec : pElec;
        const hotNow = !isNaN(cHot) ? cHot : pHot;

        const sinceWater = isNaN(waterNow) ? NaN : waterNow - base.water;
        const sinceElec = isNaN(elecNow) ? NaN : elecNow - base.elec;
        const sinceHot = isNaN(hotNow) ? NaN : hotNow - (base.hot || 0);

        return {
            water: (base.water > 0 && sinceWater >= 0) ? sinceWater : null,
            elec: (base.elec > 0 && sinceElec >= 0) ? sinceElec : null,
            hot: ((base.hot || 0) > 0 && sinceHot >= 0) ? sinceHot : null
        };
    }

    // Название текущего месяца на выбранном языке ("Декабрь 2026").
    function defaultPeriodName(months, now) {
        const date = now || new Date();
        return `${months[date.getMonth()]} ${date.getFullYear()}`;
    }

    /* Month names in both UI languages, for parsing saved labels only.
       A period saved while the UI was in one language must still parse
       after switching to the other, so parsing accepts RU and ET names
       regardless of the current language; the result is rendered in the
       caller's `months`. No name is shared between the two lists with a
       different meaning, so a flat lookup is unambiguous. */
    const MONTH_NAMES = [
        ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
            'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'],
        ['Jaanuar', 'Veebruar', 'Märts', 'Aprill', 'Mai', 'Juuni',
            'Juuli', 'August', 'September', 'Oktoober', 'November', 'Detsember']
    ];

    function monthIndex(name) {
        const wanted = name.trim().toLowerCase();
        for (const list of MONTH_NAMES) {
            const idx = list.findIndex(m => m.toLowerCase() === wanted);
            if (idx >= 0) return idx;
        }
        return -1;
    }

    /* Следующий период после сохранённой записи. Parses "<Month> <Year>"
       with the month name in either RU or ET (see MONTH_NAMES above);
       anything unparsable falls back to the month after `now`.
       December rolls over to January of next year. */
    function nextPeriodName(fromLabel, months, now) {
        const date = now || new Date();
        const raw = (fromLabel || '').trim();
        const spaceAt = raw.lastIndexOf(' ');

        if (spaceAt > 0) {
            const name = raw.slice(0, spaceAt);
            const year = parseInt(raw.slice(spaceAt + 1), 10);
            const idx = monthIndex(name);

            if (idx >= 0 && !isNaN(year)) {
                const nextIdx = (idx + 1) % 12;
                return `${months[nextIdx]} ${nextIdx === 0 ? year + 1 : year}`;
            }
        }

        const nextIdx = (date.getMonth() + 1) % 12;
        return `${months[nextIdx]} ${nextIdx === 0 ? date.getFullYear() + 1 : date.getFullYear()}`;
    }

    // Короткая подпись периода для графика: "Декабрь 2026" -> "Дек 26".
    function chartLabel(date) {
        const full = String(date || '');
        const m = full.match(/^([^\s]+)\s+(\d{4})$/);
        if (m) return `${m[1].slice(0, 3)} ${m[2].slice(2)}`;
        return full.slice(0, 6);
    }

    /* Экспорт истории в CSV.
       Format choices, for Excel/LibreOffice in RU/ET locales:
       - UTF-8 BOM up front, so Cyrillic and ä/ö/ü survive opening the
         file by double-click (Excel otherwise guesses a legacy codepage).
       - Semicolon delimiter with comma as the decimal separator, the
         combination those locales expect; a comma delimiter would make
         every decimal number split into two columns.
       - CRLF line endings, fields quoted when they contain the
         delimiter, a quote or a line break (quotes doubled, RFC 4180).
       - Text starting with = + - @ is prefixed with an apostrophe so a
         period label can never be interpreted as a spreadsheet formula.
       History is stored newest-first; the export is oldest-first so it
       reads chronologically. Per-meter costs are not stored in history
       entries, so they are recomputed exactly as computeReadings does
       (diff x tariff, rounded to cents); an entry without a tariff
       (older saves) gets empty tariff/cost cells rather than invented
       numbers. `labels` supplies the localized column headers. */
    const CSV_HEADERS_FALLBACK = [
        'Period',
        'Cold water prev (m³)', 'Cold water curr (m³)', 'Cold water diff (m³)',
        'Cold water tariff (€/m³)', 'Cold water cost (€)',
        'Hot water prev (m³)', 'Hot water curr (m³)', 'Hot water diff (m³)',
        'Hot water tariff (€/m³)', 'Hot water cost (€)',
        'Electricity prev (kWh)', 'Electricity curr (kWh)',
        'Electricity diff (kWh)', 'Electricity tariff (€/kWh)',
        'Electricity cost (€)', 'Electricity tariff mode',
        'Spot price (€/kWh)', 'Seller margin (€/kWh)', 'Network fee (€/kWh)',
        'Total (€)'
    ];
    // Pre-hot-water export format (12 columns), still accepted on import.
    const CSV_HEADERS_FALLBACK_OLD = [
        'Period',
        'Water prev (m³)', 'Water curr (m³)', 'Water diff (m³)',
        'Water tariff (€/m³)', 'Water cost (€)',
        'Electricity prev (kWh)', 'Electricity curr (kWh)',
        'Electricity diff (kWh)', 'Electricity tariff (€/kWh)',
        'Electricity cost (€)', 'Total (€)'
    ];

    function csvCell(value) {
        let text = value === null || value === undefined ? '' : String(value);
        if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
        if (/[";\r\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
        return text;
    }

    // Число с запятой как десятичным разделителем; пустая ячейка, если
    // значения нет. `decimals` фиксирует точность (вода 3, деньги 2);
    // без него лишние нули в конце отбрасываются (тарифы).
    function csvNum(value, decimals) {
        const num = Number(value);
        if (value === null || value === undefined || value === '' || !isFinite(num)) return '';
        let text = decimals === undefined
            ? String(Math.round(num * 10000) / 10000)
            : num.toFixed(decimals);
        return text.replace('.', ',');
    }

    function csvCost(diff, tariff) {
        const d = Number(diff);
        const t = Number(tariff);
        if (!isFinite(d) || tariff === null || tariff === undefined || tariff === '' || !isFinite(t)) return '';
        return csvNum(+(d * t).toFixed(2), 2);
    }

    function historyToCsv(historyData, labels) {
        const headers = (Array.isArray(labels) && labels.length === CSV_HEADERS_FALLBACK.length)
            ? labels
            : CSV_HEADERS_FALLBACK;
        const rows = [headers.map(csvCell).join(';')];

        (historyData || []).slice().reverse().forEach(item => {
            const entry = item || {};
            const exchange = entry.elecTariffMode === 'exchange';
            rows.push([
                csvCell(entry.date),
                csvNum(entry.prevWater, 3),
                csvNum(entry.currWater, 3),
                csvNum(entry.waterDiff, 3),
                csvNum(entry.waterTariff),
                csvCost(entry.waterDiff, entry.waterTariff),
                csvNum(entry.prevHot, 3),
                csvNum(entry.currHot, 3),
                csvNum(entry.hotDiff, 3),
                csvNum(entry.hotTariff),
                csvCost(entry.hotDiff, entry.hotTariff),
                csvNum(entry.prevElec, 0),
                csvNum(entry.currElec, 0),
                csvNum(entry.elecDiff, 0),
                csvNum(entry.elecTariff),
                csvCost(entry.elecDiff, entry.elecTariff),
                csvCell(exchange ? 'exchange' : (entry.elecTariff === undefined ? '' : 'fixed')),
                exchange ? csvNum(entry.spotPrice) : '',
                exchange ? csvNum(entry.sellerMargin) : '',
                exchange ? csvNum(entry.networkFee) : '',
                csvNum(entry.total, 2)
            ].join(';'));
        });

        return '\uFEFF' + rows.join('\r\n') + '\r\n';
    }

    /* Импорт истории из CSV — обратная операция к historyToCsv.
       Accepts the exact export format (UTF-8 BOM, semicolon delimiter,
       comma decimals, CRLF, RFC 4180 quoting, RU or ET headers) and is
       tolerant about the rest: comma delimiter with dot decimals,
       mixed decimal separators, spaces as thousand separators, extra
       whitespace, empty lines and a trailing delimiter. Headers must
       be present (either language, regardless of UI language) — a
       file without a recognisable header row is rejected whole, so a
       random CSV can never half-import into the history.

       Returns { entries, skipped, error }:
       - entries: parsed history entries in file order (export writes
         oldest first), with the stored field names. id/createdAt are
         assigned by mergeHistory, not here.
       - skipped: data rows that were present but invalid (missing or
         unparsable readings, current below previous, wrong column
         count). Empty lines are not counted.
       - error: null, or 'empty' / 'missing-header' / 'no-valid-rows'
         when nothing could be imported at all.
       Per-meter cost columns are ignored (they are recomputed on
       export); diffs and total are recomputed from readings+tariffs
       exactly as computeReadings does when tariffs are present, and
       taken from the file when they are not (older entries). */
    const CSV_HEADERS_RU = [
        'Период', 'Холодная вода, предыдущее (м³)', 'Холодная вода, текущее (м³)',
        'Холодная вода, расход (м³)', 'Тариф холодной воды (€/м³)', 'Сумма за холодную воду (€)',
        'Горячая вода, предыдущее (м³)', 'Горячая вода, текущее (м³)',
        'Горячая вода, расход (м³)', 'Тариф горячей воды (€/м³)', 'Сумма за горячую воду (€)',
        'Электричество, предыдущее (kWh)', 'Электричество, текущее (kWh)',
        'Электричество, расход (kWh)', 'Тариф электричества (€/kWh)',
        'Сумма за электричество (€)', 'Тип тарифа электричества',
        'Биржевая цена (€/kWh)', 'Маржа продавца (€/kWh)', 'Сетевая плата (€/kWh)',
        'Итого (€)'
    ];
    const CSV_HEADERS_ET = [
        'Periood', 'Külm vesi, eelmine (m³)', 'Külm vesi, praegune (m³)',
        'Külm vesi, tarbimine (m³)', 'Külma vee tariif (€/m³)', 'Külma vee summa (€)',
        'Soe vesi, eelmine (m³)', 'Soe vesi, praegune (m³)',
        'Soe vesi, tarbimine (m³)', 'Sooja vee tariif (€/m³)', 'Sooja vee summa (€)',
        'Elekter, eelmine (kWh)', 'Elekter, praegune (kWh)',
        'Elekter, tarbimine (kWh)', 'Elektri tariif (€/kWh)',
        'Elektri summa (€)', 'Elektri tariifi tüüp',
        'Börsihind (€/kWh)', 'Müüja marginaal (€/kWh)', 'Võrgutasu (€/kWh)',
        'Kokku (€)'
    ];
    const CSV_HEADERS_RU_OLD = [
        'Период', 'Вода, предыдущее (м³)', 'Вода, текущее (м³)', 'Вода, расход (м³)',
        'Тариф воды (€/м³)', 'Сумма за воду (€)', 'Электричество, предыдущее (kWh)',
        'Электричество, текущее (kWh)', 'Электричество, расход (kWh)',
        'Тариф электричества (€/kWh)', 'Сумма за электричество (€)', 'Итого (€)'
    ];
    const CSV_HEADERS_ET_OLD = [
        'Periood', 'Vesi, eelmine (m³)', 'Vesi, praegune (m³)', 'Vesi, tarbimine (m³)',
        'Vee tariif (€/m³)', 'Vee summa (€)', 'Elekter, eelmine (kWh)',
        'Elekter, praegune (kWh)', 'Elekter, tarbimine (kWh)',
        'Elektri tariif (€/kWh)', 'Elektri summa (€)', 'Kokku (€)'
    ];
    const CSV_HEADER_SETS = [
        CSV_HEADERS_FALLBACK, CSV_HEADERS_RU, CSV_HEADERS_ET,
        CSV_HEADERS_FALLBACK_OLD, CSV_HEADERS_RU_OLD, CSV_HEADERS_ET_OLD
    ];

    function normalizeHeader(cell) {
        return String(cell || '').replace(/^\uFEFF/, '').trim().toLowerCase();
    }

    // Returns the column count of the matched format (21 current,
    // 12 pre-hot-water), or 0 when the row is not a known header.
    function csvHeaderColumns(cells) {
        if (!cells || cells.length < 2) return 0;
        const normalized = cells.map(normalizeHeader);
        while (normalized.length > 0 && normalized[normalized.length - 1] === '') normalized.pop();
        const set = CSV_HEADER_SETS.find(candidate =>
            candidate.length === normalized.length &&
            candidate.every((header, i) => normalizeHeader(header) === normalized[i]));
        return set ? set.length : 0;
    }

    // RFC 4180 tokenizer: quoted fields may contain the delimiter,
    // doubled quotes and line breaks. Returns an array of rows, each
    // an array of raw string cells.
    function tokenizeCsv(text, delimiter) {
        const rows = [];
        let row = [];
        let cell = '';
        let inQuotes = false;

        for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if (inQuotes) {
                if (ch === '"') {
                    if (text[i + 1] === '"') { cell += '"'; i++; }
                    else inQuotes = false;
                } else {
                    cell += ch;
                }
            } else if (ch === '"' && cell.trim() === '') {
                inQuotes = true;
                cell = '';
            } else if (ch === delimiter) {
                row.push(cell);
                cell = '';
            } else if (ch === '\n' || ch === '\r') {
                if (ch === '\r' && text[i + 1] === '\n') i++;
                row.push(cell);
                cell = '';
                rows.push(row);
                row = [];
            } else {
                cell += ch;
            }
        }
        if (cell !== '' || row.length > 0) {
            row.push(cell);
            rows.push(row);
        }
        return rows;
    }

    // Delimiter from the header line: whichever of ; or , appears more
    // often outside quotes. Export writes ; (RU/ET Excel), a file
    // re-saved by a US-locale spreadsheet comes back with ,.
    function detectCsvDelimiter(text) {
        const firstLine = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)
            .find(line => line.trim() !== '') || '';
        let semicolons = 0;
        let commas = 0;
        let inQuotes = false;
        for (const ch of firstLine) {
            if (ch === '"') inQuotes = !inQuotes;
            else if (!inQuotes && ch === ';') semicolons++;
            else if (!inQuotes && ch === ',') commas++;
        }
        return commas > semicolons ? ',' : ';';
    }

    /* Число из CSV-ячейки: пробелы (включая неразрывные) — разделители
       тысяч, десятичный разделитель — запятая или точка; если есть оба,
       десятичный — последний. Пустая ячейка -> null, мусор -> NaN. */
    function parseCsvNumber(value) {
        let text = String(value === null || value === undefined ? '' : value)
            .replace(/[\s\u00A0\u202F]/g, '')
            .replace(/€$/, '');
        if (text === '') return null;
        if (text.includes(',') && text.includes('.')) {
            text = text.lastIndexOf(',') > text.lastIndexOf('.')
                ? text.replace(/\./g, '').replace(',', '.')
                : text.replace(/,/g, '');
        } else {
            text = text.replace(',', '.');
        }
        if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(text)) return NaN;
        return Number(text);
    }

    function csvRowToEntry(cells, columns) {
        const width = columns === 12 ? 12 : 21;
        // Trailing delimiter / empty extra cells are fine; real extra
        // data means this is not our format.
        const trimmed = cells.slice();
        while (trimmed.length > width && trimmed[trimmed.length - 1].trim() === '') trimmed.pop();
        if (trimmed.length > width) return null;
        while (trimmed.length < width) trimmed.push('');

        let date = trimmed[0].trim();
        // Undo the formula neutralisation historyToCsv applies.
        if (/^'[=+\-@]/.test(date)) date = date.slice(1);
        if (date === '') return null;

        const num = i => parseCsvNumber(trimmed[i]);
        const prevWater = num(1);
        const currWater = num(2);
        const waterDiffFile = num(3);
        const waterTariff = num(4);
        // Hot water + exchange columns exist only in the 21-column
        // format; old files simply have no hot meter / fixed tariff.
        const hasHotCols = width === 21;
        const prevHot = hasHotCols ? num(6) : null;
        const currHot = hasHotCols ? num(7) : null;
        const hotDiffFile = hasHotCols ? num(8) : null;
        const hotTariff = hasHotCols ? num(9) : null;
        const eBase = hasHotCols ? 11 : 6;
        const prevElec = num(eBase);
        const currElec = num(eBase + 1);
        const elecDiffFile = num(eBase + 2);
        const elecTariff = num(eBase + 3);
        const modeText = hasHotCols ? trimmed[16].trim().toLowerCase() : '';
        const spotPrice = hasHotCols ? num(17) : null;
        const sellerMargin = hasHotCols ? num(18) : null;
        const networkFee = hasHotCols ? num(19) : null;
        const totalFile = num(width - 1);

        const required = [prevWater, currWater, waterDiffFile, prevElec, currElec, elecDiffFile, totalFile];
        if (required.some(v => v === null || isNaN(v) || v < 0)) return null;
        if (currWater < prevWater || currElec < prevElec) return null;
        if ((waterTariff !== null && (isNaN(waterTariff) || waterTariff < 0)) ||
            (elecTariff !== null && (isNaN(elecTariff) || elecTariff < 0)) ||
            (hotTariff !== null && (isNaN(hotTariff) || hotTariff < 0))) return null;

        // Hot meter: all reading cells empty = entry predates hot
        // water; partially filled or invalid = broken row.
        const hotCells = [prevHot, currHot, hotDiffFile];
        const hasHot = hotCells.some(v => v !== null);
        if (hasHot && (hotCells.some(v => v === null || isNaN(v) || v < 0) || currHot < prevHot)) {
            return null;
        }

        const exchange = modeText === 'exchange' ||
            (modeText === '' && [spotPrice, sellerMargin, networkFee].some(v => v !== null));
        if (modeText !== '' && modeText !== 'fixed' && modeText !== 'exchange') return null;
        if ([spotPrice, sellerMargin, networkFee].some(v => v !== null && (isNaN(v) || v < 0))) return null;

        const entry = {
            date,
            prevWater,
            currWater,
            waterDiff: +(currWater - prevWater).toFixed(3),
            prevElec: Math.round(prevElec),
            currElec: Math.round(currElec),
            elecDiff: Math.round(currElec - prevElec)
        };
        if (hasHot) {
            entry.prevHot = prevHot;
            entry.currHot = currHot;
            entry.hotDiff = +(currHot - prevHot).toFixed(3);
            if (hotTariff !== null) entry.hotTariff = hotTariff;
        }
        if (waterTariff !== null) entry.waterTariff = waterTariff;
        if (elecTariff !== null) entry.elecTariff = elecTariff;
        if (exchange) {
            entry.elecTariffMode = 'exchange';
            entry.spotPrice = spotPrice || 0;
            entry.sellerMargin = sellerMargin || 0;
            entry.networkFee = networkFee || 0;
            // Effective tariff is the sum of components when present.
            if (spotPrice !== null || sellerMargin !== null || networkFee !== null) {
                entry.elecTariff = +((spotPrice || 0) + (sellerMargin || 0) + (networkFee || 0)).toFixed(6);
            }
        }

        // With all applicable tariffs the total is recomputed exactly
        // as computeReadings does; without them the file total stands.
        const tariffsKnown = waterTariff !== null && entry.elecTariff !== undefined &&
            (!hasHot || hotTariff !== null);
        entry.total = tariffsKnown
            ? +(+(entry.waterDiff * waterTariff).toFixed(2) +
                (hasHot ? +(entry.hotDiff * hotTariff).toFixed(2) : 0) +
                +(entry.elecDiff * entry.elecTariff).toFixed(2)).toFixed(2)
            : +totalFile.toFixed(2);
        return entry;
    }

    function parseCsvHistory(text) {
        const raw = String(text === null || text === undefined ? '' : text)
            .replace(/^\uFEFF/, '');
        if (raw.trim() === '') return { entries: [], skipped: 0, error: 'empty' };

        const rows = tokenizeCsv(raw, detectCsvDelimiter(raw))
            .filter(row => row.some(cell => cell.trim() !== ''));
        if (rows.length === 0) return { entries: [], skipped: 0, error: 'empty' };
        const columns = csvHeaderColumns(rows[0]);
        if (!columns) {
            return { entries: [], skipped: 0, error: 'missing-header' };
        }

        const entries = [];
        let skipped = 0;
        rows.slice(1).forEach(row => {
            const entry = csvRowToEntry(row, columns);
            if (entry) entries.push(entry);
            else skipped++;
        });

        if (entries.length === 0) return { entries: [], skipped, error: 'no-valid-rows' };
        return { entries, skipped, error: null };
    }

    /* Ключ периода для сортировки истории (новые первыми, как хранится):
       "Декабрь 2026" / "Detsember 2026" в любом языке, а также даты
       вида 25.12.2026 и 2026-12-25. null — период не распознать. */
    function periodSortKey(label) {
        const raw = String(label || '').trim().replace(/\s+/g, ' ');
        const spaceAt = raw.lastIndexOf(' ');
        if (spaceAt > 0) {
            const idx = monthIndex(raw.slice(0, spaceAt));
            const year = parseInt(raw.slice(spaceAt + 1), 10);
            if (idx >= 0 && !isNaN(year)) return year * 12 + idx;
        }
        let m = raw.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
        if (m) return Number(m[3]) * 12 + (Number(m[2]) - 1);
        m = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
        if (m) return Number(m[1]) * 12 + (Number(m[2]) - 1);
        return null;
    }

    function normalizePeriodLabel(label) {
        return String(label || '').trim().replace(/\s+/g, ' ').toLowerCase();
    }

    /* Слияние импортированной истории с существующей. Existing history
       is never wiped: an imported entry replaces the existing entry
       with the same period label (keeping its id/createdAt), new
       periods are added, untouched periods stay. A period repeated
       inside the file itself: the later row wins. The result is
       sorted newest-first by period (unrecognisable labels keep their
       relative order at the end). Pure: inputs are not mutated;
       `now` is injectable for tests. */
    function mergeHistory(existing, imported, now) {
        const stamp = typeof now === 'number' ? now : Date.now();
        const result = (existing || []).map(item => ({ ...item }));
        const indexByPeriod = new Map();
        result.forEach((item, i) => indexByPeriod.set(normalizePeriodLabel(item.date), i));

        let added = 0;
        let updated = 0;
        (imported || []).forEach((entry, i) => {
            const key = normalizePeriodLabel(entry.date);
            if (indexByPeriod.has(key)) {
                const at = indexByPeriod.get(key);
                result[at] = { ...result[at], ...entry, id: result[at].id, createdAt: result[at].createdAt };
                updated++;
            } else {
                indexByPeriod.set(key, result.length);
                result.push({
                    id: `import-${stamp}-${i}`,
                    createdAt: stamp + i,
                    ...entry
                });
                added++;
            }
        });

        const decorated = result.map((item, i) => ({ item, i, key: periodSortKey(item.date) }));
        decorated.sort((a, b) => {
            if (a.key !== null && b.key !== null && a.key !== b.key) return b.key - a.key;
            if (a.key !== null && b.key === null) return -1;
            if (a.key === null && b.key !== null) return 1;
            return a.i - b.i;
        });

        return { history: decorated.map(d => d.item), added, updated };
    }


    /* Прогноз счёта на следующий период по истории (новые первыми).
       If the same month last year is in history, its total is the
       forecast (seasonality beats a plain average for heating/water);
       otherwise the average of the last up-to-3 period totals.
       Needs at least 2 usable (positive-total) periods, else null —
       the UI simply hides the forecast then. Returns
       { amount, basis: 'same-month-last-year'|'average', periodsUsed }. */
    function forecastNextPeriod(historyData) {
        const usable = (historyData || []).filter(item =>
            item && isFinite(Number(item.total)) && Number(item.total) > 0);
        if (usable.length < 2) return null;

        const newestKey = periodSortKey(usable[0].date);
        if (newestKey !== null) {
            const lastYear = usable.find(item => periodSortKey(item.date) === newestKey + 1 - 12);
            if (lastYear) {
                return {
                    amount: +Number(lastYear.total).toFixed(2),
                    basis: 'same-month-last-year',
                    periodsUsed: 1
                };
            }
        }

        const recent = usable.slice(0, 3);
        const amount = recent.reduce((sum, item) => sum + Number(item.total), 0) / recent.length;
        return {
            amount: +amount.toFixed(2),
            basis: 'average',
            periodsUsed: recent.length
        };
    }


    /* Деление счёта между соседями. `shares` — веса долей (равные
       доли = все единицы, проценты = сами проценты). Amounts are
       rounded to cents and always sum exactly to the total: the
       rounding remainder goes to the largest share. Invalid input
       (no positive shares, negative total) returns []. */
    function splitBill(total, shares) {
        const amount = Number(total);
        const weights = (shares || []).map(Number).filter(w => isFinite(w) && w > 0);
        if (!isFinite(amount) || amount < 0 || weights.length === 0) return [];
        const weightSum = weights.reduce((a, b) => a + b, 0);
        const cents = Math.round(amount * 100);
        const parts = weights.map(w => Math.floor(cents * w / weightSum));
        let remainder = cents - parts.reduce((a, b) => a + b, 0);
        const order = weights.map((w, i) => i)
            .sort((a, b) => weights[b] - weights[a]);
        for (let i = 0; remainder > 0; i = (i + 1) % order.length) {
            parts[order[i]]++;
            remainder--;
        }
        return parts.map(c => c / 100);
    }

    /* Показание из распознанного текста фото счётчика. Best-effort:
       picks the longest digit sequence (meter displays are the longest
       number in frame), keeping a decimal part when OCR saw one.
       Returns a numeric string for the input field, or null. The user
       always verifies/edits — this never saves anything by itself. */
    function extractReadingFromText(text) {
        const raw = String(text || '');
        const candidates = raw.match(/\d[\d\s]*[.,]\d+|\d{3,}/g) || [];
        let best = null;
        candidates.forEach(candidate => {
            const cleaned = candidate.replace(/\s/g, '').replace(',', '.');
            const digits = cleaned.replace('.', '').length;
            if (!best || digits > best.digits) best = { value: cleaned, digits };
        });
        if (!best) return null;
        const num = Number(best.value);
        return isFinite(num) ? String(num) : null;
    }


    /* Цель-бюджет на месяц: прогресс текущего итога и прогноза.
       Returns null when no positive goal is set (UI hides the bar).
       status: 'under' while total <= goal, 'over' above it;
       forecastStatus likewise for the forecast amount when given. */
    function budgetProgress(total, goal, forecastAmount) {
        const g = Number(goal);
        if (!isFinite(g) || g <= 0) return null;
        const t = Math.max(0, Number(total) || 0);
        const f = forecastAmount === null || forecastAmount === undefined
            ? null : Math.max(0, Number(forecastAmount) || 0);
        return {
            goal: +g.toFixed(2),
            total: +t.toFixed(2),
            forecast: f === null ? null : +f.toFixed(2),
            remaining: +(g - t).toFixed(2),
            percent: Math.round(t / g * 100),
            forecastPercent: f === null ? null : Math.round(f / g * 100),
            status: t > g ? 'over' : 'under',
            forecastStatus: f === null ? null : (f > g ? 'over' : 'under')
        };
    }

    return {
        fmtWater,
        fmtMoney,
        computeReadings,
        trendInfo,
        sanityIssues,
        parseBase,
        sinceMoveIn,
        defaultPeriodName,
        nextPeriodName,
        chartLabel,
        historyToCsv,
        parseCsvHistory,
        mergeHistory,
        forecastNextPeriod,
        splitBill,
        extractReadingFromText,
        budgetProgress
    };
});
