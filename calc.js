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

    /* Основной расчёт: расход и суммы по двум счётчикам.
       Inputs are the raw field values (strings or numbers), exactly as
       calculate() in index.html read them: tariffs are clamped to >= 0,
       an unparsable tariff counts as 0, water diff is rounded to 3
       decimals, electricity diff to whole kWh, costs and total to
       cents. A current reading below the previous one is an error and
       contributes 0; missing readings contribute 0 and make the result
       incomplete. */
    function computeReadings(input) {
        const wTariff = Math.max(0, parseFloat(input.waterTariff) || 0);
        const eTariff = Math.max(0, parseFloat(input.elecTariff) || 0);

        const pWater = parseFloat(input.prevWater);
        const cWater = parseFloat(input.currWater);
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

        const total = +(waterCost + elecCost).toFixed(2);

        return {
            hasError: hasWaterError || hasElecError,
            hasWaterError,
            hasElecError,
            isComplete: !isNaN(pWater) && !isNaN(cWater) && !isNaN(pElec) && !isNaN(cElec),
            pWater, cWater, waterDiff, waterCost, wTariff,
            pElec, cElec, elecDiff, elecCost, eTariff,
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
    function sanityIssues(waterDiff, elecDiff, historyData) {
        const last = (historyData || []).find(x => x.waterDiff > 0);
        const issues = [];

        const rules = [
            { kind: 'water', diff: waterDiff, prev: last ? Number(last.waterDiff) : 0, hard: 200 },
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
    function parseBase(waterValue, elecValue, defaults) {
        const w = parseFloat(waterValue);
        const e = parseFloat(elecValue);
        return {
            water: isNaN(w) ? defaults.water : w,
            elec: isNaN(e) ? defaults.elec : e
        };
    }

    /* Расход с момента заселения. Uses the current reading when present,
       otherwise the previous one. A side is null (shown as "—") when the
       base is not positive or the result would be negative/missing. */
    function sinceMoveIn(base, pWater, cWater, pElec, cElec) {
        const waterNow = !isNaN(cWater) ? cWater : pWater;
        const elecNow = !isNaN(cElec) ? cElec : pElec;

        const sinceWater = isNaN(waterNow) ? NaN : waterNow - base.water;
        const sinceElec = isNaN(elecNow) ? NaN : elecNow - base.elec;

        return {
            water: (base.water > 0 && sinceWater >= 0) ? sinceWater : null,
            elec: (base.elec > 0 && sinceElec >= 0) ? sinceElec : null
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
            rows.push([
                csvCell(entry.date),
                csvNum(entry.prevWater, 3),
                csvNum(entry.currWater, 3),
                csvNum(entry.waterDiff, 3),
                csvNum(entry.waterTariff),
                csvCost(entry.waterDiff, entry.waterTariff),
                csvNum(entry.prevElec, 0),
                csvNum(entry.currElec, 0),
                csvNum(entry.elecDiff, 0),
                csvNum(entry.elecTariff),
                csvCost(entry.elecDiff, entry.elecTariff),
                csvNum(entry.total, 2)
            ].join(';'));
        });

        return '\uFEFF' + rows.join('\r\n') + '\r\n';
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
        historyToCsv
    };
});
