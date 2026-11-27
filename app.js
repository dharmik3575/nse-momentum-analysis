(() => {
  'use strict';

  // ==================== HYDRATE DATA ====================
  const compact = window.SWEEP_COMPACT;
  if (!compact || !compact.cols || !compact.rows) {
    console.error('SWEEP_COMPACT data not found.');
    return;
  }

  const COLS = compact.cols;
  const ALL_ROWS = compact.rows.map((arr) => {
    const obj = {};
    for (let i = 0; i < COLS.length; i++) {
      obj[COLS[i]] = arr[i];
    }
    return obj;
  });

  // Friendly labels & colors
  const UNIVERSE_LABELS = {
    niftysmallcap250: 'Smallcap 250',
    niftymidcap150: 'Midcap 150',
    nifty500: 'Nifty 500',
    nifty100: 'Nifty 100',
    nifty50: 'Nifty 50',
  };

  const UNIVERSE_COLORS = {
    niftysmallcap250: '#f43f5e',
    niftymidcap150: '#10b981',
    nifty500: '#3b82f6',
    nifty100: '#f59e0b',
    nifty50: '#94a3b8',
  };

  const EXIT_COLORS = {
    RANK_ONLY: '#10b981',
    COMPOSITE_STOP: '#3b82f6',
    INDEX_REGIME: '#f59e0b',
  };

  const FREQ_COLORS = {
    MONTHLY: '#10b981',
    WEEKLY: '#6366f1',
  };

  const PLOT_LAYOUT_BASE = {
    paper_bgcolor: 'rgba(0,0,0,0)',
    plot_bgcolor: 'rgba(15, 22, 35, 0.65)',
    font: { family: 'Inter, sans-serif', color: '#cbd5e1', size: 12 },
    margin: { t: 24, r: 24, b: 48, l: 56 },
    hoverlabel: { bgcolor: '#1e293b', bordercolor: '#475569', font: { color: '#f8fafc', size: 12 } },
  };

  const PLOT_CONFIG = { responsive: true, displayModeBar: true, displaylogo: false };

  // ==================== STATE ====================
  let filteredRows = [...ALL_ROWS];
  let sortCol = 'post_tax_cagr_pct';
  let sortDir = 'desc';
  let currentPage = 1;
  let pageSize = 25;
  let searchQuery = '';

  // ==================== HELPERS ====================
  const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
  const median = (arr) => {
    if (!arr.length) return 0;
    const s = [...arr].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  const pearson = (xs, ys) => {
    const n = xs.length;
    if (n < 3) return 0;
    const mx = mean(xs);
    const my = mean(ys);
    let num = 0, dx2 = 0, dy2 = 0;
    for (let i = 0; i < n; i++) {
      const dx = xs[i] - mx;
      const dy = ys[i] - my;
      num += dx * dy;
      dx2 += dx * dx;
      dy2 += dy * dy;
    }
    const den = Math.sqrt(dx2 * dy2);
    return den === 0 ? 0 : num / den;
  };
  const fmtINR = (v) => '₹' + Math.round(v).toLocaleString('en-IN');

  function universeBadge(u) {
    const cls =
      u === 'niftysmallcap250' ? 'badge-smallcap' :
      u === 'niftymidcap150' ? 'badge-midcap' :
      u === 'nifty500' ? 'badge-nifty500' :
      u === 'nifty100' ? 'badge-nifty100' : 'badge-nifty50';
    return `<span class="badge ${cls}">${UNIVERSE_LABELS[u] || u}</span>`;
  }

  // ==================== INIT CONTROLS ====================
  const lookbackSelect = document.getElementById('f-lookback');
  const uniqueLookbacks = [...new Set(ALL_ROWS.map((r) => r.lookback_scheme))];
  uniqueLookbacks.forEach((lb) => {
    const opt = document.createElement('option');
    opt.value = lb;
    opt.textContent = lb;
    lookbackSelect.appendChild(opt);
  });

  // Tabs
  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.nav-tab').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      const tabId = 'tab-' + btn.dataset.tab;
      document.getElementById(tabId).classList.add('active');
      if (btn.dataset.tab === 'explorer') {
        setTimeout(() => {
          ['chart-scatter', 'chart-heatmap', 'chart-lookback', 'chart-correlations', 'chart-exit', 'chart-friction', 'chart-hist']
            .forEach((id) => {
              const el = document.getElementById(id);
              if (el && el.data) Plotly.Plots.resize(el);
            });
        }, 60);
      }
    });
  });

  // Filter elements
  const filterEls = {
    universe: document.getElementById('f-universe'),
    frequency: document.getElementById('f-frequency'),
    lookback: document.getElementById('f-lookback'),
    exit: document.getElementById('f-exit'),
    weighting: document.getElementById('f-weighting'),
    topn: document.getElementById('f-topn'),
    buffer: document.getElementById('f-buffer'),
    elite: document.getElementById('f-elite'),
  };

  Object.values(filterEls).forEach((el) => {
    el.addEventListener('change', () => {
      currentPage = 1;
      applyFiltersAndRender();
    });
  });

  document.getElementById('scatter-color-by').addEventListener('change', renderScatter);
  document.getElementById('heatmap-metric').addEventListener('change', renderHeatmap);

  function resetFilters() {
    filterEls.universe.value = 'ALL';
    filterEls.frequency.value = 'ALL';
    filterEls.lookback.value = 'ALL';
    filterEls.exit.value = 'ALL';
    filterEls.weighting.value = 'ALL';
    filterEls.topn.value = 'ALL';
    filterEls.buffer.value = 'ALL';
    filterEls.elite.checked = false;
    searchQuery = '';
    document.getElementById('table-search-input').value = '';
    currentPage = 1;
    applyFiltersAndRender();
  }

  document.getElementById('btn-reset-filters').addEventListener('click', resetFilters);

  // Presets
  document.getElementById('preset-risk-adj').addEventListener('click', () => {
    resetFilters();
    filterEls.universe.value = 'niftymidcap150';
    filterEls.frequency.value = 'MONTHLY';
    filterEls.lookback.value = '1M_3M_6M_12M_10_10_40_40';
    filterEls.exit.value = 'RANK_ONLY';
    filterEls.topn.value = '10';
    applyFiltersAndRender();
  });

  document.getElementById('preset-max-ret').addEventListener('click', () => {
    resetFilters();
    filterEls.universe.value = 'niftysmallcap250';
    filterEls.frequency.value = 'WEEKLY';
    filterEls.lookback.value = '6M_12M_BASELINE';
    filterEls.exit.value = 'RANK_ONLY';
    filterEls.topn.value = '10';
    applyFiltersAndRender();
  });

  document.getElementById('preset-conservative').addEventListener('click', () => {
    resetFilters();
    filterEls.universe.value = 'niftymidcap150';
    filterEls.frequency.value = 'WEEKLY';
    filterEls.lookback.value = '6M_12M_BASELINE';
    filterEls.exit.value = 'COMPOSITE_STOP';
    filterEls.topn.value = '15';
    applyFiltersAndRender();
  });

  // ==================== FILTERING ====================
  function applyFiltersAndRender() {
    const u = filterEls.universe.value;
    const freq = filterEls.frequency.value;
    const lb = filterEls.lookback.value;
    const ex = filterEls.exit.value;
    const wt = filterEls.weighting.value;
    const tn = filterEls.topn.value;
    const buf = filterEls.buffer.value;
    const elite = filterEls.elite.checked;

    filteredRows = ALL_ROWS.filter((r) => {
      if (u !== 'ALL' && r.universe_key !== u) return false;
      if (freq !== 'ALL' && r.frequency !== freq) return false;
      if (lb !== 'ALL' && r.lookback_scheme !== lb) return false;
      if (ex !== 'ALL' && r.exit_mode !== ex) return false;
      if (wt !== 'ALL' && r.weighting_mode !== wt) return false;
      if (tn !== 'ALL' && String(r.top_n) !== tn) return false;
      if (buf !== 'ALL' && String(r.fill_from_buffer).toLowerCase() !== buf) return false;
      if (elite && !(r.calmar_ratio >= 0.6 && r.post_tax_cagr_pct >= 15)) return false;
      return true;
    });

    updateKPIs();
    renderScatter();
    renderHeatmap();
    renderLookbackBar();
    renderCorrelations();
    renderExitChart();
    renderFrictionChart();
    renderHistogram();
    renderTable();
  }

  // ==================== KPI STRIP ====================
  function updateKPIs() {
    const n = filteredRows.length;
    document.getElementById('kpi-count').textContent = n.toLocaleString();

    if (!n) {
      ['kpi-best-cagr', 'kpi-mean-cagr', 'kpi-best-calmar', 'kpi-pos-alpha', 'kpi-mean-mdd'].forEach((id) => {
        document.getElementById(id).textContent = '—';
      });
      return;
    }

    const eliteCount = filteredRows.filter((r) => r.calmar_ratio >= 0.6 && r.post_tax_cagr_pct >= 15).length;
    document.getElementById('kpi-elite-sub').textContent = `${eliteCount} Elite (${((eliteCount / n) * 100).toFixed(1)}%)`;

    let bestCagrRow = filteredRows[0];
    let bestCalmarRow = filteredRows[0];
    let worstMdd = 0;
    const cagrs = [];
    const alphas = [];
    const mdds = [];

    for (const r of filteredRows) {
      if (r.post_tax_cagr_pct > bestCagrRow.post_tax_cagr_pct) bestCagrRow = r;
      if (r.calmar_ratio > bestCalmarRow.calmar_ratio) bestCalmarRow = r;
      if (r.max_drawdown_pct < worstMdd) worstMdd = r.max_drawdown_pct;
      cagrs.push(r.post_tax_cagr_pct);
      alphas.push(r.alpha_cagr_pct);
      mdds.push(r.max_drawdown_pct);
    }

    document.getElementById('kpi-best-cagr').textContent = `+${bestCagrRow.post_tax_cagr_pct.toFixed(2)}%`;
    document.getElementById('kpi-best-cagr-sub').textContent =
      `${UNIVERSE_LABELS[bestCagrRow.universe_key] || bestCagrRow.universe_key} · ${bestCagrRow.frequency} · ${bestCagrRow.lookback_scheme}`;

    document.getElementById('kpi-mean-cagr').textContent = `${mean(cagrs).toFixed(2)}%`;
    document.getElementById('kpi-median-cagr-sub').textContent = `Median: ${median(cagrs).toFixed(2)}%`;

    document.getElementById('kpi-best-calmar').textContent = bestCalmarRow.calmar_ratio.toFixed(2);
    document.getElementById('kpi-best-calmar-sub').textContent =
      `${UNIVERSE_LABELS[bestCalmarRow.universe_key] || bestCalmarRow.universe_key} · ${bestCalmarRow.exit_mode} · MDD ${bestCalmarRow.max_drawdown_pct.toFixed(1)}%`;

    const posAlphaPct = (alphas.filter((a) => a > 0).length / n) * 100;
    document.getElementById('kpi-pos-alpha').textContent = `${posAlphaPct.toFixed(1)}%`;
    const mAlpha = mean(alphas);
    document.getElementById('kpi-mean-alpha-sub').textContent = `Mean Alpha: ${mAlpha >= 0 ? '+' : ''}${mAlpha.toFixed(2)}%`;

    document.getElementById('kpi-mean-mdd').textContent = `${mean(mdds).toFixed(2)}%`;
    document.getElementById('kpi-worst-mdd-sub').textContent = `Worst: ${worstMdd.toFixed(2)}%`;
  }

  // ==================== CHART 1: SCATTER ====================
  function renderScatter() {
    const colorBy = document.getElementById('scatter-color-by').value;
    const groups = {};
    filteredRows.forEach((r) => {
      const key = r[colorBy];
      if (!groups[key]) groups[key] = [];
      groups[key].push(r);
    });

    const traces = Object.entries(groups).map(([key, rows]) => {
      const color =
        colorBy === 'universe_key' ? UNIVERSE_COLORS[key] :
        colorBy === 'exit_mode' ? EXIT_COLORS[key] :
        colorBy === 'frequency' ? FREQ_COLORS[key] : undefined;

      return {
        type: 'scatter',
        mode: 'markers',
        name: colorBy === 'universe_key' ? (UNIVERSE_LABELS[key] || key) : key,
        x: rows.map((r) => r.max_drawdown_pct),
        y: rows.map((r) => r.post_tax_cagr_pct),
        customdata: rows,
        marker: {
          color,
          size: rows.map((r) => Math.max(5, Math.min(18, r.calmar_ratio * 16))),
          opacity: 0.72,
          line: { width: 0.6, color: '#0f172a' },
        },
        text: rows.map(
          (r) =>
            `<b>${UNIVERSE_LABELS[r.universe_key] || r.universe_key}</b> · ${r.frequency}<br>` +
            `Lookback: ${r.lookback_scheme}<br>` +
            `Exit: ${r.exit_mode} | ${r.weighting_mode} | N=${r.top_n}<br>` +
            `<b>Post-Tax CAGR:</b> ${r.post_tax_cagr_pct}% (Alpha: ${r.alpha_cagr_pct >= 0 ? '+' : ''}${r.alpha_cagr_pct}%)<br>` +
            `<b>Max DD:</b> ${r.max_drawdown_pct}% | <b>Calmar:</b> ${r.calmar_ratio} | <b>Sharpe:</b> ${r.sharpe_ratio}`
        ),
        hovertemplate: '%{text}<extra></extra>',
      };
    });

    const layout = {
      ...PLOT_LAYOUT_BASE,
      xaxis: { title: 'Max Drawdown (%) — Right is Shallower', gridcolor: '#1e293b', zeroline: false },
      yaxis: { title: 'Post-Tax CAGR (%)', gridcolor: '#1e293b', zeroline: false },
      legend: { orientation: 'h', y: 1.08, x: 0 },
    };

    Plotly.newPlot('chart-scatter', traces, layout, PLOT_CONFIG);

    const plotEl = document.getElementById('chart-scatter');
    plotEl.removeAllListeners?.('plotly_click');
    plotEl.on('plotly_click', (data) => {
      if (data.points && data.points[0] && data.points[0].customdata) {
        openDetailModal(data.points[0].customdata);
      }
    });
  }

  // ==================== CHART 2: HEATMAP ====================
  function renderHeatmap() {
    const [metric, agg] = document.getElementById('heatmap-metric').value.split('|');
    const univOrder = ['niftysmallcap250', 'niftymidcap150', 'nifty500', 'nifty100', 'nifty50'];
    const lbs = uniqueLookbacks;

    // Sort lookbacks by overall mean of chosen metric
    const lbMeans = lbs.map((lb) => {
      const vals = filteredRows.filter((r) => r.lookback_scheme === lb).map((r) => r[metric]);
      return { lb, val: vals.length ? mean(vals) : -999 };
    });
    lbMeans.sort((a, b) => b.val - a.val);
    const sortedLbs = lbMeans.map((x) => x.lb);

    const z = [];
    const text = [];
    const yLabels = [];

    univOrder.forEach((u) => {
      yLabels.push(UNIVERSE_LABELS[u]);
      const rowZ = [];
      const rowT = [];
      sortedLbs.forEach((lb) => {
        const vals = filteredRows.filter((r) => r.universe_key === u && r.lookback_scheme === lb).map((r) => r[metric]);
        if (!vals.length) {
          rowZ.push(null);
          rowT.push('—');
        } else {
          const v = agg === 'max' ? Math.max(...vals) : mean(vals);
          rowZ.push(Number(v.toFixed(2)));
          rowT.push(v.toFixed(metric === 'calmar_ratio' ? 2 : 1));
        }
      });
      z.push(rowZ);
      text.push(rowT);
    });

    const trace = {
      type: 'heatmap',
      x: sortedLbs,
      y: yLabels,
      z,
      text,
      texttemplate: '%{text}',
      textfont: { size: 11, color: '#f8fafc' },
      colorscale: 'Viridis',
      hovertemplate: 'Universe: %{y}<br>Lookback: %{x}<br>Value: %{z}<extra></extra>',
    };

    const layout = {
      ...PLOT_LAYOUT_BASE,
      margin: { t: 20, r: 20, b: 120, l: 110 },
      xaxis: { tickangle: -30, tickfont: { size: 10 } },
      yaxis: { autorange: 'reversed' },
    };

    Plotly.newPlot('chart-heatmap', [trace], layout, PLOT_CONFIG);
  }

  // ==================== CHART 3: LOOKBACK RANKING ====================
  function renderLookbackBar() {
    const items = uniqueLookbacks.map((lb) => {
      const sub = filteredRows.filter((r) => r.lookback_scheme === lb);
      return {
        lb,
        cagr: sub.length ? mean(sub.map((r) => r.post_tax_cagr_pct)) : 0,
        alpha: sub.length ? mean(sub.map((r) => r.alpha_cagr_pct)) : 0,
        count: sub.length,
      };
    }).filter((x) => x.count > 0);

    items.sort((a, b) => a.cagr - b.cagr);

    const t1 = {
      type: 'bar',
      orientation: 'h',
      name: 'Mean Post-Tax CAGR %',
      y: items.map((x) => x.lb),
      x: items.map((x) => Number(x.cagr.toFixed(2))),
      marker: { color: '#3b82f6' },
    };

    const t2 = {
      type: 'bar',
      orientation: 'h',
      name: 'Mean Alpha %',
      y: items.map((x) => x.lb),
      x: items.map((x) => Number(x.alpha.toFixed(2))),
      marker: { color: items.map((x) => (x.alpha >= 0 ? '#10b981' : '#f43f5e')) },
    };

    const layout = {
      ...PLOT_LAYOUT_BASE,
      barmode: 'group',
      margin: { t: 24, r: 20, b: 40, l: 185 },
      xaxis: { title: 'Percentage (%)', gridcolor: '#1e293b' },
      yaxis: { tickfont: { size: 10 } },
      legend: { orientation: 'h', y: 1.12, x: 0 },
    };

    Plotly.newPlot('chart-lookback', [t1, t2], layout, PLOT_CONFIG);
  }

  // ==================== CHART 4: HORIZON CORRELATIONS ====================
  function renderCorrelations() {
    const weights = [
      { key: 'w_1m', label: '1M Weight' },
      { key: 'w_3m', label: '3M Weight' },
      { key: 'w_6m', label: '6M Weight' },
      { key: 'w_12m', label: '12M Weight' },
    ];

    const cagrVec = filteredRows.map((r) => r.post_tax_cagr_pct);
    const calmarVec = filteredRows.map((r) => r.calmar_ratio);

    const cagrCorrs = weights.map((w) => Number(pearson(filteredRows.map((r) => r[w.key]), cagrVec).toFixed(3)));
    const calmarCorrs = weights.map((w) => Number(pearson(filteredRows.map((r) => r[w.key]), calmarVec).toFixed(3)));

    const t1 = {
      type: 'bar',
      name: 'Corr w/ Post-Tax CAGR',
      x: weights.map((w) => w.label),
      y: cagrCorrs,
      marker: { color: cagrCorrs.map((v) => (v >= 0 ? '#10b981' : '#f43f5e')) },
    };

    const t2 = {
      type: 'bar',
      name: 'Corr w/ Calmar Ratio',
      x: weights.map((w) => w.label),
      y: calmarCorrs,
      marker: { color: calmarCorrs.map((v) => (v >= 0 ? '#06b6d4' : '#fb7185')) },
    };

    const layout = {
      ...PLOT_LAYOUT_BASE,
      barmode: 'group',
      yaxis: { title: 'Pearson Correlation', range: [-0.65, 0.65], gridcolor: '#1e293b', zerolinecolor: '#64748b' },
      legend: { orientation: 'h', y: 1.12, x: 0 },
    };

    Plotly.newPlot('chart-correlations', [t1, t2], layout, PLOT_CONFIG);
  }

  // ==================== CHART 5: EXIT MODE TRADE-OFF ====================
  function renderExitChart() {
    const modes = ['RANK_ONLY', 'COMPOSITE_STOP', 'INDEX_REGIME'];
    const activeModes = modes.filter((m) => filteredRows.some((r) => r.exit_mode === m));

    const meanCagrs = activeModes.map((m) => Number(mean(filteredRows.filter((r) => r.exit_mode === m).map((r) => r.post_tax_cagr_pct)).toFixed(2)));
    const meanMdds = activeModes.map((m) => Number(Math.abs(mean(filteredRows.filter((r) => r.exit_mode === m).map((r) => r.max_drawdown_pct))).toFixed(2)));
    const meanCash = activeModes.map((m) => Number(mean(filteredRows.filter((r) => r.exit_mode === m).map((r) => r.avg_cash_allocation_pct)).toFixed(2)));

    const traces = [
      { type: 'bar', name: 'Mean Post-Tax CAGR %', x: activeModes, y: meanCagrs, marker: { color: '#10b981' } },
      { type: 'bar', name: 'Mean |Max Drawdown| %', x: activeModes, y: meanMdds, marker: { color: '#f43f5e' } },
      { type: 'bar', name: 'Mean Cash Allocation %', x: activeModes, y: meanCash, marker: { color: '#f59e0b' } },
    ];

    const layout = {
      ...PLOT_LAYOUT_BASE,
      barmode: 'group',
      yaxis: { title: 'Percentage (%)', gridcolor: '#1e293b' },
      legend: { orientation: 'h', y: 1.12, x: 0 },
    };

    Plotly.newPlot('chart-exit', traces, layout, PLOT_CONFIG);
  }

  // ==================== CHART 6: FRICTION & TAX ====================
  function renderFrictionChart() {
    const freqs = ['MONTHLY', 'WEEKLY'].filter((f) => filteredRows.some((r) => r.frequency === f));

    const getAvg = (f, col) => {
      const sub = filteredRows.filter((r) => r.frequency === f);
      return sub.length ? Number(mean(sub.map((r) => r[col])).toFixed(0)) : 0;
    };

    const traces = [
      { type: 'bar', name: 'Statutory Charges', x: freqs, y: freqs.map((f) => getAvg(f, 'total_statutory_charges')), marker: { color: '#3b82f6' } },
      { type: 'bar', name: 'CDSL DP Charges', x: freqs, y: freqs.map((f) => getAvg(f, 'total_dp_charges')), marker: { color: '#06b6d4' } },
      { type: 'bar', name: 'STCG Tax (20%)', x: freqs, y: freqs.map((f) => getAvg(f, 'total_stcg_tax_paid')), marker: { color: '#f59e0b' } },
      { type: 'bar', name: 'LTCG Tax (12.5%)', x: freqs, y: freqs.map((f) => getAvg(f, 'total_ltcg_tax_paid')), marker: { color: '#a855f7' } },
    ];

    const layout = {
      ...PLOT_LAYOUT_BASE,
      barmode: 'stack',
      yaxis: { title: 'Mean Cost / Tax (INR ₹)', gridcolor: '#1e293b' },
      legend: { orientation: 'h', y: 1.12, x: 0 },
    };

    Plotly.newPlot('chart-friction', traces, layout, PLOT_CONFIG);
  }

  // ==================== CHART 7: HISTOGRAM ====================
  function renderHistogram() {
    const cagrs = filteredRows.map((r) => r.post_tax_cagr_pct);
    const m = mean(cagrs);

    const trace = {
      type: 'histogram',
      x: cagrs,
      nbinsx: 30,
      marker: { color: '#3b82f6', line: { color: '#1e293b', width: 1 } },
      opacity: 0.85,
    };

    const layout = {
      ...PLOT_LAYOUT_BASE,
      xaxis: { title: 'Post-Tax CAGR (%)', gridcolor: '#1e293b' },
      yaxis: { title: 'Number of Configurations', gridcolor: '#1e293b' },
      shapes: cagrs.length
        ? [{ type: 'line', x0: m, x1: m, y0: 0, y1: 1, yref: 'paper', line: { color: '#10b981', width: 2, dash: 'dash' } }]
        : [],
      annotations: cagrs.length
        ? [{ x: m, y: 0.95, yref: 'paper', text: `Mean: ${m.toFixed(2)}%`, showarrow: false, font: { color: '#10b981' }, xanchor: 'left' }]
        : [],
    };

    Plotly.newPlot('chart-hist', [trace], layout, PLOT_CONFIG);
  }

  // ==================== LEADERBOARD TABLE ====================
  document.getElementById('table-search-input').addEventListener('input', (e) => {
    searchQuery = e.target.value.trim().toLowerCase();
    currentPage = 1;
    renderTable();
  });

  document.getElementById('table-page-size').addEventListener('change', (e) => {
    pageSize = Number(e.target.value);
    currentPage = 1;
    renderTable();
  });

  document.getElementById('page-prev').addEventListener('click', () => {
    if (currentPage > 1) {
      currentPage--;
      renderTable();
    }
  });

  document.getElementById('page-next').addEventListener('click', () => {
    currentPage++;
    renderTable();
  });

  document.querySelectorAll('#leaderboard-table th[data-col]').forEach((th) => {
    th.addEventListener('click', () => {
      const col = th.dataset.col;
      if (sortCol === col) {
        sortDir = sortDir === 'desc' ? 'asc' : 'desc';
      } else {
        sortCol = col;
        sortDir = 'desc';
      }
      document.querySelectorAll('#leaderboard-table th').forEach((h) => h.classList.remove('sort-asc', 'sort-desc'));
      th.classList.add(sortDir === 'asc' ? 'sort-asc' : 'sort-desc');
      currentPage = 1;
      renderTable();
    });
  });

  function getSearchedAndSortedRows() {
    let rows = filteredRows;
    if (searchQuery) {
      rows = rows.filter((r) =>
        `${r.universe_key} ${r.frequency} ${r.lookback_scheme} ${r.exit_mode} ${r.weighting_mode}`
          .toLowerCase()
          .includes(searchQuery)
      );
    }
    return [...rows].sort((a, b) => {
      const va = a[sortCol];
      const vb = b[sortCol];
      if (typeof va === 'number' && typeof vb === 'number') {
        return sortDir === 'asc' ? va - vb : vb - va;
      }
      return sortDir === 'asc'
        ? String(va).localeCompare(String(vb))
        : String(vb).localeCompare(String(va));
    });
  }

  function renderTable() {
    const rows = getSearchedAndSortedRows();
    const total = rows.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    if (currentPage > totalPages) currentPage = totalPages;

    const start = (currentPage - 1) * pageSize;
    const slice = rows.slice(start, start + pageSize);

    const tbody = document.getElementById('leaderboard-body');
    tbody.innerHTML = '';

    slice.forEach((r) => {
      const tr = document.createElement('tr');
      const alphaColor = r.alpha_cagr_pct >= 0 ? 'text-emerald' : 'text-rose';
      tr.innerHTML = `
        <td>${universeBadge(r.universe_key)}</td>
        <td>${r.frequency}</td>
        <td class="mono" style="font-size:0.75rem;">${r.lookback_scheme}</td>
        <td>${r.exit_mode}</td>
        <td>${r.weighting_mode}</td>
        <td>${r.fill_from_buffer ? 'Yes' : 'No'}</td>
        <td>${r.top_n}</td>
        <td class="mono text-emerald" style="font-weight:700;">${r.post_tax_cagr_pct.toFixed(2)}%</td>
        <td class="mono">${r.pre_tax_cagr_pct.toFixed(2)}%</td>
        <td class="mono ${alphaColor}">${r.alpha_cagr_pct >= 0 ? '+' : ''}${r.alpha_cagr_pct.toFixed(2)}%</td>
        <td class="mono text-cyan" style="font-weight:700;">${r.calmar_ratio.toFixed(2)}</td>
        <td class="mono">${r.sharpe_ratio.toFixed(2)}</td>
        <td class="mono text-rose">${r.max_drawdown_pct.toFixed(2)}%</td>
        <td class="mono">${r.win_rate_pct.toFixed(1)}%</td>
        <td class="mono">${r.profit_factor.toFixed(2)}</td>
        <td class="mono">${r.total_trades}</td>
        <td class="mono">${r.avg_cash_allocation_pct.toFixed(1)}%</td>
      `;
      tr.addEventListener('click', () => openDetailModal(r));
      tbody.appendChild(tr);
    });

    document.getElementById('pagination-info').textContent =
      total === 0 ? 'No matching configurations' : `Showing ${start + 1}–${Math.min(start + pageSize, total)} of ${total.toLocaleString()}`;
    document.getElementById('page-num').textContent = `Page ${currentPage} / ${totalPages}`;
    document.getElementById('page-prev').disabled = currentPage <= 1;
    document.getElementById('page-next').disabled = currentPage >= totalPages;
  }

  // Export filtered CSV
  document.getElementById('btn-export-filtered').addEventListener('click', () => {
    const rows = getSearchedAndSortedRows();
    if (!rows.length) return;
    const csvLines = [COLS.join(',')];
    rows.forEach((r) => {
      csvLines.push(COLS.map((c) => r[c]).join(','));
    });
    const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'filtered_sweep_results.csv';
    a.click();
    URL.revokeObjectURL(url);
  });

  // ==================== DETAIL MODAL ====================
  const modal = document.getElementById('detail-modal');
  document.getElementById('modal-close').addEventListener('click', () => modal.classList.remove('open'));
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.classList.remove('open');
  });

  function openDetailModal(r) {
    document.getElementById('modal-title').textContent =
      `${UNIVERSE_LABELS[r.universe_key] || r.universe_key} · ${r.frequency} · ${r.lookback_scheme}`;
    document.getElementById('modal-subtitle').textContent =
      `Exit: ${r.exit_mode} | Weighting: ${r.weighting_mode} | Top ${r.top_n} (Buffer ${r.buffer_cutoff}) | Fill From Buffer: ${r.fill_from_buffer}`;

    const items = [
      ['Final Portfolio NAV', fmtINR(r.final_portfolio_nav)],
      ['Net Profit', fmtINR(r.net_portfolio_profit)],
      ['Post-Tax CAGR', `${r.post_tax_cagr_pct}%`],
      ['Pre-Tax CAGR', `${r.pre_tax_cagr_pct}%`],
      ['Benchmark CAGR', `${r.benchmark_cagr_pct}%`],
      ['Alpha CAGR', `${r.alpha_cagr_pct >= 0 ? '+' : ''}${r.alpha_cagr_pct}%`],
      ['Blended Alpha', `${r.blended_alpha_cagr_pct >= 0 ? '+' : ''}${r.blended_alpha_cagr_pct}%`],
      ['Deployed Equity XIRR', `${r.deployed_equity_xirr_pct}%`],
      ['Max Drawdown', `${r.max_drawdown_pct}%`],
      ['Benchmark Max DD', `${r.benchmark_max_drawdown_pct}%`],
      ['Calmar Ratio', r.calmar_ratio],
      ['Sharpe / Sortino', `${r.sharpe_ratio} / ${r.sortino_ratio}`],
      ['Beta / Volatility', `${r.beta} / ${r.strategy_volatility_pct}%`],
      ['Total Trades', r.total_trades],
      ['Win Rate / Profit Factor', `${r.win_rate_pct}% / ${r.profit_factor}`],
      ['Avg Win / Avg Loss', `+${r.avg_win_pct}% / ${r.avg_loss_pct}%`],
      ['Avg Holding Days', `${r.avg_holding_days} days`],
      ['Equity / Cash %', `${r.avg_equity_allocation_pct}% / ${r.avg_cash_allocation_pct}%`],
      ['Realized Trading PnL', fmtINR(r.realized_trading_pnl)],
      ['Statutory Charges', fmtINR(r.total_statutory_charges)],
      ['CDSL DP Charges', fmtINR(r.total_dp_charges)],
      ['STCG Tax Paid (20%)', fmtINR(r.total_stcg_tax_paid)],
      ['LTCG Tax Paid (12.5%)', fmtINR(r.total_ltcg_tax_paid)],
      ['Horizon Weights (1/3/6/12M)', `${r.w_1m} / ${r.w_3m} / ${r.w_6m} / ${r.w_12m}`],
    ];

    document.getElementById('modal-body').innerHTML = items
      .map(([k, v]) => `<div class="modal-stat"><div class="modal-stat-k">${k}</div><div class="modal-stat-v mono">${v}</div></div>`)
      .join('');

    modal.classList.add('open');
  }

  // Initial render
  applyFiltersAndRender();
})();
