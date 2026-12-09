/* ==========================================================================
   CalcStudio — Scientific Calculator, Unit Converter & World Currency Engine
   ========================================================================== */

(() => {
  'use strict';

  // ------------------------------------------------------------------------
  // 1. TAB NAVIGATION & TOAST
  // ------------------------------------------------------------------------
  const tabs = document.querySelectorAll('.mode-tab');
  const panels = document.querySelectorAll('.panel');
  const toastEl = document.getElementById('toast');
  let toastTimer = null;

  function showToast(msg) {
    toastEl.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.textContent = '';
    }, 2400);
  }

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.mode;
      tabs.forEach((t) => {
        const active = t === tab;
        t.classList.toggle('active', active);
        t.setAttribute('aria-selected', String(active));
      });
      panels.forEach((p) => {
        p.classList.toggle('active', p.id === `panel-${target}`);
      });
    });
  });

  // ------------------------------------------------------------------------
  // 2. SCIENTIFIC & STANDARD CALCULATOR
  // ------------------------------------------------------------------------
  const calcDisplay = document.getElementById('calc-display');
  const calcExprEl = document.getElementById('calc-expression');
  const calcPreviewEl = document.getElementById('calc-preview');
  const calcEqualsSign = document.getElementById('calc-equals-sign');
  const keypadWrapper = document.querySelector('.keypad-wrapper');
  const btnModeSci = document.getElementById('btn-mode-sci');
  const btnModeStd = document.getElementById('btn-mode-std');
  const btnAngleToggle = document.getElementById('btn-angle-toggle');
  const memIndicator = document.getElementById('memory-indicator');
  const memValueEl = document.getElementById('memory-value');
  const historyListEl = document.getElementById('history-list');
  const btnClearHistory = document.getElementById('btn-clear-history');
  const btnCopyResult = document.getElementById('btn-copy-result');

  const calcState = {
    expression: '',
    currentResult: '0',
    justEvaluated: false,
    angleMode: 'DEG', // 'DEG' | 'RAD'
    memory: 0,
    hasMemory: false,
    history: []
  };

  btnModeSci.addEventListener('click', () => {
    btnModeSci.classList.add('active');
    btnModeStd.classList.remove('active');
    keypadWrapper.classList.remove('standard-only');
  });

  btnModeStd.addEventListener('click', () => {
    btnModeStd.classList.add('active');
    btnModeSci.classList.remove('active');
    keypadWrapper.classList.add('standard-only');
  });

  btnAngleToggle.addEventListener('click', () => {
    calcState.angleMode = calcState.angleMode === 'DEG' ? 'RAD' : 'DEG';
    btnAngleToggle.textContent = calcState.angleMode;
    updateCalcUI();
  });

  function formatNumber(num) {
    if (!Number.isFinite(num)) return 'Error';
    if (Object.is(num, -0)) num = 0;
    const abs = Math.abs(num);
    if (abs !== 0 && (abs >= 1e12 || abs < 1e-9)) {
      return Number(num.toPrecision(10)).toString();
    }
    return Number(num.toPrecision(12)).toString();
  }

  function factorial(n) {
    if (!Number.isInteger(n) || n < 0) throw new Error('Invalid factorial');
    if (n > 170) return Infinity;
    let res = 1;
    for (let i = 2; i <= n; i++) res *= i;
    return res;
  }

  // Safe Tokenizer + Recursive Descent Parser for math expressions
  function evaluateExpression(rawExpr, angleMode) {
    if (!rawExpr || !rawExpr.trim()) return 0;

    // Normalize symbols & auto-close missing parentheses
    let expr = rawExpr
      .replace(/×/g, '*')
      .replace(/÷/g, '/')
      .replace(/−/g, '-')
      .replace(/π/g, 'pi');

    const openCount = (expr.match(/\(/g) || []).length;
    const closeCount = (expr.match(/\)/g) || []).length;
    if (openCount > closeCount) {
      expr += ')'.repeat(openCount - closeCount);
    }

    // Tokenize
    const tokens = [];
    let i = 0;
    while (i < expr.length) {
      const ch = expr[i];
      if (/\s/.test(ch)) {
        i++;
        continue;
      }
      if (/[0-9.]/.test(ch)) {
        let numStr = '';
        let hasExp = false;
        while (i < expr.length) {
          const c = expr[i];
          if (/[0-9.]/.test(c)) {
            numStr += c;
            i++;
          } else if ((c === 'e' || c === 'E') && !hasExp && /[0-9+\-]/.test(expr[i + 1] || '')) {
            // Scientific notation like 1e-5
            hasExp = true;
            numStr += c;
            i++;
            if (expr[i] === '+' || expr[i] === '-') {
              numStr += expr[i];
              i++;
            }
          } else {
            break;
          }
        }
        const val = Number(numStr);
        if (Number.isNaN(val)) throw new Error('Invalid number');
        tokens.push({ type: 'num', value: val });
        continue;
      }
      if (/[a-zA-Z]/.test(ch)) {
        let ident = '';
        while (i < expr.length && /[a-zA-Z0-9]/.test(expr[i])) {
          ident += expr[i];
          i++;
        }
        tokens.push({ type: 'ident', value: ident });
        continue;
      }
      if ('+-*/^()%!'.includes(ch)) {
        tokens.push({ type: 'op', value: ch });
        i++;
        continue;
      }
      throw new Error(`Unexpected character: ${ch}`);
    }

    // Insert implicit multiplication (e.g., 2pi, 2(, )2, )(, 3sin(30))
    const expanded = [];
    for (let idx = 0; idx < tokens.length; idx++) {
      const prev = expanded[expanded.length - 1];
      const curr = tokens[idx];
      if (prev) {
        const prevEndsValue =
          prev.type === 'num' ||
          (prev.type === 'op' && (prev.value === ')' || prev.value === '!' || prev.value === '%')) ||
          (prev.type === 'ident' && (prev.value === 'pi' || prev.value === 'e'));
        const currStartsValue =
          curr.type === 'num' ||
          (curr.type === 'op' && curr.value === '(') ||
          curr.type === 'ident';
        if (prevEndsValue && currStartsValue) {
          expanded.push({ type: 'op', value: '*' });
        }
      }
      expanded.push(curr);
    }

    let pos = 0;
    const peek = () => expanded[pos];
    const consume = () => expanded[pos++];

    const toRad = (x) => (angleMode === 'DEG' ? (x * Math.PI) / 180 : x);
    const fromRad = (x) => (angleMode === 'DEG' ? (x * 180) / Math.PI : x);

    const functions = {
      sin: (x) => {
        const v = Math.sin(toRad(x));
        return Math.abs(v) < 1e-15 ? 0 : v;
      },
      cos: (x) => {
        const v = Math.cos(toRad(x));
        return Math.abs(v) < 1e-15 ? 0 : v;
      },
      tan: (x) => {
        const c = Math.cos(toRad(x));
        if (Math.abs(c) < 1e-15) throw new Error('Undefined tan');
        const v = Math.tan(toRad(x));
        return Math.abs(v) < 1e-15 ? 0 : v;
      },
      asin: (x) => fromRad(Math.asin(x)),
      acos: (x) => fromRad(Math.acos(x)),
      atan: (x) => fromRad(Math.atan(x)),
      log: (x) => Math.log10(x),
      ln: (x) => Math.log(x),
      sqrt: (x) => Math.sqrt(x),
      cbrt: (x) => Math.cbrt(x),
      abs: (x) => Math.abs(x),
      exp: (x) => Math.exp(x)
    };

    function parseAddSub() {
      let left = parseMulDiv();
      while (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
        const op = consume().value;
        const right = parseMulDiv();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    }

    function parseMulDiv() {
      let left = parsePower();
      while (peek() && peek().type === 'op' && (peek().value === '*' || peek().value === '/')) {
        const op = consume().value;
        const right = parsePower();
        if (op === '/') {
          if (right === 0) throw new Error('Division by zero');
          left = left / right;
        } else {
          left = left * right;
        }
      }
      return left;
    }

    function parsePower() {
      let base = parseUnary();
      if (peek() && peek().type === 'op' && peek().value === '^') {
        consume();
        const exponent = parsePower(); // right-associative
        return Math.pow(base, exponent);
      }
      return base;
    }

    function parseUnary() {
      if (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
        const op = consume().value;
        const val = parseUnary();
        return op === '-' ? -val : val;
      }
      return parsePostfix();
    }

    function parsePostfix() {
      let val = parsePrimary();
      while (peek() && peek().type === 'op' && (peek().value === '!' || peek().value === '%')) {
        const op = consume().value;
        val = op === '!' ? factorial(val) : val / 100;
      }
      return val;
    }

    function parsePrimary() {
      const tok = peek();
      if (!tok) throw new Error('Unexpected end of expression');

      if (tok.type === 'num') {
        consume();
        return tok.value;
      }

      if (tok.type === 'ident') {
        consume();
        if (tok.value === 'pi') return Math.PI;
        if (tok.value === 'e') return Math.E;
        const fn = functions[tok.value];
        if (!fn) throw new Error(`Unknown function: ${tok.value}`);
        if (!peek() || peek().value !== '(') throw new Error(`Expected ( after ${tok.value}`);
        consume(); // (
        const arg = parseAddSub();
        if (!peek() || peek().value !== ')') throw new Error('Missing )');
        consume(); // )
        return fn(arg);
      }

      if (tok.type === 'op' && tok.value === '(') {
        consume();
        const val = parseAddSub();
        if (!peek() || peek().value !== ')') throw new Error('Missing )');
        consume();
        return val;
      }

      throw new Error('Syntax error');
    }

    const result = parseAddSub();
    if (pos < expanded.length) throw new Error('Unexpected token');
    if (Number.isNaN(result)) throw new Error('Math error');
    return result;
  }

  function updateCalcUI() {
    calcExprEl.textContent = calcState.expression;
    calcDisplay.value = calcState.currentResult;
    calcEqualsSign.textContent = calcState.justEvaluated ? '=' : '';

    // Live preview while typing
    if (!calcState.justEvaluated && calcState.expression) {
      try {
        const previewVal = evaluateExpression(calcState.expression, calcState.angleMode);
        const formatted = formatNumber(previewVal);
        calcPreviewEl.textContent = formatted !== calcState.expression ? `= ${formatted}` : '';
      } catch {
        calcPreviewEl.textContent = '';
      }
    } else {
      calcPreviewEl.textContent = '';
    }

    memIndicator.hidden = !calcState.hasMemory;
    memValueEl.textContent = formatNumber(calcState.memory);
  }

  function renderHistory() {
    if (calcState.history.length === 0) {
      historyListEl.innerHTML =
        '<li class="history-empty">No calculations yet. Try an expression or press keyboard keys.</li>';
      return;
    }

    historyListEl.innerHTML = '';
    calcState.history.forEach((item) => {
      const li = document.createElement('li');
      li.className = 'history-item';
      li.innerHTML = `
        <div class="history-expr">${escapeHtml(item.expr)}</div>
        <div class="history-res">= ${escapeHtml(item.res)}</div>
      `;
      li.addEventListener('click', () => {
        calcState.expression = item.res;
        calcState.currentResult = item.res;
        calcState.justEvaluated = false;
        updateCalcUI();
      });
      historyListEl.appendChild(li);
    });
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function appendToExpression(token, isOperator = false) {
    if (calcState.justEvaluated) {
      if (isOperator) {
        calcState.expression = calcState.currentResult === 'Error' ? '0' : calcState.currentResult;
      } else {
        calcState.expression = '';
      }
      calcState.justEvaluated = false;
    }

    // Prevent consecutive binary operators
    const binaryOps = ['+', '−', '×', '÷', '^'];
    const lastChar = calcState.expression.slice(-1);
    if (isOperator && binaryOps.includes(token)) {
      if (!calcState.expression && token !== '−') {
        calcState.expression = '0' + token;
      } else if (binaryOps.includes(lastChar)) {
        calcState.expression = calcState.expression.slice(0, -1) + token;
      } else {
        calcState.expression += token;
      }
    } else {
      calcState.expression += token;
    }

    calcState.currentResult = calcState.expression || '0';
    updateCalcUI();
  }

  function handleDecimal() {
    if (calcState.justEvaluated) {
      calcState.expression = '0.';
      calcState.justEvaluated = false;
      calcState.currentResult = calcState.expression;
      updateCalcUI();
      return;
    }
    const parts = calcState.expression.split(/[+\−×÷^()]/);
    const currentNum = parts[parts.length - 1];
    if (currentNum.includes('.')) return;
    calcState.expression += currentNum === '' ? '0.' : '.';
    calcState.currentResult = calcState.expression;
    updateCalcUI();
  }

  function evaluateNow() {
    if (!calcState.expression) return;
    try {
      const value = evaluateExpression(calcState.expression, calcState.angleMode);
      const formatted = formatNumber(value);
      calcState.history.unshift({ expr: calcState.expression, res: formatted });
      if (calcState.history.length > 30) calcState.history.pop();
      renderHistory();

      calcState.currentResult = formatted;
      calcState.justEvaluated = true;
      updateCalcUI();
    } catch {
      calcState.currentResult = 'Error';
      calcState.justEvaluated = true;
      updateCalcUI();
    }
  }

  function applyUnaryTransform(kind) {
    let baseExpr = calcState.justEvaluated ? calcState.currentResult : calcState.expression;
    if (!baseExpr || baseExpr === 'Error') baseExpr = '0';

    try {
      const val = evaluateExpression(baseExpr, calcState.angleMode);
      let nextVal;
      let labelExpr = baseExpr;

      switch (kind) {
        case 'sq':
          nextVal = val * val;
          labelExpr = `(${baseExpr})²`;
          break;
        case 'cube':
          nextVal = val * val * val;
          labelExpr = `(${baseExpr})³`;
          break;
        case 'inv':
          if (val === 0) throw new Error('Division by zero');
          nextVal = 1 / val;
          labelExpr = `1/(${baseExpr})`;
          break;
        case 'pow10':
          nextVal = Math.pow(10, val);
          labelExpr = `10^(${baseExpr})`;
          break;
        case 'exp':
          nextVal = Math.exp(val);
          labelExpr = `e^(${baseExpr})`;
          break;
        case 'fact':
          nextVal = factorial(val);
          labelExpr = `(${baseExpr})!`;
          break;
        case 'percent':
          nextVal = val / 100;
          labelExpr = `(${baseExpr})%`;
          break;
        case 'negate':
          nextVal = -val;
          labelExpr = `−(${baseExpr})`;
          break;
        default:
          return;
      }

      const formatted = formatNumber(nextVal);
      calcState.expression = labelExpr;
      calcState.currentResult = formatted;
      calcState.justEvaluated = true;
      calcState.history.unshift({ expr: labelExpr, res: formatted });
      if (calcState.history.length > 30) calcState.history.pop();
      renderHistory();
      updateCalcUI();
    } catch {
      calcState.currentResult = 'Error';
      calcState.justEvaluated = true;
      updateCalcUI();
    }
  }

  // Keypad Button Listeners
  document.querySelectorAll('.key').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.action;
      const val = btn.dataset.val;

      switch (action) {
        case 'digit':
        case 'paren':
        case 'const':
        case 'fn':
          appendToExpression(val, false);
          break;
        case 'op':
          appendToExpression(val, true);
          break;
        case 'decimal':
          handleDecimal();
          break;
        case 'clear-all':
          calcState.expression = '';
          calcState.currentResult = '0';
          calcState.justEvaluated = false;
          updateCalcUI();
          break;
        case 'clear-entry':
          calcState.expression = '';
          calcState.currentResult = '0';
          calcState.justEvaluated = false;
          updateCalcUI();
          break;
        case 'backspace':
          if (calcState.justEvaluated) {
            calcState.expression = '';
            calcState.currentResult = '0';
            calcState.justEvaluated = false;
          } else {
            calcState.expression = calcState.expression.slice(0, -1);
            calcState.currentResult = calcState.expression || '0';
          }
          updateCalcUI();
          break;
        case 'equals':
          evaluateNow();
          break;
        case 'sq':
        case 'cube':
        case 'inv':
        case 'pow10':
        case 'exp':
        case 'fact':
        case 'percent':
        case 'negate':
          applyUnaryTransform(action);
          break;
      }
    });
  });

  // Memory Buttons
  document.querySelectorAll('.mem-btn[data-mem]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const op = btn.dataset.mem;
      let activeNum = 0;
      try {
        activeNum = evaluateExpression(
          calcState.justEvaluated ? calcState.currentResult : calcState.expression || '0',
          calcState.angleMode
        );
      } catch {
        activeNum = 0;
      }

      if (op === 'MC') {
        calcState.memory = 0;
        calcState.hasMemory = false;
      } else if (op === 'MR') {
        const memStr = formatNumber(calcState.memory);
        appendToExpression(memStr, false);
      } else if (op === 'M+') {
        calcState.memory += activeNum;
        calcState.hasMemory = true;
      } else if (op === 'M-') {
        calcState.memory -= activeNum;
        calcState.hasMemory = true;
      } else if (op === 'MS') {
        calcState.memory = activeNum;
        calcState.hasMemory = true;
      }
      updateCalcUI();
    });
  });

  btnClearHistory.addEventListener('click', () => {
    calcState.history = [];
    renderHistory();
  });

  btnCopyResult.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(calcState.currentResult);
      showToast('Copied result to clipboard');
    } catch {
      showToast('Copy unavailable in this browser context');
    }
  });

  // Keyboard support when Calculator panel is active
  document.addEventListener('keydown', (e) => {
    const calcPanelActive = document.getElementById('panel-calculator').classList.contains('active');
    if (!calcPanelActive) return;
    if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName) && e.target !== calcDisplay) {
      return;
    }

    if (/^[0-9]$/.test(e.key)) {
      e.preventDefault();
      appendToExpression(e.key, false);
    } else if (e.key === '.') {
      e.preventDefault();
      handleDecimal();
    } else if (e.key === '+') {
      e.preventDefault();
      appendToExpression('+', true);
    } else if (e.key === '-') {
      e.preventDefault();
      appendToExpression('−', true);
    } else if (e.key === '*') {
      e.preventDefault();
      appendToExpression('×', true);
    } else if (e.key === '/') {
      e.preventDefault();
      appendToExpression('÷', true);
    } else if (e.key === '^') {
      e.preventDefault();
      appendToExpression('^', true);
    } else if (e.key === '(' || e.key === ')') {
      e.preventDefault();
      appendToExpression(e.key, false);
    } else if (e.key === '%') {
      e.preventDefault();
      applyUnaryTransform('percent');
    } else if (e.key === 'Enter' || e.key === '=') {
      e.preventDefault();
      evaluateNow();
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      document.querySelector('[data-action="backspace"]').click();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      document.querySelector('[data-action="clear-all"]').click();
    }
  });

  updateCalcUI();

  // ------------------------------------------------------------------------
  // 3. UNIT CONVERTER
  // ------------------------------------------------------------------------
  const UNIT_CATEGORIES = {
    length: {
      label: 'Length',
      base: 'm',
      units: {
        mm: { name: 'Millimeter (mm)', factor: 0.001 },
        cm: { name: 'Centimeter (cm)', factor: 0.01 },
        m: { name: 'Meter (m)', factor: 1 },
        km: { name: 'Kilometer (km)', factor: 1000 },
        in: { name: 'Inch (in)', factor: 0.0254 },
        ft: { name: 'Foot (ft)', factor: 0.3048 },
        yd: { name: 'Yard (yd)', factor: 0.9144 },
        mi: { name: 'Mile (mi)', factor: 1609.344 },
        nmi: { name: 'Nautical Mile (nmi)', factor: 1852 }
      }
    },
    weight: {
      label: 'Weight & Mass',
      base: 'kg',
      units: {
        mg: { name: 'Milligram (mg)', factor: 1e-6 },
        g: { name: 'Gram (g)', factor: 0.001 },
        kg: { name: 'Kilogram (kg)', factor: 1 },
        t: { name: 'Metric Ton (t)', factor: 1000 },
        oz: { name: 'Ounce (oz)', factor: 0.028349523125 },
        lb: { name: 'Pound (lb)', factor: 0.45359237 },
        st: { name: 'Stone (st)', factor: 6.35029318 }
      }
    },
    temperature: {
      label: 'Temperature',
      special: true,
      units: {
        C: { name: 'Celsius (°C)' },
        F: { name: 'Fahrenheit (°F)' },
        K: { name: 'Kelvin (K)' }
      }
    },
    area: {
      label: 'Area',
      base: 'm2',
      units: {
        mm2: { name: 'Sq Millimeter (mm²)', factor: 1e-6 },
        cm2: { name: 'Sq Centimeter (cm²)', factor: 1e-4 },
        m2: { name: 'Sq Meter (m²)', factor: 1 },
        ha: { name: 'Hectare (ha)', factor: 10000 },
        km2: { name: 'Sq Kilometer (km²)', factor: 1e6 },
        in2: { name: 'Sq Inch (in²)', factor: 0.00064516 },
        ft2: { name: 'Sq Foot (ft²)', factor: 0.09290304 },
        ac: { name: 'Acre (ac)', factor: 4046.8564224 },
        mi2: { name: 'Sq Mile (mi²)', factor: 2589988.110336 }
      }
    },
    volume: {
      label: 'Volume',
      base: 'L',
      units: {
        mL: { name: 'Milliliter (mL)', factor: 0.001 },
        L: { name: 'Liter (L)', factor: 1 },
        m3: { name: 'Cubic Meter (m³)', factor: 1000 },
        tsp: { name: 'US Teaspoon (tsp)', factor: 0.00492892159375 },
        tbsp: { name: 'US Tablespoon (tbsp)', factor: 0.01478676478125 },
        floz: { name: 'US Fluid Ounce (fl oz)', factor: 0.0295735295625 },
        cup: { name: 'US Cup', factor: 0.2365882365 },
        pt: { name: 'US Pint (pt)', factor: 0.473176473 },
        qt: { name: 'US Quart (qt)', factor: 0.946352946 },
        gal: { name: 'US Gallon (gal)', factor: 3.785411784 }
      }
    },
    speed: {
      label: 'Speed',
      base: 'mps',
      units: {
        mps: { name: 'Meters / sec (m/s)', factor: 1 },
        kmh: { name: 'Kilometers / hr (km/h)', factor: 1 / 3.6 },
        mph: { name: 'Miles / hr (mph)', factor: 0.44704 },
        kn: { name: 'Knot (kn)', factor: 0.5144444444 },
        fps: { name: 'Feet / sec (ft/s)', factor: 0.3048 }
      }
    },
    time: {
      label: 'Time',
      base: 's',
      units: {
        ms: { name: 'Millisecond (ms)', factor: 0.001 },
        s: { name: 'Second (s)', factor: 1 },
        min: { name: 'Minute (min)', factor: 60 },
        h: { name: 'Hour (h)', factor: 3600 },
        d: { name: 'Day (d)', factor: 86400 },
        wk: { name: 'Week (wk)', factor: 604800 },
        mo: { name: 'Month (30.44d)', factor: 2629746 },
        yr: { name: 'Year (365.25d)', factor: 31557600 }
      }
    },
    data: {
      label: 'Digital Storage',
      base: 'B',
      units: {
        B: { name: 'Byte (B)', factor: 1 },
        KB: { name: 'Kilobyte (KB)', factor: 1e3 },
        MB: { name: 'Megabyte (MB)', factor: 1e6 },
        GB: { name: 'Gigabyte (GB)', factor: 1e9 },
        TB: { name: 'Terabyte (TB)', factor: 1e12 },
        PB: { name: 'Petabyte (PB)', factor: 1e15 },
        KiB: { name: 'Kibibyte (KiB)', factor: 1024 },
        MiB: { name: 'Mebibyte (MiB)', factor: 1024 ** 2 },
        GiB: { name: 'Gibibyte (GiB)', factor: 1024 ** 3 }
      }
    },
    energy: {
      label: 'Energy',
      base: 'J',
      units: {
        J: { name: 'Joule (J)', factor: 1 },
        kJ: { name: 'Kilojoule (kJ)', factor: 1000 },
        cal: { name: 'Calorie (cal)', factor: 4.184 },
        kcal: { name: 'Kilocalorie (kcal)', factor: 4184 },
        Wh: { name: 'Watt-hour (Wh)', factor: 3600 },
        kWh: { name: 'Kilowatt-hour (kWh)', factor: 3.6e6 },
        BTU: { name: 'BTU', factor: 1055.05585 }
      }
    },
    pressure: {
      label: 'Pressure',
      base: 'Pa',
      units: {
        Pa: { name: 'Pascal (Pa)', factor: 1 },
        kPa: { name: 'Kilopascal (kPa)', factor: 1000 },
        bar: { name: 'Bar', factor: 100000 },
        psi: { name: 'PSI (lb/in²)', factor: 6894.757293 },
        atm: { name: 'Atmosphere (atm)', factor: 101325 },
        mmHg: { name: 'mmHg (Torr)', factor: 133.322387 }
      }
    }
  };

  const unitCatsEl = document.getElementById('unit-categories');
  const unitFromVal = document.getElementById('unit-from-value');
  const unitToVal = document.getElementById('unit-to-value');
  const unitFromSel = document.getElementById('unit-from-select');
  const unitToSel = document.getElementById('unit-to-select');
  const unitFormulaEl = document.getElementById('unit-formula-text');
  const unitAllGridEl = document.getElementById('unit-all-grid');
  const btnSwapUnits = document.getElementById('btn-swap-units');
  const btnCopyUnit = document.getElementById('btn-copy-unit');

  let activeUnitCat = 'length';

  function convertTemperature(val, from, to) {
    if (from === to) return val;
    let celsius;
    if (from === 'C') celsius = val;
    else if (from === 'F') celsius = (val - 32) * (5 / 9);
    else celsius = val - 273.15;

    if (to === 'C') return celsius;
    if (to === 'F') return celsius * (9 / 5) + 32;
    return celsius + 273.15;
  }

  function convertUnitValue(val, catKey, fromKey, toKey) {
    const cat = UNIT_CATEGORIES[catKey];
    if (cat.special) return convertTemperature(val, fromKey, toKey);
    const baseVal = val * cat.units[fromKey].factor;
    return baseVal / cat.units[toKey].factor;
  }

  function formatCompact(num) {
    if (!Number.isFinite(num)) return '';
    if (num === 0) return '0';
    const abs = Math.abs(num);
    if (abs >= 1e9 || abs < 1e-6) return Number(num.toPrecision(7)).toString();
    return Number(num.toPrecision(8)).toString();
  }

  function renderUnitCategoryPills() {
    unitCatsEl.innerHTML = '';
    Object.entries(UNIT_CATEGORIES).forEach(([key, cat]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `cat-pill${key === activeUnitCat ? ' active' : ''}`;
      btn.textContent = cat.label;
      btn.addEventListener('click', () => {
        activeUnitCat = key;
        renderUnitCategoryPills();
        populateUnitSelects();
        recalcUnits('from');
      });
      unitCatsEl.appendChild(btn);
    });
  }

  function populateUnitSelects() {
    const units = UNIT_CATEGORIES[activeUnitCat].units;
    const keys = Object.keys(units);
    unitFromSel.innerHTML = '';
    unitToSel.innerHTML = '';
    keys.forEach((k) => {
      const opt1 = new Option(units[k].name, k);
      const opt2 = new Option(units[k].name, k);
      unitFromSel.add(opt1);
      unitToSel.add(opt2);
    });
    // Pick intuitive default pairs
    if (activeUnitCat === 'length') {
      unitFromSel.value = 'km';
      unitToSel.value = 'mi';
    } else if (activeUnitCat === 'weight') {
      unitFromSel.value = 'kg';
      unitToSel.value = 'lb';
    } else if (activeUnitCat === 'temperature') {
      unitFromSel.value = 'C';
      unitToSel.value = 'F';
    } else {
      unitFromSel.value = keys[0];
      unitToSel.value = keys[Math.min(1, keys.length - 1)];
    }
  }

  function recalcUnits(direction = 'from') {
    const fromKey = unitFromSel.value;
    const toKey = unitToSel.value;

    if (direction === 'from') {
      const raw = parseFloat(unitFromVal.value);
      if (Number.isNaN(raw)) {
        unitToVal.value = '';
        unitFormulaEl.textContent = 'Enter a numeric value';
        unitAllGridEl.innerHTML = '';
        return;
      }
      const res = convertUnitValue(raw, activeUnitCat, fromKey, toKey);
      unitToVal.value = formatCompact(res);
    } else {
      const raw = parseFloat(unitToVal.value);
      if (Number.isNaN(raw)) {
        unitFromVal.value = '';
        unitFormulaEl.textContent = 'Enter a numeric value';
        unitAllGridEl.innerHTML = '';
        return;
      }
      const res = convertUnitValue(raw, activeUnitCat, toKey, fromKey);
      unitFromVal.value = formatCompact(res);
    }

    // Formula summary
    const sampleOne = convertUnitValue(1, activeUnitCat, fromKey, toKey);
    if (activeUnitCat === 'temperature') {
      unitFormulaEl.textContent = `${unitFromVal.value || 0} ${fromKey} = ${unitToVal.value || 0} ${toKey}`;
    } else {
      unitFormulaEl.textContent = `1 ${fromKey} = ${formatCompact(sampleOne)} ${toKey}`;
    }

    // Render all equivalent units grid
    const baseInput = parseFloat(unitFromVal.value);
    const units = UNIT_CATEGORIES[activeUnitCat].units;
    unitAllGridEl.innerHTML = '';
    if (!Number.isNaN(baseInput)) {
      Object.entries(units).forEach(([k, info]) => {
        const val = convertUnitValue(baseInput, activeUnitCat, fromKey, k);
        const card = document.createElement('div');
        card.className = `ref-item${k === toKey ? ' active-unit' : ''}`;
        card.innerHTML = `
          <div class="ref-name">${escapeHtml(info.name)}</div>
          <div class="ref-val">${escapeHtml(formatCompact(val))}</div>
        `;
        card.addEventListener('click', () => {
          unitToSel.value = k;
          recalcUnits('from');
        });
        unitAllGridEl.appendChild(card);
      });
    }
  }

  unitFromVal.addEventListener('input', () => recalcUnits('from'));
  unitToVal.addEventListener('input', () => recalcUnits('to'));
  unitFromSel.addEventListener('change', () => recalcUnits('from'));
  unitToSel.addEventListener('change', () => recalcUnits('from'));

  btnSwapUnits.addEventListener('click', () => {
    const tmp = unitFromSel.value;
    unitFromSel.value = unitToSel.value;
    unitToSel.value = tmp;
    recalcUnits('from');
  });

  btnCopyUnit.addEventListener('click', async () => {
    if (!unitToVal.value) return;
    try {
      await navigator.clipboard.writeText(`${unitToVal.value} ${unitToSel.value}`);
      showToast('Copied converted unit');
    } catch {
      showToast('Copy unavailable');
    }
  });

  renderUnitCategoryPills();
  populateUnitSelects();
  recalcUnits('from');

  // ------------------------------------------------------------------------
  // 4. WORLD CURRENCY CONVERTER
  // ------------------------------------------------------------------------
  const CURRENCIES = [
    { code: 'USD', name: 'US Dollar', flag: '🇺🇸' },
    { code: 'EUR', name: 'Euro', flag: '🇪🇺' },
    { code: 'GBP', name: 'British Pound', flag: '🇬🇧' },
    { code: 'INR', name: 'Indian Rupee', flag: '🇮🇳' },
    { code: 'JPY', name: 'Japanese Yen', flag: '🇯🇵' },
    { code: 'CNY', name: 'Chinese Yuan', flag: '🇨🇳' },
    { code: 'AUD', name: 'Australian Dollar', flag: '🇦🇺' },
    { code: 'CAD', name: 'Canadian Dollar', flag: '🇨🇦' },
    { code: 'CHF', name: 'Swiss Franc', flag: '🇨🇭' },
    { code: 'SGD', name: 'Singapore Dollar', flag: '🇸🇬' },
    { code: 'AED', name: 'UAE Dirham', flag: '🇦🇪' },
    { code: 'SAR', name: 'Saudi Riyal', flag: '🇸🇦' },
    { code: 'KRW', name: 'South Korean Won', flag: '🇰🇷' },
    { code: 'HKD', name: 'Hong Kong Dollar', flag: '🇭🇰' },
    { code: 'NZD', name: 'New Zealand Dollar', flag: '🇳🇿' },
    { code: 'SEK', name: 'Swedish Krona', flag: '🇸🇪' },
    { code: 'NOK', name: 'Norwegian Krone', flag: '🇳🇴' },
    { code: 'DKK', name: 'Danish Krone', flag: '🇩🇰' },
    { code: 'PLN', name: 'Polish Zloty', flag: '🇵🇱' },
    { code: 'BRL', name: 'Brazilian Real', flag: '🇧🇷' },
    { code: 'MXN', name: 'Mexican Peso', flag: '🇲🇽' },
    { code: 'ZAR', name: 'South African Rand', flag: '🇿🇦' },
    { code: 'TRY', name: 'Turkish Lira', flag: '🇹🇷' },
    { code: 'THB', name: 'Thai Baht', flag: '🇹🇭' },
    { code: 'MYR', name: 'Malaysian Ringgit', flag: '🇲🇾' },
    { code: 'IDR', name: 'Indonesian Rupiah', flag: '🇮🇩' },
    { code: 'PHP', name: 'Philippine Peso', flag: '🇵🇭' },
    { code: 'VND', name: 'Vietnamese Dong', flag: '🇻🇳' },
    { code: 'EGP', name: 'Egyptian Pound', flag: '🇪🇬' },
    { code: 'NGN', name: 'Nigerian Naira', flag: '🇳🇬' },
    { code: 'PKR', name: 'Pakistani Rupee', flag: '🇵🇰' },
    { code: 'BDT', name: 'Bangladeshi Taka', flag: '🇧🇩' }
  ];

  // Offline reference rates relative to 1 USD (used if network is unavailable)
  const FALLBACK_USD_RATES = {
    USD: 1,
    EUR: 0.92,
    GBP: 0.79,
    INR: 84.5,
    JPY: 153.2,
    CNY: 7.24,
    AUD: 1.54,
    CAD: 1.40,
    CHF: 0.88,
    SGD: 1.34,
    AED: 3.6725,
    SAR: 3.75,
    KRW: 1395.0,
    HKD: 7.78,
    NZD: 1.69,
    SEK: 10.85,
    NOK: 11.02,
    DKK: 6.86,
    PLN: 4.04,
    BRL: 5.78,
    MXN: 20.35,
    ZAR: 18.1,
    TRY: 34.6,
    THB: 34.4,
    MYR: 4.46,
    IDR: 15850,
    PHP: 58.6,
    VND: 25400,
    EGP: 49.5,
    NGN: 1650,
    PKR: 278,
    BDT: 119.5
  };

  let usdRates = { ...FALLBACK_USD_RATES };
  let isLiveRates = false;

  const currFromVal = document.getElementById('curr-from-value');
  const currToVal = document.getElementById('curr-to-value');
  const currFromSel = document.getElementById('curr-from-select');
  const currToSel = document.getElementById('curr-to-select');
  const currStatusBadge = document.getElementById('currency-status-badge');
  const currRateInfo = document.getElementById('curr-rate-info');
  const currBoard = document.getElementById('currency-board');
  const currFilter = document.getElementById('curr-filter');
  const btnSwapCurr = document.getElementById('btn-swap-currency');
  const btnRefreshRates = document.getElementById('btn-refresh-rates');

  function populateCurrencySelects() {
    CURRENCIES.forEach((c) => {
      const label = `${c.flag} ${c.code} — ${c.name}`;
      currFromSel.add(new Option(label, c.code));
      currToSel.add(new Option(label, c.code));
    });
    currFromSel.value = 'USD';
    currToSel.value = 'EUR';
  }

  function formatCurrencyAmount(val, code) {
    if (!Number.isFinite(val)) return '';
    const zeroDecimal = ['JPY', 'KRW', 'IDR', 'VND'].includes(code);
    const decimals = zeroDecimal ? 2 : val < 0.1 && val > 0 ? 4 : 2;
    return Number(val.toFixed(decimals)).toString();
  }

  function formatDisplayCurrency(val, code) {
    try {
      return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency: code,
        maximumFractionDigits: ['JPY', 'KRW', 'IDR', 'VND'].includes(code) ? 0 : 2
      }).format(val);
    } catch {
      return `${val.toFixed(2)} ${code}`;
    }
  }

  function convertCurrency(amount, fromCode, toCode) {
    const rFrom = usdRates[fromCode] || 1;
    const rTo = usdRates[toCode] || 1;
    return (amount / rFrom) * rTo;
  }

  function recalcCurrency(direction = 'from') {
    const fromCode = currFromSel.value;
    const toCode = currToSel.value;

    if (direction === 'from') {
      const amt = parseFloat(currFromVal.value);
      if (Number.isNaN(amt)) {
        currToVal.value = '';
        currRateInfo.textContent = '';
        renderCurrencyBoard();
        return;
      }
      const converted = convertCurrency(amt, fromCode, toCode);
      currToVal.value = formatCurrencyAmount(converted, toCode);
    } else {
      const amt = parseFloat(currToVal.value);
      if (Number.isNaN(amt)) {
        currFromVal.value = '';
        currRateInfo.textContent = '';
        renderCurrencyBoard();
        return;
      }
      const converted = convertCurrency(amt, toCode, fromCode);
      currFromVal.value = formatCurrencyAmount(converted, fromCode);
    }

    const unitRate = convertCurrency(1, fromCode, toCode);
    currRateInfo.textContent = `1 ${fromCode} = ${unitRate.toFixed(4)} ${toCode}`;
    renderCurrencyBoard();
  }

  function renderCurrencyBoard() {
    const amt = parseFloat(currFromVal.value);
    const fromCode = currFromSel.value;
    const query = currFilter.value.trim().toLowerCase();
    currBoard.innerHTML = '';

    if (Number.isNaN(amt)) return;

    CURRENCIES.filter((c) => {
      if (!query) return true;
      return c.code.toLowerCase().includes(query) || c.name.toLowerCase().includes(query);
    }).forEach((c) => {
      const val = convertCurrency(amt, fromCode, c.code);
      const card = document.createElement('div');
      card.className = 'curr-card';
      card.innerHTML = `
        <div class="curr-card-top">
          <span class="curr-code">${c.flag} ${c.code}</span>
          <span class="curr-name">${escapeHtml(c.name)}</span>
        </div>
        <div class="curr-val">${escapeHtml(formatDisplayCurrency(val, c.code))}</div>
      `;
      card.addEventListener('click', () => {
        currToSel.value = c.code;
        recalcCurrency('from');
      });
      currBoard.appendChild(card);
    });
  }

  async function fetchLiveRates() {
    currStatusBadge.textContent = 'Updating…';
    currStatusBadge.className = 'status-badge';
    try {
      const resp = await fetch('https://open.er-api.com/v6/latest/USD', { cache: 'no-store' });
      if (!resp.ok) throw new Error('HTTP error');
      const data = await resp.json();
      if (data && data.result === 'success' && data.rates) {
        usdRates = { ...FALLBACK_USD_RATES, ...data.rates };
        isLiveRates = true;
        currStatusBadge.textContent = 'Live Market Rates';
        currStatusBadge.className = 'status-badge live';
        recalcCurrency('from');
        showToast('Exchange rates updated');
        return;
      }
      throw new Error('Unexpected response');
    } catch {
      usdRates = { ...FALLBACK_USD_RATES };
      isLiveRates = false;
      currStatusBadge.textContent = 'Offline Reference Rates';
      currStatusBadge.className = 'status-badge offline';
      recalcCurrency('from');
    }
  }

  currFromVal.addEventListener('input', () => recalcCurrency('from'));
  currToVal.addEventListener('input', () => recalcCurrency('to'));
  currFromSel.addEventListener('change', () => recalcCurrency('from'));
  currToSel.addEventListener('change', () => recalcCurrency('from'));
  currFilter.addEventListener('input', renderCurrencyBoard);

  btnSwapCurr.addEventListener('click', () => {
    const tmp = currFromSel.value;
    currFromSel.value = currToSel.value;
    currToSel.value = tmp;
    recalcCurrency('from');
  });

  btnRefreshRates.addEventListener('click', fetchLiveRates);

  document.querySelectorAll('.chip-btn[data-curr-amt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      currFromVal.value = btn.dataset.currAmt;
      recalcCurrency('from');
    });
  });

  populateCurrencySelects();
  recalcCurrency('from');
  fetchLiveRates();
})();
